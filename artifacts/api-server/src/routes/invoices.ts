import { Router, Request, Response } from "express";
import multer from "multer";
import OpenAI from "openai";
import fs from "fs";
import path from "path";
import { execSync } from "child_process";
import { db, invoicesTable, invoiceItemsTable, invoiceSequencesTable } from "@workspace/db";
import { eq, desc, asc, sql, count, sum, and, or, inArray } from "drizzle-orm";
import {
  ListInvoicesQueryParams,
  CreateInvoiceBody,
  UpdateInvoiceBody,
  GetInvoiceStatsQueryParams,
  GetInvoiceParams,
  UpdateInvoiceParams,
  DeleteInvoiceParams,
} from "@workspace/api-zod";

const router = Router();

const upload = multer({
  dest: "/tmp/invoice-uploads/",
  limits: { fileSize: 20 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    const allowed = ["image/jpeg", "image/png", "image/webp", "image/gif", "application/pdf"];
    if (allowed.includes(file.mimetype)) {
      cb(null, true);
    } else {
      cb(new Error("Only images and PDFs are allowed"));
    }
  },
});

const openai = new OpenAI({
  baseURL: process.env.AI_INTEGRATIONS_OPENAI_BASE_URL,
  apiKey: process.env.AI_INTEGRATIONS_OPENAI_API_KEY,
});

/**
 * Atomically increment the per-project/year/category sequence and return
 * the next invoice number.  Uses PostgreSQL "INSERT … ON CONFLICT DO UPDATE"
 * so two concurrent requests can never receive the same number — even if they
 * arrive within the same millisecond.
 */
async function generateInternalNumber(
  year: number,
  projectId?: number | null,
  category?: string | null,
  tx?: typeof db,
): Promise<string> {
  const isSales = !category || category === "sales";
  const prefix  = isSales ? "SL" : "EXP";
  const cat     = isSales ? "sales" : "expenses";
  const pid     = projectId ?? 0; // 0 = no project
  const runner  = tx ?? db;

  /* Atomic upsert: if the row doesn't exist yet → insert with last_num=1,
     otherwise increment last_num by 1.  RETURNING gives us the new value. */
  const result = await runner.execute(sql`
    INSERT INTO invoice_sequences (project_id, year, category, last_num)
    VALUES (${pid}, ${year}, ${cat}, 1)
    ON CONFLICT (project_id, year, category)
    DO UPDATE SET last_num = invoice_sequences.last_num + 1
    RETURNING last_num
  `);

  const nextNum = (result.rows[0] as { last_num: number }).last_num;
  return `${prefix}-${year}-${String(nextNum).padStart(4, "0")}`;
}

/**
 * Atomically increment a UNIFIED per-project/year serial counter (across all
 * categories).  Stored in invoice_sequences with category='all'.
 * Returns an integer — this is the serialNumber on the invoice row.
 */
async function generateUnifiedSerial(
  year: number,
  projectId?: number | null,
  tx?: typeof db,
): Promise<number> {
  const pid    = projectId ?? 0;
  const runner = tx ?? db;
  const result = await runner.execute(sql`
    INSERT INTO invoice_sequences (project_id, year, category, last_num)
    VALUES (${pid}, ${year}, 'all', 1)
    ON CONFLICT (project_id, year, category)
    DO UPDATE SET last_num = invoice_sequences.last_num + 1
    RETURNING last_num
  `);
  return (result.rows[0] as { last_num: number }).last_num;
}

/**
 * Peek at what the *next* number would be without actually reserving it.
 * Used only for the UI preview field — the real number is reserved at save time.
 */
async function peekNextNumber(
  year: number,
  projectId?: number | null,
  category?: string | null,
): Promise<string> {
  const isSales = !category || category === "sales";
  const prefix  = isSales ? "SL" : "EXP";
  const cat     = isSales ? "sales" : "expenses";
  const pid     = projectId ?? 0;

  const rows = await db
    .select({ lastNum: invoiceSequencesTable.lastNum })
    .from(invoiceSequencesTable)
    .where(
      and(
        eq(invoiceSequencesTable.projectId, pid),
        eq(invoiceSequencesTable.year, year),
        eq(invoiceSequencesTable.category, cat),
      )
    )
    .limit(1);

  const nextNum = (rows[0]?.lastNum ?? 0) + 1;
  return `${prefix}-${year}-${String(nextNum).padStart(4, "0")}`;
}

