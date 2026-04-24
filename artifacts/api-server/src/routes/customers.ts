import { Router, Request, Response } from "express";
import { db, customersTable } from "@workspace/db";
import { eq, asc } from "drizzle-orm";

const router = Router();

// GET /api/customers?projectId=X
router.get("/", async (req: Request, res: Response) => {
  const projectId = req.query.projectId ? Number(req.query.projectId) : null;
  if (!projectId) return res.status(400).json({ error: "projectId required" });

  const rows = await db
    .select()
    .from(customersTable)
    .where(eq(customersTable.projectId, projectId))
    .orderBy(asc(customersTable.nameAr));

  res.json({ customers: rows });
});

// POST /api/customers
router.post("/", async (req: Request, res: Response) => {
  const { projectId, nameAr, nameEn, trn, address, addressEn, phone, email, notes } = req.body;
  if (!projectId || !nameAr) return res.status(400).json({ error: "projectId and nameAr are required" });

  const [customer] = await db.insert(customersTable).values({
    projectId: Number(projectId),
    nameAr: String(nameAr),
    nameEn: nameEn ?? null,
    trn: trn ?? null,
    address: address ?? null,
    addressEn: addressEn ?? null,
    phone: phone ?? null,
    email: email ?? null,
    notes: notes ?? null,
  }).returning();

  res.status(201).json(customer);
});

// PUT /api/customers/:id
router.put("/:id", async (req: Request, res: Response) => {
  const id = Number(req.params.id);
  if (!id) return res.status(400).json({ error: "Invalid id" });

  const { nameAr, nameEn, trn, address, addressEn, phone, email, notes } = req.body;

  const [updated] = await db
    .update(customersTable)
    .set({
      ...(nameAr !== undefined && { nameAr: String(nameAr) }),
      ...(nameEn !== undefined && { nameEn: nameEn || null }),
      ...(trn !== undefined && { trn: trn || null }),
      ...(address !== undefined && { address: address || null }),
      ...(addressEn !== undefined && { addressEn: addressEn || null }),
      ...(phone !== undefined && { phone: phone || null }),
      ...(email !== undefined && { email: email || null }),
      ...(notes !== undefined && { notes: notes || null }),
    })
    .where(eq(customersTable.id, id))
    .returning();

  if (!updated) return res.status(404).json({ error: "Customer not found" });
  res.json(updated);
});

// DELETE /api/customers/:id
router.delete("/:id", async (req: Request, res: Response) => {
  const id = Number(req.params.id);
  if (!id) return res.status(400).json({ error: "Invalid id" });

  await db.delete(customersTable).where(eq(customersTable.id, id));
  res.json({ success: true });
});

export default router;
