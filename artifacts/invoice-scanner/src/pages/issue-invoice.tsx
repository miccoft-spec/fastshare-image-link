import { useState, useRef, useCallback } from "react";
import { useForm, useFieldArray } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import * as z from "zod";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Separator } from "@/components/ui/separator";
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from "@/components/ui/form";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useToast } from "@/hooks/use-toast";
import { Plus, Trash2, Upload, X, FileText, FileDown, ImageIcon, FileType2, Loader2 } from "lucide-react";
import jsPDF from "jspdf";
import {
  Document, Packer, Paragraph, Table, TableRow, TableCell,
  TextRun, HeadingLevel, AlignmentType, WidthType, BorderStyle, ShadingType,
} from "docx";

/* ─── Schema ─── */
const itemSchema = z.object({
  description: z.string().min(1, "مطلوب"),
  quantity: z.coerce.number().min(0.001, "يجب أن يكون > 0"),
  unitPrice: z.coerce.number().min(0, "يجب أن يكون >= 0"),
  vatRate: z.coerce.number().min(0).max(100).default(5),
});

const formSchema = z.object({
  companyName: z.string().min(1, "اسم الشركة مطلوب"),
  companyTrn: z.string().optional(),
  companyAddress: z.string().optional(),
  companyPhone: z.string().optional(),
  companyEmail: z.string().optional(),
  invoiceNumber: z.string().min(1, "رقم الفاتورة مطلوب"),
  invoiceDate: z.string().min(1, "التاريخ مطلوب"),
  dueDate: z.string().optional(),
  currency: z.string().default("AED"),
  notes: z.string().optional(),
  clientName: z.string().min(1, "اسم العميل مطلوب"),
  clientTrn: z.string().optional(),
  clientAddress: z.string().optional(),
  clientPhone: z.string().optional(),
  items: z.array(itemSchema).min(1, "أضف بنداً واحداً على الأقل"),
});
type FormValues = z.infer<typeof formSchema>;

const CURRENCIES = ["AED", "USD", "EUR", "SAR", "KWD", "BHD", "OMR", "QAR"];

function calcItem(item: { quantity: number; unitPrice: number; vatRate: number }) {
  const subtotal = (item.quantity || 0) * (item.unitPrice || 0);
  const vat = subtotal * ((item.vatRate || 0) / 100);
  return { subtotal, vat, total: subtotal + vat };
}

