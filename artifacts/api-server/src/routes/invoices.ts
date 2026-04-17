import { Router, Request, Response } from "express";
import multer from "multer";
import OpenAI from "openai";
import fs from "fs";
import { db, invoicesTable, invoiceItemsTable } from "@workspace/db";
import { eq, desc, sql, count, sum, and, inArray } from "drizzle-orm";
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

async function generateInternalNumber(year: number): Promise<string> {
  const result = await db
    .select({ cnt: count() })
    .from(invoicesTable)
    .where(eq(invoicesTable.year, year));
  const nextNum = (result[0]?.cnt ?? 0) + 1;
  return `INV-${year}-${String(nextNum).padStart(4, "0")}`;
}

router.post("/analyze", upload.single("file"), async (req: Request, res: Response): Promise<void> => {
  if (!req.file) {
    res.status(400).json({ error: "No file uploaded" });
    return;
  }

  const filePath = req.file.path;
  const mimeType = req.file.mimetype;

  try {
    let imageBase64: string | null = null;
    let isPdf = mimeType === "application/pdf";

    if (!isPdf) {
      const fileBuffer = fs.readFileSync(filePath);
      imageBase64 = fileBuffer.toString("base64");
    }

    let messages: OpenAI.ChatCompletionMessageParam[];

    if (imageBase64) {
      messages = [
        {
          role: "user",
          content: [
            {
              type: "text",
              text: `You are an expert invoice OCR and data extraction system. Analyze this invoice image and extract all information.
              
Extract the following fields:
- supplier: The vendor/supplier name
- trn: Tax Registration Number (if present, often labeled TRN, VAT No, Tax No)
- invoiceNumber: The invoice number from the document
- date: Invoice date (format as YYYY-MM-DD if possible, or as shown)
- total: Total amount (number only, no currency symbol)
- vat: VAT/Tax amount (number only, no currency symbol)  
- currency: Currency code (AED, USD, SAR, EUR, etc. - default AED if unclear)
- type: "shop" if this is a simple receipt/shop expense without detailed line items, "itemized" if it has a clear table of items
- items: Array of line items if type is "itemized" (each with itemName, quantity, price, vat)
- confidenceScore: Your confidence in the extraction (0-100)
- rawText: All text you can read from the invoice

Return ONLY valid JSON matching this exact structure:
{
  "supplier": "string",
  "trn": "string or null",
  "invoiceNumber": "string or null",
  "date": "string or null",
  "total": number,
  "vat": number,
  "currency": "string",
  "type": "shop" or "itemized",
  "items": [{"itemName": "string", "quantity": number, "price": number, "vat": number}],
  "confidenceScore": number,
  "rawText": "string"
}`,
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
      messages = [
        {
          role: "user",
          content: `You are an expert invoice OCR and data extraction system. The user uploaded a PDF invoice but image analysis is not available for PDFs. Please provide a response indicating this is a PDF and extract what you can from the filename.

Return ONLY valid JSON:
{
  "supplier": "Unknown (PDF)",
  "trn": null,
  "invoiceNumber": null,
  "date": null,
  "total": 0,
  "vat": 0,
  "currency": "AED",
  "type": "shop",
  "items": [],
  "confidenceScore": 10,
  "rawText": "PDF file uploaded - manual extraction required for PDF files. Please convert to image for better results."
}`,
        },
      ];
    }

    const response = await openai.chat.completions.create({
      model: "gpt-5.2",
      messages,
      max_tokens: 4000,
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

    const result = {
      supplier: String(parsed.supplier ?? "Unknown"),
      trn: parsed.trn ? String(parsed.trn) : null,
      invoiceNumber: parsed.invoiceNumber ? String(parsed.invoiceNumber) : null,
      date: parsed.date ? String(parsed.date) : null,
      total: Number(parsed.total ?? 0),
      vat: Number(parsed.vat ?? 0),
      currency: String(parsed.currency ?? "AED"),
      type: (parsed.type === "itemized" ? "itemized" : "shop") as "shop" | "itemized",
      items: Array.isArray(parsed.items)
        ? parsed.items.map((item: Record<string, unknown>) => ({
            itemName: String(item.itemName ?? "Item"),
            quantity: Number(item.quantity ?? 1),
            price: Number(item.price ?? 0),
            vat: Number(item.vat ?? 0),
          }))
        : [],
      confidenceScore: Number(parsed.confidenceScore ?? 50),
      rawText: String(parsed.rawText ?? ""),
    };

    res.json(result);
  } finally {
    try {
      fs.unlinkSync(filePath);
    } catch {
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

  const { year } = queryResult.data;

  const whereClause = year ? eq(invoicesTable.year, year) : undefined;

  const [totals] = await db
    .select({
      totalInvoices: count(),
      shopInvoices: sql<number>`count(*) filter (where ${invoicesTable.type} = 'shop')`,
      itemizedInvoices: sql<number>`count(*) filter (where ${invoicesTable.type} = 'itemized')`,
      totalAmount: sum(invoicesTable.total),
      totalVat: sum(invoicesTable.vat),
    })
    .from(invoicesTable)
    .where(whereClause);

  const byYearRows = await db
    .select({
      year: invoicesTable.year,
      cnt: count(),
      totalAmount: sum(invoicesTable.total),
    })
    .from(invoicesTable)
    .groupBy(invoicesTable.year)
    .orderBy(desc(invoicesTable.year));

  res.json({
    totalInvoices: Number(totals?.totalInvoices ?? 0),
    shopInvoices: Number(totals?.shopInvoices ?? 0),
    itemizedInvoices: Number(totals?.itemizedInvoices ?? 0),
    totalAmount: Number(totals?.totalAmount ?? 0),
    totalVat: Number(totals?.totalVat ?? 0),
    byYear: byYearRows.map((r) => ({
      year: r.year,
      count: Number(r.cnt),
      totalAmount: Number(r.totalAmount ?? 0),
    })),
  });
});

router.get("/", async (req: Request, res: Response): Promise<void> => {
  const queryResult = ListInvoicesQueryParams.safeParse(req.query);
  if (!queryResult.success) {
    res.status(400).json({ error: "Invalid query parameters" });
    return;
  }

  const { year, type, page = 1, limit = 20 } = queryResult.data;

  const conditions = [];
  if (year) conditions.push(eq(invoicesTable.year, year));
  if (type) conditions.push(eq(invoicesTable.type, type as "shop" | "itemized"));

  const whereClause = conditions.length > 0 ? and(...conditions) : undefined;

  const offset = (page - 1) * limit;

  const [rows, totalResult] = await Promise.all([
    db
      .select()
      .from(invoicesTable)
      .where(whereClause)
      .orderBy(desc(invoicesTable.createdAt))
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
  const year = invoiceData.year ?? new Date().getFullYear();
  const internalNumber = await generateInternalNumber(year);

  const [inserted] = await db
    .insert(invoicesTable)
    .values({
      internalNumber,
      supplier: invoiceData.supplier,
      trn: invoiceData.trn ?? null,
      invoiceNumber: invoiceData.invoiceNumber ?? null,
      date: invoiceData.date ?? null,
      total: String(invoiceData.total),
      vat: String(invoiceData.vat),
      currency: invoiceData.currency ?? "AED",
      type: invoiceData.type as "shop" | "itemized",
      year,
      confidenceScore: invoiceData.confidenceScore != null ? String(invoiceData.confidenceScore) : null,
    })
    .returning();

  if (!inserted) {
    res.status(500).json({ error: "Failed to create invoice" });
    return;
  }

  if (items && items.length > 0) {
    await db.insert(invoiceItemsTable).values(
      items.map((item) => ({
        invoiceId: inserted.id,
        itemName: item.itemName,
        quantity: String(item.quantity),
        price: String(item.price),
        vat: String(item.vat),
      }))
    );
  }

  res.status(201).json(formatInvoice(inserted));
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
    internalNumber: invoice.internalNumber,
    supplier: invoice.supplier,
    trn: invoice.trn ?? null,
    invoiceNumber: invoice.invoiceNumber ?? null,
    date: invoice.date ?? null,
    total: Number(invoice.total),
    vat: Number(invoice.vat),
    currency: invoice.currency,
    type: invoice.type,
    year: invoice.year,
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