router.get("/next-number", async (req: Request, res: Response): Promise<void> => {
  const year = Number(req.query.year) || new Date().getFullYear();
  const projectId = req.query.projectId ? Number(req.query.projectId) : null;
  const category = (req.query.category as string) || null;
  /* peek — does NOT reserve the number; real reservation happens on POST */
  const nextNumber = await peekNextNumber(year, projectId, category);
  res.json({ nextNumber });
});

router.post("/analyze", upload.single("file"), async (req: Request, res: Response): Promise<void> => {
  if (!req.file) {
    res.status(400).json({ error: "No file uploaded" });
    return;
  }

  const filePath = req.file.path;
  let mimeType = req.file.mimetype;

  const extraCleanup: string[] = [];

  try {
    let imageBase64: string | null = null;

    if (mimeType === "application/pdf") {
      /* Convert first page of PDF to PNG using pdftoppm */
      const pngPrefix = filePath + "_pg";
      try {
        execSync(`pdftoppm -r 200 -png -f 1 -l 1 "${filePath}" "${pngPrefix}"`, { timeout: 30000 });
        /* pdftoppm names output: prefix-1.png or prefix-01.png */
        const dir = path.dirname(pngPrefix);
        const base = path.basename(pngPrefix);
        const pngFile = fs.readdirSync(dir).find((f) => f.startsWith(base) && f.endsWith(".png"));
        if (pngFile) {
          const pngPath = path.join(dir, pngFile);
          extraCleanup.push(pngPath);
          imageBase64 = fs.readFileSync(pngPath).toString("base64");
          mimeType = "image/png";
        }
      } catch (pdfErr) {
        req.log.warn({ pdfErr }, "pdftoppm failed, trying ImageMagick convert");
        try {
          const imgPath = filePath + "_converted.png";
          extraCleanup.push(imgPath);
          execSync(`convert -density 200 "${filePath}[0]" -quality 90 "${imgPath}"`, { timeout: 30000 });
          imageBase64 = fs.readFileSync(imgPath).toString("base64");
          mimeType = "image/png";
        } catch {
          /* both tools failed – fall through with imageBase64 = null */
        }
      }
    } else {
      const fileBuffer = fs.readFileSync(filePath);
      imageBase64 = fileBuffer.toString("base64");
    }

    let messages: OpenAI.ChatCompletionMessageParam[];

    const EXTRACTION_PROMPT = `You are an expert invoice data extraction and validation AI. Your job is to:

1. READ every character from the invoice (Arabic and English)
2. CLEAN all OCR errors (fix garbled characters, remove noise)
3. NORMALIZE all values to standard formats
4. VALIDATE logical consistency
5. Return ONLY a valid JSON object — no text outside JSON

━━━ STEP 1: DATA CLEANING ━━━
- Fix common OCR errors: O→0, l→1, S→5 when in numeric context
- Remove non-meaningful characters (decorative borders, repeated dashes)
- Normalize Arabic numerals (٠١٢٣٤٥٦٧٨٩) to Western (0123456789)
- Strip currency symbols from numbers (AED, $, £, €, ريال, درهم)

━━━ STEP 2: DATE NORMALIZATION ━━━
- Convert any date format to YYYY-MM-DD
- Handle: DD/MM/YYYY, MM/DD/YYYY, DD-MM-YY, Arabic dates
- If year is 2-digit: assume 2000s (e.g. 26 → 2026)
- If date is impossible to determine, set to null

━━━ STEP 3: CLASSIFICATION RULES ━━━
- "shop": Simple receipt with no clear itemized table; typical for supermarkets, restaurants, petrol, daily expenses
- "itemized": Has a clear table/list with individual line items, each with name + quantity + price
- ONLY SUGGEST — the user will confirm or change this

━━━ STEP 4: LOGICAL VALIDATION ━━━
For itemized invoices:
  - Expected total = sum(item.quantity × item.price) for all items
  - Expected VAT ≈ subtotal × 0.05 (UAE standard 5%)
  - If total on invoice ≈ items_sum + vat → values are consistent
  - If there is a discrepancy > 1%: add a validationNotes entry explaining
For shop invoices:
  - Check if vat ≈ total × 0.05 / 1.05 (VAT-inclusive) or total × 0.05 (VAT-exclusive)
  - If VAT seems wrong by >20%: add a validationNotes entry

━━━ STEP 5: CONFIDENCE SCORING ━━━
Score 0-100 based on:
- Image clarity (blurry/dark = -20 to -40)
- All key fields found (supplier, total, date = +10 each)
- TRN/invoice number found (+5 each)
- Numbers are mathematically consistent (+15)
- Items clearly readable (+10)
- Language clarity (-5 if mixed badly)

━━━ RETURN FORMAT ━━━
Return ONLY this JSON, nothing else:
{
  "supplier": "exact supplier name from invoice",
  "trn": "tax registration number or null",
  "invoiceNumber": "invoice number or null",
  "date": "YYYY-MM-DD or null",
  "total": <number, no symbols>,
  "vat": <number, no symbols>,
  "currency": "AED | USD | SAR | EUR | GBP (default AED)",
  "type": "shop or itemized",
  "items": [
    {
      "itemName": "item description",
      "quantity": <number>,
      "price": <unit price, number>,
      "vat": <vat for this item, number>
    }
  ],
  "confidenceScore": <integer 0-100>,
  "vatRate": <detected VAT rate as percentage, e.g. 5 for 5%, or null>,
  "validationNotes": ["note if issue found", ...],
  "rawText": "all readable text from invoice"
}`;

    if (imageBase64) {
      messages = [
        {
          role: "user",
          content: [
            {
              type: "text",
              text: EXTRACTION_PROMPT,
            },
            {
              type: "image_url",
              image_url: {
                url: `data:${mimeType};base64,${imageBase64}`,
                detail: "high",
              },
            },
          ],
        },
      ];
    } else {
      /* PDF conversion failed – ask AI to return empty result */
      messages = [
        {
          role: "user",
          content: `${EXTRACTION_PROMPT}\n\nNOTE: The file could not be read as an image. Return this JSON:\n{"supplier":"Unknown","trn":null,"invoiceNumber":null,"date":null,"total":0,"vat":0,"currency":"AED","type":"shop","items":[],"confidenceScore":0,"vatRate":null,"validationNotes":["Could not read the file — please upload a clear image (JPG/PNG)"],"rawText":""}`,
        },
      ];
    }

    const response = await openai.chat.completions.create({
      model: "gpt-5.2",
      messages,
      max_completion_tokens: 4000,
    });

    const content = response.choices[0]?.message?.content ?? "";

    let parsed: Record<string, unknown>;
    try {
      const jsonMatch = content.match(/\{[\s\S]*\}/);
      if (!jsonMatch) throw new Error("No JSON found");
      parsed = JSON.parse(jsonMatch[0]);
    } catch {
      req.log.error({ content }, "Failed to parse AI response as JSON");
      res.status(500).json({ error: "Failed to parse invoice data from AI response" });
      return;
    }

    const items = Array.isArray(parsed.items)
      ? parsed.items.map((item: Record<string, unknown>) => ({
          itemName: String(item.itemName ?? "Item"),
          quantity: Number(item.quantity ?? 1),
          price: Number(item.price ?? 0),
          vat: Number(item.vat ?? 0),
        }))
      : [];

    const total = Number(parsed.total ?? 0);
    const vat = Number(parsed.vat ?? 0);
    const validationNotes: string[] = Array.isArray(parsed.validationNotes)
      ? parsed.validationNotes.map(String)
      : [];

    if (items.length > 0) {
      const itemsSubtotal = items.reduce((sum, item) => sum + item.quantity * item.price, 0);
      const itemsVat = items.reduce((sum, item) => sum + item.vat, 0);
      const expectedTotal = itemsSubtotal + itemsVat;
      const discrepancy = Math.abs(expectedTotal - total) / (total || 1);
      if (discrepancy > 0.01 && total > 0) {
        validationNotes.push(
          `Total mismatch: items subtotal (${itemsSubtotal.toFixed(2)}) + VAT (${itemsVat.toFixed(2)}) = ${expectedTotal.toFixed(2)}, but invoice total is ${total.toFixed(2)}. Please verify.`
        );
      }
    }

    if (total > 0 && vat > 0) {
      const impliedVatRateInclusive = vat / (total - vat);
      const impliedVatRateExclusive = vat / total;
      const isReasonableVat =
        (impliedVatRateInclusive >= 0.03 && impliedVatRateInclusive <= 0.20) ||
        (impliedVatRateExclusive >= 0.03 && impliedVatRateExclusive <= 0.20);
      if (!isReasonableVat) {
        validationNotes.push(
          `VAT amount (${vat.toFixed(2)}) appears unusual relative to total (${total.toFixed(2)}). Expected approximately 5% in UAE. Please verify.`
        );
      }
    }

    const result = {
      supplier: String(parsed.supplier ?? "Unknown"),
      trn: parsed.trn ? String(parsed.trn) : null,
      invoiceNumber: parsed.invoiceNumber ? String(parsed.invoiceNumber) : null,
      date: parsed.date ? String(parsed.date) : null,
      total,
      vat,
      currency: String(parsed.currency ?? "AED"),
      type: (parsed.type === "itemized" ? "itemized" : "shop") as "shop" | "itemized",
      items,
      confidenceScore: Math.min(100, Math.max(0, Number(parsed.confidenceScore ?? 50))),
      vatRate: parsed.vatRate != null ? Number(parsed.vatRate) : null,
      validationNotes: validationNotes.length > 0 ? validationNotes : null,
      rawText: String(parsed.rawText ?? ""),
    };

    res.json(result);
  } finally {
    for (const f of [filePath, ...extraCleanup]) {
      try { fs.unlinkSync(f); } catch { /* ignore */ }
    }
  }
});

