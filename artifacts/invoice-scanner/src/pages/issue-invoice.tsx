import { useState, useRef, useCallback, useEffect } from "react";
import { useForm, useFieldArray } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import * as z from "zod";
import { createRoot } from "react-dom/client";
import { useLocation, useSearch } from "wouter";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Separator } from "@/components/ui/separator";
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from "@/components/ui/form";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Badge } from "@/components/ui/badge";
import { useToast } from "@/hooks/use-toast";
import { Plus, Trash2, Upload, X, FileText, FileDown, ImageIcon, FileType2, Loader2, Languages, Save, ArrowLeft, Building2 } from "lucide-react";
import html2canvas from "html2canvas";
import jsPDF from "jspdf";
import {
  Document, Packer, Paragraph, Table, TableRow, TableCell,
  TextRun, HeadingLevel, AlignmentType, WidthType, BorderStyle, ShadingType,
} from "docx";
import { useGetProject, useCreateInvoice, useListProjects, getListProjectsQueryKey, getListInvoicesQueryKey } from "@workspace/api-client-react";
import { useQueryClient, useQuery } from "@tanstack/react-query";

/* ─── Types ─── */
type Lang = "ar" | "en" | "both";

const LABELS: Record<string, Record<Lang, string>> = {
  invoice:    { ar: "فاتورة",         en: "INVOICE",          both: "فاتورة / INVOICE" },
  billTo:     { ar: "فاتورة إلى",     en: "Bill To",          both: "فاتورة إلى / Bill To" },
  date:       { ar: "التاريخ",         en: "Date",             both: "التاريخ / Date" },
  due:        { ar: "تاريخ الاستحقاق", en: "Due Date",         both: "الاستحقاق / Due Date" },
  totalDue:   { ar: "الإجمالي المستحق", en: "Total Due",       both: "الإجمالي / Total Due" },
  desc:       { ar: "الوصف",           en: "Description",      both: "الوصف / Description" },
  qty:        { ar: "الكمية",          en: "Qty",              both: "الكمية / Qty" },
  price:      { ar: "السعر",           en: "Unit Price",       both: "السعر / Price" },
  vat:        { ar: "الضريبة",         en: "VAT %",            both: "الضريبة / VAT" },
  total:      { ar: "الإجمالي",        en: "Total",            both: "الإجمالي / Total" },
  subtotal:   { ar: "قبل الضريبة",     en: "Subtotal",         both: "قبل الضريبة / Subtotal" },
  vatAmt:     { ar: "ضريبة القيمة المضافة", en: "VAT Amount",  both: "الضريبة / VAT" },
  grandTotal: { ar: "الإجمالي الكامل", en: "Grand Total",      both: "الإجمالي / Grand Total" },
  notes:      { ar: "ملاحظات",         en: "Notes",            both: "ملاحظات / Notes" },
  thanks:     { ar: "شكراً لتعاملكم معنا", en: "Thank you for your business", both: "شكراً لتعاملكم معنا  |  Thank you for your business" },
  trn:        { ar: "الرقم الضريبي",   en: "TRN",              both: "TRN / الرقم الضريبي" },
  phone:      { ar: "هاتف",            en: "Tel",              both: "Tel / هاتف" },
};

const lbl = (key: string, lang: Lang) => LABELS[key]?.[lang] ?? key;

/* ─── Schema ─── */
const itemSchema = z.object({
  description: z.string().optional().default(""),
  descriptionEn: z.string().optional(),
  quantity: z.coerce.number().min(0).default(0),
  unitPrice: z.coerce.number().min(0).default(0),
  vatRate: z.coerce.number().min(0).max(100).default(5),
});

const DOC_TYPES = [
  { value: "tax_invoice", label: "Tax Invoice", labelAr: "فاتورة ضريبية" },
  { value: "invoice",     label: "Invoice",     labelAr: "فاتورة" },
  { value: "quotation",   label: "Quotation",   labelAr: "عرض سعر" },
] as const;
type DocType = typeof DOC_TYPES[number]["value"];

const formSchema = z.object({
  docType: z.enum(["tax_invoice", "invoice", "quotation"]).default("tax_invoice"),
  lang: z.enum(["ar", "en", "both"]).default("both"),
  companyName: z.string().optional().default(""),
  companyNameEn: z.string().optional(),
  companyTrn: z.string().optional(),
  companyAddress: z.string().optional(),
  companyAddressEn: z.string().optional(),
  companyPhone: z.string().optional(),
  companyEmail: z.string().optional(),
  invoiceNumber: z.string().optional().default(""),
  invoiceDate: z.string().optional().default(""),
  dueDate: z.string().optional(),
  currency: z.string().default("AED"),
  notes: z.string().optional(),
  notesEn: z.string().optional(),
  clientName: z.string().optional().default(""),
  clientNameEn: z.string().optional(),
  clientTrn: z.string().optional(),
  clientAddress: z.string().optional(),
  clientAddressEn: z.string().optional(),
  clientPhone: z.string().optional(),
  items: z.array(itemSchema).default([]),
});
type FormValues = z.infer<typeof formSchema>;

const CURRENCIES = ["AED", "USD", "EUR", "SAR", "KWD", "BHD", "OMR", "QAR"];

function calcItem(item: { quantity: number; unitPrice: number; vatRate: number }) {
  const subtotal = (item.quantity || 0) * (item.unitPrice || 0);
  const vat = subtotal * ((item.vatRate || 0) / 100);
  return { subtotal, vat, total: subtotal + vat };
}

