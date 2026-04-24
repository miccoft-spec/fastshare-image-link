import { useState, useEffect } from "react";
import { useParams, useLocation, Link } from "wouter";
import { useListInvoices, useGetProject, useDeleteInvoice, getListInvoicesQueryKey, getGetProjectQueryKey, listInvoices } from "@workspace/api-client-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { ArrowLeft, ShoppingBag, List, ChevronLeft, ChevronRight, Download, Loader2, TrendingDown, TrendingUp, Trash2, FilePlus, Search, X } from "lucide-react";
import { Input } from "@/components/ui/input";
import { useToast } from "@/hooks/use-toast";
import { useQueryClient } from "@tanstack/react-query";
import * as XLSX from "xlsx";
import { AddExpenseDialog } from "@/components/add-expense-dialog";

const CURRENT_YEAR = new Date().getFullYear();
const YEAR_OPTIONS = Array.from({ length: CURRENT_YEAR - 2019 }, (_, i) => CURRENT_YEAR - i);

export default function ProjectInvoices() {
  const params = useParams<{ id: string }>();
  const projectId = Number(params.id);
  const [, setLocation] = useLocation();
  const { toast } = useToast();

  const [page, setPage] = useState(1);
  const [typeFilter, setTypeFilter] = useState<string>("all");
  const [yearFilter, setYearFilter] = useState<string>("all");
  const [categoryFilter, setCategoryFilter] = useState<string>("all");
  const [searchQuery, setSearchQuery] = useState<string>("");
  const [debouncedQ, setDebouncedQ] = useState<string>("");
  const [exporting, setExporting] = useState(false);
  const [deleteTargetId, setDeleteTargetId] = useState<number | null>(null);
  const [showExpenseDialog, setShowExpenseDialog] = useState(false);
  const LIMIT = 20;

  const queryClient = useQueryClient();
  const deleteMutation = useDeleteInvoice();

  const selectedYear = yearFilter === "all" ? undefined : Number(yearFilter);
  const selectedType = typeFilter === "all" ? undefined : (typeFilter as "shop" | "itemized");
  const selectedCategory = categoryFilter === "all" ? undefined : (categoryFilter as "expenses" | "sales");

  const { data: project } = useGetProject(
    projectId,
    { query: { queryKey: getGetProjectQueryKey(projectId) } }
  );

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedQ(searchQuery.trim());
    }, 300);
    return () => clearTimeout(timer);
  }, [searchQuery]);

  const queryParams = {
    projectId,
    page,
    limit: LIMIT,
    ...(selectedYear !== undefined && { year: selectedYear }),
    ...(selectedType !== undefined && { type: selectedType }),
    ...(selectedCategory !== undefined && { category: selectedCategory }),
    ...(debouncedQ && { q: debouncedQ }),
  };

  const { data, isLoading } = useListInvoices(
    queryParams,
    { query: { queryKey: getListInvoicesQueryKey(queryParams), staleTime: 0 } }
  );

  const totalPages = data ? Math.ceil(data.total / LIMIT) : 1;

  const handleExport = async () => {
    setExporting(true);
    try {
      // Fetch all invoices for this project (ignore current UI filters)
      const allData = await listInvoices({
        projectId,
        year: yearFilter !== "all" ? Number(yearFilter) : undefined,
        page: 1,
        limit: 9999,
      });

      const all = allData.invoices ?? [];

      // Build a row from an invoice
      const toRow = (inv: typeof all[0]) => ({
        "#":                      inv.serialNumber != null ? String(inv.serialNumber).padStart(4, "0") : "",
        "رقم الفاتورة":           inv.internalNumber ?? "",
        "التاريخ":                inv.date ?? "",
        "المورد / العميل":        inv.supplier ?? "",
        "التصنيف":                inv.category === "sales" ? "مبيعات" : "مصاريف",
        "الفئة الفرعية":          subcategoryLabel(inv.subcategory as string),
        "النوع":                  inv.type === "itemized" ? "مفصّلة" : "بسيطة",
        "ضريبة القيمة المضافة":   Number(inv.vat ?? 0),
        "الإجمالي":               Number(inv.total ?? 0),
        "العملة":                 inv.currency ?? "AED",
        "السنة":                  inv.year ?? "",
      });

      const colWidths = [
        { wch: 8 }, { wch: 20 }, { wch: 14 }, { wch: 32 }, { wch: 12 }, { wch: 16 },
        { wch: 10 }, { wch: 14 }, { wch: 14 }, { wch: 8 }, { wch: 8 },
      ];

      const makeSheet = (rows: typeof all) => {
        const data = rows.map(toRow);
        if (!data.length) data.push({} as ReturnType<typeof toRow>); // empty placeholder
        const ws = XLSX.utils.json_to_sheet(data);
        ws["!cols"] = colWidths;
        return ws;
      };

      // Sheet groupings
      const knownSubs = ["fuel","purchases","maintenance","other_expenses","item","shop_expenses","rent","salaries"];
      const groups: { name: string; filter: (inv: typeof all[0]) => boolean }[] = [
        { name: "ملخص كامل",        filter: () => true },
        { name: "مبيعات",           filter: (inv) => inv.category === "sales" },
        { name: "بترول",            filter: (inv) => inv.category === "expenses" && inv.subcategory === "fuel" },
        { name: "مشتريات",          filter: (inv) => inv.category === "expenses" && (inv.subcategory === "purchases" || inv.subcategory === "item") },
        { name: "صيانة",            filter: (inv) => inv.category === "expenses" && inv.subcategory === "maintenance" },
        { name: "مصاريف-أخرى",     filter: (inv) => inv.category === "expenses" && (inv.subcategory === "other_expenses" || inv.subcategory === "shop_expenses" || !knownSubs.includes(inv.subcategory as string)) },
        { name: "إيجار",            filter: (inv) => inv.category === "expenses" && inv.subcategory === "rent" },
        { name: "رواتب",            filter: (inv) => inv.category === "expenses" && inv.subcategory === "salaries" },
      ];

      const wb = XLSX.utils.book_new();

      // Add summary sheet first with totals per category
      const summaryRows = groups.slice(1).map((g) => {
        const subset = all.filter(g.filter);
        const totalAmt = subset.reduce((s, i) => s + Number(i.total ?? 0), 0);
        const totalVat = subset.reduce((s, i) => s + Number(i.vat ?? 0), 0);
        return {
          "التصنيف":         g.name,
          "عدد الفواتير":    subset.length,
          "إجمالي الضريبة":  totalVat,
          "الإجمالي":        totalAmt,
        };
      });
      const summaryWs = XLSX.utils.json_to_sheet(summaryRows);
      summaryWs["!cols"] = [{ wch: 18 }, { wch: 14 }, { wch: 16 }, { wch: 14 }];
      XLSX.utils.book_append_sheet(wb, summaryWs, "ملخص إجمالي");

      // Add a sheet per group (only if it has data)
      groups.forEach((g) => {
        const subset = all.filter(g.filter);
        if (subset.length > 0) {
          XLSX.utils.book_append_sheet(wb, makeSheet(subset), g.name);
        }
      });

      const companyName = project?.name ?? "شركة";
      const yearLabel = yearFilter !== "all" ? `_${yearFilter}` : "";
      const fileName = `${companyName}${yearLabel}_تقرير_مالي.xlsx`;
      XLSX.writeFile(wb, fileName);

      const totalInvoices = all.length;
      toast({ title: "✓ تم التصدير", description: `${totalInvoices} فاتورة في ${wb.SheetNames.length} شيتات` });
    } catch {
      toast({ title: "خطأ في التصدير", variant: "destructive" });
    } finally {
      setExporting(false);
    }
  };

  function subcategoryLabel(sub: string | undefined) {
    const map: Record<string, string> = {
      fuel:            "⛽ بترول",
      purchases:       "🛒 مشتريات",
      maintenance:     "🔧 صيانة",
      other_expenses:  "📋 مصاريف أخرى",
      item:            "🛒 مشتريات",
      shop_expenses:   "📋 مصاريف تشغيلية",
      rent:            "🏢 إيجار",
      salaries:        "👥 رواتب وأجور",
    };
    return sub ? (map[sub] ?? sub) : "";
  }

  const handleDelete = () => {
    if (!deleteTargetId) return;
    deleteMutation.mutate({ id: deleteTargetId }, {
      onSuccess: () => {
        toast({ title: "تم الحذف", description: "تم حذف الفاتورة بنجاح." });
        queryClient.invalidateQueries({ queryKey: getListInvoicesQueryKey(queryParams) });
        setDeleteTargetId(null);
      },
      onError: () => {
        toast({ title: "خطأ", description: "فشل حذف الفاتورة.", variant: "destructive" });
        setDeleteTargetId(null);
      }
    });
  };

  const deleteTarget = data?.invoices?.find((inv) => inv.id === deleteTargetId);

  return (
    <div className="space-y-6 max-w-6xl mx-auto">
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
          <h1 className="text-xl font-bold">الفواتير</h1>
        </div>

        {/* Filters + Export */}
        <div className="flex items-center gap-2 flex-wrap">
          {/* Search */}
          <div className="relative">
            <Search className="absolute right-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground" />
            <Input
              placeholder="بحث: مورد، TRN، بترول، صنف..."
              value={searchQuery}
              onChange={(e) => { setSearchQuery(e.target.value); setPage(1); }}
              className="h-8 w-52 text-sm pr-8 pl-7"
              dir="rtl"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => { setSearchQuery(""); setDebouncedQ(""); setPage(1); }}
                className="absolute left-2 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          {/* Year filter */}
          <Select
            value={yearFilter}
            onValueChange={(v) => { setYearFilter(v); setPage(1); }}
          >
            <SelectTrigger className="w-28 h-8 text-sm">
              <SelectValue placeholder="السنة" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">كل السنوات</SelectItem>
              {YEAR_OPTIONS.map((y) => (
                <SelectItem key={y} value={String(y)}>{y}</SelectItem>
              ))}
            </SelectContent>
          </Select>

          {/* Category filter */}
          <Select value={categoryFilter} onValueChange={(v) => { setCategoryFilter(v); setPage(1); }}>
            <SelectTrigger className="w-32 h-8 text-sm">
              <SelectValue placeholder="التصنيف" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">كل التصنيفات</SelectItem>
              <SelectItem value="expenses">
                <span className="flex items-center gap-1.5"><TrendingDown className="h-3.5 w-3.5 text-red-500" /> مصاريف</span>
              </SelectItem>
              <SelectItem value="sales">
                <span className="flex items-center gap-1.5"><TrendingUp className="h-3.5 w-3.5 text-emerald-500" /> مبيعات</span>
              </SelectItem>
            </SelectContent>
          </Select>

          {/* Type filter */}
          <Select value={typeFilter} onValueChange={(v) => { setTypeFilter(v); setPage(1); }}>
            <SelectTrigger className="w-32 h-8 text-sm">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">كل الأنواع</SelectItem>
              <SelectItem value="shop">إيصالات</SelectItem>
              <SelectItem value="itemized">مفصّلة</SelectItem>
            </SelectContent>
          </Select>

          {/* Add expense manually */}
          <Button
            size="sm"
            onClick={() => setShowExpenseDialog(true)}
            className="h-8 gap-1.5 bg-red-600 hover:bg-red-700 text-white"
            data-testid="button-add-expense"
          >
            <TrendingDown className="h-3.5 w-3.5" />
            إضافة مصروف
          </Button>

          {/* Add sales invoice manually */}
          <Button
            size="sm"
            onClick={() => setLocation(`/issue-invoice?projectId=${projectId}`)}
            className="h-8 gap-1.5 bg-emerald-600 hover:bg-emerald-700 text-white"
            data-testid="button-add-manual-invoice"
          >
            <FilePlus className="h-3.5 w-3.5" />
            فاتورة مبيعات
          </Button>

          {/* Excel export */}
          <Button
            size="sm"
            variant="outline"
            onClick={handleExport}
            disabled={exporting || !data?.invoices?.length}
            className="h-8 gap-1.5"
            data-testid="button-export-excel"
          >
            {exporting ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Download className="h-3.5 w-3.5" />
            )}
            تصدير Excel
          </Button>
        </div>
      </div>

      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base flex items-center gap-2">
            {data ? `${data.total} فاتورة` : "الفواتير"}
            {yearFilter !== "all" && (
              <Badge variant="secondary" className="text-xs font-mono">
                {yearFilter}
              </Badge>
            )}
          </CardTitle>
        </CardHeader>
        <CardContent className="p-0">
          {isLoading ? (
            <div className="p-6 space-y-3">
              {[...Array(5)].map((_, i) => <Skeleton key={i} className="h-10 w-full" />)}
            </div>
          ) : data?.invoices && data.invoices.length > 0 ? (
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="font-semibold w-14 text-center">#</TableHead>
                    <TableHead className="font-semibold">رقم الفاتورة</TableHead>
                    <TableHead className="font-semibold">المورد</TableHead>
                    <TableHead className="font-semibold">التاريخ</TableHead>
                    <TableHead className="font-semibold">السنة</TableHead>
                    <TableHead className="font-semibold">النوع</TableHead>
                    <TableHead className="font-semibold">الضريبة</TableHead>
                    <TableHead className="text-right font-semibold">الإجمالي</TableHead>
                    <TableHead className="w-12"></TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {data.invoices.map((inv) => (
                    <TableRow
                      key={inv.id}
                      className="cursor-pointer hover:bg-muted/50"
                      onClick={() => setLocation(`/invoices/${inv.id}?from=/projects/${projectId}/invoices`)}
                    >
                      <TableCell className="text-center">
                        <span className="inline-flex items-center justify-center w-9 h-6 rounded-md bg-slate-100 text-slate-700 text-xs font-bold font-mono tabular-nums">
                          {inv.serialNumber != null ? String(inv.serialNumber).padStart(4, "0") : "—"}
                        </span>
                      </TableCell>
                      <TableCell className="font-mono text-xs text-primary font-medium">
                        {inv.internalNumber}
                      </TableCell>
                      <TableCell className="font-medium" dir="auto">{inv.supplier}</TableCell>
                      <TableCell className="text-muted-foreground">{inv.date || "—"}</TableCell>
                      <TableCell>
                        <Badge variant="outline" className="text-xs font-mono">
                          {inv.year}
                        </Badge>
                      </TableCell>
                      <TableCell>
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <Badge
                            variant={inv.type === "itemized" ? "default" : "secondary"}
                            className="text-xs gap-1"
                          >
                            {inv.type === "itemized"
                              ? <><List className="h-3 w-3" /> مفصّلة</>
                              : <><ShoppingBag className="h-3 w-3" /> إيصال</>
                            }
                          </Badge>
                          {inv.subcategory && (
                            <Badge variant="outline" className="text-xs border-orange-300 text-orange-700 bg-orange-50">
                              {subcategoryLabel(inv.subcategory as string)}
                            </Badge>
                          )}
                        </div>
                      </TableCell>
                      <TableCell className="tabular-nums">{inv.vat.toFixed(2)}</TableCell>
                      <TableCell className="text-right font-semibold tabular-nums">
                        {inv.total.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} {inv.currency}
                      </TableCell>
                      <TableCell onClick={(e) => e.stopPropagation()}>
                        <Button
                          variant="ghost"
                          size="icon"
                          className="h-7 w-7 text-muted-foreground hover:text-destructive hover:bg-destructive/10"
                          onClick={() => setDeleteTargetId(inv.id)}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </Button>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          ) : (
            <div className="py-12 text-center text-muted-foreground">
              <p>
                {yearFilter !== "all"
                  ? `لا توجد فواتير لسنة ${yearFilter}`
                  : "لا توجد فواتير لهذه الشركة بعد"}
              </p>
            </div>
          )}

          {/* Pagination */}
          {totalPages > 1 && (
            <div className="flex items-center justify-between px-4 py-3 border-t">
              <p className="text-sm text-muted-foreground">
                صفحة {page} من {totalPages} • إجمالي {data?.total} فاتورة
              </p>
              <div className="flex gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  disabled={page === 1}
                >
                  <ChevronRight className="h-4 w-4" />
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                  disabled={page === totalPages}
                >
                  <ChevronLeft className="h-4 w-4" />
                </Button>
              </div>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Delete Confirmation Dialog */}
      <AlertDialog open={deleteTargetId !== null} onOpenChange={(open) => { if (!open) setDeleteTargetId(null); }}>
        <AlertDialogContent dir="rtl">
          <AlertDialogHeader>
            <AlertDialogTitle>تأكيد الحذف</AlertDialogTitle>
            <AlertDialogDescription>
              هل أنت متأكد من حذف الفاتورة{" "}
              <span className="font-mono font-semibold text-foreground">{deleteTarget?.internalNumber}</span>
              ؟ لا يمكن التراجع عن هذا الإجراء.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter className="flex-row-reverse gap-2 sm:justify-start">
            <AlertDialogCancel>إلغاء</AlertDialogCancel>
            <AlertDialogAction
              onClick={handleDelete}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90 gap-2"
              disabled={deleteMutation.isPending}
            >
              {deleteMutation.isPending && <Loader2 className="h-4 w-4 animate-spin" />}
              <Trash2 className="h-4 w-4" />
              حذف
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Expense dialog */}
      <AddExpenseDialog
        open={showExpenseDialog}
        onClose={() => setShowExpenseDialog(false)}
        projectId={projectId}
      />
    </div>
  );
}