router.get("/years", async (req: Request, res: Response): Promise<void> => {
  const rows = await db
    .selectDistinct({ year: invoicesTable.year })
    .from(invoicesTable)
    .orderBy(desc(invoicesTable.year));

  res.json({ years: rows.map((r) => r.year) });
});

router.get("/stats", async (req: Request, res: Response): Promise<void> => {
  const queryResult = GetInvoiceStatsQueryParams.safeParse(req.query);
  if (!queryResult.success) {
    res.status(400).json({ error: "Invalid query parameters" });
    return;
  }

  const { year, projectId } = queryResult.data;

  const statsConds = [];
  if (year) statsConds.push(eq(invoicesTable.year, year));
  if (projectId) statsConds.push(eq(invoicesTable.projectId, projectId));
  const whereClause = statsConds.length > 0 ? and(...statsConds) : undefined;

  const [totals] = await db
    .select({
      totalInvoices: count(),
      shopInvoices: sql<number>`count(*) filter (where ${invoicesTable.type} = 'shop')`,
      itemizedInvoices: sql<number>`count(*) filter (where ${invoicesTable.type} = 'itemized')`,
      totalAmount: sum(invoicesTable.total),
      totalVat: sum(invoicesTable.vat),
      salesCount: sql<number>`count(*) filter (where ${invoicesTable.category} = 'sales')`,
      salesAmount: sql<number>`coalesce(sum(${invoicesTable.total}) filter (where ${invoicesTable.category} = 'sales'), 0)`,
      salesZeroCount: sql<number>`count(*) filter (where ${invoicesTable.category} = 'sales' and coalesce(${invoicesTable.vat}, 0) = 0)`,
      salesZeroAmount: sql<number>`coalesce(sum(${invoicesTable.total}) filter (where ${invoicesTable.category} = 'sales' and coalesce(${invoicesTable.vat}, 0) = 0), 0)`,
      expensesCount: sql<number>`count(*) filter (where ${invoicesTable.category} = 'expenses')`,
      expensesAmount: sql<number>`coalesce(sum(${invoicesTable.total}) filter (where ${invoicesTable.category} = 'expenses'), 0)`,
      expensesZeroCount: sql<number>`count(*) filter (where ${invoicesTable.category} = 'expenses' and coalesce(${invoicesTable.vat}, 0) = 0)`,
      expensesZeroAmount: sql<number>`coalesce(sum(${invoicesTable.total}) filter (where ${invoicesTable.category} = 'expenses' and coalesce(${invoicesTable.vat}, 0) = 0), 0)`,
    })
    .from(invoicesTable)
    .where(whereClause);

  const byYearConds = projectId ? [eq(invoicesTable.projectId, projectId)] : [];
  const byYearRows = await db
    .select({
      year: invoicesTable.year,
      cnt: count(),
      totalAmount: sum(invoicesTable.total),
    })
    .from(invoicesTable)
    .where(byYearConds.length > 0 ? and(...byYearConds) : undefined)
    .groupBy(invoicesTable.year)
    .orderBy(desc(invoicesTable.year));

  const byEntryDateConds = projectId ? [eq(invoicesTable.projectId, projectId)] : [];
  const byEntryDateRows = await db
    .select({
      entryDate: sql<string>`DATE(${invoicesTable.createdAt})`,
      cnt: count(),
    })
    .from(invoicesTable)
    .where(byEntryDateConds.length > 0 ? and(...byEntryDateConds) : undefined)
    .groupBy(sql`DATE(${invoicesTable.createdAt})`)
    .orderBy(desc(sql`DATE(${invoicesTable.createdAt})`))
    .limit(60);

  res.json({
    totalInvoices: Number(totals?.totalInvoices ?? 0),
    shopInvoices: Number(totals?.shopInvoices ?? 0),
    itemizedInvoices: Number(totals?.itemizedInvoices ?? 0),
    totalAmount: Number(totals?.totalAmount ?? 0),
    totalVat: Number(totals?.totalVat ?? 0),
    salesCount: Number(totals?.salesCount ?? 0),
    salesAmount: Number(totals?.salesAmount ?? 0),
    salesZeroCount: Number(totals?.salesZeroCount ?? 0),
    salesZeroAmount: Number(totals?.salesZeroAmount ?? 0),
    expensesCount: Number(totals?.expensesCount ?? 0),
    expensesAmount: Number(totals?.expensesAmount ?? 0),
    expensesZeroCount: Number(totals?.expensesZeroCount ?? 0),
    expensesZeroAmount: Number(totals?.expensesZeroAmount ?? 0),
    byYear: byYearRows.map((r) => ({
      year: r.year,
      count: Number(r.cnt),
      totalAmount: Number(r.totalAmount ?? 0),
    })),
    byEntryDate: byEntryDateRows.map((r) => ({
      entryDate: r.entryDate,
      count: Number(r.cnt),
    })),
  });
});

