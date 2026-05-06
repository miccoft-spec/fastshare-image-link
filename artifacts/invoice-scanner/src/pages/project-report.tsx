import { useState, useRef } from "react";
import { useParams, useLocation } from "wouter";
import { useGetProject, getGetProjectQueryKey, listInvoices } from "@workspace/api-client-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Skeleton } from "@/components/ui/skeleton";
import { Separator } from "@/components/ui/separator";
import {
  ArrowLeft, Download, FileText, Loader2, TrendingDown, TrendingUp,
  Receipt, AlertCircle, Calculator, FileSpreadsheet,
} from "lucide-react";
import { useToast } from "@/hooks/use-toast";
import * as XLSX from "xlsx";
import jsPDF from "jspdf";
import html2canvas from "html2canvas";

const CURRENT_YEAR = new Date().getFullYear();
const YEAR_OPTIONS = Array.from({ length: CURRENT_YEAR - 2019 }, (_, i) => CURRENT_YEAR - i);

type CategoryFilter = "all" | "expenses" | "sales";

interface InvoiceRow {
  id: number;
  internalNumber: string;
  supplier: string;
  trn: string | null;
  date: string | null;
  total: number;
  vat: number;
  currency: string;
  year: number;
  category: string | null;
}

interface YearSummary {
  year: number;
  count: number;
  totalVat: number;
  totalAmount: number;
}

interface VatReport {
  periodFrom: string;
  periodTo: string;
  sales:          { count: number; totalExVat: number; vatAmount: number; };
  purchases:      { count: number; totalExVat: number; vatAmount: number; };
  salesZero:      { count: number; total: number; };
  purchasesZero:  { count: number; total: number; };
  netVat: number;
  invoices: InvoiceRow[];
}

