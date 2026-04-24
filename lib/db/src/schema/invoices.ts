import { pgTable, text, serial, integer, numeric, timestamp, pgEnum, uniqueIndex } from "drizzle-orm/pg-core";
import { projectsTable } from "./projects";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";

/**
 * Atomic per-project invoice sequence counter.
 * One row per (project_id, year, category).
 * Use INSERT ... ON CONFLICT DO UPDATE RETURNING to get the next number
 * without any race condition — even with concurrent requests.
 */
export const invoiceSequencesTable = pgTable("invoice_sequences", {
  id:        serial("id").primaryKey(),
  projectId: integer("project_id").notNull().default(0),
  year:      integer("year").notNull(),
  category:  text("category").notNull(),
  lastNum:   integer("last_num").notNull().default(0),
}, (table) => [
  uniqueIndex("invoice_sequences_project_year_category_idx")
    .on(table.projectId, table.year, table.category),
]);

export const invoiceTypeEnum = pgEnum("invoice_type", ["shop", "itemized"]);

export const invoicesTable = pgTable("invoices", {
  id: serial("id").primaryKey(),
  projectId: integer("project_id").references(() => projectsTable.id, { onDelete: "set null" }),
  internalNumber: text("internal_number").notNull(),
  serialNumber: integer("serial_number"),
  supplier: text("supplier").notNull(),
  trn: text("trn"),
  invoiceNumber: text("invoice_number"),
  date: text("date"),
  total: numeric("total", { precision: 15, scale: 2 }).notNull().default("0"),
  vat: numeric("vat", { precision: 15, scale: 2 }).notNull().default("0"),
  currency: text("currency").notNull().default("AED"),
  type: invoiceTypeEnum("type").notNull().default("shop"),
  year: integer("year").notNull(),
  category: text("category"),
  subcategory: text("subcategory"),
  confidenceScore: numeric("confidence_score", { precision: 5, scale: 2 }),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => [
  uniqueIndex("invoices_project_internal_number_unique").on(table.projectId, table.internalNumber),
]);

export const invoiceItemsTable = pgTable("invoice_items", {
  id: serial("id").primaryKey(),
  invoiceId: integer("invoice_id").notNull().references(() => invoicesTable.id, { onDelete: "cascade" }),
  itemName: text("item_name").notNull(),
  quantity: numeric("quantity", { precision: 15, scale: 3 }).notNull().default("1"),
  price: numeric("price", { precision: 15, scale: 2 }).notNull().default("0"),
  vat: numeric("vat", { precision: 15, scale: 2 }).notNull().default("0"),
});

export const insertInvoiceSchema = createInsertSchema(invoicesTable).omit({ id: true, createdAt: true, internalNumber: true });
export const insertInvoiceItemSchema = createInsertSchema(invoiceItemsTable).omit({ id: true });

export type InsertInvoice = z.infer<typeof insertInvoiceSchema>;
export type Invoice = typeof invoicesTable.$inferSelect;
export type InsertInvoiceItem = z.infer<typeof insertInvoiceItemSchema>;
export type InvoiceItem = typeof invoiceItemsTable.$inferSelect;