router.get("/", async (req: Request, res: Response): Promise<void> => {
  const queryResult = ListInvoicesQueryParams.safeParse(req.query);
  if (!queryResult.success) {
    res.status(400).json({ error: "Invalid query parameters" });
    return;
  }

  const { projectId, year, type, category, subcategory, q, vatFilter, page = 1, limit = 20 } = queryResult.data;

  const conditions = [];
  if (projectId) conditions.push(eq(invoicesTable.projectId, projectId));
  if (year) conditions.push(eq(invoicesTable.year, year));
  if (type) conditions.push(eq(invoicesTable.type, type as "shop" | "itemized"));
  if (category) conditions.push(eq(invoicesTable.category, category));
  if (subcategory) conditions.push(eq(invoicesTable.subcategory, subcategory));
  if (vatFilter === "zero") conditions.push(sql`${invoicesTable.vat}::numeric = 0`);
  if (vatFilter === "nonzero") conditions.push(sql`${invoicesTable.vat}::numeric != 0`);
  if (q && q.trim()) {
    const term = `%${q.trim()}%`;
    const qLower = q.trim().toLowerCase();

    // Map Arabic search terms → English enum values
    const subcategoryMap: Record<string, string> = {
      "بترول": "fuel", "وقود": "fuel", "fuel": "fuel",
      "إيجار": "rent", "ايجار": "rent", "rent": "rent",
      "رواتب": "salaries", "salaries": "salaries",
      "مصاريف تشغيلية": "shop_expenses", "تشغيلية": "shop_expenses",
      "مشتريات": "purchases", "purchases": "purchases",
      "صيانة": "maintenance", "maintenance": "maintenance",
      "أصناف": "item", "اصناف": "item", "item": "item",
      "كهرباء": "electricity", "الكهرباء": "electricity", "electricity": "electricity",
      "حكومي": "government", "حكومية": "government", "government": "government", "رسوم": "government",
      "مصاريف أخرى": "other_expenses", "أخرى": "other_expenses",
    };
    const categoryMap: Record<string, string> = {
      "مصاريف": "expenses", "expenses": "expenses",
      "مبيعات": "sales", "sales": "sales",
    };
    const typeMap: Record<string, string> = {
      "إيصال": "shop", "ايصال": "shop", "shop": "shop",
      "مفصلة": "itemized", "مفصّلة": "itemized", "itemized": "itemized",
    };

    const matchedSubcategory = Object.entries(subcategoryMap).find(([k]) => qLower.includes(k.toLowerCase()))?.[1];
    const matchedCategory = Object.entries(categoryMap).find(([k]) => qLower.includes(k.toLowerCase()))?.[1];
    const matchedType = Object.entries(typeMap).find(([k]) => qLower.includes(k.toLowerCase()))?.[1];

    const searchParts = [
      sql`${invoicesTable.supplier} ILIKE ${term}`,
      sql`${invoicesTable.internalNumber} ILIKE ${term}`,
      sql`${invoicesTable.invoiceNumber} ILIKE ${term}`,
      sql`${invoicesTable.trn} ILIKE ${term}`,
      sql`EXISTS (SELECT 1 FROM invoice_items WHERE invoice_items.invoice_id = ${invoicesTable.id} AND invoice_items.item_name ILIKE ${term})`,
    ];
    if (matchedSubcategory) searchParts.push(sql`${invoicesTable.subcategory} = ${matchedSubcategory}`);
    if (matchedCategory) searchParts.push(sql`${invoicesTable.category} = ${matchedCategory}`);
    if (matchedType) searchParts.push(sql`${invoicesTable.type}::text = ${matchedType}`);

    conditions.push(or(...searchParts)!);
  }

  const whereClause = conditions.length > 0 ? and(...conditions) : undefined;

  const offset = (page - 1) * limit;

  const [rows, totalResult] = await Promise.all([
    db
      .select()
      .from(invoicesTable)
      .where(whereClause)
      .orderBy(asc(sql`CAST(SUBSTRING(${invoicesTable.internalNumber} FROM '[0-9]+$') AS INTEGER)`))
      .limit(limit)
      .offset(offset),
    db.select({ cnt: count() }).from(invoicesTable).where(whereClause),
  ]);

  const total = Number(totalResult[0]?.cnt ?? 0);

  res.json({
    invoices: rows.map(formatInvoice),
    total,
    page,
    limit,
  });
});