export default function ProjectReport() {
  const params = useParams<{ id: string }>();
  const projectId = Number(params.id);
  const [, setLocation] = useLocation();
  const { toast } = useToast();
  const printRef = useRef<HTMLDivElement>(null);

  const [yearFilter, setYearFilter] = useState<string>("all");
  const [categoryFilter, setCategoryFilter] = useState<CategoryFilter>("all");
  const [loading, setLoading] = useState(false);
  const [invoices, setInvoices] = useState<InvoiceRow[] | null>(null);
  const [fetched, setFetched] = useState(false);
  const [pdfLoading, setPdfLoading] = useState(false);
  const [vatPdfLoading, setVatPdfLoading] = useState(false);
  const vatReportRef = useRef<HTMLDivElement>(null);

  // VAT Report state
  const today = new Date().toISOString().slice(0, 10);
  const quarterStart = (() => {
    const d = new Date(); const q = Math.floor(d.getMonth() / 3);
    return new Date(d.getFullYear(), q * 3, 1).toISOString().slice(0, 10);
  })();
  const [vatDateFrom, setVatDateFrom] = useState<string>(quarterStart);
  const [vatDateTo, setVatDateTo]     = useState<string>(today);
  const [vatLoading, setVatLoading]   = useState(false);
  const [vatReport, setVatReport]     = useState<VatReport | null>(null);

  const { data: project } = useGetProject(
    projectId,
    { query: { queryKey: getGetProjectQueryKey(projectId) } }
  );

  const fetchInvoices = async () => {
    setLoading(true);
    try {
      const params: Record<string, unknown> = { projectId, limit: 9999, page: 1 };
      if (yearFilter !== "all") params.year = Number(yearFilter);
      if (categoryFilter !== "all") params.category = categoryFilter;

      const res = await listInvoices(params as Parameters<typeof listInvoices>[0]);
      setInvoices((res.invoices ?? []) as InvoiceRow[]);
      setFetched(true);
    } catch {
      toast({ title: "خطأ في جلب البيانات", variant: "destructive" });
    } finally {
      setLoading(false);
    }
  };

  const generateVatReport = async () => {
    if (!vatDateFrom || !vatDateTo) {
      toast({ title: "اختر الفترة", description: "حدد تاريخ البداية والنهاية", variant: "destructive" });
      return;
    }
    setVatLoading(true);
    try {
      const res = await listInvoices({ projectId, limit: 9999, page: 1 } as Parameters<typeof listInvoices>[0]);
      const all = (res.invoices ?? []) as InvoiceRow[];
      const inRange = all.filter((inv) => {
        if (!inv.date) return false;
        return inv.date >= vatDateFrom && inv.date <= vatDateTo;
      });
      const salesInvs      = inRange.filter((i) => i.category === "sales");
      const purchaseInvs   = inRange.filter((i) => i.category === "expenses");
      const salesZeroInvs  = salesInvs.filter((i) => i.vat === 0);
      const purchZeroInvs  = purchaseInvs.filter((i) => i.vat === 0);
      const sumVat  = (arr: InvoiceRow[]) => arr.reduce((s, i) => s + i.vat, 0);
      const sumExVat = (arr: InvoiceRow[]) => arr.reduce((s, i) => s + (i.total - i.vat), 0);
      const sumTotal = (arr: InvoiceRow[]) => arr.reduce((s, i) => s + i.total, 0);
      const outputVat = sumVat(salesInvs);
      const inputVat  = sumVat(purchaseInvs);
      setVatReport({
        periodFrom:     vatDateFrom,
        periodTo:       vatDateTo,
        sales:          { count: salesInvs.length,     totalExVat: sumExVat(salesInvs),     vatAmount: outputVat },
        purchases:      { count: purchaseInvs.length,  totalExVat: sumExVat(purchaseInvs),  vatAmount: inputVat  },
        salesZero:      { count: salesZeroInvs.length,  total: sumTotal(salesZeroInvs)  },
        purchasesZero:  { count: purchZeroInvs.length,  total: sumTotal(purchZeroInvs)  },
        netVat:         outputVat - inputVat,
        invoices:       inRange,
      });
    } catch {
      toast({ title: "خطأ في جلب البيانات", variant: "destructive" });
    } finally {
      setVatLoading(false);
    }
  };

  const exportVatExcel = () => {
    if (!vatReport) return;
    const wb = XLSX.utils.book_new();
    const fmt = (n: number) => +n.toFixed(2);

    /* ── Sheet 1: ملخص الضريبة ── */
    const summaryRows = [
      { "البند": "الفترة من",            "القيمة": vatReport.periodFrom },
      { "البند": "الفترة إلى",           "القيمة": vatReport.periodTo  },
      { "البند": "",                     "القيمة": "" },
      { "البند": "▶ المبيعات (بضريبة)",  "القيمة": "" },
      { "البند": "عدد فواتير المبيعات",  "القيمة": vatReport.sales.count },
      { "البند": "إجمالي المبيعات (بدون ضريبة)", "القيمة": fmt(vatReport.sales.totalExVat) },
      { "البند": "ضريبة المخرجات (Output VAT)", "القيمة": fmt(vatReport.sales.vatAmount) },
      { "البند": "",                     "القيمة": "" },
      { "البند": "▶ مبيعات صفر ضريبة",  "القيمة": "" },
      { "البند": "عدد فواتير مبيعات صفر ضريبة", "القيمة": vatReport.salesZero.count },
      { "البند": "إجمالي مبيعات صفر ضريبة", "القيمة": fmt(vatReport.salesZero.total) },
      { "البند": "",                     "القيمة": "" },
      { "البند": "▶ المشتريات (بضريبة)", "القيمة": "" },
      { "البند": "عدد فواتير المشتريات", "القيمة": vatReport.purchases.count },
      { "البند": "إجمالي المشتريات (بدون ضريبة)", "القيمة": fmt(vatReport.purchases.totalExVat) },
      { "البند": "ضريبة المدخلات (Input VAT)", "القيمة": fmt(vatReport.purchases.vatAmount) },
      { "البند": "",                     "القيمة": "" },
      { "البند": "▶ مصاريف صفر ضريبة",  "القيمة": "" },
      { "البند": "عدد فواتير مصاريف صفر ضريبة", "القيمة": vatReport.purchasesZero.count },
      { "البند": "إجمالي مصاريف صفر ضريبة", "القيمة": fmt(vatReport.purchasesZero.total) },
      { "البند": "",                     "القيمة": "" },
      { "البند": "صافي الضريبة المستحقة",  "القيمة": fmt(vatReport.netVat) },
      { "البند": vatReport.netVat >= 0 ? "مستحق الدفع للهيئة" : "مبلغ مسترد", "القيمة": fmt(Math.abs(vatReport.netVat)) },
    ];
    const wsSummary = XLSX.utils.json_to_sheet(summaryRows);
    wsSummary["!cols"] = [{ wch: 38 }, { wch: 22 }];
    XLSX.utils.book_append_sheet(wb, wsSummary, "ملخص الضريبة");

    /* helper: build a detail sheet from an array of invoices + a totals row */
    const makeDetailSheet = (rows: InvoiceRow[]) => {
      const dataRows = rows.map((inv) => ({
        "رقم الفاتورة":           inv.internalNumber,
        "التاريخ":                inv.date ?? "",
        "المورد / العميل":        inv.supplier,
        "الرقم الضريبي (TRN)":   inv.trn ?? "",
        "الإجمالي بدون ضريبة":   fmt(inv.total - inv.vat),
        "ضريبة القيمة المضافة":  fmt(inv.vat),
        "الإجمالي الكامل":       fmt(inv.total),
        "العملة":                 inv.currency,
      }));

      /* totals row */
      const totalExVat = rows.reduce((s, i) => s + (i.total - i.vat), 0);
      const totalVat   = rows.reduce((s, i) => s + i.vat, 0);
      const totalAll   = rows.reduce((s, i) => s + i.total, 0);
      dataRows.push({
        "رقم الفاتورة":          `الإجمالي (${rows.length} فاتورة)`,
        "التاريخ":               "",
        "المورد / العميل":       "",
        "الرقم الضريبي (TRN)":  "",
        "الإجمالي بدون ضريبة":  fmt(totalExVat),
        "ضريبة القيمة المضافة": fmt(totalVat),
        "الإجمالي الكامل":      fmt(totalAll),
        "العملة":                "",
      });

      const ws = XLSX.utils.json_to_sheet(dataRows);
      ws["!cols"] = [{ wch: 20 }, { wch: 14 }, { wch: 30 }, { wch: 20 }, { wch: 22 }, { wch: 20 }, { wch: 18 }, { wch: 8 }];
      return ws;
    };

    /* ── Sheet 2: المبيعات (بضريبة) ── */
    const salesInvs       = vatReport.invoices.filter((i) => i.category === "sales" && i.vat > 0);
    const wsSales = makeDetailSheet(salesInvs);
    XLSX.utils.book_append_sheet(wb, wsSales, "المبيعات");

    /* ── Sheet 3: مبيعات صفر ضريبة ── */
    const salesZeroInvs   = vatReport.invoices.filter((i) => i.category === "sales" && i.vat === 0);
    const wsSalesZero = makeDetailSheet(salesZeroInvs);
    XLSX.utils.book_append_sheet(wb, wsSalesZero, "مبيعات صفر ضريبة");

    /* ── Sheet 4: المصروفات (بضريبة) ── */
    const expenseInvs     = vatReport.invoices.filter((i) => i.category === "expenses" && i.vat > 0);
    const wsExpenses = makeDetailSheet(expenseInvs);
    XLSX.utils.book_append_sheet(wb, wsExpenses, "المصروفات");

    /* ── Sheet 5: مصاريف صفر ضريبة ── */
    const expZeroInvs     = vatReport.invoices.filter((i) => i.category === "expenses" && i.vat === 0);
    const wsExpZero = makeDetailSheet(expZeroInvs);
    XLSX.utils.book_append_sheet(wb, wsExpZero, "مصاريف صفر ضريبة");

    const fileName = `${project?.name ?? "شركة"}_ضريبة_${vatReport.periodFrom}_${vatReport.periodTo}.xlsx`;
    XLSX.writeFile(wb, fileName);
    toast({ title: "تم تصدير تقرير الضريبة", description: `${salesInvs.length} مبيعات • ${expenseInvs.length} مصروفات • ${salesZeroInvs.length + expZeroInvs.length} صفر ضريبة` });
  };

  const summaryByYear = (): YearSummary[] => {
    if (!invoices) return [];
    const map: Record<number, YearSummary> = {};
    for (const inv of invoices) {
      if (!map[inv.year]) map[inv.year] = { year: inv.year, count: 0, totalVat: 0, totalAmount: 0 };
      map[inv.year].count += 1;
      map[inv.year].totalVat += inv.vat;
      map[inv.year].totalAmount += inv.total;
    }
    return Object.values(map).sort((a, b) => b.year - a.year);
  };

  const grandTotal = () => invoices?.reduce((s, i) => s + i.total, 0) ?? 0;
  const grandVat = () => invoices?.reduce((s, i) => s + i.vat, 0) ?? 0;

  const categoryLabel = (c: CategoryFilter) =>
    c === "expenses" ? "مصاريف" : c === "sales" ? "مبيعات" : "الكل";

  const handleExcelExport = () => {
    if (!invoices?.length) return;
    const wb = XLSX.utils.book_new();

    const summary = summaryByYear();
    const summaryRows = summary.map((s) => ({
      "السنة": s.year,
      "عدد الفواتير": s.count,
      "إجمالي الضريبة (VAT)": +s.totalVat.toFixed(2),
      "إجمالي المبالغ": +s.totalAmount.toFixed(2),
    }));
    summaryRows.push({
      "السنة": "الإجمالي" as unknown as number,
      "عدد الفواتير": invoices.length,
      "إجمالي الضريبة (VAT)": +grandVat().toFixed(2),
      "إجمالي المبالغ": +grandTotal().toFixed(2),
    });
    const wsSummary = XLSX.utils.json_to_sheet(summaryRows);
    wsSummary["!cols"] = [{ wch: 12 }, { wch: 16 }, { wch: 22 }, { wch: 18 }];
    XLSX.utils.book_append_sheet(wb, wsSummary, "ملخص");

    const detailRows = invoices.map((inv) => ({
      "رقم الفاتورة": inv.internalNumber,
      "التاريخ": inv.date ?? "",
      "المورد": inv.supplier,
      "الرقم الضريبي (TRN)": inv.trn ?? "",
      "ضريبة القيمة المضافة": +inv.vat.toFixed(2),
      "الإجمالي": +inv.total.toFixed(2),
      "العملة": inv.currency,
      "السنة": inv.year,
      "التصنيف": inv.category === "expenses" ? "مصاريف" : inv.category === "sales" ? "مبيعات" : "",
    }));
    const wsDetail = XLSX.utils.json_to_sheet(detailRows);
    wsDetail["!cols"] = [
      { wch: 20 }, { wch: 14 }, { wch: 30 }, { wch: 18 },
      { wch: 14 }, { wch: 14 }, { wch: 8 }, { wch: 8 }, { wch: 10 },
    ];
    XLSX.utils.book_append_sheet(wb, wsDetail, "تفاصيل الفواتير");

    const companyName = project?.name ?? "شركة";
    const yearLabel = yearFilter !== "all" ? `_${yearFilter}` : "";
    const catLabel = categoryFilter !== "all" ? `_${categoryLabel(categoryFilter)}` : "";
    XLSX.writeFile(wb, `${companyName}${yearLabel}${catLabel}_تقرير.xlsx`);
    toast({ title: "تم تصدير Excel", description: `${invoices.length} فاتورة` });
  };

  const renderOffscreenPdf = async (htmlContent: string, filename: string) => {
    const container = document.createElement("div");
    container.style.cssText = "position:fixed;left:-9999px;top:0;width:794px;font-family:'Segoe UI',Tahoma,Arial,sans-serif;direction:rtl;background:#fff;";
    container.innerHTML = htmlContent;
    document.body.appendChild(container);
    try {
      const canvas = await html2canvas(container, { scale: 2, useCORS: true, backgroundColor: "#ffffff" });
      document.body.removeChild(container);
      const pdf = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4" });
      const pageW = pdf.internal.pageSize.getWidth();
      const pageH = pdf.internal.pageSize.getHeight();
      const pageImgH = (pageH / pageW) * canvas.width;
      let srcY = 0;
      while (srcY < canvas.height) {
        const sliceH = Math.min(pageImgH, canvas.height - srcY);
        const sliceCanvas = document.createElement("canvas");
        sliceCanvas.width = canvas.width;
        sliceCanvas.height = sliceH;
        sliceCanvas.getContext("2d")!.drawImage(canvas, 0, srcY, canvas.width, sliceH, 0, 0, canvas.width, sliceH);
        if (srcY > 0) pdf.addPage();
        pdf.addImage(sliceCanvas.toDataURL("image/png"), "PNG", 0, 0, pageW, (sliceH * pageW) / canvas.width);
        srcY += pageImgH;
      }
      pdf.save(filename);
    } catch (e) {
      if (document.body.contains(container)) document.body.removeChild(container);
      throw e;
    }
  };

  const handlePdfExport = async () => {
    if (!invoices?.length) return;
    setPdfLoading(true);
    try {
      const fmtN = (n: number) => n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
      const summary = summaryByYear();
      const totalVat   = grandVat();
      const totalAmt   = grandTotal();
      const yearLabel  = yearFilter !== "all" ? yearFilter : "كل السنوات";
      const catLabel   = categoryFilter !== "all" ? categoryLabel(categoryFilter) : "الكل";

      const summaryRows = summary.map((s) => `
        <tr style="border-bottom:1px solid #f1f5f9;">
          <td style="padding:8px 10px;font-size:12px;font-weight:600;">${s.year}</td>
          <td style="padding:8px 10px;font-size:12px;text-align:center;">${s.count}</td>
          <td style="padding:8px 10px;font-size:12px;color:#ea580c;text-align:left;" dir="ltr">${fmtN(s.totalVat)}</td>
          <td style="padding:8px 10px;font-size:12px;font-weight:700;text-align:left;" dir="ltr">${fmtN(s.totalAmount)} AED</td>
        </tr>
      `).join("");

      const invRows = invoices.slice(0, 200).map((inv) => `
        <tr style="border-bottom:1px solid #f8fafc;">
          <td style="padding:6px 8px;font-size:11px;font-family:monospace;color:#6366f1;">${inv.internalNumber}</td>
          <td style="padding:6px 8px;font-size:11px;color:#64748b;">${inv.date ?? "—"}</td>
          <td style="padding:6px 8px;font-size:11px;" dir="auto">${inv.supplier}</td>
          <td style="padding:6px 8px;font-size:11px;color:#ea580c;text-align:left;" dir="ltr">${fmtN(inv.vat)}</td>
          <td style="padding:6px 8px;font-size:11px;font-weight:600;text-align:left;" dir="ltr">${fmtN(inv.total)} ${inv.currency}</td>
        </tr>
      `).join("");

      const html = `
        <div style="background:#fff;">
          <div style="background:linear-gradient(135deg,#6366f1,#4f46e5);padding:28px 36px;color:#fff;">
            <div style="display:flex;justify-content:space-between;align-items:flex-start;">
              <div>
                <div style="font-size:20px;font-weight:800;margin-bottom:4px;">${project?.name ?? "الشركة"}</div>
                <div style="font-size:13px;opacity:0.85;">التقرير المالي — ${catLabel} — ${yearLabel}</div>
              </div>
              <div style="text-align:left;font-size:12px;opacity:0.85;">
                <div>تاريخ الإصدار</div>
                <div style="font-weight:700;font-size:14px;">${new Date().toLocaleDateString("ar-SA")}</div>
              </div>
            </div>
          </div>
          <div style="padding:28px 36px;">
            <div style="display:grid;grid-template-columns:repeat(4,1fr);gap:12px;margin-bottom:24px;">
              ${[
                { label: "عدد الفواتير",           val: invoices.length,          unit: "", color: "#6366f1", bg: "#eef2ff" },
                { label: "إجمالي الضريبة (VAT)",   val: fmtN(totalVat),           unit: "AED", color: "#ea580c", bg: "#fff7ed" },
                { label: "بدون ضريبة",             val: fmtN(totalAmt - totalVat), unit: "AED", color: "#0891b2", bg: "#ecfeff" },
                { label: "الإجمالي الكامل",         val: fmtN(totalAmt),           unit: "AED", color: "#059669", bg: "#f0fdf4" },
              ].map(({ label, val, unit, color, bg }) => `
                <div style="background:${bg};border-radius:10px;padding:12px;text-align:center;border:1px solid ${color}22;">
                  <div style="font-size:10px;color:#64748b;margin-bottom:4px;">${label}</div>
                  <div style="font-size:13px;font-weight:800;color:${color};" dir="ltr">${val}${unit ? " " + unit : ""}</div>
                </div>
              `).join("")}
            </div>

            <div style="font-size:13px;font-weight:700;color:#1e293b;margin-bottom:8px;border-right:3px solid #6366f1;padding-right:8px;">ملخص سنوي</div>
            <table style="width:100%;border-collapse:collapse;border:1px solid #e2e8f0;margin-bottom:24px;">
              <thead>
                <tr style="background:#f8fafc;">
                  <th style="padding:9px 10px;font-size:11px;color:#64748b;text-align:right;border-bottom:2px solid #e2e8f0;">السنة</th>
                  <th style="padding:9px 10px;font-size:11px;color:#64748b;text-align:center;border-bottom:2px solid #e2e8f0;">عدد الفواتير</th>
                  <th style="padding:9px 10px;font-size:11px;color:#64748b;text-align:left;border-bottom:2px solid #e2e8f0;">الضريبة</th>
                  <th style="padding:9px 10px;font-size:11px;color:#64748b;text-align:left;border-bottom:2px solid #e2e8f0;">الإجمالي</th>
                </tr>
              </thead>
              <tbody>${summaryRows}</tbody>
            </table>

            <div style="font-size:13px;font-weight:700;color:#1e293b;margin-bottom:8px;border-right:3px solid #6366f1;padding-right:8px;">تفاصيل الفواتير (${Math.min(invoices.length, 200)} فاتورة)</div>
            <table style="width:100%;border-collapse:collapse;border:1px solid #e2e8f0;">
              <thead>
                <tr style="background:#f8fafc;">
                  <th style="padding:8px;font-size:11px;color:#64748b;text-align:right;border-bottom:2px solid #e2e8f0;">رقم الفاتورة</th>
                  <th style="padding:8px;font-size:11px;color:#64748b;text-align:right;border-bottom:2px solid #e2e8f0;">التاريخ</th>
                  <th style="padding:8px;font-size:11px;color:#64748b;text-align:right;border-bottom:2px solid #e2e8f0;">المورد</th>
                  <th style="padding:8px;font-size:11px;color:#64748b;text-align:left;border-bottom:2px solid #e2e8f0;">الضريبة</th>
                  <th style="padding:8px;font-size:11px;color:#64748b;text-align:left;border-bottom:2px solid #e2e8f0;">الإجمالي</th>
                </tr>
              </thead>
              <tbody>${invRows}</tbody>
            </table>
            ${invoices.length > 200 ? `<p style="font-size:11px;color:#94a3b8;margin-top:8px;text-align:center;">* يعرض أول 200 فاتورة — للحصول على الكامل استخدم تصدير Excel</p>` : ""}

            <div style="margin-top:24px;padding-top:12px;border-top:1px solid #e2e8f0;display:flex;justify-content:space-between;">
              <div style="font-size:10px;color:#94a3b8;">الطريق الذهبي للمحاسبة والضريبة</div>
              <div style="font-size:10px;color:#94a3b8;">تم الإصدار بتاريخ ${new Date().toLocaleDateString("ar-SA")}</div>
            </div>
          </div>
        </div>
      `;
      const fileLabel = `${project?.name ?? "تقرير"}_${yearFilter !== "all" ? yearFilter : "كل_السنوات"}`;
      await renderOffscreenPdf(html, `${fileLabel}.pdf`);
      toast({ title: "✓ تم تصدير PDF" });
    } catch {
      toast({ title: "فشل تصدير PDF", variant: "destructive" });
    } finally {
      setPdfLoading(false);
    }
  };

  const handleVatPdfExport = async () => {
    if (!vatReport) return;
    setVatPdfLoading(true);
    try {
      const fmtN = (n: number) => n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

      const invRows = vatReport.invoices.slice(0, 200).map((inv) => {
        const catColor = inv.category === "sales" ? "#059669" : inv.category === "expenses" ? "#dc2626" : "#64748b";
        const catLabel = inv.category === "sales" ? "مبيعات" : inv.category === "expenses" ? "مصاريف" : "—";
        return `
          <tr style="border-bottom:1px solid #f8fafc;">
            <td style="padding:6px 8px;font-size:11px;font-family:monospace;color:#6366f1;">${inv.internalNumber}</td>
            <td style="padding:6px 8px;font-size:11px;color:#64748b;">${inv.date ?? "—"}</td>
            <td style="padding:6px 8px;font-size:11px;" dir="auto">${inv.supplier}</td>
            <td style="padding:6px 8px;font-size:11px;font-weight:600;color:${catColor};">${catLabel}</td>
            <td style="padding:6px 8px;font-size:11px;color:#ea580c;text-align:left;" dir="ltr">${fmtN(inv.vat)}</td>
            <td style="padding:6px 8px;font-size:11px;font-weight:600;text-align:left;" dir="ltr">${fmtN(inv.total)} ${inv.currency}</td>
          </tr>
        `;
      }).join("");

      const html = `
        <div style="background:#fff;">
          <div style="background:linear-gradient(135deg,#d97706,#b45309);padding:28px 36px;color:#fff;">
            <div style="display:flex;justify-content:space-between;align-items:flex-start;">
              <div>
                <div style="font-size:20px;font-weight:800;margin-bottom:4px;">${project?.name ?? "الشركة"}</div>
                <div style="font-size:13px;opacity:0.85;">تقرير ضريبة القيمة المضافة (VAT)</div>
              </div>
              <div style="text-align:left;font-size:12px;opacity:0.85;">
                <div>تاريخ الإصدار</div>
                <div style="font-weight:700;font-size:14px;">${new Date().toLocaleDateString("ar-SA")}</div>
              </div>
            </div>
          </div>
          <div style="padding:28px 36px;">
            <div style="background:#fffbeb;border:1px solid #fde68a;border-radius:10px;padding:14px 18px;margin-bottom:20px;display:flex;justify-content:space-between;align-items:center;">
              <div style="font-size:13px;font-weight:700;color:#92400e;">الفترة الضريبية</div>
              <div style="font-size:14px;font-weight:800;color:#78350f;" dir="ltr">${vatReport.periodFrom} → ${vatReport.periodTo}</div>
              <div style="font-size:12px;color:#a16207;">${vatReport.invoices.length} فاتورة</div>
            </div>

            <div style="display:grid;grid-template-columns:repeat(3,1fr);gap:14px;margin-bottom:20px;">
              <div style="background:#f0fdf4;border:1px solid #bbf7d0;border-radius:10px;padding:14px;">
                <div style="font-size:11px;font-weight:700;color:#166534;margin-bottom:8px;">المبيعات (بضريبة)</div>
                <div style="font-size:11px;color:#64748b;">عدد الفواتير: <strong>${vatReport.sales.count}</strong></div>
                <div style="font-size:11px;color:#64748b;">بدون ضريبة: <strong dir="ltr">${fmtN(vatReport.sales.totalExVat)}</strong></div>
                <div style="font-size:12px;font-weight:800;color:#059669;margin-top:6px;" dir="ltr">VAT: ${fmtN(vatReport.sales.vatAmount)} AED</div>
              </div>
              <div style="background:#fef2f2;border:1px solid #fecaca;border-radius:10px;padding:14px;">
                <div style="font-size:11px;font-weight:700;color:#991b1b;margin-bottom:8px;">المشتريات (بضريبة)</div>
                <div style="font-size:11px;color:#64748b;">عدد الفواتير: <strong>${vatReport.purchases.count}</strong></div>
                <div style="font-size:11px;color:#64748b;">بدون ضريبة: <strong dir="ltr">${fmtN(vatReport.purchases.totalExVat)}</strong></div>
                <div style="font-size:12px;font-weight:800;color:#dc2626;margin-top:6px;" dir="ltr">VAT: ${fmtN(vatReport.purchases.vatAmount)} AED</div>
              </div>
              <div style="background:${vatReport.netVat >= 0 ? "#fffbeb" : "#faf5ff"};border:1px solid ${vatReport.netVat >= 0 ? "#fde68a" : "#e9d5ff"};border-radius:10px;padding:14px;">
                <div style="font-size:11px;font-weight:700;color:${vatReport.netVat >= 0 ? "#92400e" : "#6b21a8"};margin-bottom:8px;">صافي الضريبة</div>
                <div style="font-size:11px;color:#64748b;">${vatReport.netVat >= 0 ? "مستحق الدفع للهيئة" : "مبلغ مسترد"}</div>
                <div style="font-size:16px;font-weight:900;color:${vatReport.netVat >= 0 ? "#d97706" : "#7c3aed"};margin-top:6px;" dir="ltr">${fmtN(Math.abs(vatReport.netVat))} AED</div>
              </div>
            </div>

            ${(vatReport.salesZero.count > 0 || vatReport.purchasesZero.count > 0) ? `
            <div style="display:grid;grid-template-columns:repeat(2,1fr);gap:14px;margin-bottom:20px;">
              <div style="background:#f0f9ff;border:1px solid #bae6fd;border-radius:10px;padding:12px;">
                <div style="font-size:11px;font-weight:700;color:#0369a1;margin-bottom:4px;">مبيعات صفر ضريبة</div>
                <div style="font-size:11px;color:#64748b;">${vatReport.salesZero.count} فاتورة | <span dir="ltr">${fmtN(vatReport.salesZero.total)} AED</span></div>
              </div>
              <div style="background:#fdf4ff;border:1px solid #e9d5ff;border-radius:10px;padding:12px;">
                <div style="font-size:11px;font-weight:700;color:#7e22ce;margin-bottom:4px;">مصاريف صفر ضريبة</div>
                <div style="font-size:11px;color:#64748b;">${vatReport.purchasesZero.count} فاتورة | <span dir="ltr">${fmtN(vatReport.purchasesZero.total)} AED</span></div>
              </div>
            </div>` : ""}

            <div style="font-size:13px;font-weight:700;color:#1e293b;margin-bottom:8px;border-right:3px solid #d97706;padding-right:8px;">تفاصيل الفواتير (${Math.min(vatReport.invoices.length, 200)} فاتورة)</div>
            <table style="width:100%;border-collapse:collapse;border:1px solid #e2e8f0;">
              <thead>
                <tr style="background:#fffbeb;">
                  <th style="padding:8px;font-size:10px;color:#64748b;text-align:right;border-bottom:2px solid #fde68a;">رقم الفاتورة</th>
                  <th style="padding:8px;font-size:10px;color:#64748b;text-align:right;border-bottom:2px solid #fde68a;">التاريخ</th>
                  <th style="padding:8px;font-size:10px;color:#64748b;text-align:right;border-bottom:2px solid #fde68a;">المورد</th>
                  <th style="padding:8px;font-size:10px;color:#64748b;text-align:right;border-bottom:2px solid #fde68a;">التصنيف</th>
                  <th style="padding:8px;font-size:10px;color:#64748b;text-align:left;border-bottom:2px solid #fde68a;">الضريبة</th>
                  <th style="padding:8px;font-size:10px;color:#64748b;text-align:left;border-bottom:2px solid #fde68a;">الإجمالي</th>
                </tr>
              </thead>
              <tbody>${invRows}</tbody>
            </table>
            ${vatReport.invoices.length > 200 ? `<p style="font-size:11px;color:#94a3b8;margin-top:8px;text-align:center;">* يعرض أول 200 فاتورة — للكامل استخدم تصدير Excel</p>` : ""}

            <div style="margin-top:24px;padding-top:12px;border-top:1px solid #e2e8f0;display:flex;justify-content:space-between;">
              <div style="font-size:10px;color:#94a3b8;">الطريق الذهبي للمحاسبة والضريبة</div>
              <div style="font-size:10px;color:#94a3b8;">تم الإصدار بتاريخ ${new Date().toLocaleDateString("ar-SA")}</div>
            </div>
          </div>
        </div>
      `;
      await renderOffscreenPdf(html, `تقرير_ضريبة_${vatReport.periodFrom}_${vatReport.periodTo}.pdf`);
      toast({ title: "✓ تم تصدير تقرير الضريبة PDF" });
    } catch {
      toast({ title: "فشل تصدير PDF", variant: "destructive" });
    } finally {
      setVatPdfLoading(false);
    }
  };

  const summary = summaryByYear();

  return (
    <>
      <div className="space-y-6 max-w-5xl mx-auto pb-10">
        {/* Header */}
        <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
          <div className="flex items-center gap-2">
            <Button
              variant="ghost"
              size="sm"
              onClick={() => setLocation(`/projects/${projectId}`)}
              className="h-8 px-2 text-muted-foreground"
            >
              <ArrowLeft className="h-4 w-4 mr-1" />
              {project?.name ?? "الشركة"}
            </Button>
            <span className="text-muted-foreground">/</span>
            <h1 className="text-xl font-bold">التقرير المالي</h1>
          </div>
        </div>

        {/* Filters + Generate */}
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="text-base">إعدادات التقرير</CardTitle>
            <CardDescription>اختر السنة والتصنيف ثم اضغط "إنشاء التقرير"</CardDescription>
          </CardHeader>
          <CardContent>
            <div className="flex flex-wrap gap-3 items-end">
              {/* Year */}
              <div className="space-y-1">
                <p className="text-xs font-medium text-muted-foreground">السنة</p>
                <Select value={yearFilter} onValueChange={(v) => { setYearFilter(v); setFetched(false); }}>
                  <SelectTrigger className="w-32 h-9">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">كل السنوات</SelectItem>
                    {YEAR_OPTIONS.map((y) => (
                      <SelectItem key={y} value={String(y)}>{y}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              {/* Category */}
              <div className="space-y-1">
                <p className="text-xs font-medium text-muted-foreground">التصنيف</p>
                <div className="flex gap-2">
                  {(["all", "expenses", "sales"] as CategoryFilter[]).map((c) => (
                    <button
                      key={c}
                      type="button"
                      onClick={() => { setCategoryFilter(c); setFetched(false); }}
                      className={`px-3 py-2 rounded-lg border text-sm font-medium transition-all flex items-center gap-1.5 ${
                        categoryFilter === c
                          ? c === "expenses"
                            ? "border-red-500 bg-red-50 text-red-700"
                            : c === "sales"
                              ? "border-emerald-500 bg-emerald-50 text-emerald-700"
                              : "border-primary bg-primary/5 text-primary"
                          : "border-border text-muted-foreground hover:border-primary/40"
                      }`}
                    >
                      {c === "expenses" && <TrendingDown className="h-3.5 w-3.5" />}
                      {c === "sales" && <TrendingUp className="h-3.5 w-3.5" />}
                      {c === "all" ? "الكل" : c === "expenses" ? "مصاريف" : "مبيعات"}
                    </button>
                  ))}
                </div>
              </div>

              {/* Generate Button */}
              <Button onClick={fetchInvoices} disabled={loading} className="h-9">
                {loading && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
                إنشاء التقرير
              </Button>
            </div>
          </CardContent>
        </Card>

        {/* ── VAT Report Card ─────────────────────────────────────────────── */}
        <Card className="border-2 border-amber-200 bg-amber-50/30">
          <CardHeader className="pb-3">
            <CardTitle className="text-base flex items-center gap-2 text-amber-800">
              <Calculator className="h-4 w-4" />
              تقرير ضريبة القيمة المضافة (VAT)
            </CardTitle>
            <CardDescription>اختر الفترة الزمنية لاحتساب الضريبة المستحقة</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {/* Date range inputs */}
            <div className="flex flex-wrap gap-4 items-end">
              <div className="space-y-1">
                <p className="text-xs font-medium text-muted-foreground">من تاريخ</p>
                <Input
                  type="date"
                  value={vatDateFrom}
                  onChange={(e) => { setVatDateFrom(e.target.value); setVatReport(null); }}
                  className="w-44 h-9 bg-white border-amber-200 focus-visible:ring-amber-400"
                  dir="ltr"
                />
              </div>
              <div className="space-y-1">
                <p className="text-xs font-medium text-muted-foreground">إلى تاريخ</p>
                <Input
                  type="date"
                  value={vatDateTo}
                  onChange={(e) => { setVatDateTo(e.target.value); setVatReport(null); }}
                  className="w-44 h-9 bg-white border-amber-200 focus-visible:ring-amber-400"
                  dir="ltr"
                />
              </div>
              <Button
                onClick={generateVatReport}
                disabled={vatLoading || !vatDateFrom || !vatDateTo}
                className="h-9 bg-amber-600 hover:bg-amber-700 text-white gap-2"
              >
                {vatLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Calculator className="h-4 w-4" />}
                إنشاء تقرير الضريبة
              </Button>
            </div>

            {/* VAT Report Results */}
            {vatReport && (
              <div ref={vatReportRef} className="space-y-4 pt-2" dir="rtl">
                <Separator />

                {/* Export button row */}
                <div className="flex items-center justify-between">
                  <p className="text-sm font-semibold text-amber-800">
                    الفترة: {vatReport.periodFrom} — {vatReport.periodTo}
                    <span className="mr-3 text-muted-foreground font-normal">({vatReport.invoices.length} فاتورة)</span>
                  </p>
                  <div className="flex gap-2">
                    <Button variant="outline" size="sm" onClick={handleVatPdfExport} disabled={vatPdfLoading} className="gap-1.5 border-amber-300 text-amber-800 hover:bg-amber-50">
                      {vatPdfLoading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <FileText className="h-3.5 w-3.5" />}
                      تصدير PDF
                    </Button>
                    <Button size="sm" onClick={exportVatExcel} className="gap-1.5 bg-amber-600 hover:bg-amber-700 text-white">
                      <FileSpreadsheet className="h-3.5 w-3.5" />
                      تصدير Excel
                    </Button>
                  </div>
                </div>

                {/* 3-column + zero-vat summary */}
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  {/* Sales */}
                  <Card className="border-emerald-200 bg-emerald-50/60">
                    <CardContent className="pt-4 pb-4 px-4 space-y-2">
                      <div className="flex items-center gap-1.5 mb-2">
                        <TrendingUp className="h-4 w-4 text-emerald-600" />
                        <p className="text-sm font-bold text-emerald-800">المبيعات</p>
                        <Badge variant="outline" className="text-xs border-emerald-300 text-emerald-700 mr-auto">{vatReport.sales.count} فاتورة</Badge>
                      </div>
                      <div className="space-y-1 text-sm">
                        <div className="flex justify-between">
                          <span className="text-muted-foreground">الإجمالي (بدون ضريبة)</span>
                          <span className="font-mono font-medium tabular-nums">{vatReport.sales.totalExVat.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
                        </div>
                        <div className="flex justify-between border-t border-emerald-200 pt-1">
                          <span className="font-semibold text-emerald-700">ضريبة المخرجات</span>
                          <span className="font-mono font-bold text-emerald-700 tabular-nums">{vatReport.sales.vatAmount.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
                        </div>
                      </div>
                    </CardContent>
                  </Card>

                  {/* Purchases */}
                  <Card className="border-orange-200 bg-orange-50/60">
                    <CardContent className="pt-4 pb-4 px-4 space-y-2">
                      <div className="flex items-center gap-1.5 mb-2">
                        <TrendingDown className="h-4 w-4 text-orange-600" />
                        <p className="text-sm font-bold text-orange-800">المشتريات</p>
                        <Badge variant="outline" className="text-xs border-orange-300 text-orange-700 mr-auto">{vatReport.purchases.count} فاتورة</Badge>
                      </div>
                      <div className="space-y-1 text-sm">
                        <div className="flex justify-between">
                          <span className="text-muted-foreground">الإجمالي (بدون ضريبة)</span>
                          <span className="font-mono font-medium tabular-nums">{vatReport.purchases.totalExVat.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
                        </div>
                        <div className="flex justify-between border-t border-orange-200 pt-1">
                          <span className="font-semibold text-orange-700">ضريبة المدخلات</span>
                          <span className="font-mono font-bold text-orange-700 tabular-nums">{vatReport.purchases.vatAmount.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
                        </div>
                      </div>
                    </CardContent>
                  </Card>

                  {/* Net VAT */}
                  <Card className={`border-2 ${vatReport.netVat >= 0 ? "border-red-300 bg-red-50/60" : "border-blue-300 bg-blue-50/60"}`}>
                    <CardContent className="pt-4 pb-4 px-4 flex flex-col justify-center h-full">
                      <p className="text-xs font-medium text-muted-foreground mb-1">صافي الضريبة المستحقة</p>
                      <p className={`text-2xl font-bold tabular-nums ${vatReport.netVat >= 0 ? "text-red-700" : "text-blue-700"}`} dir="ltr">
                        {vatReport.netVat >= 0 ? "" : "−"}{Math.abs(vatReport.netVat).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} AED
                      </p>
                      <p className={`text-xs mt-1 font-semibold ${vatReport.netVat >= 0 ? "text-red-600" : "text-blue-600"}`}>
                        {vatReport.netVat >= 0 ? "مستحق الدفع للهيئة الاتحادية" : "مبلغ مسترد من الهيئة"}
                      </p>
                      <div className="text-xs text-muted-foreground mt-2 pt-2 border-t space-y-0.5">
                        <div className="flex justify-between">
                          <span>ضريبة مخرجات</span>
                          <span className="font-mono">{vatReport.sales.vatAmount.toFixed(2)}</span>
                        </div>
                        <div className="flex justify-between">
                          <span>ضريبة مدخلات</span>
                          <span className="font-mono">−{vatReport.purchases.vatAmount.toFixed(2)}</span>
                        </div>
                      </div>
                    </CardContent>
                  </Card>
                </div>

                {/* Zero-VAT row */}
                {(vatReport.salesZero.count > 0 || vatReport.purchasesZero.count > 0) && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {vatReport.salesZero.count > 0 && (
                      <Card className="border-sky-200 bg-sky-50/40">
                        <CardContent className="pt-3 pb-3 px-4 flex items-center justify-between">
                          <div>
                            <p className="text-xs font-semibold text-sky-700">مبيعات صفر ضريبة</p>
                            <p className="text-xs text-muted-foreground">{vatReport.salesZero.count} فاتورة — VAT = 0%</p>
                          </div>
                          <p className="font-bold text-sky-700 tabular-nums text-sm" dir="ltr">
                            {vatReport.salesZero.total.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} AED
                          </p>
                        </CardContent>
                      </Card>
                    )}
                    {vatReport.purchasesZero.count > 0 && (
                      <Card className="border-slate-200 bg-slate-50/60">
                        <CardContent className="pt-3 pb-3 px-4 flex items-center justify-between">
                          <div>
                            <p className="text-xs font-semibold text-slate-700">مصاريف صفر ضريبة</p>
                            <p className="text-xs text-muted-foreground">{vatReport.purchasesZero.count} فاتورة — VAT = 0%</p>
                          </div>
                          <p className="font-bold text-slate-700 tabular-nums text-sm" dir="ltr">
                            {vatReport.purchasesZero.total.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} AED
                          </p>
                        </CardContent>
                      </Card>
                    )}
                  </div>
                )}

                {/* Invoices detail table */}
                {vatReport.invoices.length > 0 && (
                  <Card>
                    <CardHeader className="pb-2">
                      <CardTitle className="text-sm">الفواتير المشمولة في الفترة</CardTitle>
                    </CardHeader>
                    <CardContent className="p-0">
                      <div className="overflow-x-auto">
                        <Table>
                          <TableHeader>
                            <TableRow className="bg-muted/50">
                              <TableHead className="font-bold text-xs">رقم الفاتورة</TableHead>
                              <TableHead className="font-bold text-xs">التاريخ</TableHead>
                              <TableHead className="font-bold text-xs">المورد</TableHead>
                              <TableHead className="font-bold text-xs">التصنيف</TableHead>
                              <TableHead className="font-bold text-xs">الضريبة</TableHead>
                              <TableHead className="text-right font-bold text-xs">الإجمالي</TableHead>
                            </TableRow>
                          </TableHeader>
                          <TableBody>
                            {vatReport.invoices.map((inv) => (
                              <TableRow key={inv.id}>
                                <TableCell className="font-mono text-xs text-primary font-medium">{inv.internalNumber}</TableCell>
                                <TableCell className="text-muted-foreground text-xs">{inv.date || "—"}</TableCell>
                                <TableCell dir="auto" className="font-medium text-sm">{inv.supplier}</TableCell>
                                <TableCell>
                                  {inv.category === "expenses" ? (
                                    <Badge className="bg-orange-100 text-orange-700 border-orange-200 text-xs">📦 مشتريات</Badge>
                                  ) : inv.category === "sales" ? (
                                    <Badge className="bg-emerald-100 text-emerald-700 border-emerald-200 text-xs">📈 مبيعات</Badge>
                                  ) : <span className="text-muted-foreground text-xs">—</span>}
                                </TableCell>
                                <TableCell className="tabular-nums text-sm font-medium text-amber-700">{inv.vat.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</TableCell>
                                <TableCell className="text-right font-semibold tabular-nums text-sm">{inv.total.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} {inv.currency}</TableCell>
                              </TableRow>
                            ))}
                          </TableBody>
                        </Table>
                      </div>
                    </CardContent>
                  </Card>
                )}
              </div>
            )}
          </CardContent>
        </Card>

        {/* Report Content */}
        {fetched && invoices && (
          <div ref={printRef} className="space-y-6">
            {/* Export Buttons */}
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Badge variant="outline" className="text-sm px-3 py-1">
                  {invoices.length} فاتورة
                </Badge>
                {yearFilter !== "all" && (
                  <Badge variant="secondary">{yearFilter}</Badge>
                )}
                {categoryFilter !== "all" && (
                  <Badge className={categoryFilter === "expenses" ? "bg-red-100 text-red-700 border-red-200" : "bg-emerald-100 text-emerald-700 border-emerald-200"}>
                    {categoryLabel(categoryFilter)}
                  </Badge>
                )}
              </div>
              <div className="flex gap-2">
                <Button variant="outline" size="sm" onClick={handlePdfExport} disabled={pdfLoading || !invoices.length} className="gap-1.5">
                  {pdfLoading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <FileText className="h-3.5 w-3.5" />}
                  تصدير PDF
                </Button>
                <Button size="sm" onClick={handleExcelExport} disabled={!invoices.length} className="gap-1.5">
                  <Download className="h-3.5 w-3.5" />
                  تصدير Excel
                </Button>
              </div>
            </div>

            {invoices.length === 0 ? (
              <Card>
                <CardContent className="flex flex-col items-center py-16 text-center">
                  <AlertCircle className="h-10 w-10 text-muted-foreground mb-3" />
                  <p className="text-muted-foreground">لا توجد فواتير بالفلاتر المحددة</p>
                </CardContent>
              </Card>
            ) : (
              <>
                {/* Summary Table */}
                <Card>
                  <CardHeader className="pb-3">
                    <CardTitle className="text-base flex items-center gap-2">
                      <Receipt className="h-4 w-4" />
                      ملخص سنوي
                    </CardTitle>
                  </CardHeader>
                  <CardContent className="p-0">
                    <Table>
                      <TableHeader>
                        <TableRow className="bg-muted/50">
                          <TableHead className="font-bold">السنة</TableHead>
                          <TableHead className="font-bold">عدد الفواتير</TableHead>
                          <TableHead className="font-bold">إجمالي الضريبة (VAT)</TableHead>
                          <TableHead className="text-right font-bold">إجمالي المبالغ</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {summary.map((row) => (
                          <TableRow key={row.year}>
                            <TableCell>
                              <Badge variant="outline" className="font-mono">{row.year}</Badge>
                            </TableCell>
                            <TableCell className="font-medium">{row.count}</TableCell>
                            <TableCell className="tabular-nums text-orange-600 font-medium">
                              {row.totalVat.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                            </TableCell>
                            <TableCell className="text-right font-semibold tabular-nums">
                              {row.totalAmount.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} AED
                            </TableCell>
                          </TableRow>
                        ))}
                        {summary.length > 1 && (
                          <TableRow className="bg-muted/30 font-bold">
                            <TableCell className="font-bold">الإجمالي</TableCell>
                            <TableCell className="font-bold">{invoices.length}</TableCell>
                            <TableCell className="tabular-nums text-orange-600 font-bold">
                              {grandVat().toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                            </TableCell>
                            <TableCell className="text-right font-bold tabular-nums">
                              {grandTotal().toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} AED
                            </TableCell>
                          </TableRow>
                        )}
                      </TableBody>
                    </Table>
                  </CardContent>
                </Card>

                {/* Stats Cards */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
                  <Card>
                    <CardContent className="pt-4 pb-4 px-4">
                      <p className="text-xs text-muted-foreground mb-1">عدد الفواتير</p>
                      <p className="text-2xl font-bold">{invoices.length}</p>
                    </CardContent>
                  </Card>
                  <Card>
                    <CardContent className="pt-4 pb-4 px-4">
                      <p className="text-xs text-muted-foreground mb-1">إجمالي الضريبة</p>
                      <p className="text-xl font-bold text-orange-600">
                        {grandVat().toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                      </p>
                    </CardContent>
                  </Card>
                  <Card>
                    <CardContent className="pt-4 pb-4 px-4">
                      <p className="text-xs text-muted-foreground mb-1">الإجمالي بدون ضريبة</p>
                      <p className="text-xl font-bold">
                        {(grandTotal() - grandVat()).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                      </p>
                    </CardContent>
                  </Card>
                  <Card>
                    <CardContent className="pt-4 pb-4 px-4">
                      <p className="text-xs text-muted-foreground mb-1">الإجمالي الكامل</p>
                      <p className="text-xl font-bold text-primary">
                        {grandTotal().toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                      </p>
                    </CardContent>
                  </Card>
                </div>

                <Separator />

                {/* Detail Table */}
                <Card>
                  <CardHeader className="pb-3">
                    <CardTitle className="text-base">تفاصيل الفواتير</CardTitle>
                  </CardHeader>
                  <CardContent className="p-0">
                    <div className="overflow-x-auto">
                      <Table>
                        <TableHeader>
                          <TableRow className="bg-muted/50">
                            <TableHead className="font-bold">رقم الفاتورة</TableHead>
                            <TableHead className="font-bold">التاريخ</TableHead>
                            <TableHead className="font-bold">المورد</TableHead>
                            <TableHead className="font-bold">TRN</TableHead>
                            <TableHead className="font-bold">التصنيف</TableHead>
                            <TableHead className="font-bold">الضريبة</TableHead>
                            <TableHead className="text-right font-bold">الإجمالي</TableHead>
                          </TableRow>
                        </TableHeader>
                        <TableBody>
                          {invoices.map((inv) => (
                            <TableRow key={inv.id}>
                              <TableCell className="font-mono text-xs text-primary font-medium">
                                {inv.internalNumber}
                              </TableCell>
                              <TableCell className="text-muted-foreground text-sm">{inv.date || "—"}</TableCell>
                              <TableCell dir="auto" className="font-medium">{inv.supplier}</TableCell>
                              <TableCell className="text-xs text-muted-foreground font-mono">{inv.trn || "—"}</TableCell>
                              <TableCell>
                                {inv.category === "expenses" ? (
                                  <Badge className="bg-red-100 text-red-700 border-red-200 text-xs gap-1">
                                    <TrendingDown className="h-3 w-3" /> مصاريف
                                  </Badge>
                                ) : inv.category === "sales" ? (
                                  <Badge className="bg-emerald-100 text-emerald-700 border-emerald-200 text-xs gap-1">
                                    <TrendingUp className="h-3 w-3" /> مبيعات
                                  </Badge>
                                ) : (
                                  <span className="text-muted-foreground text-xs">—</span>
                                )}
                              </TableCell>
                              <TableCell className="tabular-nums font-medium text-orange-600">
                                {inv.vat.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                              </TableCell>
                              <TableCell className="text-right font-semibold tabular-nums">
                                {inv.total.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} {inv.currency}
                              </TableCell>
                            </TableRow>
                          ))}
                        </TableBody>
                      </Table>
                    </div>
                  </CardContent>
                </Card>
              </>
            )}
          </div>
        )}

        {!fetched && !loading && (
          <Card className="border-dashed">
            <CardContent className="flex flex-col items-center py-16 text-center">
              <Receipt className="h-10 w-10 text-muted-foreground mb-3" />
              <p className="text-muted-foreground">اختر الفلاتر أعلاه ثم اضغط "إنشاء التقرير" لعرض البيانات</p>
            </CardContent>
          </Card>
        )}
      </div>
    </>
  );
}
