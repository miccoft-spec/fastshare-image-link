import { Router, Request, Response } from "express";
import { db, employeesTable, payrollTransactionsTable } from "@workspace/db";
import { eq, and, desc } from "drizzle-orm";

const router = Router();

// ── Employees CRUD ─────────────────────────────────────────────────────────

// GET /api/employees?projectId=X
router.get("/", async (req: Request, res: Response) => {
  const projectId = req.query.projectId ? Number(req.query.projectId) : null;
  if (!projectId) return res.status(400).json({ error: "projectId required" });

  const rows = await db
    .select()
    .from(employeesTable)
    .where(eq(employeesTable.projectId, projectId))
    .orderBy(employeesTable.name);

  const withBalance = await Promise.all(
    rows.map(async (emp) => {
      const txs = await db
        .select()
        .from(payrollTransactionsTable)
        .where(eq(payrollTransactionsTable.employeeId, emp.id));

      const totalSalary  = txs.filter((t) => t.type === "salary").reduce((s, t) => s + Number(t.amount), 0);
      const totalAdvance = txs.filter((t) => t.type === "advance").reduce((s, t) => s + Number(t.amount), 0);
      const totalDeduct  = txs.filter((t) => t.type === "deduction").reduce((s, t) => s + Number(t.amount), 0);
      const totalPaid    = txs.filter((t) => t.type === "payment").reduce((s, t) => s + Number(t.amount), 0);
      const balance      = totalSalary - totalDeduct - totalPaid;

      return { ...emp, totalSalary, totalAdvance, totalDeduct, totalPaid, balance };
    })
  );

  res.json({ employees: withBalance });
});

// POST /api/employees
router.post("/", async (req: Request, res: Response) => {
  const { projectId, name, position, baseSalary, currency, joinDate, status, notes } = req.body;
  if (!projectId || !name) return res.status(400).json({ error: "projectId and name are required" });

  const [emp] = await db.insert(employeesTable).values({
    projectId: Number(projectId),
    name: String(name),
    position: position ?? null,
    baseSalary: String(Number(baseSalary) || 0),
    currency: currency ?? "AED",
    joinDate: joinDate ?? null,
    status: status ?? "active",
    notes: notes ?? null,
  }).returning();
  res.status(201).json(emp);
});

// PUT /api/employees/:id
router.put("/:id", async (req: Request, res: Response) => {
  const id = Number(req.params.id);
  const { name, position, baseSalary, currency, joinDate, status, notes } = req.body;
  const update: Record<string, unknown> = {};
  if (name       !== undefined) update.name       = name;
  if (position   !== undefined) update.position   = position;
  if (baseSalary !== undefined) update.baseSalary = String(Number(baseSalary) || 0);
  if (currency   !== undefined) update.currency   = currency;
  if (joinDate   !== undefined) update.joinDate   = joinDate;
  if (status     !== undefined) update.status     = status;
  if (notes      !== undefined) update.notes      = notes;

  const [emp] = await db.update(employeesTable).set(update).where(eq(employeesTable.id, id)).returning();
  if (!emp) return res.status(404).json({ error: "Not found" });
  res.json(emp);
});

// DELETE /api/employees/:id
// NOTE: must be before /:id/payroll and /payroll/:txId routes
router.delete("/payroll/:txId", async (req: Request, res: Response) => {
  const txId = Number(req.params.txId);
  await db.delete(payrollTransactionsTable).where(eq(payrollTransactionsTable.id, txId));
  res.json({ success: true });
});

// PUT /api/employees/payroll/:txId
router.put("/payroll/:txId", async (req: Request, res: Response) => {
  const txId = Number(req.params.txId);
  const { type, amount, description, date, month, year } = req.body;
  const update: Record<string, unknown> = {};
  if (type        !== undefined) update.type        = String(type);
  if (amount      !== undefined) update.amount      = String(Number(amount));
  if (description !== undefined) update.description = description ?? null;
  if (date        !== undefined) update.date        = date ?? null;
  if (month       !== undefined) update.month       = month ? Number(month) : null;
  if (year        !== undefined) update.year        = year  ? Number(year)  : null;

  const [tx] = await db.update(payrollTransactionsTable).set(update).where(eq(payrollTransactionsTable.id, txId)).returning();
  if (!tx) return res.status(404).json({ error: "Not found" });
  res.json(tx);
});

router.delete("/:id", async (req: Request, res: Response) => {
  const id = Number(req.params.id);
  await db.delete(employeesTable).where(eq(employeesTable.id, id));
  res.json({ success: true });
});

// ── Payroll transactions ────────────────────────────────────────────────────

// GET /api/employees/:id/payroll
router.get("/:id/payroll", async (req: Request, res: Response) => {
  const employeeId = Number(req.params.id);
  const year  = req.query.year  ? Number(req.query.year)  : null;
  const month = req.query.month ? Number(req.query.month) : null;

  const conditions: ReturnType<typeof eq>[] = [eq(payrollTransactionsTable.employeeId, employeeId)];
  if (year)  conditions.push(eq(payrollTransactionsTable.year, year));
  if (month) conditions.push(eq(payrollTransactionsTable.month, month));

  const txs = await db
    .select()
    .from(payrollTransactionsTable)
    .where(and(...conditions))
    .orderBy(desc(payrollTransactionsTable.createdAt));

  const totalSalary  = txs.filter((t) => t.type === "salary").reduce((s, t) => s + Number(t.amount), 0);
  const totalAdvance = txs.filter((t) => t.type === "advance").reduce((s, t) => s + Number(t.amount), 0);
  const totalDeduct  = txs.filter((t) => t.type === "deduction").reduce((s, t) => s + Number(t.amount), 0);
  const totalPaid    = txs.filter((t) => t.type === "payment").reduce((s, t) => s + Number(t.amount), 0);
  const balance      = totalSalary - totalDeduct - totalPaid;

  res.json({ transactions: txs, summary: { totalSalary, totalAdvance, totalDeduct, totalPaid, balance } });
});

// POST /api/employees/:id/payroll
router.post("/:id/payroll", async (req: Request, res: Response) => {
  const employeeId = Number(req.params.id);
  const { projectId, type, amount, description, date, month, year } = req.body;

  if (!type || !["salary", "advance", "deduction", "payment"].includes(type)) {
    return res.status(400).json({ error: "Invalid type" });
  }
  if (!amount || Number(amount) <= 0) {
    return res.status(400).json({ error: "Amount must be positive" });
  }

  const [tx] = await db.insert(payrollTransactionsTable).values({
    employeeId,
    projectId: projectId ? Number(projectId) : null,
    type: String(type),
    amount: String(Number(amount)),
    description: description ?? null,
    date: date ?? null,
    month: month ? Number(month) : null,
    year: year ? Number(year) : null,
  }).returning();
  res.status(201).json(tx);
});

export default router;