router.post("/", async (req: Request, res: Response): Promise<void> => {
  const bodyResult = CreateInvoiceBody.safeParse(req.body);
  if (!bodyResult.success) {
    res.status(400).json({ error: "Invalid request body", details: bodyResult.error.message });
    return;
  }

  const { items, ...invoiceData } = bodyResult.data;
  const year      = invoiceData.year ?? new Date().getFullYear();
  const projectId = invoiceData.projectId ?? null;

  /* ── All three steps run inside a single atomic transaction:
       1. Reserve the next sequence number (atomic upsert)
       2. Insert the invoice row
       3. Insert invoice line-items (if any)
     If any step fails the whole transaction rolls back and the
     sequence number is NOT consumed — no gaps, no duplicates. ── */
  const inserted = await db.transaction(async (tx) => {
    const internalNumber = await generateInternalNumber(year, projectId, invoiceData.category, tx);
    const serialNumber   = await generateUnifiedSerial(year, projectId, tx);

    const [row] = await tx
      .insert(invoicesTable)
      .values({
        projectId,
        internalNumber,
        serialNumber,
        supplier:        invoiceData.supplier,
        trn:             invoiceData.trn ?? null,
        invoiceNumber:   invoiceData.invoiceNumber ?? null,
        date:            invoiceData.date ?? null,
        total:           String(invoiceData.total),
        vat:             String(invoiceData.vat),
        currency:        invoiceData.currency ?? "AED",
        type:            invoiceData.type as "shop" | "itemized",
        year,
        category:        invoiceData.category ?? null,
        subcategory:     invoiceData.subcategory ?? null,
        confidenceScore: invoiceData.confidenceScore != null ? String(invoiceData.confidenceScore) : null,
      })
      .returning();

    if (!row) throw new Error("Insert returned no row");

    if (items && items.length > 0) {
      await tx.insert(invoiceItemsTable).values(
        items.map((item) => ({
          invoiceId: row.id,
          itemName:  item.itemName,
          quantity:  String(item.quantity),
          price:     String(item.price),
          vat:       String(item.vat),
        }))
      );
    }

    return row;
  });

  res.status(201).json(formatInvoice(inserted));
});