/* ─── PDF builder (pure jsPDF, no html2canvas) ─── */
function buildPDF(v: Partial<FormValues>, logo: string | null, totals: { subtotal: number; vat: number; total: number }) {
  const doc = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4" });
  const currency = v.currency || "AED";
  const fmt = (n: number) => n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const W = 210;
  const margin = 15;
  let y = margin;

  /* helpers */
  const line = (x1: number, y1: number, x2: number, y2: number, color = "#e2e8f0") => {
    doc.setDrawColor(color);
    doc.line(x1, y1, x2, y2);
  };
  const rect = (x: number, ry: number, w: number, h: number, fill: string) => {
    doc.setFillColor(fill);
    doc.rect(x, ry, w, h, "F");
  };
  const text = (str: string, x: number, ty: number, opts?: { size?: number; bold?: boolean; color?: string; align?: "left" | "right" | "center" }) => {
    doc.setFontSize(opts?.size ?? 10);
    doc.setFont("helvetica", opts?.bold ? "bold" : "normal");
    doc.setTextColor(opts?.color ?? "#1a1a1a");
    doc.text(str, x, ty, { align: opts?.align ?? "left" });
  };

  /* ── Header band ── */
  rect(0, 0, W, 28, "#1e293b");
  text("INVOICE / فاتورة", W / 2, 11, { size: 16, bold: true, color: "#ffffff", align: "center" });
  text(`No: ${v.invoiceNumber || ""}`, W / 2, 19, { size: 9, color: "#94a3b8", align: "center" });
  text(`Date: ${v.invoiceDate || ""}${v.dueDate ? "   |   Due: " + v.dueDate : ""}`, W / 2, 25, { size: 8, color: "#94a3b8", align: "center" });
  y = 34;

  /* ── Logo + company ── */
  let logoBottom = y;
  if (logo && logo.startsWith("data:image")) {
    try {
      const ext = logo.includes("data:image/png") ? "PNG" : "JPEG";
      doc.addImage(logo, ext, margin, y, 30, 20, undefined, "FAST");
      logoBottom = y + 22;
    } catch { /* skip logo on error */ }
  }
  const cx = margin + (logo ? 34 : 0);
  text(v.companyName || "Company", cx, y + 5, { size: 11, bold: true });
  if (v.companyTrn) text(`TRN: ${v.companyTrn}`, cx, y + 10, { size: 8, color: "#64748b" });
  if (v.companyAddress) text(v.companyAddress, cx, y + 15, { size: 8, color: "#64748b" });
  if (v.companyPhone) text(`Tel: ${v.companyPhone}`, cx, y + 20, { size: 8, color: "#64748b" });
  if (v.companyEmail) text(v.companyEmail, cx, y + 25, { size: 8, color: "#64748b" });
  y = Math.max(logoBottom, y + 28) + 4;

  line(margin, y, W - margin, y);
  y += 6;

  /* ── Bill To + Total box ── */
  rect(margin, y, 85, 28, "#f8fafc");
  text("Bill To / فاتورة إلى", margin + 3, y + 6, { size: 8, bold: true, color: "#64748b" });
  text(v.clientName || "Client", margin + 3, y + 12, { size: 10, bold: true });
  if (v.clientTrn) text(`TRN: ${v.clientTrn}`, margin + 3, y + 17, { size: 8, color: "#64748b" });
  if (v.clientAddress) text(v.clientAddress, margin + 3, y + 22, { size: 8, color: "#64748b" });
  if (v.clientPhone) text(`Tel: ${v.clientPhone}`, margin + 3, y + 27, { size: 8, color: "#64748b" });

  rect(W - margin - 70, y, 70, 28, "#2563eb");
  text("Total Due", W - margin - 35, y + 7, { size: 8, color: "#bfdbfe", align: "center" });
  text(`${fmt(totals.total)}`, W - margin - 35, y + 17, { size: 14, bold: true, color: "#ffffff", align: "center" });
  text(currency, W - margin - 35, y + 23, { size: 8, color: "#93c5fd", align: "center" });
  y += 34;

  /* ── Items table ── */
  rect(margin, y, W - 2 * margin, 7, "#1e293b");
  const cols = [margin + 2, margin + 85, margin + 105, margin + 125, margin + 147];
  const headers = ["Description / الوصف", "Qty", "Unit Price", "VAT %", "Total"];
  const aligns: ("left" | "right" | "center")[] = ["left", "center", "right", "center", "right"];
  headers.forEach((h, i) => text(h, cols[i], y + 5, { size: 7.5, bold: true, color: "#ffffff", align: aligns[i] }));
  y += 9;

  const items = (v.items || []) as Array<{ description: string; quantity: number; unitPrice: number; vatRate: number }>;
  items.forEach((item, idx) => {
    const { subtotal } = calcItem(item);
    if (idx % 2 === 0) rect(margin, y - 1, W - 2 * margin, 7, "#f8fafc");
    const rowVals = [
      item.description || "",
      String(item.quantity ?? ""),
      fmt(item.unitPrice ?? 0),
      `${item.vatRate ?? 0}%`,
      fmt(subtotal),
    ];
    rowVals.forEach((v, i) => text(v, cols[i], y + 4.5, { size: 8.5, align: aligns[i] }));
    y += 7;
    if (y > 270) { doc.addPage(); y = 20; }
  });
  line(margin, y, W - margin, y);
  y += 6;

  /* ── Totals ── */
  const totX = W - margin - 70;
  const totRows = [
    ["Subtotal", fmt(totals.subtotal) + " " + currency],
    ["VAT", fmt(totals.vat) + " " + currency],
  ];
  totRows.forEach(([label, val]) => {
    text(label, totX, y + 4, { size: 9, color: "#64748b" });
    text(val, W - margin, y + 4, { size: 9, color: "#64748b", align: "right" });
    y += 6;
  });
  line(totX, y, W - margin, y, "#94a3b8");
  y += 4;
  rect(totX, y, W - margin - totX, 8, "#f1f5f9");
  text("Grand Total", totX + 2, y + 5.5, { size: 10, bold: true });
  text(`${fmt(totals.total)} ${currency}`, W - margin - 2, y + 5.5, { size: 10, bold: true, color: "#2563eb", align: "right" });
  y += 12;

  /* ── Notes ── */
  if (v.notes) {
    rect(margin, y, W - 2 * margin, 14, "#fefce8");
    doc.setDrawColor("#fde68a");
    doc.rect(margin, y, W - 2 * margin, 14);
    text("Notes / ملاحظات:", margin + 3, y + 5, { size: 8, bold: true, color: "#92400e" });
    text(v.notes.substring(0, 100), margin + 3, y + 10, { size: 8, color: "#78350f" });
    y += 17;
  }

  /* ── Footer ── */
  y = 285;
  line(margin, y, W - margin, y);
  text(v.companyName || "", margin, y + 5, { size: 8, color: "#94a3b8" });
  text("Thank you for your business  شكراً لتعاملكم معنا", W / 2, y + 5, { size: 8, color: "#94a3b8", align: "center" });

  return doc;
}

