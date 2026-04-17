import { useState, useRef } from "react";
import { useParams, useLocation } from "wouter";
import { useGetProject, getGetProjectQueryKey, listInvoices } from "@workspace/api-client-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Skeleton } from "@/components/ui/skeleton";
import { Separator } from "@/components/ui/separator";
import {
  ArrowLeft, Download, Printer, Loader2, TrendingDown, TrendingUp,
  Receipt, AlertCircle,
} from "lucide-react";
import { useToast } from "@/hooks/use-toast";
import * as XLSX from "xlsx";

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

  const handlePrint = () => {
    window.print();
  };

  const summary = summaryByYear();

  return (
    <>
      {/* Print Styles */}
      <style>{`
        @media print {
          body > * { display: none !important; }
          #print-report { display: block !important; }
          #print-report .no-print { display: none !important; }
          @page { margin: 1.5cm; }
        }
        @media screen {
          #print-report { display: block; }
        }
      `}</style>

      <div id="print-report" className="space-y-6 max-w-5xl mx-auto pb-10">
        {/* Header */}
        <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 no-print">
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
        <Card className="no-print">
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

        {/* Report Content */}
        {fetched && invoices && (
          <div ref={printRef} className="space-y-6">
            {/* Print header */}
            <div className="hidden print:block text-center mb-6">
              <h2 className="text-2xl font-bold">{project?.name}</h2>
              <p className="text-muted-foreground">
                التقرير المالي{yearFilter !== "all" ? ` — سنة ${yearFilter}` : ""}
                {categoryFilter !== "all" ? ` — ${categoryLabel(categoryFilter)}` : ""}
              </p>
              <p className="text-xs text-muted-foreground mt-1">
                تاريخ الطباعة: {new Date().toLocaleDateString("ar-SA")}
              </p>
            </div>

            {/* Export Buttons */}
            <div className="flex items-center justify-between no-print">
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
                <Button variant="outline" size="sm" onClick={handlePrint} className="gap-1.5">
                  <Printer className="h-3.5 w-3.5" />
                  طباعة / PDF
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