/**
 * GET /zero-vat?projectId=X&year=Y&category=expenses|sales
 * Returns invoices where VAT = 0.
 * Must be registered BEFORE /:id to avoid route conflict.
 */
router.get("/zero-vat", async (req: Request, res: Response): Promise<void> => {
  const projectId = req.query.projectId ? Number(req.query.projectId) : null;
  const year = req.query.year ? Number(req.query.year) : null;
  const category = req.query.category as string | undefined;

  const conds: ReturnType<typeof eq>[] = [];
  if (projectId) conds.push(eq(invoicesTable.projectId, projectId));
  if (year) conds.push(eq(invoicesTable.year, year));
  if (category && (category === "expenses" || category === "sales")) {
    conds.push(eq(invoicesTable.category, category));
  }
  conds.push(sql`${invoicesTable.vat}::numeric = 0` as unknown as ReturnType<typeof eq>);

  const rows = await db
    .select()
    .from(invoicesTable)
    .where(and(...conds))
    .orderBy(
      asc(invoicesTable.category),
      asc(invoicesTable.internalNumber)
    );

  res.json({ invoices: rows.map(formatInvoice), total: rows.length });
});

/**
 * GET /duplicates?projectId=X&year=Y
 * Returns invoices that are duplicates (same supplier + invoiceNumber + date + vat),
 * keeping the first occurrence (lowest id) as the original.
 */