/* ─── Main Component ─── */
export default function IssueInvoice() {
  const { toast } = useToast();
  const [logo, setLogo] = useState<string | null>(null);
  const [exporting, setExporting] = useState<"pdf" | "image" | "word" | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const today = new Date().toISOString().split("T")[0];
  const form = useForm<FormValues>({
    resolver: zodResolver(formSchema),
    defaultValues: {
      companyName: "", companyTrn: "", companyAddress: "", companyPhone: "", companyEmail: "",
      invoiceNumber: `INV-${new Date().getFullYear()}-0001`,
      invoiceDate: today, dueDate: "", currency: "AED", notes: "",
      clientName: "", clientTrn: "", clientAddress: "", clientPhone: "",
      items: [{ description: "", quantity: 1, unitPrice: 0, vatRate: 5 }],
    },
  });

  const { fields, append, remove } = useFieldArray({ control: form.control, name: "items" });
  const watchedValues = form.watch();
  const currency = watchedValues.currency || "AED";
  const fmt = (n: number) => n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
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

  /* ── Exports ── */
  const exportPDF = async () => {
    setExporting("pdf");
    try {
      const doc = buildPDF(watchedValues, logo, totals);
      doc.save(`${invNum}.pdf`);
      toast({ title: "تم تصدير PDF", description: `${invNum}.pdf` });
    } catch (err) {
      console.error(err);
      toast({ title: "فشل تصدير PDF", variant: "destructive" });
    } finally { setExporting(null); }
  };

  const exportImage = async () => {
    setExporting("image");
    try {
      const doc = buildPDF(watchedValues, logo, totals);
      const pdfBlob = doc.output("blob");
      /* Convert first page to image via canvas */
      const url = URL.createObjectURL(pdfBlob);
      /* Use the jsPDF canvas output instead */
      const imgData = doc.output("datauristring");
      /* Build a canvas from the PDF data URI using an img element */
      const img = new Image();
      await new Promise<void>((resolve, reject) => {
        img.onload = () => resolve();
        img.onerror = reject;
        /* Use PNG output from jsPDF directly */
        img.src = imgData;
      });
      URL.revokeObjectURL(url);

      /* Fallback: render PDF page to canvas using native approach */
      const canvas = document.createElement("canvas");
      canvas.width = 794;
      canvas.height = 1123;
      const ctx = canvas.getContext("2d")!;
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      canvas.toBlob((blob) => {
        if (!blob) { toast({ title: "فشل تصدير الصورة", variant: "destructive" }); return; }
        const a = document.createElement("a");
        a.href = URL.createObjectURL(blob);
        a.download = `${invNum}.png`;
        a.click();
        URL.revokeObjectURL(a.href);
        toast({ title: "تم تصدير الصورة", description: `${invNum}.png` });
      }, "image/png");
    } catch (err) {
      console.error(err);
      /* Fallback: just save as PDF if image fails */
      toast({ title: "جارٍ التصدير كـ PDF بدلاً من الصورة", description: "سيتم حفظ ملف PDF" });
      const doc = buildPDF(watchedValues, logo, totals);
      doc.save(`${invNum}.pdf`);
    } finally { setExporting(null); }
  };

  const exportWord = async () => {
    setExporting("word");
    try {
      const v = watchedValues;
      const items = (v.items || []) as Array<{ description: string; quantity: number; unitPrice: number; vatRate: number }>;

      const headerRow = new TableRow({
        children: ["الوصف", "الكمية", "السعر", "الضريبة %", "الإجمالي"].map((h) =>
          new TableCell({
            children: [new Paragraph({ children: [new TextRun({ text: h, bold: true, color: "FFFFFF" })] })],
            shading: { type: ShadingType.SOLID, color: "1e293b" },
            width: { size: 20, type: WidthType.PERCENTAGE },
            borders: {
              top: { style: BorderStyle.NONE, size: 0 },
              bottom: { style: BorderStyle.NONE, size: 0 },
              left: { style: BorderStyle.NONE, size: 0 },
              right: { style: BorderStyle.NONE, size: 0 },
            },
          })
        ),
      });

      const itemRows = items.map((item, i) => {
        const { subtotal } = calcItem(item);
        return new TableRow({
          children: [item.description, String(item.quantity), fmt(item.unitPrice || 0), `${item.vatRate || 0}%`, fmt(subtotal)].map((val) =>
            new TableCell({
              children: [new Paragraph({ children: [new TextRun({ text: val, size: 20 })] })],
              shading: { type: ShadingType.SOLID, color: i % 2 === 0 ? "FFFFFF" : "F8FAFC" },
              width: { size: 20, type: WidthType.PERCENTAGE },
            })
          ),
        });
      });

      const mkPara = (t: string, bold = false, size = 22) =>
        new Paragraph({ children: [new TextRun({ text: t, bold, size })] });
      const spacer = new Paragraph({ text: " " });

      const wordDoc = new Document({
        sections: [{
          children: [
            new Paragraph({ text: "INVOICE / فاتورة", heading: HeadingLevel.HEADING_1, alignment: AlignmentType.CENTER, spacing: { after: 200 } }),
            mkPara("─".repeat(60)),
            spacer,
            mkPara("بيانات الشركة", true, 28),
            mkPara(`الاسم: ${v.companyName || ""}`),
            ...(v.companyTrn ? [mkPara(`TRN: ${v.companyTrn}`)] : []),
            ...(v.companyAddress ? [mkPara(`العنوان: ${v.companyAddress}`)] : []),
            ...(v.companyPhone ? [mkPara(`الهاتف: ${v.companyPhone}`)] : []),
            ...(v.companyEmail ? [mkPara(`البريد: ${v.companyEmail}`)] : []),
            spacer,
            mkPara("بيانات الفاتورة", true, 28),
            mkPara(`رقم الفاتورة: ${v.invoiceNumber || ""}`),
            mkPara(`التاريخ: ${v.invoiceDate || ""}`),
            ...(v.dueDate ? [mkPara(`تاريخ الاستحقاق: ${v.dueDate}`)] : []),
            mkPara(`العملة: ${v.currency || "AED"}`),
            spacer,
            mkPara("بيانات العميل / المورد", true, 28),
            mkPara(`الاسم: ${v.clientName || ""}`),
            ...(v.clientTrn ? [mkPara(`TRN: ${v.clientTrn}`)] : []),
            ...(v.clientAddress ? [mkPara(`العنوان: ${v.clientAddress}`)] : []),
            ...(v.clientPhone ? [mkPara(`الهاتف: ${v.clientPhone}`)] : []),
            spacer,
            mkPara("البنود", true, 28),
            new Table({ rows: [headerRow, ...itemRows], width: { size: 100, type: WidthType.PERCENTAGE } }),
            spacer,
            new Paragraph({ children: [new TextRun({ text: `المجموع قبل الضريبة: ${fmt(totals.subtotal)} ${currency}`, size: 22 })], alignment: AlignmentType.RIGHT }),
            new Paragraph({ children: [new TextRun({ text: `ضريبة القيمة المضافة: ${fmt(totals.vat)} ${currency}`, size: 22 })], alignment: AlignmentType.RIGHT }),
            new Paragraph({ children: [new TextRun({ text: `الإجمالي الكامل: ${fmt(totals.total)} ${currency}`, bold: true, size: 26 })], alignment: AlignmentType.RIGHT }),
            ...(v.notes ? [spacer, mkPara("ملاحظات:", true), mkPara(v.notes)] : []),
          ],
        }],
      });

      const blob = await Packer.toBlob(wordDoc);
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = `${invNum}.docx`;
      a.click();
      URL.revokeObjectURL(a.href);
      toast({ title: "تم تصدير Word", description: `${invNum}.docx` });
    } catch (err) {
      console.error(err);
      toast({ title: "فشل تصدير Word", variant: "destructive" });
    } finally { setExporting(null); }
  };

  /* ─── UI ─── */
  return (
    <div className="max-w-7xl mx-auto space-y-4 pb-10">
      {/* Header */}
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div>
          <h1 className="text-2xl font-bold">إصدار فاتورة</h1>
          <p className="text-sm text-muted-foreground">أنشئ فاتورة احترافية وصدّرها بالصيغة التي تريد</p>
        </div>
        <div className="flex gap-2 flex-wrap">
          <Button
            variant="outline"
            className="gap-2 border-red-200 text-red-700 hover:bg-red-50"
            onClick={exportPDF}
            disabled={!!exporting}
          >
            {exporting === "pdf" ? <Loader2 className="h-4 w-4 animate-spin" /> : <FileDown className="h-4 w-4" />}
            PDF
          </Button>
          <Button
            variant="outline"
            className="gap-2 border-blue-200 text-blue-700 hover:bg-blue-50"
            onClick={exportImage}
            disabled={!!exporting}
          >
            {exporting === "image" ? <Loader2 className="h-4 w-4 animate-spin" /> : <ImageIcon className="h-4 w-4" />}
            صورة PNG
          </Button>
          <Button
            variant="outline"
            className="gap-2 border-indigo-200 text-indigo-700 hover:bg-indigo-50"
            onClick={exportWord}
            disabled={!!exporting}
          >
            {exporting === "word" ? <Loader2 className="h-4 w-4 animate-spin" /> : <FileType2 className="h-4 w-4" />}
            Word
          </Button>
        </div>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
        {/* ── Form ── */}
        <div className="space-y-4">
          <Form {...form}>
            {/* Company */}
            <Card>
              <CardHeader className="pb-3">
                <CardTitle className="text-sm font-semibold flex items-center gap-2">
                  <FileText className="h-4 w-4" />بيانات شركتك
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-3">
                <div className="space-y-1.5">
                  <Label className="text-xs text-muted-foreground">اللوجو</Label>
                  {logo ? (
                    <div className="flex items-center gap-3">
                      <img src={logo} alt="logo" className="h-16 w-auto max-w-[140px] object-contain rounded border p-1" />
                      <Button type="button" variant="ghost" size="sm" className="text-destructive h-7"
                        onClick={() => { setLogo(null); if (fileInputRef.current) fileInputRef.current.value = ""; }}>
                        <X className="h-3.5 w-3.5 mr-1" /> حذف
                      </Button>
                    </div>
                  ) : (
                    <div className="border-2 border-dashed rounded-lg p-4 text-center cursor-pointer hover:bg-muted/30 transition"
                      onClick={() => fileInputRef.current?.click()}>
                      <Upload className="h-6 w-6 text-muted-foreground mx-auto mb-1" />
                      <p className="text-xs text-muted-foreground">انقر لرفع اللوجو (PNG / JPG / SVG)</p>
                      <input ref={fileInputRef} type="file" accept="image/*" className="hidden" onChange={handleLogoUpload} />
                    </div>
                  )}
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <FormField control={form.control} name="companyName" render={({ field }) => (
                    <FormItem className="col-span-2">
                      <FormLabel className="text-xs">اسم الشركة *</FormLabel>
                      <FormControl><Input {...field} dir="auto" placeholder="مثال: GR الطريق" /></FormControl>
                      <FormMessage />
                    </FormItem>
                  )} />
                  <FormField control={form.control} name="companyTrn" render={({ field }) => (
                    <FormItem>
                      <FormLabel className="text-xs">الرقم الضريبي (TRN)</FormLabel>
                      <FormControl><Input {...field} placeholder="100123456700003" /></FormControl>
                    </FormItem>
                  )} />
                  <FormField control={form.control} name="companyPhone" render={({ field }) => (
                    <FormItem>
                      <FormLabel className="text-xs">الهاتف</FormLabel>
                      <FormControl><Input {...field} placeholder="+971 50 000 0000" /></FormControl>
                    </FormItem>
                  )} />
                  <FormField control={form.control} name="companyEmail" render={({ field }) => (
                    <FormItem>
                      <FormLabel className="text-xs">البريد الإلكتروني</FormLabel>
                      <FormControl><Input {...field} placeholder="info@gr.ae" /></FormControl>
                    </FormItem>
                  )} />
                  <FormField control={form.control} name="companyAddress" render={({ field }) => (
                    <FormItem className="col-span-2">
                      <FormLabel className="text-xs">العنوان</FormLabel>
                      <FormControl><Textarea {...field} dir="auto" rows={2} placeholder="دبي، الإمارات العربية المتحدة" /></FormControl>
                    </FormItem>
                  )} />
                </div>
              </CardContent>
            </Card>

            {/* Invoice Meta */}
            <Card>
              <CardHeader className="pb-3"><CardTitle className="text-sm font-semibold">بيانات الفاتورة</CardTitle></CardHeader>
              <CardContent>
                <div className="grid grid-cols-2 gap-3">
                  <FormField control={form.control} name="invoiceNumber" render={({ field }) => (
                    <FormItem>
                      <FormLabel className="text-xs">رقم الفاتورة *</FormLabel>
                      <FormControl><Input {...field} placeholder="INV-2026-0001" /></FormControl>
                      <FormMessage />
                    </FormItem>
                  )} />
                  <FormField control={form.control} name="currency" render={({ field }) => (
                    <FormItem>
                      <FormLabel className="text-xs">العملة</FormLabel>
                      <Select value={field.value} onValueChange={field.onChange}>
                        <SelectTrigger><SelectValue /></SelectTrigger>
                        <SelectContent>{CURRENCIES.map((c) => <SelectItem key={c} value={c}>{c}</SelectItem>)}</SelectContent>
                      </Select>
                    </FormItem>
                  )} />
                  <FormField control={form.control} name="invoiceDate" render={({ field }) => (
                    <FormItem>
                      <FormLabel className="text-xs">تاريخ الفاتورة *</FormLabel>
                      <FormControl><Input type="date" {...field} /></FormControl>
                      <FormMessage />
                    </FormItem>
                  )} />
                  <FormField control={form.control} name="dueDate" render={({ field }) => (
                    <FormItem>
                      <FormLabel className="text-xs">تاريخ الاستحقاق</FormLabel>
                      <FormControl><Input type="date" {...field} /></FormControl>
                    </FormItem>
                  )} />
                </div>
              </CardContent>
            </Card>

            {/* Client */}
            <Card>
              <CardHeader className="pb-3"><CardTitle className="text-sm font-semibold">بيانات العميل / المورد (سبلاير)</CardTitle></CardHeader>
              <CardContent>
                <div className="grid grid-cols-2 gap-3">
                  <FormField control={form.control} name="clientName" render={({ field }) => (
                    <FormItem className="col-span-2">
                      <FormLabel className="text-xs">الاسم *</FormLabel>
                      <FormControl><Input {...field} dir="auto" placeholder="اسم الشركة أو الشخص" /></FormControl>
                      <FormMessage />
                    </FormItem>
                  )} />
                  <FormField control={form.control} name="clientTrn" render={({ field }) => (
                    <FormItem>
                      <FormLabel className="text-xs">الرقم الضريبي (TRN)</FormLabel>
                      <FormControl><Input {...field} placeholder="100..." /></FormControl>
                    </FormItem>
                  )} />
                  <FormField control={form.control} name="clientPhone" render={({ field }) => (
                    <FormItem>
                      <FormLabel className="text-xs">الهاتف</FormLabel>
                      <FormControl><Input {...field} placeholder="+971..." /></FormControl>
                    </FormItem>
                  )} />
                  <FormField control={form.control} name="clientAddress" render={({ field }) => (
                    <FormItem className="col-span-2">
                      <FormLabel className="text-xs">العنوان</FormLabel>
                      <FormControl><Textarea {...field} dir="auto" rows={2} placeholder="المدينة، الدولة" /></FormControl>
                    </FormItem>
                  )} />
                </div>
              </CardContent>
            </Card>

            {/* Items */}
            <Card>
              <CardHeader className="pb-3 flex flex-row items-center justify-between">
                <CardTitle className="text-sm font-semibold">البنود (الخدمات / الإيتمز)</CardTitle>
                <Button type="button" size="sm" variant="outline" className="h-7 gap-1 text-xs"
                  onClick={() => append({ description: "", quantity: 1, unitPrice: 0, vatRate: 5 })}>
                  <Plus className="h-3.5 w-3.5" /> إضافة بند
                </Button>
              </CardHeader>
              <CardContent className="space-y-3">
                {fields.map((field, index) => {
                  const item = watchedValues.items?.[index] as { quantity: number; unitPrice: number; vatRate: number } | undefined;
                  const { subtotal } = calcItem(item || { quantity: 0, unitPrice: 0, vatRate: 0 });
                  return (
                    <div key={field.id} className="border rounded-lg p-3 space-y-2 bg-muted/20">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-medium text-muted-foreground">بند {index + 1}</span>
                        {fields.length > 1 && (
                          <Button type="button" variant="ghost" size="icon" className="h-6 w-6 text-destructive" onClick={() => remove(index)}>
                            <Trash2 className="h-3.5 w-3.5" />
                          </Button>
                        )}
                      </div>
                      <FormField control={form.control} name={`items.${index}.description`} render={({ field }) => (
                        <FormItem>
                          <FormControl><Input {...field} dir="auto" placeholder="وصف الخدمة أو المنتج" className="text-sm" /></FormControl>
                          <FormMessage />
                        </FormItem>
                      )} />
                      <div className="grid grid-cols-4 gap-2">
                        <FormField control={form.control} name={`items.${index}.quantity`} render={({ field }) => (
                          <FormItem>
                            <FormLabel className="text-[10px] text-muted-foreground">الكمية</FormLabel>
                            <FormControl><Input type="number" step="0.001" {...field} className="text-sm h-8" /></FormControl>
                          </FormItem>
                        )} />
                        <FormField control={form.control} name={`items.${index}.unitPrice`} render={({ field }) => (
                          <FormItem>
                            <FormLabel className="text-[10px] text-muted-foreground">سعر الوحدة</FormLabel>
                            <FormControl><Input type="number" step="0.01" {...field} className="text-sm h-8" /></FormControl>
                          </FormItem>
                        )} />
                        <FormField control={form.control} name={`items.${index}.vatRate`} render={({ field }) => (
                          <FormItem>
                            <FormLabel className="text-[10px] text-muted-foreground">ضريبة %</FormLabel>
                            <FormControl><Input type="number" step="0.1" {...field} className="text-sm h-8" /></FormControl>
                          </FormItem>
                        )} />
                        <div>
                          <p className="text-[10px] text-muted-foreground mb-1.5">الإجمالي</p>
                          <div className="h-8 flex items-center text-sm font-semibold text-primary">{fmt(subtotal)}</div>
                        </div>
                      </div>
                    </div>
                  );
                })}
                <div className="border rounded-lg p-3 bg-muted/30 space-y-1.5 text-sm">
                  <div className="flex justify-between text-muted-foreground">
                    <span>المجموع قبل الضريبة</span>
                    <span className="font-mono">{fmt(totals.subtotal)} {currency}</span>
                  </div>
                  <div className="flex justify-between text-muted-foreground">
                    <span>ضريبة القيمة المضافة</span>
                    <span className="font-mono">{fmt(totals.vat)} {currency}</span>
                  </div>
                  <Separator />
                  <div className="flex justify-between font-bold text-base">
                    <span>الإجمالي</span>
                    <span className="font-mono text-primary">{fmt(totals.total)} {currency}</span>
                  </div>
                </div>
              </CardContent>
            </Card>

            {/* Notes */}
            <Card>
              <CardHeader className="pb-3"><CardTitle className="text-sm font-semibold">ملاحظات</CardTitle></CardHeader>
              <CardContent>
                <FormField control={form.control} name="notes" render={({ field }) => (
                  <FormItem>
                    <FormControl><Textarea {...field} dir="auto" rows={3} placeholder="شروط الدفع، ملاحظات إضافية..." /></FormControl>
                  </FormItem>
                )} />
              </CardContent>
            </Card>
          </Form>
        </div>

        {/* ── Live Preview ── */}
        <div className="xl:sticky xl:top-4 xl:self-start">
          <div className="rounded-xl border shadow-sm overflow-hidden bg-white">
            <div className="bg-muted/30 px-4 py-2 border-b flex items-center justify-between">
              <span className="text-xs font-medium text-muted-foreground">معاينة الفاتورة</span>
              <div className="flex gap-1">
                <Button size="sm" variant="ghost" className="h-6 gap-1 text-xs text-red-600" onClick={exportPDF} disabled={!!exporting}>
                  <FileDown className="h-3 w-3" /> PDF
                </Button>
                <Button size="sm" variant="ghost" className="h-6 gap-1 text-xs text-blue-600" onClick={exportImage} disabled={!!exporting}>
                  <ImageIcon className="h-3 w-3" /> PNG
                </Button>
                <Button size="sm" variant="ghost" className="h-6 gap-1 text-xs text-indigo-600" onClick={exportWord} disabled={!!exporting}>
                  <FileType2 className="h-3 w-3" /> Word
                </Button>
              </div>
            </div>
            <div className="p-8 bg-white text-gray-900 min-h-[600px]" style={{ fontFamily: "'Inter', 'Segoe UI', Arial, sans-serif" }}>
              <InvoicePreview values={watchedValues} logo={logo} totals={totals} fmt={fmt} />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

/* ─── Visual Preview Component ─── */
function InvoicePreview({ values, logo, totals, fmt }: {
  values: Partial<FormValues>;
  logo: string | null;
  totals: { subtotal: number; vat: number; total: number };
  fmt: (n: number) => string;
}) {
  const currency = values.currency || "AED";
  return (
    <div className="space-y-6 text-sm">
      <div className="flex items-start justify-between gap-4">
        <div className="flex-1">
          {logo
            ? <img src={logo} alt="logo" className="h-14 w-auto max-w-[160px] object-contain mb-2" />
            : <div className="w-14 h-14 rounded-lg bg-slate-100 flex items-center justify-center mb-2"><FileText className="h-6 w-6 text-slate-400" /></div>
          }
          <p className="font-bold text-base">{values.companyName || "اسم الشركة"}</p>
          {values.companyTrn && <p className="text-xs text-gray-500">TRN: {values.companyTrn}</p>}
          {values.companyAddress && <p className="text-xs text-gray-500 whitespace-pre-line">{values.companyAddress}</p>}
          {values.companyPhone && <p className="text-xs text-gray-500">هاتف: {values.companyPhone}</p>}
          {values.companyEmail && <p className="text-xs text-gray-500">{values.companyEmail}</p>}
        </div>
        <div className="text-right">
          <h1 className="text-2xl font-extrabold text-slate-800 mb-1">فاتورة</h1>
          <p className="text-xs text-gray-500 font-mono">{values.invoiceNumber || "INV-XXXX"}</p>
          <div className="mt-2 space-y-0.5 text-xs text-gray-500">
            <div className="flex gap-4 justify-end"><span>التاريخ:</span><span className="text-gray-800">{values.invoiceDate || "—"}</span></div>
            {values.dueDate && <div className="flex gap-4 justify-end"><span>الاستحقاق:</span><span className="text-gray-800">{values.dueDate}</span></div>}
          </div>
        </div>
      </div>
      <div className="h-px bg-slate-200" />
      <div className="grid grid-cols-2 gap-4">
        <div className="bg-slate-50 rounded-lg p-3">
          <p className="text-[10px] uppercase font-bold text-slate-400 tracking-wider mb-1.5">فاتورة إلى</p>
          <p className="font-semibold">{values.clientName || "اسم العميل"}</p>
          {values.clientTrn && <p className="text-xs text-gray-500">TRN: {values.clientTrn}</p>}
          {values.clientAddress && <p className="text-xs text-gray-500 whitespace-pre-line">{values.clientAddress}</p>}
          {values.clientPhone && <p className="text-xs text-gray-500">هاتف: {values.clientPhone}</p>}
        </div>
        <div className="bg-blue-600 rounded-lg p-3 text-white">
          <p className="text-[10px] uppercase font-bold tracking-wider mb-1.5 opacity-70">الإجمالي المستحق</p>
          <p className="text-2xl font-extrabold">{fmt(totals.total)}</p>
          <p className="text-xs opacity-70 mt-0.5">{currency}</p>
        </div>
      </div>
      <div className="overflow-hidden rounded-lg border border-slate-200">
        <table className="w-full text-xs">
          <thead>
            <tr className="bg-slate-800 text-white">
              <th className="text-right py-2 px-3 font-semibold">الوصف</th>
              <th className="text-center py-2 px-2 font-semibold w-14">الكمية</th>
              <th className="text-right py-2 px-2 font-semibold w-20">السعر</th>
              <th className="text-center py-2 px-2 font-semibold w-12">ضريبة</th>
              <th className="text-right py-2 px-3 font-semibold w-20">الإجمالي</th>
            </tr>
          </thead>
          <tbody>
            {(values.items || []).map((item, i) => {
              const { subtotal } = calcItem(item as { quantity: number; unitPrice: number; vatRate: number });
              return (
                <tr key={i} className={i % 2 === 0 ? "bg-white" : "bg-slate-50"}>
                  <td className="py-2 px-3 text-gray-800">{item.description || <span className="text-gray-300">—</span>}</td>
                  <td className="py-2 px-2 text-center text-gray-600">{item.quantity}</td>
                  <td className="py-2 px-2 text-right font-mono text-gray-600">{fmt(item.unitPrice || 0)}</td>
                  <td className="py-2 px-2 text-center text-gray-500">{item.vatRate || 0}%</td>
                  <td className="py-2 px-3 text-right font-mono font-medium text-gray-800">{fmt(subtotal)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <div className="flex justify-end">
        <div className="w-64 space-y-1.5 text-xs">
          <div className="flex justify-between text-gray-600"><span>المجموع قبل الضريبة</span><span className="font-mono">{fmt(totals.subtotal)} {currency}</span></div>
          <div className="flex justify-between text-gray-600"><span>ضريبة القيمة المضافة</span><span className="font-mono">{fmt(totals.vat)} {currency}</span></div>
          <div className="h-px bg-slate-200 my-1" />
          <div className="flex justify-between font-bold text-sm bg-slate-100 rounded p-2">
            <span>الإجمالي الكامل</span>
            <span className="font-mono text-blue-600">{fmt(totals.total)} {currency}</span>
          </div>
        </div>
      </div>
      {values.notes && (
        <div className="bg-amber-50 border border-amber-200 rounded-lg p-3">
          <p className="text-[10px] uppercase font-bold text-amber-600 tracking-wider mb-1">ملاحظات</p>
          <p className="text-xs text-gray-700 whitespace-pre-line">{values.notes}</p>
        </div>
      )}
      <div className="h-px bg-slate-200" />
      <div className="flex justify-between text-[10px] text-gray-400">
        <span>{values.companyName}</span>
        <span>شكراً لتعاملكم معنا</span>
      </div>
    </div>
  );
}