function fmt(n: number) {
  return n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function getDocTitle(docType: DocType, lang: Lang): { ar: string; en: string } {
  const dt = DOC_TYPES.find((d) => d.value === docType) ?? DOC_TYPES[0];
  return { ar: dt.labelAr, en: dt.label };
}

/* ─── Standalone Invoice HTML for export ─── */
function InvoiceDocument({ v, logo, stamp, signature, totals, lang, docType, headerColor }: {
  v: Partial<FormValues>; logo: string | null; stamp: string | null; signature: string | null;
  totals: { subtotal: number; vat: number; total: number }; lang: Lang; docType: DocType;
  headerColor?: string;
}) {
  const hColor = headerColor || "#1e293b";
  const currency = v.currency || "AED";
  const dir = lang === "en" ? "ltr" : "rtl";
  const fontDir = lang === "en" ? "left" : "right";

  const items = (v.items || []) as Array<{ description: string; descriptionEn?: string; quantity: number; unitPrice: number; vatRate: number }>;

  const companyDisplay = lang === "en"
    ? (v.companyNameEn || v.companyName || "Company")
    : lang === "ar"
    ? (v.companyName || "الشركة")
    : [v.companyName, v.companyNameEn].filter(Boolean).join(" / ") || "الشركة";

  const clientDisplay = lang === "en"
    ? (v.clientNameEn || v.clientName || "Client")
    : lang === "ar"
    ? (v.clientName || "العميل")
    : [v.clientName, v.clientNameEn].filter(Boolean).join(" / ") || "العميل";

  const companyAddr = lang === "en"
    ? (v.companyAddressEn || v.companyAddress || "")
    : lang === "ar"
    ? (v.companyAddress || "")
    : [v.companyAddress, v.companyAddressEn].filter(Boolean).join(" | ") || "";

  const clientAddr = lang === "en"
    ? (v.clientAddressEn || v.clientAddress || "")
    : lang === "ar"
    ? (v.clientAddress || "")
    : [v.clientAddress, v.clientAddressEn].filter(Boolean).join(" | ") || "";

  const notesDisplay = lang === "en"
    ? (v.notesEn || v.notes || "")
    : lang === "ar"
    ? (v.notes || "")
    : [v.notes, v.notesEn].filter(Boolean).join("\n") || "";

  return (
    <div dir={dir} style={{ fontFamily: "Arial, 'Segoe UI', sans-serif", color: "#1a1a1a", background: "#fff", width: "794px", minHeight: "1000px", padding: "40px", boxSizing: "border-box", fontSize: "13px" }}>
      {/* Header band */}
      {(() => {
        const title = getDocTitle(docType, lang);
        /* Title side max width to prevent overflow */
        const titleMaxW = lang === "both" ? "200px" : "180px";
        return (
          <div style={{ background: hColor, color: "#fff", padding: "20px 24px", borderRadius: "10px", display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: "20px", marginBottom: "24px" }}>
            {/* Company info — inherits RTL/LTR from outer dir */}
            <div style={{ flex: "1 1 auto", minWidth: "0", overflow: "hidden" }}>
              {logo && <img src={logo} alt="logo" style={{ height: "90px", maxWidth: "120px", objectFit: "contain", marginBottom: "8px", display: "block" }} crossOrigin="anonymous" />}
              <div style={{ fontWeight: "700", fontSize: "15px" }}>{companyDisplay}</div>
              {v.companyTrn && <div style={{ fontSize: "11px", opacity: 0.7, marginTop: "2px" }}>{lbl("trn", lang)}: {v.companyTrn}</div>}
              {companyAddr && <div style={{ fontSize: "11px", opacity: 0.7, marginTop: "2px" }}>{companyAddr}</div>}
              {v.companyPhone && <div style={{ fontSize: "11px", opacity: 0.7, marginTop: "2px" }}>{lbl("phone", lang)}: {v.companyPhone}</div>}
              {v.companyEmail && <div style={{ fontSize: "11px", opacity: 0.7, marginTop: "2px" }}>{v.companyEmail}</div>}
            </div>
            {/* Document title + meta — fixed max width, right aligned */}
            <div style={{ flex: `0 0 ${titleMaxW}`, maxWidth: titleMaxW, textAlign: lang === "en" ? "left" : "right" }}>
              {(lang === "ar" || lang === "both") && (
                <div style={{ fontSize: "24px", fontWeight: "900", direction: "rtl", lineHeight: "1.2", whiteSpace: "nowrap" }}>{title.ar}</div>
              )}
              {(lang === "en" || lang === "both") && (
                <div style={{ fontSize: lang === "both" ? "12px" : "24px", fontWeight: lang === "both" ? "600" : "900", opacity: lang === "both" ? 0.75 : 1, direction: "ltr", lineHeight: "1.3", marginTop: lang === "both" ? "2px" : "0", whiteSpace: "nowrap", textAlign: lang === "en" ? "left" : "right" }}>{title.en}</div>
              )}
              <div style={{ fontFamily: "monospace", fontSize: "12px", opacity: 0.7, marginTop: "6px", direction: "ltr", textAlign: lang === "en" ? "left" : "right" }}>#{v.invoiceNumber || ""}</div>
              <div style={{ fontSize: "11px", opacity: 0.7, marginTop: "4px" }}>
                {lbl("date", lang)}: <strong style={{ color: "#fff" }}>{v.invoiceDate || ""}</strong>
              </div>
              {v.dueDate && <div style={{ fontSize: "11px", opacity: 0.7, marginTop: "2px" }}>{lbl("due", lang)}: <strong style={{ color: "#fff" }}>{v.dueDate}</strong></div>}
            </div>
          </div>
        );
      })()}

      {/* Bill-to + Total */}
      <div style={{ display: "flex", gap: "16px", marginBottom: "24px" }}>
        <div style={{ flex: 1, background: "#f8fafc", borderRadius: "8px", padding: "16px" }}>
          <div style={{ fontSize: "10px", fontWeight: "700", color: "#94a3b8", marginBottom: "8px", letterSpacing: lang === "en" ? "0.08em" : "0" }}>
            {lang === "both" ? (
              <><span style={{ direction: "rtl", display: "inline-block" }}>فاتورة إلى</span>{" / "}<span style={{ direction: "ltr", display: "inline-block", textTransform: "uppercase" }}>Bill To</span></>
            ) : (
              <span style={{ textTransform: lang === "en" ? "uppercase" : "none" }}>{lbl("billTo", lang)}</span>
            )}
          </div>
          <div style={{ fontWeight: "700", fontSize: "15px", marginBottom: "4px" }}>{clientDisplay}</div>
          {v.clientTrn && <div style={{ fontSize: "11px", color: "#64748b" }}>{lbl("trn", lang)}: {v.clientTrn}</div>}
          {clientAddr && <div style={{ fontSize: "11px", color: "#64748b" }}>{clientAddr}</div>}
          {v.clientPhone && <div style={{ fontSize: "11px", color: "#64748b" }}>{lbl("phone", lang)}: {v.clientPhone}</div>}
        </div>
        <div style={{ width: "180px", flexShrink: 0, background: "#2563eb", borderRadius: "8px", padding: "14px 12px", color: "#fff", display: "flex", flexDirection: "column", justifyContent: "center", alignItems: "center" }}>
          {lang === "both" ? (
            <>
              <div style={{ fontSize: "10px", fontWeight: "700", opacity: 0.8, marginBottom: "1px", direction: "rtl" }}>الإجمالي المستحق</div>
              <div style={{ fontSize: "9px", opacity: 0.6, marginBottom: "6px" }}>Total Due</div>
            </>
          ) : (
            <div style={{ fontSize: "10px", fontWeight: "700", opacity: 0.7, marginBottom: "6px", textAlign: "center" }}>{lbl("totalDue", lang)}</div>
          )}
          <div style={{ fontSize: "24px", fontWeight: "900" }}>{fmt(totals.total)}</div>
          <div style={{ fontSize: "11px", opacity: 0.7 }}>{currency}</div>
        </div>
      </div>

      {/* Items table */}
      <table style={{ width: "100%", borderCollapse: "collapse", marginBottom: "20px" }}>
        <thead>
          <tr style={{ background: hColor, color: "#fff" }}>
            <th style={{ padding: "10px 12px", textAlign: fontDir as "left" | "right", fontWeight: "600", fontSize: "12px", width: "40%" }}>{lbl("desc", lang)}</th>
            <th style={{ padding: "10px 8px", textAlign: "center", fontWeight: "600", fontSize: "12px", width: "10%" }}>{lbl("qty", lang)}</th>
            <th style={{ padding: "10px 8px", textAlign: "center", fontWeight: "600", fontSize: "12px", width: "16%" }}>{lbl("price", lang)}</th>
            <th style={{ padding: "10px 8px", textAlign: "center", fontWeight: "600", fontSize: "12px", width: "10%" }}>{lbl("vat", lang)}</th>
            <th style={{ padding: "10px 12px", textAlign: lang === "en" ? "right" : "left", fontWeight: "600", fontSize: "12px", width: "24%" }}>{lbl("total", lang)}</th>
          </tr>
        </thead>
        <tbody>
          {items.map((item, i) => {
            const { subtotal } = calcItem(item);
            const desc = lang === "en"
              ? (item.descriptionEn || item.description)
              : lang === "ar"
              ? item.description
              : [item.description, item.descriptionEn].filter(Boolean).join(" / ");
            return (
              <tr key={i} style={{ background: i % 2 === 0 ? "#ffffff" : "#f8fafc" }}>
                <td style={{ padding: "9px 12px", textAlign: fontDir as "left" | "right", fontSize: "13px" }}>{desc}</td>
                <td style={{ padding: "9px 8px", textAlign: "center", color: "#475569", fontSize: "13px" }}>{item.quantity}</td>
                <td style={{ padding: "9px 8px", textAlign: "center", fontFamily: "monospace", color: "#475569", fontSize: "13px" }}>{fmt(item.unitPrice || 0)}</td>
                <td style={{ padding: "9px 8px", textAlign: "center", color: "#64748b", fontSize: "13px" }}>{item.vatRate || 0}%</td>
                <td style={{ padding: "9px 12px", textAlign: lang === "en" ? "right" : "left", fontFamily: "monospace", fontWeight: "600", fontSize: "13px" }}>{fmt(subtotal)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>

      {/* Totals */}
      <div style={{ display: "flex", justifyContent: lang === "en" ? "flex-end" : "flex-start" }}>
        <div style={{ width: "300px" }}>
          {[
            [lang === "both" ? "قبل الضريبة / Subtotal" : lbl("subtotal", lang), fmt(totals.subtotal) + " " + currency],
            [lang === "both" ? "الضريبة / VAT" : lbl("vatAmt", lang), fmt(totals.vat) + " " + currency],
          ].map(([label, val], i) => (
            <div key={i} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "4px 0", color: "#64748b", fontSize: "11px", gap: "8px" }}>
              <span style={{ flexShrink: 0 }}>{label}</span>
              <span style={{ fontFamily: "monospace", flexShrink: 0 }}>{val}</span>
            </div>
          ))}
          <div style={{ height: "1px", background: "#cbd5e1", margin: "6px 0" }} />
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", background: "#f1f5f9", borderRadius: "6px", padding: "8px 10px", fontWeight: "700", fontSize: "13px", gap: "8px" }}>
            <span style={{ flexShrink: 0 }}>
              {lang === "both" ? (
                <span>الإجمالي<span style={{ fontWeight: "400", fontSize: "10px", opacity: 0.6, marginRight: "4px" }}> / Grand Total</span></span>
              ) : lbl("grandTotal", lang)}
            </span>
            <span style={{ fontFamily: "monospace", color: "#2563eb", flexShrink: 0 }}>{fmt(totals.total)} {currency}</span>
          </div>
        </div>
      </div>

      {/* Notes */}
      {notesDisplay && (
        <div style={{ background: "#fefce8", border: "1px solid #fde68a", borderRadius: "8px", padding: "12px 16px", marginTop: "20px" }}>
          <div style={{ fontSize: "10px", fontWeight: "700", textTransform: "uppercase", letterSpacing: "0.08em", color: "#92400e", marginBottom: "6px" }}>{lbl("notes", lang)}</div>
          <div style={{ fontSize: "12px", color: "#78350f", whiteSpace: "pre-wrap" }}>{notesDisplay}</div>
        </div>
      )}

      {/* Stamp & Signature */}
      {(stamp || signature) && (
        <div style={{ marginTop: "28px", display: "flex", justifyContent: "space-between", alignItems: "flex-end", gap: "24px" }}>
          {signature && (
            <div style={{ textAlign: "center" }}>
              <img src={signature} alt="signature" style={{ height: "72px", maxWidth: "160px", objectFit: "contain", display: "block", marginBottom: "6px" }} crossOrigin="anonymous" />
              <div style={{ width: "160px", height: "1px", background: "#cbd5e1" }} />
              <div style={{ fontSize: "10px", color: "#94a3b8", marginTop: "4px" }}>{lang === "en" ? "Authorized Signature" : lang === "ar" ? "التوقيع المعتمد" : "التوقيع / Signature"}</div>
            </div>
          )}
          {stamp && (
            <div style={{ textAlign: "center" }}>
              <img src={stamp} alt="stamp" style={{ height: "150px", maxWidth: "150px", objectFit: "contain", display: "block", margin: "0 auto 4px" }} crossOrigin="anonymous" />
              <div style={{ fontSize: "10px", color: "#94a3b8" }}>{lang === "en" ? "Official Stamp" : lang === "ar" ? "الختم الرسمي" : "الختم / Stamp"}</div>
            </div>
          )}
        </div>
      )}

      {/* Footer */}
      <div style={{ marginTop: "24px", paddingTop: "12px", borderTop: "1px solid #e2e8f0", display: "flex", justifyContent: "space-between", color: "#94a3b8", fontSize: "10px" }}>
        <span>{companyDisplay}</span>
        <span>{lbl("thanks", lang)}</span>
      </div>
    </div>
  );
}

/* ─── Number to words (English, for Form 2 amount line) ─── */
function numberToWords(n: number, currency = "AED"): string {
  const ones = ["","One","Two","Three","Four","Five","Six","Seven","Eight","Nine","Ten","Eleven","Twelve","Thirteen","Fourteen","Fifteen","Sixteen","Seventeen","Eighteen","Nineteen"];
  const tens = ["","","Twenty","Thirty","Forty","Fifty","Sixty","Seventy","Eighty","Ninety"];
  function words(x: number): string {
    if (x === 0) return "";
    if (x < 20) return ones[x];
    if (x < 100) return tens[Math.floor(x/10)] + (x%10 ? " " + ones[x%10] : "");
    if (x < 1000) return ones[Math.floor(x/100)] + " Hundred" + (x%100 ? " " + words(x%100) : "");
    if (x < 1000000) return words(Math.floor(x/1000)) + " Thousand" + (x%1000 ? " " + words(x%1000) : "");
    return words(Math.floor(x/1000000)) + " Million" + (x%1000000 ? " " + words(x%1000000) : "");
  }
  const whole = Math.floor(n);
  const fils = Math.round((n - whole) * 100);
  let res = whole > 0 ? words(whole) + " " + currency : "";
  if (fils > 0) res += (res ? " and " : "") + words(fils) + " Fils";
  return (res || "Zero " + currency) + " Only";
}

/* ─── Form 2 — Traditional bordered invoice (Stone Beam style) ─── */
function InvoiceDocument2({ v, logo, stamp, signature, totals }: {
  v: Partial<FormValues>; logo: string | null; stamp: string | null; signature: string | null;
  totals: { subtotal: number; vat: number; total: number };
}) {
  const currency = v.currency || "AED";
  const items = (v.items || []) as Array<{ description: string; descriptionEn?: string; quantity: number; unitPrice: number; vatRate: number }>;
  const docTitle = v.docType === "quotation" ? "Quotation" : v.docType === "invoice" ? "Invoice" : "Tax Invoice";
  const B = "1px solid #000";
  const TD = (p: React.TdHTMLAttributes<HTMLTableCellElement>) => (
    <td {...p} style={{ border: B, padding: "5px 7px", fontSize: "12px", verticalAlign: "top", ...p.style }} />
  );
  const vatRate = items[0]?.vatRate ?? 5;
  const year = v.invoiceDate ? new Date(v.invoiceDate).getFullYear() : new Date().getFullYear();

  return (
    <div style={{ fontFamily: "Arial, sans-serif", color: "#000", background: "#fff", width: "794px", minHeight: "1050px", padding: "28px 32px", boxSizing: "border-box", fontSize: "12px" }}>

      {/* Title */}
      <div style={{ textAlign: "center", fontWeight: "700", fontSize: "16px", marginBottom: "8px", textDecoration: "underline" }}>{docTitle}</div>

      {/* Header row: Company info + Invoice meta */}
      <table style={{ width: "100%", borderCollapse: "collapse" }}>
        <tbody>
          <tr>
            <td style={{ border: B, padding: "10px 12px", width: "55%", verticalAlign: "top" }}>
              <div style={{ display: "flex", gap: "10px", alignItems: "flex-start" }}>
                {logo && <img src={logo} alt="logo" style={{ height: "64px", maxWidth: "80px", objectFit: "contain", flexShrink: 0 }} crossOrigin="anonymous" />}
                <div>
                  <div style={{ fontWeight: "700", fontSize: "13px", marginBottom: "3px" }}>{v.companyNameEn || v.companyName || ""}</div>
                  {(v.companyAddress || v.companyAddressEn) && <div style={{ fontSize: "11px" }}>{v.companyAddressEn || v.companyAddress}</div>}
                  {v.companyTrn && <div style={{ fontSize: "11px" }}>TRN : {v.companyTrn}</div>}
                  {v.companyPhone && <div style={{ fontSize: "11px" }}>Contact : {v.companyPhone}</div>}
                  {v.companyEmail && <div style={{ fontSize: "11px" }}>E-Mail : {v.companyEmail}</div>}
                </div>
              </div>
            </td>
            <td style={{ border: B, padding: 0, width: "45%", verticalAlign: "top" }}>
              <table style={{ width: "100%", borderCollapse: "collapse" }}>
                <tbody>
                  {([
                    ["Invoice No.", v.invoiceNumber ? `${year} / ${v.invoiceNumber}` : ""],
                    ["Dated", v.invoiceDate || ""],
                    ["Mode/Terms of Payment", ""],
                    ["Supplier's Ref.", v.notesEn || ""],
                    ["Other Reference(s)", ""],
                  ] as [string, string][]).map(([label, val], i) => (
                    <tr key={i}>
                      <td style={{ border: B, borderLeft: "none", borderTop: i === 0 ? "none" : B, padding: "5px 8px", fontSize: "11px", color: "#333", width: "50%" }}>{label}</td>
                      <td style={{ border: B, borderRight: "none", borderTop: i === 0 ? "none" : B, padding: "5px 8px", fontSize: "12px", fontWeight: i < 2 ? "700" : "400" }}>{val}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </td>
          </tr>
        </tbody>
      </table>

      {/* Consignee */}
      <table style={{ width: "100%", borderCollapse: "collapse" }}>
        <tbody>
          <tr>
            <td style={{ border: B, borderTop: "none", padding: "7px 10px", width: "55%" }}>
              <div style={{ fontSize: "10px", color: "#666", marginBottom: "2px" }}>Consignee</div>
              <div style={{ fontWeight: "700", fontSize: "13px" }}>{v.clientNameEn || v.clientName || ""}</div>
              {v.clientPhone && <div style={{ fontSize: "11px" }}>{v.clientPhone}</div>}
            </td>
            <td style={{ border: B, borderTop: "none", padding: "7px 10px", verticalAlign: "top" }}>
              <div style={{ fontSize: "10px", color: "#666" }}>Terms of Delivery</div>
            </td>
          </tr>
        </tbody>
      </table>

      {/* Buyer */}
      <table style={{ width: "100%", borderCollapse: "collapse" }}>
        <tbody>
          <tr>
            <td style={{ border: B, borderTop: "none", padding: "7px 10px" }}>
              <div style={{ fontSize: "10px", color: "#666", marginBottom: "3px" }}>Buyer</div>
              <div style={{ fontWeight: "700", fontSize: "13px" }}>{v.clientNameEn || v.clientName || ""}</div>
              {v.clientPhone && <div style={{ fontSize: "11px" }}>{v.clientPhone}</div>}
              {(v.clientAddressEn || v.clientAddress) && <div style={{ fontSize: "11px" }}>Emirate : {v.clientAddressEn || v.clientAddress}</div>}
              <div style={{ fontSize: "11px" }}>Country : UAE</div>
              {v.clientTrn && <div style={{ fontSize: "11px" }}>TRN : {v.clientTrn}</div>}
            </td>
          </tr>
        </tbody>
      </table>

      {/* Items table */}
      <table style={{ width: "100%", borderCollapse: "collapse" }}>
        <thead>
          <tr>
            <TD style={{ textAlign: "center", fontWeight: "700", width: "38px", whiteSpace: "pre-wrap", borderTop: "none" }}>{"Sl\nNo."}</TD>
            <TD style={{ fontWeight: "700", borderTop: "none" }}>Description of Services</TD>
            <TD style={{ textAlign: "center", fontWeight: "700", width: "68px", borderTop: "none" }}>Quantity</TD>
            <TD style={{ textAlign: "center", fontWeight: "700", width: "78px", borderTop: "none" }}>Rate</TD>
            <TD style={{ textAlign: "center", fontWeight: "700", width: "38px", borderTop: "none" }}>per</TD>
            <TD style={{ textAlign: "right", fontWeight: "700", width: "88px", borderTop: "none" }}>Amount</TD>
          </tr>
        </thead>
        <tbody>
          {items.map((item, i) => {
            const { subtotal } = calcItem(item);
            return (
              <tr key={i}>
                <TD style={{ textAlign: "center" }}>{i + 1}</TD>
                <TD>
                  {item.description && <div>{item.description}</div>}
                  {item.descriptionEn && item.descriptionEn !== item.description && <div>{item.descriptionEn}</div>}
                </TD>
                <TD style={{ textAlign: "center" }}>{item.quantity || ""}</TD>
                <TD style={{ textAlign: "center" }}>{item.unitPrice ? fmt(item.unitPrice) : ""}</TD>
                <TD style={{ textAlign: "center" }}>L.S</TD>
                <TD style={{ textAlign: "right" }}>{subtotal ? <strong>{fmt(subtotal)}</strong> : ""}</TD>
              </tr>
            );
          })}
          {Array.from({ length: Math.max(0, 5 - items.length) }).map((_, i) => (
            <tr key={`p${i}`}>
              <TD style={{ height: "24px" }}></TD>
              <TD></TD><TD></TD><TD></TD><TD></TD><TD></TD>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr>
            <td style={{ border: B, padding: "5px 7px" }} colSpan={5}></td>
            <td style={{ border: B, padding: "5px 7px", textAlign: "right", fontFamily: "monospace" }}>{totals.subtotal ? fmt(totals.subtotal) : ""}</td>
          </tr>
          <tr>
            <td style={{ border: B, padding: "5px 7px" }} colSpan={4}></td>
            <td style={{ border: B, padding: "5px 7px", textAlign: "right", fontSize: "11px" }}>{`Vat ${vatRate}%`}</td>
            <td style={{ border: B, padding: "5px 7px", textAlign: "right", fontFamily: "monospace" }}>{totals.vat ? fmt(totals.vat) : ""}</td>
          </tr>
          <tr>
            <td style={{ border: B, padding: "5px 7px", fontWeight: "700" }}>Total</td>
            <td style={{ border: B, padding: "5px 7px" }} colSpan={4}></td>
            <td style={{ border: B, padding: "5px 7px", textAlign: "right", fontWeight: "700", fontFamily: "monospace" }}>{currency} {fmt(totals.total)}</td>
          </tr>
        </tfoot>
      </table>

      {/* Amount in words */}
      <table style={{ width: "100%", borderCollapse: "collapse" }}>
        <tbody>
          <tr>
            <td style={{ border: B, borderTop: "none", padding: "6px 10px" }}>
              <div style={{ fontSize: "10px", color: "#666" }}>Amount Chargeable (in words)</div>
              <div style={{ fontWeight: "700", fontSize: "12px", marginTop: "2px" }}>
                {currency === "AED" ? "UAE Dirham " : currency + " "}{numberToWords(totals.total, "")}
              </div>
            </td>
            <td style={{ border: B, borderTop: "none", padding: "6px 10px", textAlign: "right", width: "80px", verticalAlign: "bottom" }}>
              <div style={{ fontSize: "10px", fontStyle: "italic" }}>E. & O.E</div>
            </td>
          </tr>
        </tbody>
      </table>

      {/* Remarks + Signature */}
      <table style={{ width: "100%", borderCollapse: "collapse" }}>
        <tbody>
          <tr>
            <td style={{ border: B, borderTop: "none", padding: "10px", minHeight: "110px", height: "120px", verticalAlign: "bottom" }}>
              {v.notes && (
                <>
                  <div style={{ fontSize: "10px", color: "#666", fontStyle: "italic", marginBottom: "3px" }}>Remarks:</div>
                  <div style={{ fontSize: "11px" }}>{v.notes}</div>
                </>
              )}
              {!v.notes && <div style={{ fontSize: "10px", color: "#aaa", fontStyle: "italic" }}>Remarks:</div>}
            </td>
            <td style={{ border: B, borderTop: "none", padding: "10px", width: "220px", textAlign: "center", verticalAlign: "middle" }}>
              {stamp && <img src={stamp} alt="stamp" style={{ height: "88px", maxWidth: "110px", objectFit: "contain", display: "inline-block" }} crossOrigin="anonymous" />}
              {signature && <img src={signature} alt="sig" style={{ height: "48px", maxWidth: "120px", objectFit: "contain", display: "block", margin: "4px auto 0" }} crossOrigin="anonymous" />}
              <div style={{ borderTop: "1px solid #000", marginTop: "8px", paddingTop: "3px", fontSize: "10px" }}>Authorised Signatory</div>
            </td>
          </tr>
        </tbody>
      </table>
    </div>
  );
}

/* ─── Capture invoice to canvas (off-screen) ─── */
async function captureInvoice(v: Partial<FormValues>, logo: string | null, stamp: string | null, signature: string | null, totals: { subtotal: number; vat: number; total: number }, headerColor?: string, template?: "1" | "2") {
  const lang = (v.lang || "both") as Lang;
  const wrapper = document.createElement("div");
  wrapper.style.cssText = "position:fixed;left:-9999px;top:-9999px;z-index:-1;";
  document.body.appendChild(wrapper);

  const root = createRoot(wrapper);
  await new Promise<void>((resolve) => {
    const dt = (v.docType || "tax_invoice") as DocType;
    root.render(
      template === "2"
        ? <InvoiceDocument2 v={v} logo={logo} stamp={stamp} signature={signature} totals={totals} />
        : <InvoiceDocument v={v} logo={logo} stamp={stamp} signature={signature} totals={totals} lang={lang} docType={dt} headerColor={headerColor} />
    );
    setTimeout(resolve, 400);
  });

  try {
    const canvas = await html2canvas(wrapper.firstChild as HTMLElement, {
      scale: 2,
      useCORS: true,
      allowTaint: true,
      backgroundColor: "#ffffff",
      logging: false,
    });
    return canvas;
  } finally {
    root.unmount();
    document.body.removeChild(wrapper);
  }
}

/* ─── Main Component ─── */
export default function IssueInvoice() {
  const { toast } = useToast();
  const [, setLocation] = useLocation();
  const searchStr = useSearch();
  const queryClient = useQueryClient();

  const projectId = (() => {
    const params = new URLSearchParams(searchStr);
    const v = params.get("projectId");
    return v ? Number(v) : null;
  })();

  const [template, setTemplate] = useState<"1" | "2">("1");
  const [logo, setLogo] = useState<string | null>(null);
  const [stamp, setStamp] = useState<string | null>(null);
  const [signature, setSignature] = useState<string | null>(null);
  const [headerColor, setHeaderColor] = useState<string>("#1e293b");
  const [saveCategory, setSaveCategory] = useState<"sales" | "expenses">("sales");
  const [expensesSubcategory, setExpensesSubcategory] = useState<string>("");
  const [exporting, setExporting] = useState<"pdf" | "image" | "word" | null>(null);
  const [saving, setSaving] = useState(false);
  const [savedInvoiceId, setSavedInvoiceId] = useState<number | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const stampInputRef = useRef<HTMLInputElement>(null);
  const signatureInputRef = useRef<HTMLInputElement>(null);
  const [selectedClientProjectId, setSelectedClientProjectId] = useState<number | null>(null);
  const [selectedCustomerId, setSelectedCustomerId] = useState<number | null>(null);

  const BASE_URL = import.meta.env.BASE_URL?.replace(/\/$/, "") || "";

  type Customer = {
    id: number; projectId: number; nameAr: string; nameEn?: string;
    trn?: string; address?: string; addressEn?: string; phone?: string; email?: string;
  };

  const { data: customersData } = useQuery<{ customers: Customer[] }>({
    queryKey: ["customers", projectId],
    queryFn: async () => {
      if (!projectId) return { customers: [] };
      const r = await fetch(`${BASE_URL}/api/customers?projectId=${projectId}`);
      if (!r.ok) return { customers: [] };
      return r.json();
    },
    enabled: !!projectId,
  });
  const projectCustomers = customersData?.customers ?? [];

  const createInvoiceMutation = useCreateInvoice();

  /* ── Load project data for pre-fill ── */
  const { data: project } = useGetProject(projectId ?? 0, {
    query: { enabled: !!projectId, queryKey: [`/api/projects/${projectId}`] as const }
  });

  /* ── Load all companies for client autocomplete ── */
  const { data: allProjectsData } = useListProjects({ query: { queryKey: getListProjectsQueryKey() } });
  const allProjects = (allProjectsData?.projects ?? []) as Array<{
    id: number; name: string; trn?: string | null; address?: string | null; email?: string | null;
    phone?: string | null; businessType?: string | null;
  }>;
  // Exclude current company from client suggestions
  const clientProjectOptions = allProjects.filter((p) => p.id !== projectId);

  const today = new Date().toISOString().split("T")[0];
  const form = useForm<FormValues>({
    resolver: zodResolver(formSchema),
    defaultValues: {
      docType: "tax_invoice" as const,
      lang: "both",
      companyName: "", companyNameEn: "", companyTrn: "", companyAddress: "", companyAddressEn: "",
      companyPhone: "", companyEmail: "",
      invoiceNumber: `INV-${new Date().getFullYear()}-0001`,
      invoiceDate: today, dueDate: "", currency: "AED",
      notes: "", notesEn: "",
      clientName: "", clientNameEn: "", clientTrn: "", clientAddress: "", clientAddressEn: "", clientPhone: "",
      items: [{ description: "", descriptionEn: "", quantity: 1, unitPrice: 0, vatRate: 5 }],
    },
  });

  /* ── Pre-fill company fields from project ── */
  const projectFull = project as typeof project & {
    businessType?: string | null;
    trn?: string | null;
    address?: string | null;
    email?: string | null;
    logoUrl?: string | null;
    stampUrl?: string | null;
    signatureUrl?: string | null;
  };
  useEffect(() => {
    if (!projectFull) return;
    form.setValue("companyName", projectFull.name ?? "");
    if (projectFull.trn)     form.setValue("companyTrn",     projectFull.trn);
    if (projectFull.address) form.setValue("companyAddress", projectFull.address);
    if (projectFull.email)   form.setValue("companyEmail",   projectFull.email);
    // Auto-fill logo, stamp, signature from company profile
    if (projectFull.logoUrl)      setLogo(projectFull.logoUrl);
    if (projectFull.stampUrl)     setStamp(projectFull.stampUrl);
    if (projectFull.signatureUrl) setSignature(projectFull.signatureUrl);
  }, [projectFull?.id]);

  /* ── Fetch next invoice number for this project+year+category ── */
  const watchedDate = form.watch("invoiceDate");
  useEffect(() => {
    if (!projectId) return;
    const year = new Date(watchedDate || today).getFullYear();
    const BASE = import.meta.env.BASE_URL?.replace(/\/$/, "") || "";
    fetch(`${BASE}/api/invoices/next-number?projectId=${projectId}&year=${year}&category=${saveCategory}`)
      .then((r) => r.json())
      .then((d) => { if (d.nextNumber) form.setValue("invoiceNumber", d.nextNumber); })
      .catch(() => {});
  }, [projectId, watchedDate, saveCategory]);

  /* ── Save invoice to DB ── */
  const handleSaveToDB = async () => {
    const v = form.getValues();
    const year = new Date(v.invoiceDate || today).getFullYear();

    setSaving(true);
    createInvoiceMutation.mutate(
      {
        data: {
          projectId: projectId ?? undefined,
          supplier: v.clientName?.trim() || v.companyName?.trim() || "—",
          trn: v.companyTrn?.trim() || null,
          invoiceNumber: v.invoiceNumber?.trim() || null,
          date: v.invoiceDate || null,
          total: totals.total,
          vat: totals.vat,
          currency: v.currency || "AED",
          type: "itemized" as const,
          year,
          category: saveCategory,
          subcategory: (saveCategory === "expenses" && expensesSubcategory) ? expensesSubcategory as any : null,
          confidenceScore: 100,
          items: (v.items || []).map((item) => {
            const { vat: itemVat } = calcItem(item as { quantity: number; unitPrice: number; vatRate: number });
            return {
              itemName: item.description || "—",
              quantity: Number(item.quantity) || 1,
              price: Number(item.unitPrice) || 0,
              vat: itemVat,
            };
          }),
        },
      },
      {
        onSuccess: async (inv) => {
          setSavedInvoiceId(inv.id);
          queryClient.invalidateQueries({ queryKey: getListInvoicesQueryKey({ projectId: projectId ?? undefined }) });

          /* ── Mirror: sales → expense at client company ── */
          if (saveCategory === "sales" && selectedClientProjectId) {
            try {
              const v = form.getValues();
              const BASE = import.meta.env.BASE_URL?.replace(/\/$/, "") || "";
              const year = new Date(v.invoiceDate || today).getFullYear();
              await fetch(`${BASE}/api/invoices`, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                  projectId: selectedClientProjectId,
                  supplier: v.companyName?.trim() || "—",
                  trn: v.companyTrn?.trim() || null,
                  invoiceNumber: v.invoiceNumber?.trim() || null,
                  date: v.invoiceDate || null,
                  total: totals.total,
                  vat: totals.vat,
                  currency: v.currency || "AED",
                  type: "itemized",
                  year,
                  category: "expenses",
                  subcategory: "مشتريات عامة",
                  confidenceScore: 100,
                  items: (v.items || []).map((item) => {
                    const { vat: itemVat } = calcItem(item as { quantity: number; unitPrice: number; vatRate: number });
                    return { itemName: item.description || "—", quantity: Number(item.quantity) || 1, price: Number(item.unitPrice) || 0, vat: itemVat };
                  }),
                }),
              });
              queryClient.invalidateQueries({ queryKey: getListInvoicesQueryKey({ projectId: selectedClientProjectId }) });
              toast({ title: "✓ تم حفظ الفاتورة", description: `تم تسجيلها أيضاً كمصروف عند العميل المسجّل` });
            } catch {
              toast({ title: "✓ تم حفظ الفاتورة", description: `تعذّر نسخها كمصروف عند العميل — ${inv.internalNumber}`, variant: "destructive" });
            }
          } else {
            toast({ title: "✓ تم حفظ الفاتورة", description: `رقم الفاتورة: ${inv.internalNumber}` });
          }

          /* ── Auto-save customer to project customers list ── */
          if (saveCategory === "sales" && projectId) {
            const cv = form.getValues();
            const clientNameVal = cv.clientName?.trim() || cv.clientNameEn?.trim();
            if (clientNameVal && !selectedCustomerId) {
              try {
                const newCust = await fetch(`${BASE_URL}/api/customers`, {
                  method: "POST",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify({
                    projectId,
                    nameAr: cv.clientName?.trim() || clientNameVal,
                    nameEn: cv.clientNameEn?.trim() || null,
                    trn: cv.clientTrn?.trim() || null,
                    address: cv.clientAddress?.trim() || null,
                    addressEn: cv.clientAddressEn?.trim() || null,
                    phone: cv.clientPhone?.trim() || null,
                  }),
                });
                if (newCust.ok) {
                  const saved = await newCust.json();
                  setSelectedCustomerId(saved.id);
                  queryClient.invalidateQueries({ queryKey: ["customers", projectId] });
                }
              } catch {
                // silent — customer save failure doesn't block invoice flow
              }
            }
          }

          if (projectId) {
            setLocation(`/projects/${projectId}/invoices`);
          } else {
            const year = new Date(form.getValues("invoiceDate") || today).getFullYear();
            fetch(`${BASE_URL}/api/invoices/next-number?year=${year}&category=${saveCategory}`)
              .then((r) => r.json())
              .then((d) => { if (d.nextNumber) form.setValue("invoiceNumber", d.nextNumber); })
              .catch(() => {});
          }
        },
        onError: () => {
          toast({ title: "فشل الحفظ", description: "حدث خطأ أثناء حفظ الفاتورة.", variant: "destructive" });
        },
        onSettled: () => setSaving(false),
      }
    );
  };

  const { fields, append, remove } = useFieldArray({ control: form.control, name: "items" });
  const watchedValues = form.watch();
  const lang = (watchedValues.lang || "both") as Lang;
  const docType = (watchedValues.docType || "tax_invoice") as DocType;
  const currency = watchedValues.currency || "AED";
  const invNum = watchedValues.invoiceNumber || "invoice";

  const totals = (watchedValues.items || []).reduce(
    (acc, item) => {
      const { subtotal, vat, total } = calcItem(item as { quantity: number; unitPrice: number; vatRate: number });
      return { subtotal: acc.subtotal + subtotal, vat: acc.vat + vat, total: acc.total + total };
    },
    { subtotal: 0, vat: 0, total: 0 }
  );

  const handleLogoUpload = useCallback((e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 2 * 1024 * 1024) {
      toast({ title: "حجم الملف كبير جداً", description: "الحد الأقصى 2 ميجابايت", variant: "destructive" });
      return;
    }
    const reader = new FileReader();
    reader.onload = (ev) => setLogo(ev.target?.result as string);
    reader.readAsDataURL(file);
  }, [toast]);

  const handleStampUpload = useCallback((e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 2 * 1024 * 1024) {
      toast({ title: "حجم الملف كبير جداً", description: "الحد الأقصى 2 ميجابايت", variant: "destructive" });
      return;
    }
    const reader = new FileReader();
    reader.onload = (ev) => setStamp(ev.target?.result as string);
    reader.readAsDataURL(file);
  }, [toast]);

  const handleSignatureUpload = useCallback((e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 2 * 1024 * 1024) {
      toast({ title: "حجم الملف كبير جداً", description: "الحد الأقصى 2 ميجابايت", variant: "destructive" });
      return;
    }
    const reader = new FileReader();
    reader.onload = (ev) => setSignature(ev.target?.result as string);
    reader.readAsDataURL(file);
  }, [toast]);

  /* ── Exports ── */
  const exportPDF = async () => {
    setExporting("pdf");
    try {
      const canvas = await captureInvoice(watchedValues, logo, stamp, signature, totals, headerColor, template);
      const imgData = canvas.toDataURL("image/png");
      const pdf = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4" });
      const pageW = pdf.internal.pageSize.getWidth();
      const pageH = pdf.internal.pageSize.getHeight();
      const imgW = pageW;
      const imgH = (canvas.height * imgW) / canvas.width;
      if (imgH <= pageH) {
        pdf.addImage(imgData, "PNG", 0, 0, imgW, imgH);
      } else {
        let srcY = 0;
        while (srcY < canvas.height) {
          const sliceH = (pageH / imgW) * canvas.width;
          const sliceCanvas = document.createElement("canvas");
          sliceCanvas.width = canvas.width;
          sliceCanvas.height = Math.min(sliceH, canvas.height - srcY);
          const ctx = sliceCanvas.getContext("2d")!;
          ctx.drawImage(canvas, 0, srcY, canvas.width, sliceCanvas.height, 0, 0, canvas.width, sliceCanvas.height);
          if (srcY > 0) pdf.addPage();
          pdf.addImage(sliceCanvas.toDataURL("image/png"), "PNG", 0, 0, imgW, (sliceCanvas.height * imgW) / canvas.width);
          srcY += sliceH;
        }
      }
      pdf.save(`${invNum}.pdf`);
      toast({ title: "✓ تم تصدير PDF", description: `${invNum}.pdf` });
    } catch (err) {
      console.error(err);
      toast({ title: "فشل تصدير PDF", variant: "destructive" });
    } finally { setExporting(null); }
  };

  const exportImage = async () => {
    setExporting("image");
    try {
      const canvas = await captureInvoice(watchedValues, logo, stamp, signature, totals, headerColor, template);
      canvas.toBlob((blob) => {
        if (!blob) return;
        const a = document.createElement("a");
        a.href = URL.createObjectURL(blob);
        a.download = `${invNum}.png`;
        a.click();
        URL.revokeObjectURL(a.href);
      }, "image/png");
      toast({ title: "✓ تم تصدير الصورة", description: `${invNum}.png` });
    } catch (err) {
      console.error(err);
      toast({ title: "فشل تصدير الصورة", variant: "destructive" });
    } finally { setExporting(null); }
  };

  const exportWord = async () => {
    setExporting("word");
    try {
      const v = watchedValues;
      const items = (v.items || []) as Array<{ description: string; descriptionEn?: string; quantity: number; unitPrice: number; vatRate: number }>;
      const companyLine = lang === "en" ? (v.companyNameEn || v.companyName || "") : lang === "ar" ? (v.companyName || "") : [v.companyName, v.companyNameEn].filter(Boolean).join(" / ");
      const clientLine = lang === "en" ? (v.clientNameEn || v.clientName || "") : lang === "ar" ? (v.clientName || "") : [v.clientName, v.clientNameEn].filter(Boolean).join(" / ");

      const mkPara = (t: string, bold = false, size = 22) =>
        new Paragraph({ children: [new TextRun({ text: t, bold, size })], spacing: { after: 60 } });
      const spacer = new Paragraph({ text: " ", spacing: { after: 100 } });

      const headerRow = new TableRow({
        children: [lbl("desc", lang), lbl("qty", lang), lbl("price", lang), lbl("vat", lang), lbl("total", lang)].map((h) =>
          new TableCell({
            children: [new Paragraph({ children: [new TextRun({ text: h, bold: true, color: "FFFFFF" })] })],
            shading: { type: ShadingType.SOLID, color: "1e293b" },
            width: { size: 20, type: WidthType.PERCENTAGE },
          })
        ),
      });
      const itemRows = items.map((item, i) => {
        const { subtotal } = calcItem(item);
        const desc = lang === "en" ? (item.descriptionEn || item.description) : lang === "ar" ? item.description : [item.description, item.descriptionEn].filter(Boolean).join(" / ");
        return new TableRow({
          children: [desc, String(item.quantity), fmt(item.unitPrice || 0), `${item.vatRate || 0}%`, fmt(subtotal)].map((val) =>
            new TableCell({
              children: [new Paragraph({ children: [new TextRun({ text: val, size: 20 })] })],
              shading: { type: ShadingType.SOLID, color: i % 2 === 0 ? "FFFFFF" : "F8FAFC" },
              width: { size: 20, type: WidthType.PERCENTAGE },
            })
          ),
        });
      });

      const wordDoc = new Document({
        sections: [{
          children: [
            new Paragraph({ text: getDocTitle(docType, lang), heading: HeadingLevel.HEADING_1, alignment: AlignmentType.CENTER, spacing: { after: 200 } }),
            mkPara("─".repeat(60)),
            spacer,
            mkPara(companyLine, true, 28),
            ...(v.companyTrn ? [mkPara(`${lbl("trn", lang)}: ${v.companyTrn}`)] : []),
            ...(v.companyAddress ? [mkPara(lang === "en" ? (v.companyAddressEn || v.companyAddress) : v.companyAddress)] : []),
            ...(v.companyPhone ? [mkPara(`${lbl("phone", lang)}: ${v.companyPhone}`)] : []),
            ...(v.companyEmail ? [mkPara(v.companyEmail)] : []),
            spacer,
            mkPara(`${lbl("invoice", lang)} #: ${v.invoiceNumber || ""}`),
            mkPara(`${lbl("date", lang)}: ${v.invoiceDate || ""}`),
            ...(v.dueDate ? [mkPara(`${lbl("due", lang)}: ${v.dueDate}`)] : []),
            mkPara(`${v.currency || "AED"}`),
            spacer,
            mkPara(lbl("billTo", lang), true, 26),
            mkPara(clientLine, true, 24),
            ...(v.clientTrn ? [mkPara(`${lbl("trn", lang)}: ${v.clientTrn}`)] : []),
            ...(v.clientAddress ? [mkPara(lang === "en" ? (v.clientAddressEn || v.clientAddress) : v.clientAddress)] : []),
            spacer,
            new Table({ rows: [headerRow, ...itemRows], width: { size: 100, type: WidthType.PERCENTAGE } }),
            spacer,
            new Paragraph({ children: [new TextRun({ text: `${lbl("subtotal", lang)}: ${fmt(totals.subtotal)} ${currency}`, size: 22 })], alignment: AlignmentType.RIGHT }),
            new Paragraph({ children: [new TextRun({ text: `${lbl("vatAmt", lang)}: ${fmt(totals.vat)} ${currency}`, size: 22 })], alignment: AlignmentType.RIGHT }),
            new Paragraph({ children: [new TextRun({ text: `${lbl("grandTotal", lang)}: ${fmt(totals.total)} ${currency}`, bold: true, size: 26 })], alignment: AlignmentType.RIGHT }),
            ...(v.notes || v.notesEn ? [spacer, mkPara(`${lbl("notes", lang)}:`, true), mkPara(lang === "en" ? (v.notesEn || v.notes || "") : lang === "ar" ? (v.notes || "") : [v.notes, v.notesEn].filter(Boolean).join("\n"))] : []),
            spacer,
            new Paragraph({ children: [new TextRun({ text: lbl("thanks", lang), size: 20, color: "94a3b8" })], alignment: AlignmentType.CENTER }),
          ],
        }],
      });

      const blob = await Packer.toBlob(wordDoc);
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = `${invNum}.docx`;
      a.click();
      URL.revokeObjectURL(a.href);
      toast({ title: "✓ تم تصدير Word", description: `${invNum}.docx` });
    } catch (err) {
      console.error(err);
      toast({ title: "فشل تصدير Word", variant: "destructive" });
    } finally { setExporting(null); }
  };

  const isLoading = !!exporting || saving;

  return (
    <div className="max-w-7xl mx-auto space-y-4 pb-10">
      {/* Header */}
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div className="flex items-center gap-3">
          {projectId && (
            <Button
              variant="ghost"
              size="sm"
              onClick={() => setLocation(`/projects/${projectId}/invoices`)}
              className="h-8 px-2 text-muted-foreground"
            >
              <ArrowLeft className="h-4 w-4 mr-1" />
              {project?.name ?? "الشركة"}
            </Button>
          )}
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-2xl font-bold">إصدار فاتورة</h1>
              {projectId && project && (
                <Badge variant="secondary" className="gap-1 text-xs">
                  <Building2 className="h-3 w-3" />
                  {project.name}
                </Badge>
              )}
            </div>
            <p className="text-sm text-muted-foreground">أنشئ فاتورة احترافية وصدّرها بالصيغة التي تريد</p>
          </div>
        </div>
        <div className="flex gap-2 flex-wrap items-center">
          {/* Category toggle + Save to DB */}
          {projectId && (
            <div className="flex flex-col gap-2" dir="rtl">
              <div className="flex items-center gap-1 rounded-xl border bg-muted/40 p-1">
                <button
                  type="button"
                  onClick={() => setSaveCategory("sales")}
                  className={`px-3 py-1.5 rounded-lg text-sm font-semibold transition ${saveCategory === "sales" ? "bg-emerald-600 text-white shadow" : "text-muted-foreground hover:bg-muted"}`}
                >
                  📈 مبيعات
                </button>
                <button
                  type="button"
                  onClick={() => setSaveCategory("expenses")}
                  className={`px-3 py-1.5 rounded-lg text-sm font-semibold transition ${saveCategory === "expenses" ? "bg-orange-500 text-white shadow" : "text-muted-foreground hover:bg-muted"}`}
                >
                  📦 مشتريات
                </button>
                <Button
                  className={`gap-2 mr-1 text-white ${saveCategory === "sales" ? "bg-emerald-600 hover:bg-emerald-700" : "bg-orange-500 hover:bg-orange-600"}`}
                  onClick={handleSaveToDB}
                  disabled={isLoading}
                  data-testid="button-save-to-db"
                >
                  {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
                  حفظ في الشركة
                </Button>
              </div>
              {/* Subcategory dropdown — only for expenses */}
              {saveCategory === "expenses" && (
                <Select value={expensesSubcategory} onValueChange={setExpensesSubcategory}>
                  <SelectTrigger className="h-8 text-xs border-orange-200 bg-orange-50 text-orange-800 focus:ring-orange-400" dir="rtl">
                    <SelectValue placeholder="التصنيف الفرعي للمشتريات (اختياري)..." />
                  </SelectTrigger>
                  <SelectContent dir="rtl">
                    {[
                      { value: "rent",           label: "🏢 إيجار" },
                      { value: "salaries",       label: "👥 رواتب" },
                      { value: "shop_expenses",  label: "🏪 مصاريف متجر" },
                      { value: "item",           label: "📦 بضاعة" },
                      { value: "fuel",           label: "⛽ وقود" },
                      { value: "purchases",      label: "🛒 مشتريات عامة" },
                      { value: "maintenance",    label: "🔧 صيانة" },
                      { value: "electricity",    label: "💡 كهرباء" },
                      { value: "government",     label: "🏛️ حكومي" },
                      { value: "other_expenses", label: "📋 مصاريف أخرى" },
                    ].map((s) => (
                      <SelectItem key={s.value} value={s.value}>{s.label}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            </div>
          )}
          <Button variant="outline" className="gap-2 border-red-200 text-red-700 hover:bg-red-50" onClick={exportPDF} disabled={isLoading}>
            {exporting === "pdf" ? <Loader2 className="h-4 w-4 animate-spin" /> : <FileDown className="h-4 w-4" />} PDF
          </Button>
          <Button variant="outline" className="gap-2 border-blue-200 text-blue-700 hover:bg-blue-50" onClick={exportImage} disabled={isLoading}>
            {exporting === "image" ? <Loader2 className="h-4 w-4 animate-spin" /> : <ImageIcon className="h-4 w-4" />} PNG
          </Button>
          <Button variant="outline" className="gap-2 border-indigo-200 text-indigo-700 hover:bg-indigo-50" onClick={exportWord} disabled={isLoading}>
            {exporting === "word" ? <Loader2 className="h-4 w-4 animate-spin" /> : <FileType2 className="h-4 w-4" />} Word
          </Button>
        </div>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
        {/* ── Form ── */}
        <div className="space-y-4">
          <Form {...form}>
            {/* Document Type */}
            <Card className="border-slate-200 bg-slate-50/60">
              <CardContent className="pt-4 pb-3">
                <div className="flex items-center gap-3 flex-wrap">
                  <div className="flex items-center gap-1.5 text-sm font-medium text-slate-700">
                    <FileText className="h-4 w-4" />
                    نوع المستند
                  </div>
                  <FormField control={form.control} name="docType" render={({ field }) => (
                    <div className="flex gap-1 flex-wrap">
                      {DOC_TYPES.map((dt) => (
                        <button
                          key={dt.value}
                          type="button"
                          onClick={() => field.onChange(dt.value)}
                          className={`px-3 py-1.5 rounded-lg text-sm font-medium transition border ${field.value === dt.value ? "bg-slate-800 text-white border-slate-800" : "bg-white text-slate-600 border-slate-200 hover:border-slate-400"}`}
                        >
                          <span className="font-semibold">{dt.label}</span>
                          <span className="text-xs opacity-70 mr-1">/ {dt.labelAr}</span>
                        </button>
                      ))}
                    </div>
                  )} />
                </div>
              </CardContent>
            </Card>

            {/* Language Toggle */}
            <Card className="border-blue-100 bg-blue-50/40">
              <CardContent className="pt-4 pb-3">
                <div className="flex items-center gap-3 flex-wrap">
                  <div className="flex items-center gap-1.5 text-sm font-medium text-blue-800">
                    <Languages className="h-4 w-4" />
                    لغة الفاتورة
                  </div>
                  <FormField control={form.control} name="lang" render={({ field }) => (
                    <div className="flex gap-1">
                      {(["ar", "both", "en"] as Lang[]).map((l) => (
                        <button
                          key={l}
                          type="button"
                          onClick={() => field.onChange(l)}
                          className={`px-3 py-1 rounded-full text-sm font-medium transition border ${field.value === l ? "bg-blue-600 text-white border-blue-600" : "bg-white text-slate-600 border-slate-200 hover:border-blue-300"}`}
                        >
                          {l === "ar" ? "عربي فقط" : l === "en" ? "English Only" : "ثنائي / Bilingual"}
                        </button>
                      ))}
                    </div>
                  )} />
                </div>
              </CardContent>
            </Card>

            {/* Company */}
            <Card>
              <CardHeader className="pb-3">
                <CardTitle className="text-sm font-semibold flex items-center gap-2"><FileText className="h-4 w-4" />بيانات شركتك / Company Info</CardTitle>
              </CardHeader>
              <CardContent className="space-y-3">
                <div className="space-y-1.5">
                  <Label className="text-xs text-muted-foreground flex items-center gap-1.5">
                    اللوجو / Logo
                    {logo && logo === projectFull?.logoUrl && (
                      <span className="text-[9px] bg-primary/10 text-primary border border-primary/20 rounded px-1.5 py-0.5 font-medium">من بيانات الشركة</span>
                    )}
                  </Label>
                  {logo ? (
                    <div className="flex items-center gap-3">
                      <img src={logo} alt="logo" className="h-16 w-auto max-w-[140px] object-contain rounded border p-1" />
                      <Button type="button" variant="ghost" size="sm" className="text-destructive h-7"
                        onClick={() => { setLogo(null); if (fileInputRef.current) fileInputRef.current.value = ""; }}>
                        <X className="h-3.5 w-3.5 mr-1" /> حذف
                      </Button>
                    </div>
                  ) : (
                    <div className="border-2 border-dashed rounded-lg p-4 text-center cursor-pointer hover:bg-muted/30 transition" onClick={() => fileInputRef.current?.click()}>
                      <Upload className="h-6 w-6 text-muted-foreground mx-auto mb-1" />
                      <p className="text-xs text-muted-foreground">انقر لرفع اللوجو / Click to upload (PNG / JPG / SVG)</p>
                      <input ref={fileInputRef} type="file" accept="image/*" className="hidden" onChange={handleLogoUpload} />
                    </div>
                  )}
                </div>
                {/* Header Color Picker */}
                <div className="space-y-1.5" dir="rtl">
                  <Label className="text-xs text-muted-foreground">لون الهيدر / Header Color</Label>
                  <div className="flex items-center gap-2 flex-wrap">
                    {[
                      { color: "#1e293b", label: "أسود" },
                      { color: "#1d4ed8", label: "أزرق" },
                      { color: "#15803d", label: "أخضر" },
                      { color: "#b91c1c", label: "أحمر" },
                      { color: "#7c3aed", label: "بنفسجي" },
                      { color: "#c2410c", label: "برتقالي" },
                      { color: "#0e7490", label: "سماوي" },
                      { color: "#be185d", label: "وردي" },
                    ].map(({ color, label }) => (
                      <button
                        key={color}
                        type="button"
                        title={label}
                        onClick={() => setHeaderColor(color)}
                        className="w-7 h-7 rounded-full border-2 transition-all hover:scale-110 focus:outline-none"
                        style={{
                          background: color,
                          borderColor: headerColor === color ? "#fff" : "transparent",
                          boxShadow: headerColor === color ? `0 0 0 2px ${color}` : "none",
                        }}
                      />
                    ))}
                    <label className="relative cursor-pointer" title="لون مخصص">
                      <div
                        className="w-7 h-7 rounded-full border-2 border-dashed border-slate-300 flex items-center justify-center overflow-hidden hover:scale-110 transition-all"
                        style={{ background: headerColor }}
                      >
                        <span className="text-[9px] text-white font-bold drop-shadow">+</span>
                      </div>
                      <input
                        type="color"
                        value={headerColor}
                        onChange={(e) => setHeaderColor(e.target.value)}
                        className="absolute inset-0 opacity-0 w-full h-full cursor-pointer"
                      />
                    </label>
                    <span className="text-xs text-muted-foreground font-mono">{headerColor}</span>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <FormField control={form.control} name="companyName" render={({ field }) => (
                    <FormItem>
                      <FormLabel className="text-xs">اسم الشركة (عربي) *</FormLabel>
                      <FormControl><Input {...field} dir="rtl" placeholder="اسم الشركة" /></FormControl>
                      <FormMessage />
                    </FormItem>
                  )} />
                  <FormField control={form.control} name="companyNameEn" render={({ field }) => (
                    <FormItem>
                      <FormLabel className="text-xs">Company Name (EN)</FormLabel>
                      <FormControl><Input {...field} dir="ltr" placeholder="Company name" /></FormControl>
                    </FormItem>
                  )} />
                  <FormField control={form.control} name="companyTrn" render={({ field }) => (
                    <FormItem>
                      <FormLabel className="text-xs">TRN / الرقم الضريبي</FormLabel>
                      <FormControl><Input {...field} placeholder="100123456700003" /></FormControl>
                    </FormItem>
                  )} />
                  <FormField control={form.control} name="companyPhone" render={({ field }) => (
                    <FormItem>
                      <FormLabel className="text-xs">الهاتف / Phone</FormLabel>
                      <FormControl><Input {...field} placeholder="+971 50 000 0000" /></FormControl>
                    </FormItem>
                  )} />
                  <FormField control={form.control} name="companyEmail" render={({ field }) => (
                    <FormItem className="col-span-2">
                      <FormLabel className="text-xs">البريد الإلكتروني / Email</FormLabel>
                      <FormControl><Input {...field} placeholder="info@gr.ae" /></FormControl>
                    </FormItem>
                  )} />
                  <FormField control={form.control} name="companyAddress" render={({ field }) => (
                    <FormItem>
                      <FormLabel className="text-xs">العنوان (عربي)</FormLabel>
                      <FormControl><Textarea {...field} dir="rtl" rows={2} placeholder="دبي، الإمارات" /></FormControl>
                    </FormItem>
                  )} />
                  <FormField control={form.control} name="companyAddressEn" render={({ field }) => (
                    <FormItem>
                      <FormLabel className="text-xs">Address (EN)</FormLabel>
                      <FormControl><Textarea {...field} dir="ltr" rows={2} placeholder="Dubai, UAE" /></FormControl>
                    </FormItem>
                  )} />
                </div>
              </CardContent>
            </Card>

            {/* Invoice Meta */}
            <Card>
              <CardHeader className="pb-3"><CardTitle className="text-sm font-semibold">بيانات الفاتورة / Invoice Details</CardTitle></CardHeader>
              <CardContent>
                <div className="grid grid-cols-2 gap-3">
                  <FormField control={form.control} name="invoiceNumber" render={({ field }) => (
                    <FormItem>
                      <FormLabel className="text-xs">رقم الفاتورة / Invoice No. *</FormLabel>
                      <FormControl><Input {...field} placeholder="INV-2026-0001" /></FormControl>
                      <FormMessage />
                    </FormItem>
                  )} />
                  <FormField control={form.control} name="currency" render={({ field }) => (
                    <FormItem>
                      <FormLabel className="text-xs">العملة / Currency</FormLabel>
                      <Select value={field.value} onValueChange={field.onChange}>
                        <SelectTrigger><SelectValue /></SelectTrigger>
                        <SelectContent>{CURRENCIES.map((c) => <SelectItem key={c} value={c}>{c}</SelectItem>)}</SelectContent>
                      </Select>
                    </FormItem>
                  )} />
                  <FormField control={form.control} name="invoiceDate" render={({ field }) => (
                    <FormItem>
                      <FormLabel className="text-xs">التاريخ / Date *</FormLabel>
                      <FormControl><Input type="date" {...field} /></FormControl>
                      <FormMessage />
                    </FormItem>
                  )} />
                  <FormField control={form.control} name="dueDate" render={({ field }) => (
                    <FormItem>
                      <FormLabel className="text-xs">الاستحقاق / Due Date</FormLabel>
                      <FormControl><Input type="date" {...field} /></FormControl>
                    </FormItem>
                  )} />
                </div>
              </CardContent>
            </Card>

            {/* Client */}
            <Card>
              <CardHeader className="pb-3">
                <CardTitle className="text-sm font-semibold">بيانات العميل / المورد — Client / Supplier</CardTitle>
              </CardHeader>
              <CardContent>
                {/* ── Customer selector (from project customers list) ── */}
                {projectId && projectCustomers.length > 0 && saveCategory === "sales" && (
                  <div className="mb-3 space-y-1.5 p-3 rounded-lg border border-emerald-200 bg-emerald-50/60">
                    <Label className="text-xs font-semibold text-emerald-700 flex items-center gap-1.5">
                      <svg className="h-3.5 w-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg>
                      اختر من عملاء الشركة
                    </Label>
                    <Select
                      value={selectedCustomerId ? String(selectedCustomerId) : "__none__"}
                      onValueChange={(val) => {
                        if (val === "__none__") {
                          setSelectedCustomerId(null);
                          form.setValue("clientName", "");
                          form.setValue("clientNameEn", "");
                          form.setValue("clientTrn", "");
                          form.setValue("clientPhone", "");
                          form.setValue("clientAddress", "");
                          form.setValue("clientAddressEn", "");
                          return;
                        }
                        const cust = projectCustomers.find((c) => String(c.id) === val);
                        if (!cust) return;
                        setSelectedCustomerId(cust.id);
                        form.setValue("clientName", cust.nameAr || "");
                        form.setValue("clientNameEn", cust.nameEn || "");
                        form.setValue("clientTrn", cust.trn || "");
                        form.setValue("clientPhone", cust.phone || "");
                        form.setValue("clientAddress", cust.address || "");
                        form.setValue("clientAddressEn", cust.addressEn || "");
                      }}
                    >
                      <SelectTrigger className="h-9 text-sm border-emerald-300 bg-white focus:ring-emerald-400">
                        <SelectValue placeholder="اختر عميلاً من القائمة المحفوظة..." />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="__none__">— عميل جديد —</SelectItem>
                        {projectCustomers.map((c) => (
                          <SelectItem key={c.id} value={String(c.id)}>
                            {c.nameAr}{c.nameEn ? ` / ${c.nameEn}` : ""}{c.trn ? ` — ${c.trn}` : ""}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    {!selectedCustomerId && (
                      <p className="text-[11px] text-emerald-600 flex items-center gap-1">
                        <span>✦</span> عميل جديد سيُحفظ تلقائياً في قائمة العملاء
                      </p>
                    )}
                  </div>
                )}

                {/* Quick-fill from registered companies — dropdown */}
                <div className="mb-4 space-y-1.5">
                  <Label className="text-xs text-muted-foreground flex items-center gap-1.5">
                    <Building2 className="h-3.5 w-3.5" />
                    اختر من الشركات
                  </Label>
                  <Select
                    value={selectedClientProjectId ? String(selectedClientProjectId) : "__none__"}
                    onValueChange={(val) => {
                      if (val === "__none__") {
                        setSelectedClientProjectId(null);
                        form.setValue("clientName", "");
                        form.setValue("clientNameEn", "");
                        form.setValue("clientTrn", "");
                        form.setValue("clientPhone", "");
                        form.setValue("clientAddress", "");
                        form.setValue("clientAddressEn", "");
                        return;
                      }
                      const cp = clientProjectOptions.find((p) => String(p.id) === val);
                      if (!cp) return;
                      setSelectedClientProjectId(cp.id);
                      form.setValue("clientName", cp.name);
                      form.setValue("clientNameEn", cp.businessType || "");
                      form.setValue("clientTrn", cp.trn || "");
                      form.setValue("clientPhone", cp.phone || "");
                      form.setValue("clientAddress", cp.address || "");
                      form.setValue("clientAddressEn", "");
                    }}
                  >
                    <SelectTrigger className="h-9 text-sm">
                      <SelectValue placeholder="اختر شركة لملء البيانات تلقائياً..." />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="__none__">— بدون اختيار —</SelectItem>
                      {clientProjectOptions.map((cp) => (
                        <SelectItem key={cp.id} value={String(cp.id)}>
                          {cp.name}{cp.trn ? ` — ${cp.trn}` : ""}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  {selectedClientProjectId && saveCategory === "sales" && (
                    <p className="text-[11px] text-emerald-600 font-medium flex items-center gap-1 pt-0.5">
                      <span>✓</span> سيتم تسجيلها تلقائياً كمصروف عند هذا العميل
                    </p>
                  )}
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <FormField control={form.control} name="clientName" render={({ field }) => (
                    <FormItem>
                      <FormLabel className="text-xs">الاسم (عربي) *</FormLabel>
                      <FormControl><Input {...field} dir="rtl" placeholder="اسم العميل" /></FormControl>
                      <FormMessage />
                    </FormItem>
                  )} />
                  <FormField control={form.control} name="clientNameEn" render={({ field }) => (
                    <FormItem>
                      <FormLabel className="text-xs">Name (EN)</FormLabel>
                      <FormControl><Input {...field} dir="ltr" placeholder="Client name" /></FormControl>
                    </FormItem>
                  )} />
                  <FormField control={form.control} name="clientTrn" render={({ field }) => (
                    <FormItem>
                      <FormLabel className="text-xs">TRN / الرقم الضريبي</FormLabel>
                      <FormControl><Input {...field} placeholder="100..." /></FormControl>
                    </FormItem>
                  )} />
                  <FormField control={form.control} name="clientPhone" render={({ field }) => (
                    <FormItem>
                      <FormLabel className="text-xs">الهاتف / Phone</FormLabel>
                      <FormControl><Input {...field} placeholder="+971..." /></FormControl>
                    </FormItem>
                  )} />
                  <FormField control={form.control} name="clientAddress" render={({ field }) => (
                    <FormItem>
                      <FormLabel className="text-xs">العنوان (عربي)</FormLabel>
                      <FormControl><Textarea {...field} dir="rtl" rows={2} placeholder="المدينة، الدولة" /></FormControl>
                    </FormItem>
                  )} />
                  <FormField control={form.control} name="clientAddressEn" render={({ field }) => (
                    <FormItem>
                      <FormLabel className="text-xs">Address (EN)</FormLabel>
                      <FormControl><Textarea {...field} dir="ltr" rows={2} placeholder="City, Country" /></FormControl>
                    </FormItem>
                  )} />
                </div>
              </CardContent>
            </Card>

            {/* Items */}
            <Card>
              <CardHeader className="pb-3 flex flex-row items-center justify-between">
                <CardTitle className="text-sm font-semibold">البنود / Line Items</CardTitle>
                <Button type="button" size="sm" variant="outline" className="h-7 gap-1 text-xs"
                  onClick={() => append({ description: "", descriptionEn: "", quantity: 1, unitPrice: 0, vatRate: 5 })}>
                  <Plus className="h-3.5 w-3.5" /> إضافة / Add
                </Button>
              </CardHeader>
              <CardContent className="space-y-3">
                {fields.map((field, index) => {
                  const item = watchedValues.items?.[index] as { quantity: number; unitPrice: number; vatRate: number } | undefined;
                  const { subtotal } = calcItem(item || { quantity: 0, unitPrice: 0, vatRate: 0 });
                  return (
                    <div key={field.id} className="border rounded-lg p-3 space-y-2 bg-muted/20">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-medium text-muted-foreground">بند {index + 1} / Item {index + 1}</span>
                        {fields.length > 1 && (
                          <Button type="button" variant="ghost" size="icon" className="h-6 w-6 text-destructive" onClick={() => remove(index)}>
                            <Trash2 className="h-3.5 w-3.5" />
                          </Button>
                        )}
                      </div>
                      <div className="grid grid-cols-2 gap-2">
                        <FormField control={form.control} name={`items.${index}.description`} render={({ field }) => (
                          <FormItem>
                            <FormLabel className="text-[10px] text-muted-foreground">الوصف (عربي) *</FormLabel>
                            <FormControl><Input {...field} dir="rtl" placeholder="وصف الخدمة" className="text-sm" /></FormControl>
                            <FormMessage />
                          </FormItem>
                        )} />
                        <FormField control={form.control} name={`items.${index}.descriptionEn`} render={({ field }) => (
                          <FormItem>
                            <FormLabel className="text-[10px] text-muted-foreground">Description (EN)</FormLabel>
                            <FormControl><Input {...field} dir="ltr" placeholder="Service description" className="text-sm" /></FormControl>
                          </FormItem>
                        )} />
                      </div>
                      <div className="grid grid-cols-4 gap-2">
                        <FormField control={form.control} name={`items.${index}.quantity`} render={({ field }) => (
                          <FormItem>
                            <FormLabel className="text-[10px] text-muted-foreground">الكمية / Qty</FormLabel>
                            <FormControl><Input type="number" step="0.001" {...field} className="text-sm h-8" /></FormControl>
                          </FormItem>
                        )} />
                        <FormField control={form.control} name={`items.${index}.unitPrice`} render={({ field }) => (
                          <FormItem>
                            <FormLabel className="text-[10px] text-muted-foreground">السعر / Price</FormLabel>
                            <FormControl><Input type="number" step="0.01" {...field} className="text-sm h-8" /></FormControl>
                          </FormItem>
                        )} />
                        <FormField control={form.control} name={`items.${index}.vatRate`} render={({ field }) => (
                          <FormItem>
                            <FormLabel className="text-[10px] text-muted-foreground">ضريبة / VAT %</FormLabel>
                            <FormControl><Input type="number" step="0.1" {...field} className="text-sm h-8" /></FormControl>
                          </FormItem>
                        )} />
                        <div>
                          <p className="text-[10px] text-muted-foreground mb-1.5">الإجمالي / Total</p>
                          <div className="h-8 flex items-center text-sm font-semibold text-primary">{fmt(subtotal)}</div>
                        </div>
                      </div>
                    </div>
                  );
                })}
                <div className="border rounded-lg p-3 bg-muted/30 space-y-1.5 text-sm">
                  <div className="flex justify-between text-muted-foreground">
                    <span>{lbl("subtotal", lang)}</span>
                    <span className="font-mono">{fmt(totals.subtotal)} {currency}</span>
                  </div>
                  <div className="flex justify-between text-muted-foreground">
                    <span>{lbl("vatAmt", lang)}</span>
                    <span className="font-mono">{fmt(totals.vat)} {currency}</span>
                  </div>
                  <Separator />
                  <div className="flex justify-between font-bold text-base">
                    <span>{lbl("grandTotal", lang)}</span>
                    <span className="font-mono text-primary">{fmt(totals.total)} {currency}</span>
                  </div>
                </div>
              </CardContent>
            </Card>

            {/* Notes */}
            <Card>
              <CardHeader className="pb-3"><CardTitle className="text-sm font-semibold">ملاحظات / Notes</CardTitle></CardHeader>
              <CardContent>
                <div className="grid grid-cols-2 gap-3">
                  <FormField control={form.control} name="notes" render={({ field }) => (
                    <FormItem>
                      <FormLabel className="text-xs">ملاحظات (عربي)</FormLabel>
                      <FormControl><Textarea {...field} dir="rtl" rows={3} placeholder="شروط الدفع، ملاحظات..." /></FormControl>
                    </FormItem>
                  )} />
                  <FormField control={form.control} name="notesEn" render={({ field }) => (
                    <FormItem>
                      <FormLabel className="text-xs">Notes (EN)</FormLabel>
                      <FormControl><Textarea {...field} dir="ltr" rows={3} placeholder="Payment terms, notes..." /></FormControl>
                    </FormItem>
                  )} />
                </div>
              </CardContent>
            </Card>
            {/* Stamp & Signature */}
            <Card className="border-slate-200">
              <CardHeader className="pb-3">
                <CardTitle className="text-sm font-semibold flex items-center gap-2">
                  <ImageIcon className="h-4 w-4" />الختم والتوقيع / Stamp & Signature
                </CardTitle>
              </CardHeader>
              <CardContent>
                <div className="grid grid-cols-2 gap-4">
                  {/* Signature */}
                  <div className="space-y-1.5">
                    <Label className="text-xs text-muted-foreground flex items-center gap-1.5">
                      التوقيع / Signature
                      {signature && signature === projectFull?.signatureUrl && (
                        <span className="text-[9px] bg-primary/10 text-primary border border-primary/20 rounded px-1.5 py-0.5 font-medium">من بيانات الشركة</span>
                      )}
                    </Label>
                    {signature ? (
                      <div className="flex items-center gap-2">
                        <img src={signature} alt="signature" className="h-14 w-auto max-w-[120px] object-contain rounded border p-1" />
                        <Button type="button" variant="ghost" size="sm" className="text-destructive h-7"
                          onClick={() => { setSignature(null); if (signatureInputRef.current) signatureInputRef.current.value = ""; }}>
                          <X className="h-3.5 w-3.5 mr-1" /> حذف
                        </Button>
                      </div>
                    ) : (
                      <div className="border-2 border-dashed rounded-lg p-3 text-center cursor-pointer hover:bg-muted/30 transition" onClick={() => signatureInputRef.current?.click()}>
                        <Upload className="h-5 w-5 text-muted-foreground mx-auto mb-1" />
                        <p className="text-[10px] text-muted-foreground">انقر لرفع التوقيع</p>
                        <input ref={signatureInputRef} type="file" accept="image/*" className="hidden" onChange={handleSignatureUpload} />
                      </div>
                    )}
                  </div>
                  {/* Stamp */}
                  <div className="space-y-1.5">
                    <Label className="text-xs text-muted-foreground flex items-center gap-1.5">
                      الختم / Stamp
                      {stamp && stamp === projectFull?.stampUrl && (
                        <span className="text-[9px] bg-primary/10 text-primary border border-primary/20 rounded px-1.5 py-0.5 font-medium">من بيانات الشركة</span>
                      )}
                    </Label>
                    {stamp ? (
                      <div className="flex items-center gap-2">
                        <img src={stamp} alt="stamp" className="h-14 w-auto max-w-[80px] object-contain rounded border p-1" />
                        <Button type="button" variant="ghost" size="sm" className="text-destructive h-7"
                          onClick={() => { setStamp(null); if (stampInputRef.current) stampInputRef.current.value = ""; }}>
                          <X className="h-3.5 w-3.5 mr-1" /> حذف
                        </Button>
                      </div>
                    ) : (
                      <div className="border-2 border-dashed rounded-lg p-3 text-center cursor-pointer hover:bg-muted/30 transition" onClick={() => stampInputRef.current?.click()}>
                        <Upload className="h-5 w-5 text-muted-foreground mx-auto mb-1" />
                        <p className="text-[10px] text-muted-foreground">انقر لرفع الختم</p>
                        <input ref={stampInputRef} type="file" accept="image/*" className="hidden" onChange={handleStampUpload} />
                      </div>
                    )}
                  </div>
                </div>
              </CardContent>
            </Card>
          </Form>
        </div>

        {/* ── Live Preview ── */}
        <div className="xl:sticky xl:top-4 xl:self-start">
          <div className="rounded-xl border shadow-sm overflow-hidden bg-white">
            <div className="bg-muted/30 px-4 py-2 border-b flex items-center justify-between gap-2 flex-wrap">
              {/* Template selector */}
              <div className="flex items-center gap-1 rounded-lg border bg-white p-0.5 shrink-0">
                <button
                  type="button"
                  onClick={() => setTemplate("1")}
                  className={`px-3 py-1 rounded-md text-xs font-semibold transition-all ${template === "1" ? "bg-primary text-white shadow-sm" : "text-muted-foreground hover:text-foreground"}`}
                >
                  القالب 1
                </button>
                <button
                  type="button"
                  onClick={() => setTemplate("2")}
                  className={`px-3 py-1 rounded-md text-xs font-semibold transition-all ${template === "2" ? "bg-primary text-white shadow-sm" : "text-muted-foreground hover:text-foreground"}`}
                >
                  القالب 2
                </button>
              </div>
              <span className="text-xs text-muted-foreground hidden sm:inline">
                {template === "1" ? (lang === "ar" ? "عربي" : lang === "en" ? "English" : "ثنائي / Bilingual") : "Traditional English"}
              </span>
              <div className="flex gap-1 mr-auto">
                <Button size="sm" variant="ghost" className="h-6 gap-1 text-xs text-red-600" onClick={exportPDF} disabled={isLoading}>
                  {exporting === "pdf" ? <Loader2 className="h-3 w-3 animate-spin" /> : <FileDown className="h-3 w-3" />} PDF
                </Button>
                <Button size="sm" variant="ghost" className="h-6 gap-1 text-xs text-blue-600" onClick={exportImage} disabled={isLoading}>
                  {exporting === "image" ? <Loader2 className="h-3 w-3 animate-spin" /> : <ImageIcon className="h-3 w-3" />} PNG
                </Button>
                <Button size="sm" variant="ghost" className="h-6 gap-1 text-xs text-indigo-600" onClick={exportWord} disabled={isLoading}>
                  {exporting === "word" ? <Loader2 className="h-3 w-3 animate-spin" /> : <FileType2 className="h-3 w-3" />} Word
                </Button>
              </div>
            </div>
            <div className="overflow-auto bg-gray-100 p-4">
              <div className="mx-auto" style={{ width: "fit-content" }}>
                {template === "2"
                  ? <InvoiceDocument2 v={watchedValues} logo={logo} stamp={stamp} signature={signature} totals={totals} />
                  : <InvoiceDocument v={watchedValues} logo={logo} stamp={stamp} signature={signature} totals={totals} lang={lang} docType={docType} headerColor={headerColor} />
                }
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
