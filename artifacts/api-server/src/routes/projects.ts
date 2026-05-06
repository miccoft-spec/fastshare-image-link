import { Router, Request, Response } from "express";
import { createHash } from "crypto";
import { db, projectsTable, invoicesTable } from "@workspace/db";
import { eq, desc, count, sum } from "drizzle-orm";

const router = Router();

function hashPassword(password: string): string {
  return createHash("sha256").update(password).digest("hex");
}

async function getProjectStats(projectId: number) {
  const [stats] = await db
    .select({
      invoiceCount: count(invoicesTable.id),
      totalAmount: sum(invoicesTable.total),
    })
    .from(invoicesTable)
    .where(eq(invoicesTable.projectId, projectId));

  return {
    invoiceCount: Number(stats?.invoiceCount ?? 0),
    totalAmount: Number(stats?.totalAmount ?? 0),
  };
}

function formatProject(project: typeof projectsTable.$inferSelect, stats: { invoiceCount: number; totalAmount: number }) {
  return {
    id: project.id,
    name: project.name,
    description: project.description ?? null,
    color: project.color,
    businessType: project.businessType ?? null,
    trn: project.trn ?? null,
    address: project.address ?? null,
    email: project.email ?? null,
    hasPassword: !!project.passwordHash,
    logoUrl: project.logoUrl ?? null,
    stampUrl: project.stampUrl ?? null,
    signatureUrl: project.signatureUrl ?? null,
    createdAt: project.createdAt.toISOString(),
    invoiceCount: stats.invoiceCount,
    totalAmount: stats.totalAmount,
  };
}

router.get("/", async (_req: Request, res: Response): Promise<void> => {
  const rows = await db.select().from(projectsTable).orderBy(desc(projectsTable.createdAt));
  const projects = await Promise.all(
    rows.map(async (p) => formatProject(p, await getProjectStats(p.id)))
  );
  res.json({ projects });
});

router.post("/", async (req: Request, res: Response): Promise<void> => {
  const { name, description, color, businessType, trn, address, email, password } = req.body ?? {};
  if (!name || typeof name !== "string" || !name.trim()) {
    res.status(400).json({ error: "Project name is required" });
    return;
  }

  const [inserted] = await db
    .insert(projectsTable)
    .values({
      name: name.trim(),
      description: description ? String(description).trim() : null,
      color: color ? String(color) : "#3b82f6",
      businessType: businessType ? String(businessType).trim() : null,
      trn: trn ? String(trn).trim() : null,
      address: address ? String(address).trim() : null,
      email: email ? String(email).trim() : null,
      passwordHash: password && String(password).trim() ? hashPassword(String(password).trim()) : null,
    })
    .returning();

  if (!inserted) {
    res.status(500).json({ error: "Failed to create project" });
    return;
  }

  const stats = await getProjectStats(inserted.id);
  res.status(201).json(formatProject(inserted, stats));
});

router.get("/:id", async (req: Request, res: Response): Promise<void> => {
  const id = Number(req.params.id);
  if (!id || isNaN(id)) { res.status(400).json({ error: "Invalid project ID" }); return; }

  const [project] = await db.select().from(projectsTable).where(eq(projectsTable.id, id));
  if (!project) { res.status(404).json({ error: "Project not found" }); return; }

  const stats = await getProjectStats(id);
  res.json(formatProject(project, stats));
});

router.post("/:id/verify-password", async (req: Request, res: Response): Promise<void> => {
  const id = Number(req.params.id);
  if (!id || isNaN(id)) { res.status(400).json({ error: "Invalid project ID" }); return; }

  const [project] = await db.select().from(projectsTable).where(eq(projectsTable.id, id));
  if (!project) { res.status(404).json({ error: "Project not found" }); return; }

  if (!project.passwordHash) {
    res.json({ success: true });
    return;
  }

  const { password } = req.body ?? {};
  if (!password) {
    res.status(401).json({ success: false, error: "Password required" });
    return;
  }

  const match = hashPassword(String(password)) === project.passwordHash;
  if (match) {
    res.json({ success: true });
  } else {
    res.status(401).json({ success: false, error: "Incorrect password" });
  }
});

router.put("/:id", async (req: Request, res: Response): Promise<void> => {
  const id = Number(req.params.id);
  if (!id || isNaN(id)) { res.status(400).json({ error: "Invalid project ID" }); return; }

  const { name, description, color, businessType, trn, address, email, password, logoUrl, stampUrl, signatureUrl } = req.body ?? {};
  const updateValues: Record<string, unknown> = {};
  if (name !== undefined) updateValues.name = String(name).trim();
  if (description !== undefined) updateValues.description = description ? String(description).trim() : null;
  if (color !== undefined) updateValues.color = String(color);
  if (businessType !== undefined) updateValues.businessType = businessType ? String(businessType).trim() : null;
  if (trn !== undefined) updateValues.trn = trn ? String(trn).trim() : null;
  if (address !== undefined) updateValues.address = address ? String(address).trim() : null;
  if (email !== undefined) updateValues.email = email ? String(email).trim() : null;
  if (logoUrl !== undefined) updateValues.logoUrl = logoUrl || null;
  if (stampUrl !== undefined) updateValues.stampUrl = stampUrl || null;
  if (signatureUrl !== undefined) updateValues.signatureUrl = signatureUrl || null;
  if (password !== undefined) {
    updateValues.passwordHash = password && String(password).trim() ? hashPassword(String(password).trim()) : null;
  }

  const [updated] = await db
    .update(projectsTable)
    .set(updateValues)
    .where(eq(projectsTable.id, id))
    .returning();

  if (!updated) { res.status(404).json({ error: "Project not found" }); return; }

  const stats = await getProjectStats(id);
  res.json(formatProject(updated, stats));
});

router.delete("/:id", async (req: Request, res: Response): Promise<void> => {
  const id = Number(req.params.id);
  if (!id || isNaN(id)) { res.status(400).json({ error: "Invalid project ID" }); return; }

  const [deleted] = await db
    .delete(projectsTable)
    .where(eq(projectsTable.id, id))
    .returning({ id: projectsTable.id });

  if (!deleted) { res.status(404).json({ error: "Project not found" }); return; }
  res.status(204).send();
});

router.get("/:id/stats", async (req: Request, res: Response): Promise<void> => {
  const id = Number(req.params.id);
  if (!id || isNaN(id)) { res.status(400).json({ error: "Invalid project ID" }); return; }

  const [project] = await db.select().from(projectsTable).where(eq(projectsTable.id, id));
  if (!project) { res.status(404).json({ error: "Project not found" }); return; }

  const [totals] = await db
    .select({
      totalInvoices: count(),
      totalAmount: sum(invoicesTable.total),
      totalVat: sum(invoicesTable.vat),
    })
    .from(invoicesTable)
    .where(eq(invoicesTable.projectId, id));

  res.json({
    totalInvoices: Number(totals?.totalInvoices ?? 0),
    totalAmount: Number(totals?.totalAmount ?? 0),
    totalVat: Number(totals?.totalVat ?? 0),
    byYear: [],
  });
});

export default router;
