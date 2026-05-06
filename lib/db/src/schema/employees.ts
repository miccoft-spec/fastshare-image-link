import { pgTable, text, serial, integer, numeric, timestamp } from "drizzle-orm/pg-core";
import { projectsTable } from "./projects";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";

export const employeesTable = pgTable("employees", {
  id: serial("id").primaryKey(),
  projectId: integer("project_id").references(() => projectsTable.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  position: text("position"),
  baseSalary: numeric("base_salary", { precision: 15, scale: 2 }).notNull().default("0"),
  currency: text("currency").notNull().default("AED"),
  joinDate: text("join_date"),
  status: text("status").notNull().default("active"),
  notes: text("notes"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export const payrollTransactionsTable = pgTable("payroll_transactions", {
  id: serial("id").primaryKey(),
  employeeId: integer("employee_id").notNull().references(() => employeesTable.id, { onDelete: "cascade" }),
  projectId: integer("project_id").references(() => projectsTable.id, { onDelete: "cascade" }),
  type: text("type").notNull(), // salary | advance | deduction | payment
  amount: numeric("amount", { precision: 15, scale: 2 }).notNull().default("0"),
  description: text("description"),
  date: text("date"),
  month: integer("month"),
  year: integer("year"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export const insertEmployeeSchema = createInsertSchema(employeesTable).omit({ id: true, createdAt: true });
export const insertPayrollTransactionSchema = createInsertSchema(payrollTransactionsTable).omit({ id: true, createdAt: true });

export type InsertEmployee = z.infer<typeof insertEmployeeSchema>;
export type Employee = typeof employeesTable.$inferSelect;
export type InsertPayrollTransaction = z.infer<typeof insertPayrollTransactionSchema>;
export type PayrollTransaction = typeof payrollTransactionsTable.$inferSelect;