router.get("/duplicates", async (req: Request, res: Response): Promise<void> => {
  const projectId = req.query.projectId ? Number(req.query.projectId) : null;
  const year = req.query.year ? Number(req.query.year) : null;

  // Build conditions array for Drizzle ORM query
  const conds = [
    sql`${invoicesTable.invoiceNumber} IS NOT NULL`,
    sql`TRIM(${invoicesTable.invoiceNumber}) != ''`,
  ];
  if (projectId) conds.push(eq(invoicesTable.projectId, projectId));
  if (year) conds.push(eq(invoicesTable.year, year));

  // Use Drizzle's select with raw WHERE condition for the subquery.
  // Normalize whitespace in invoice_number comparison to catch OCR-induced spacing differences.
  const rows = await db
    .select()
    .from(invoicesTable)
    .where(
      and(
        ...conds,
        sql`${invoicesTable.id} != (
          SELECT MIN(o.id)
          FROM invoices o
          WHERE o.invoice_number IS NOT NULL
            AND TRIM(o.invoice_number) != ''
            AND o.project_id = ${invoicesTable.projectId}
            AND LOWER(TRIM(o.supplier)) = LOWER(TRIM(${invoicesTable.supplier}))
            AND LOWER(REGEXP_REPLACE(TRIM(o.invoice_number), '[[:space:]]+', '', 'g'))
              = LOWER(REGEXP_REPLACE(TRIM(${invoicesTable.invoiceNumber}), '[[:space:]]+', '', 'g'))
            AND COALESCE(o.date, '') = COALESCE(${invoicesTable.date}, '')
            AND o.vat::numeric = ${invoicesTable.vat}::numeric
        )`
      )
    )
    .orderBy(
      asc(invoicesTable.supplier),
      asc(invoicesTable.invoiceNumber),
      asc(invoicesTable.id)
    );

  res.json({ duplicates: rows.map(formatInvoice) });
});

router.get("/:id", async (req: Request, res: Response): Promise<void> => {
  const paramsResult = GetInvoiceParams.safeParse(req.params);
  if (!paramsResult.success) {
    res.status(400).json({ error: "Invalid invoice ID" });
    return;
  }

  const { id } = paramsResult.data;

  const [invoice] = await db.select().from(invoicesTable).where(eq(invoicesTable.id, id));

  if (!invoice) {
    res.status(404).json({ error: "Invoice not found" });
    return;
  }

  const items = await db
    .select()
    .from(invoiceItemsTable)
    .where(eq(invoiceItemsTable.invoiceId, id));

  res.json({
    ...formatInvoice(invoice),
    items: items.map(formatItem),
  });
});

router.put("/:id", async (req: Request, res: Response): Promise<void> => {
  const paramsResult = UpdateInvoiceParams.safeParse(req.params);
  if (!paramsResult.success) {
    res.status(400).json({ error: "Invalid invoice ID" });
    return;
  }

  const bodyResult = UpdateInvoiceBody.safeParse(req.body);
  if (!bodyResult.success) {
    res.status(400).json({ error: "Invalid request body", details: bodyResult.error.message });
    return;
  }

  const { id } = paramsResult.data;
  const { items, ...updateData } = bodyResult.data;

  const updateValues: Record<string, unknown> = {};
  if (updateData.supplier !== undefined) updateValues.supplier = updateData.supplier;
  if (updateData.trn !== undefined) updateValues.trn = updateData.trn;
  if (updateData.invoiceNumber !== undefined) updateValues.invoiceNumber = updateData.invoiceNumber;
  if (updateData.date !== undefined) updateValues.date = updateData.date;
  if (updateData.total !== undefined) updateValues.total = String(updateData.total);
  if (updateData.vat !== undefined) updateValues.vat = String(updateData.vat);
  if (updateData.currency !== undefined) updateValues.currency = updateData.currency;
  if (updateData.type !== undefined) updateValues.type = updateData.type;
  if (updateData.category !== undefined) updateValues.category = updateData.category;
  if (updateData.subcategory !== undefined) updateValues.subcategory = updateData.subcategory;

  const [updated] = await db
    .update(invoicesTable)
    .set(updateValues)
    .where(eq(invoicesTable.id, id))
    .returning();

  if (!updated) {
    res.status(404).json({ error: "Invoice not found" });
    return;
  }

  if (items !== undefined) {
    await db.delete(invoiceItemsTable).where(eq(invoiceItemsTable.invoiceId, id));
    if (items.length > 0) {
      await db.insert(invoiceItemsTable).values(
        items.map((item) => ({
          invoiceId: id,
          itemName: item.itemName,
          quantity: String(item.quantity),
          price: String(item.price),
          vat: String(item.vat),
        }))
      );
    }
  }

  res.json(formatInvoice(updated));
});

router.delete("/:id", async (req: Request, res: Response): Promise<void> => {
  const paramsResult = DeleteInvoiceParams.safeParse(req.params);
  if (!paramsResult.success) {
    res.status(400).json({ error: "Invalid invoice ID" });
    return;
  }

  const { id } = paramsResult.data;

  const [deleted] = await db
    .delete(invoicesTable)
    .where(eq(invoicesTable.id, id))
    .returning({ id: invoicesTable.id });

  if (!deleted) {
    res.status(404).json({ error: "Invoice not found" });
    return;
  }

  res.status(204).send();
});

function formatInvoice(invoice: typeof invoicesTable.$inferSelect) {
  return {
    id: invoice.id,
    projectId: invoice.projectId ?? null,
    internalNumber: invoice.internalNumber,
    serialNumber: invoice.serialNumber ?? null,
    supplier: invoice.supplier,
    trn: invoice.trn ?? null,
    invoiceNumber: invoice.invoiceNumber ?? null,
    date: invoice.date ?? null,
    total: Number(invoice.total),
    vat: Number(invoice.vat),
    currency: invoice.currency,
    type: invoice.type,
    year: invoice.year,
    category: invoice.category ?? null,
    subcategory: invoice.subcategory ?? null,
    confidenceScore: invoice.confidenceScore != null ? Number(invoice.confidenceScore) : null,
    createdAt: invoice.createdAt.toISOString(),
  };
}

function formatItem(item: typeof invoiceItemsTable.$inferSelect) {
  return {
    id: item.id,
    invoiceId: item.invoiceId,
    itemName: item.itemName,
    quantity: Number(item.quantity),
    price: Number(item.price),
    vat: Number(item.vat),
  };
}

export default router;
