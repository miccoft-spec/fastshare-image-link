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
import { ArrowLeft, ShoppingBag, List, ChevronLeft, ChevronRight, Download, Loader2, TrendingDown, TrendingUp, Trash2, FilePlus, Search, X, AlertTriangle, ChevronDown, ChevronUp, Copy, Ban } from "lucide-react";
import { Input } from "@/components/ui/input";
import { useToast } from "@/hooks/use-toast";
import { useQueryClient } from "@tanstack/react-query";
import * as XLSX from "xlsx";
import { AddExpenseDialog } from "@/components/add-expense-dialog";
import type { Invoice } from "@workspace/api-client-react";

const CURRENT_YEAR = new Date().getFullYear();
const YEAR_OPTIONS = Array.from({ length: CURRENT_YEAR - 2019 }, (_, i) => CURRENT_YEAR - i);

/** Extract the sequential number suffix from an internal number like "INV-2026-0007" → "0007" */
const seqNum = (internalNumber: string) => internalNumber.split("-").pop() ?? "—";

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
    electricity:     "⚡ كهرباء",
    government:      "🏛️ حكومي",
  };
  return sub ? (map[sub] ?? sub) : "";
}

export default function ProjectInvoices() {
  const params = useParams<{ id: string }>();
  const projectId = Number(params.id);
  const [, setLocation] = useLocation();
  const { toast } = useToast();

  const [page, setPage] = useState(1);
  const [salesPage, setSalesPage] = useState(1);
  const [expensesPage, setExpensesPage] = useState(1);
  const [typeFilter, setTypeFilter] = useState<string>("all");
  const [yearFilter, setYearFilter] = useState<string>("all");
  const [categoryFilter, setCategoryFilter] = useState<string>("all");
  const [searchQuery, setSearchQuery] = useState<string>("");
  const [debouncedQ, setDebouncedQ] = useState<string>("");
  const [exporting, setExporting] = useState(false);
  const [deleteTargetId, setDeleteTargetId] = useState<number | null>(null);
  const [showExpenseDialog, setShowExpenseDialog] = useState(false);
  const [showDuplicates, setShowDuplicates] = useState(false);
  const [duplicates, setDuplicates] = useState<Invoice[]>([]);
  const [duplicatesLoading, setDuplicatesLoading] = useState(false);
  const [dupDeleteTargetId, setDupDeleteTargetId] = useState<number | null>(null);
  const [showZeroVat, setShowZeroVat] = useState(false);
  const [zeroVatInvoices, setZeroVatInvoices] = useState<Invoice[]>([]);
  const [zeroVatLoading, setZeroVatLoading] = useState(false);
  const LIMIT = 20;

  const BASE = import.meta.env.BASE_URL?.replace(/\/$/, "") || "";

  const fetchDuplicates = async () => {
    setDuplicatesLoading(true);
    try {
      const params = new URLSearchParams({ projectId: String(projectId) });
      if (yearFilter !== "all") params.set("year", yearFilter);
      const res = await fetch(`${BASE}/api/invoices/duplicates?${params}`);
      const json = await res.json();
      setDuplicates(json.duplicates ?? []);
    } catch {
      toast({ title: "خطأ", description: "تعذّر جلب الفواتير المكررة", variant: "destructive" });
    } finally {
      setDuplicatesLoading(false);
    }
  };

  const handleToggleDuplicates = () => {
    if (!showDuplicates) fetchDuplicates();
    setShowDuplicates((v) => !v);
  };

  const fetchZeroVat = async () => {
    setZeroVatLoading(true);
    try {
      const params = new URLSearchParams({ projectId: String(projectId) });
      if (yearFilter !== "all") params.set("year", yearFilter);
      if (categoryFilter !== "all") params.set("category", categoryFilter);
      const res = await fetch(`${BASE}/api/invoices/zero-vat?${params}`);
      const json = await res.json();
      setZeroVatInvoices(json.invoices ?? []);
    } catch {
      toast({ title: "خطأ", description: "تعذّر جلب الفواتير غير الضريبية", variant: "destructive" });
    } finally {
      setZeroVatLoading(false);
    }
  };

  const handleToggleZeroVat = () => {
    if (!showZeroVat) fetchZeroVat();
    setShowZeroVat((v) => !v);
  };

  const queryClient = useQueryClient();
  const deleteMutation = useDeleteInvoice();

  const selectedYear = yearFilter === "all" ? undefined : Number(yearFilter);
  const selectedType = typeFilter === "all" ? undefined : (typeFilter as "shop" | "itemized");
  const selectedCategory = categoryFilter === "all" ? undefined : (categoryFilter as "expenses" | "sales");
  const isAllMode = categoryFilter === "all" && !debouncedQ;

  const { data: project } = useGetProject(
    projectId,
    { query: { queryKey: getGetProjectQueryKey(projectId) } }
  );

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedQ(searchQuery.trim()), 300);
    return () => clearTimeout(timer);
  }, [searchQuery]);

  // ── Single combined query (used when category is filtered or searching)
  const queryParams = {
    projectId, page, limit: LIMIT,
    ...(selectedYear !== undefined && { year: selectedYear }),
    ...(selectedType !== undefined && { type: selectedType }),
    ...(selectedCategory !== undefined && { category: selectedCategory }),
    ...(debouncedQ && { q: debouncedQ }),
  };
  const { data, isLoading } = useListInvoices(
    queryParams,
    { query: { queryKey: getListInvoicesQueryKey(queryParams), staleTime: 0, enabled: !isAllMode } }
  );

  // ── Split queries: sales + expenses (used only in all-mode)
  const salesParams = {
    projectId, page: salesPage, limit: LIMIT, category: "sales" as const,
    ...(selectedYear !== undefined && { year: selectedYear }),
    ...(selectedType !== undefined && { type: selectedType }),
  };
  const expensesParams = {
    projectId, page: expensesPage, limit: LIMIT, category: "expenses" as const,
    ...(selectedYear !== undefined && { year: selectedYear }),
    ...(selectedType !== undefined && { type: selectedType }),
  };
  const { data: salesData, isLoading: salesLoading } = useListInvoices(
    salesParams,
    { query: { queryKey: getListInvoicesQueryKey(salesParams), staleTime: 0, enabled: isAllMode } }
  );
  const { data: expensesData, isLoading: expensesLoading } = useListInvoices(
    expensesParams,
    { query: { queryKey: getListInvoicesQueryKey(expensesParams), staleTime: 0, enabled: isAllMode } }
  );

  const totalPages = data ? Math.ceil(data.total / LIMIT) : 1;
  const salesTotalPages = salesData ? Math.ceil(salesData.total / LIMIT) : 1;
  const expensesTotalPages = expensesData ? Math.ceil(expensesData.total / LIMIT) : 1;

  // ── Excel export
  const handleExport = async () => {
    setExporting(true);
    try {
      const allData = await listInvoices({ projectId, year: yearFilter !== "all" ? Number(yearFilter) : undefined, page: 1, limit: 9999 });
      const all = allData.invoices ?? [];

      const toRow = (inv: typeof all[0]) => ({
        "#": inv.serialNumber != null ? String(inv.serialNumber).padStart(4, "0") : "",
        "رقم الفاتورة": inv.internalNumber ?? "",
        "التاريخ": inv.date ?? "",
        "المورد / العميل": inv.supplier ?? "",
        "التصنيف": inv.category === "sales" ? "مبيعات" : "مصاريف",
        "الفئة الفرعية": subcategoryLabel(inv.subcategory as string),
        "النوع": inv.type === "itemized" ? "مفصّلة" : "بسيطة",
        "ضريبة القيمة المضافة": Number(inv.vat ?? 0),
        "الإجمالي": Number(inv.total ?? 0),
        "العملة": inv.currency ?? "AED",
        "السنة": inv.year ?? "",
      });

      const colWidths = [
        { wch: 8 }, { wch: 20 }, { wch: 14 }, { wch: 32 }, { wch: 12 }, { wch: 16 },
        { wch: 10 }, { wch: 14 }, { wch: 14 }, { wch: 8 }, { wch: 8 },
      ];

      const makeSheet = (rows: typeof all) => {
        const data = rows.map(toRow);
        if (!data.length) data.push({} as ReturnType<typeof toRow>);
        const ws = XLSX.utils.json_to_sheet(data);
        ws["!cols"] = colWidths;
        return ws;
      };

      const knownSubs = ["fuel","purchases","maintenance","other_expenses","item","shop_expenses","rent","salaries"];
      const groups: { name: string; filter: (inv: typeof all[0]) => boolean }[] = [
        { name: "ملخص كامل", filter: () => true },
        { name: "مبيعات", filter: (inv) => inv.category === "sales" },
        { name: "بترول", filter: (inv) => inv.category === "expenses" && inv.subcategory === "fuel" },
        { name: "مشتريات", filter: (inv) => inv.category === "expenses" && (inv.subcategory === "purchases" || inv.subcategory === "item") },
        { name: "صيانة", filter: (inv) => inv.category === "expenses" && inv.subcategory === "maintenance" },
        { name: "مصاريف-أخرى", filter: (inv) => inv.category === "expenses" && (inv.subcategory === "other_expenses" || inv.subcategory === "shop_expenses" || !knownSubs.includes(inv.subcategory as string)) },
        { name: "إيجار", filter: (inv) => inv.category === "expenses" && inv.subcategory === "rent" },
        { name: "رواتب", filter: (inv) => inv.category === "expenses" && inv.subcategory === "salaries" },
      ];

      const wb = XLSX.utils.book_new();
      const summaryRows = groups.slice(1).map((g) => {
        const subset = all.filter(g.filter);
        return {
          "التصنيف": g.name,
          "عدد الفواتير": subset.length,
          "إجمالي الضريبة": subset.reduce((s, i) => s + Number(i.vat ?? 0), 0),
          "الإجمالي": subset.reduce((s, i) => s + Number(i.total ?? 0), 0),
        };
      });
      const summaryWs = XLSX.utils.json_to_sheet(summaryRows);
      summaryWs["!cols"] = [{ wch: 18 }, { wch: 14 }, { wch: 16 }, { wch: 14 }];
      XLSX.utils.book_append_sheet(wb, summaryWs, "ملخص إجمالي");

      groups.forEach((g) => {
        const subset = all.filter(g.filter);
        if (subset.length > 0) XLSX.utils.book_append_sheet(wb, makeSheet(subset), g.name);
      });

      const companyName = project?.name ?? "شركة";
      const yearLabel = yearFilter !== "all" ? `_${yearFilter}` : "";
      XLSX.writeFile(wb, `${companyName}${yearLabel}_تقرير_مالي.xlsx`);
      toast({ title: "✓ تم التصدير", description: `${all.length} فاتورة في ${wb.SheetNames.length} شيتات` });
    } catch {
      toast({ title: "خطأ في التصدير", variant: "destructive" });
    } finally {
      setExporting(false);
    }
  };

  const handleDelete = () => {
    if (!deleteTargetId) return;
    deleteMutation.mutate({ id: deleteTargetId }, {
      onSuccess: () => {
        toast({ title: "تم الحذف", description: "تم حذف الفاتورة بنجاح." });
        queryClient.invalidateQueries({ queryKey: getListInvoicesQueryKey(queryParams) });
        queryClient.invalidateQueries({ queryKey: getListInvoicesQueryKey(salesParams) });
        queryClient.invalidateQueries({ queryKey: getListInvoicesQueryKey(expensesParams) });
        setDeleteTargetId(null);
      },
      onError: () => {
        toast({ title: "خطأ", description: "فشل حذف الفاتورة.", variant: "destructive" });
        setDeleteTargetId(null);
      }
    });
  };

  const handleDupDelete = () => {
    if (!dupDeleteTargetId) return;
    deleteMutation.mutate({ id: dupDeleteTargetId }, {
      onSuccess: () => {
        toast({ title: "تم الحذف", description: "تم حذف الفاتورة المكررة." });
        setDuplicates((prev) => prev.filter((d) => d.id !== dupDeleteTargetId));
        setDupDeleteTargetId(null);
      },
      onError: () => {
        toast({ title: "خطأ", description: "فشل حذف الفاتورة.", variant: "destructive" });
        setDupDeleteTargetId(null);
      }
    });
  };

  const allInvoices = isAllMode
    ? [...(salesData?.invoices ?? []), ...(expensesData?.invoices ?? [])]
    : (data?.invoices ?? []);
  const deleteTarget = allInvoices.find((inv) => inv.id === deleteTargetId);

  // ── Shared invoice table renderer
  const InvoiceTable = ({
    invoices,
    loading,
    emptyText,
    page: pg,
    totalPages: tp,
    onPageChange,
    accentColor,
  }: {
    invoices: Invoice[];
    loading: boolean;
    emptyText: string;
    page: number;
    totalPages: number;
    onPageChange: (p: number) => void;
    accentColor: "emerald" | "orange";
  }) => {
    const accent = accentColor === "emerald"
      ? { badge: "border-emerald-300 bg-emerald-50 text-emerald-700", serial: "bg-emerald-50 text-emerald-700" }
      : { badge: "border-orange-300 bg-orange-50 text-orange-700", serial: "bg-orange-50 text-orange-700" };

    if (loading) return (
      <div className="p-4 space-y-2">
        {[...Array(4)].map((_, i) => <Skeleton key={i} className="h-9 w-full" />)}
      </div>
    );
    if (!invoices.length) return (
      <div className="py-10 text-center text-muted-foreground text-sm">{emptyText}</div>
    );
    return (
      <>
        <div className="overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="w-12 text-center font-semibold">#</TableHead>
                <TableHead className="font-semibold text-xs">رقم الفاتورة</TableHead>
                <TableHead className="font-semibold">المورد / العميل</TableHead>
                <TableHead className="font-semibold">التاريخ</TableHead>
                <TableHead className="font-semibold text-right">الإجمالي</TableHead>
                <TableHead className="w-9"></TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {invoices.map((inv) => (
                <TableRow
                  key={inv.id}
                  className="cursor-pointer hover:bg-muted/50 text-sm"
                  onClick={() => setLocation(`/invoices/${inv.id}?from=/projects/${projectId}/invoices`)}
                >
                  <TableCell className="text-center py-2">
                    <span className={`inline-flex items-center justify-center w-8 h-5 rounded text-[11px] font-bold font-mono ${accent.serial}`}>
                      {seqNum(inv.internalNumber)}
                    </span>
                  </TableCell>
                  <TableCell className="font-mono text-[11px] text-primary font-medium py-2">
                    {inv.internalNumber}
                  </TableCell>
                  <TableCell className="font-medium py-2 max-w-[140px] truncate" dir="auto">
                    {inv.supplier}
                  </TableCell>
                  <TableCell className="text-muted-foreground py-2 text-xs">
                    {inv.date || "—"}
                  </TableCell>
                  <TableCell className="text-right font-semibold tabular-nums py-2 text-xs">
                    {inv.total.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                    <span className="text-muted-foreground ml-1 font-normal">{inv.currency}</span>
                  </TableCell>
                  <TableCell className="py-2" onClick={(e) => e.stopPropagation()}>
                    <Button
                      variant="ghost"
                      size="icon"
                      className="h-6 w-6 text-muted-foreground hover:text-destructive hover:bg-destructive/10"
                      onClick={() => setDeleteTargetId(inv.id)}
                    >
                      <Trash2 className="h-3 w-3" />
                    </Button>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
        {tp > 1 && (
          <div className="flex items-center justify-between px-3 py-2 border-t text-xs text-muted-foreground">
            <span>صفحة {pg} / {tp}</span>
            <div className="flex gap-1">
              <Button variant="outline" size="icon" className="h-6 w-6" onClick={() => onPageChange(Math.max(1, pg - 1))} disabled={pg === 1}>
                <ChevronRight className="h-3 w-3" />
              </Button>
              <Button variant="outline" size="icon" className="h-6 w-6" onClick={() => onPageChange(Math.min(tp, pg + 1))} disabled={pg === tp}>
                <ChevronLeft className="h-3 w-3" />
              </Button>
            </div>
          </div>
        )}
      </>
    );
  };

  // ── Single-category table (full width, when filter is active)
  const SingleTable = () => {
    if (isLoading) return (
      <div className="p-6 space-y-3">
        {[...Array(5)].map((_, i) => <Skeleton key={i} className="h-10 w-full" />)}
      </div>
    );
    if (!data?.invoices?.length) return (
      <div className="py-12 text-center text-muted-foreground">
        <p>{yearFilter !== "all" ? `لا توجد فواتير لسنة ${yearFilter}` : "لا توجد فواتير بعد"}</p>
      </div>
    );
    return (
      <>
        <div className="overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="font-semibold w-14 text-center">#</TableHead>
                <TableHead className="font-semibold">رقم الفاتورة</TableHead>
                <TableHead className="font-semibold">المورد / العميل</TableHead>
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
                      {seqNum(inv.internalNumber)}
                    </span>
                  </TableCell>
                  <TableCell className="font-mono text-xs text-primary font-medium">{inv.internalNumber}</TableCell>
                  <TableCell className="font-medium" dir="auto">{inv.supplier}</TableCell>
                  <TableCell className="text-muted-foreground">{inv.date || "—"}</TableCell>
                  <TableCell>
                    <Badge variant="outline" className="text-xs font-mono">{inv.year}</Badge>
                  </TableCell>
                  <TableCell>
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <Badge variant={inv.type === "itemized" ? "default" : "secondary"} className="text-xs gap-1">
                        {inv.type === "itemized" ? <><List className="h-3 w-3" /> مفصّلة</> : <><ShoppingBag className="h-3 w-3" /> إيصال</>}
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
        {totalPages > 1 && (
          <div className="flex items-center justify-between px-4 py-3 border-t">
            <p className="text-sm text-muted-foreground">
              صفحة {page} من {totalPages} • إجمالي {data?.total} فاتورة
            </p>
            <div className="flex gap-2">
              <Button variant="outline" size="sm" onClick={() => setPage((p) => Math.max(1, p - 1))} disabled={page === 1}>
                <ChevronRight className="h-4 w-4" />
              </Button>
              <Button variant="outline" size="sm" onClick={() => setPage((p) => Math.min(totalPages, p + 1))} disabled={page === totalPages}>
                <ChevronLeft className="h-4 w-4" />
              </Button>
            </div>
          </div>
        )}
      </>
    );
  };

  return (
    <div className="space-y-6 max-w-7xl mx-auto">
      {/* Header */}
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
        <div className="flex items-center gap-2">
          <Button variant="ghost" size="sm" onClick={() => setLocation(`/projects/${projectId}`)} className="h-8 px-2 text-muted-foreground">
            <ArrowLeft className="h-4 w-4 mr-1" />
            {project?.name ?? "الشركة"}
          </Button>
          <span className="text-muted-foreground">/</span>
          <h1 className="text-xl font-bold">الفواتير</h1>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          {/* Search */}
          <div className="relative">
            <Search className="absolute right-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground" />
            <Input
              placeholder="بحث: مورد، TRN، بترول..."
              value={searchQuery}
              onChange={(e) => { setSearchQuery(e.target.value); setPage(1); }}
              className="h-8 w-48 text-sm pr-8 pl-7"
              dir="rtl"
            />
            {searchQuery && (
              <button type="button" onClick={() => { setSearchQuery(""); setDebouncedQ(""); setPage(1); }} className="absolute left-2 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground">
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          {/* Year filter */}
          <Select value={yearFilter} onValueChange={(v) => { setYearFilter(v); setPage(1); setSalesPage(1); setExpensesPage(1); }}>
            <SelectTrigger className="w-28 h-8 text-sm">
              <SelectValue placeholder="السنة" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">كل السنوات</SelectItem>
              {YEAR_OPTIONS.map((y) => <SelectItem key={y} value={String(y)}>{y}</SelectItem>)}
            </SelectContent>
          </Select>

          {/* Category filter */}
          <Select value={categoryFilter} onValueChange={(v) => { setCategoryFilter(v); setPage(1); setSalesPage(1); setExpensesPage(1); }}>
            <SelectTrigger className="w-36 h-8 text-sm">
              <SelectValue placeholder="التصنيف" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">كل التصنيفات</SelectItem>
              <SelectItem value="expenses"><span className="flex items-center gap-1.5"><TrendingDown className="h-3.5 w-3.5 text-red-500" /> مصاريف</span></SelectItem>
              <SelectItem value="sales"><span className="flex items-center gap-1.5"><TrendingUp className="h-3.5 w-3.5 text-emerald-500" /> مبيعات</span></SelectItem>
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

          <Button size="sm" onClick={() => setShowExpenseDialog(true)} className="h-8 gap-1.5 bg-red-600 hover:bg-red-700 text-white" data-testid="button-add-expense">
            <TrendingDown className="h-3.5 w-3.5" />
            إضافة مصروف
          </Button>
          <Button size="sm" onClick={() => setLocation(`/issue-invoice?projectId=${projectId}`)} className="h-8 gap-1.5 bg-emerald-600 hover:bg-emerald-700 text-white" data-testid="button-add-manual-invoice">
            <FilePlus className="h-3.5 w-3.5" />
            فاتورة مبيعات
          </Button>
          <Button size="sm" variant="outline" onClick={handleExport} disabled={exporting} className="h-8 gap-1.5" data-testid="button-export-excel">
            {exporting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Download className="h-3.5 w-3.5" />}
            تصدير Excel
          </Button>
        </div>
      </div>

      {/* ── SPLIT VIEW: two side-by-side tables when "all" is selected ── */}
      {isAllMode ? (
        <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">

          {/* مبيعات — Sales */}
          <Card className="border-emerald-200">
            <CardHeader className="pb-2 pt-4 px-4 border-b border-emerald-100 bg-emerald-50/60 rounded-t-xl">
              <CardTitle className="text-base flex items-center gap-2 text-emerald-800">
                <TrendingUp className="h-4 w-4 text-emerald-600" />
                مبيعات
                {salesData && (
                  <span className="text-xs font-normal text-emerald-600 bg-emerald-100 px-2 py-0.5 rounded-full">
                    {salesData.total} فاتورة
                  </span>
                )}
                {salesData && salesData.invoices.length > 0 && (
                  <span className="text-xs font-semibold text-emerald-700 mr-auto tabular-nums">
                    {salesData.invoices.reduce((s, i) => s + i.total, 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} AED
                  </span>
                )}
              </CardTitle>
            </CardHeader>
            <CardContent className="p-0">
              <InvoiceTable
                invoices={salesData?.invoices ?? []}
                loading={salesLoading}
                emptyText="لا توجد فواتير مبيعات بعد"
                page={salesPage}
                totalPages={salesTotalPages}
                onPageChange={setSalesPage}
                accentColor="emerald"
              />
            </CardContent>
          </Card>

          {/* مشتريات — Expenses */}
          <Card className="border-orange-200">
            <CardHeader className="pb-2 pt-4 px-4 border-b border-orange-100 bg-orange-50/60 rounded-t-xl">
              <CardTitle className="text-base flex items-center gap-2 text-orange-800">
                <TrendingDown className="h-4 w-4 text-orange-600" />
                مشتريات
                {expensesData && (
                  <span className="text-xs font-normal text-orange-600 bg-orange-100 px-2 py-0.5 rounded-full">
                    {expensesData.total} فاتورة
                  </span>
                )}
                {expensesData && expensesData.invoices.length > 0 && (
                  <span className="text-xs font-semibold text-orange-700 mr-auto tabular-nums">
                    {expensesData.invoices.reduce((s, i) => s + i.total, 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} AED
                  </span>
                )}
              </CardTitle>
            </CardHeader>
            <CardContent className="p-0">
              <InvoiceTable
                invoices={expensesData?.invoices ?? []}
                loading={expensesLoading}
                emptyText="لا توجد مشتريات بعد"
                page={expensesPage}
                totalPages={expensesTotalPages}
                onPageChange={setExpensesPage}
                accentColor="orange"
              />
            </CardContent>
          </Card>

        </div>
      ) : (
        /* ── SINGLE TABLE VIEW (filtered or searching) ── */
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="text-base flex items-center gap-2">
              {data ? `${data.total} فاتورة` : "الفواتير"}
              {yearFilter !== "all" && <Badge variant="secondary" className="text-xs font-mono">{yearFilter}</Badge>}
              {categoryFilter === "sales" && <Badge className="text-xs bg-emerald-600">مبيعات</Badge>}
              {categoryFilter === "expenses" && <Badge className="text-xs bg-orange-500">مشتريات</Badge>}
            </CardTitle>
          </CardHeader>
          <CardContent className="p-0">
            <SingleTable />
          </CardContent>
        </Card>
      )}

      {/* ── ZERO VAT SECTION ── */}
      <div>
        <button
          onClick={handleToggleZeroVat}
          className="w-full flex items-center gap-2 px-4 py-2.5 rounded-lg border border-blue-300 bg-blue-50 hover:bg-blue-100 transition-colors text-blue-800 text-sm font-medium"
        >
          <Ban className="h-4 w-4 text-blue-500 shrink-0" />
          <span>الفواتير غير الضريبية (VAT = 0)</span>
          {showZeroVat && zeroVatInvoices.length > 0 && (
            <Badge className="bg-blue-500 text-white text-xs ml-1">{zeroVatInvoices.length}</Badge>
          )}
          <span className="mr-auto">
            {showZeroVat ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
          </span>
        </button>

        {showZeroVat && (
          <Card className="mt-3 border-blue-200">
            <CardHeader className="pb-2 pt-4 px-4 border-b border-blue-100 bg-blue-50/60 rounded-t-xl">
              <CardTitle className="text-base flex items-center gap-2 text-blue-800">
                <Ban className="h-4 w-4 text-blue-600" />
                الفواتير غير الضريبية
                {!zeroVatLoading && (
                  <span className="text-xs font-normal text-blue-600 bg-blue-100 px-2 py-0.5 rounded-full">
                    {zeroVatInvoices.length === 0 ? "لا يوجد ✓" : `${zeroVatInvoices.length} فاتورة`}
                  </span>
                )}
                <Button
                  variant="ghost"
                  size="sm"
                  className="mr-auto h-7 text-xs text-blue-700 hover:bg-blue-100"
                  onClick={fetchZeroVat}
                  disabled={zeroVatLoading}
                >
                  {zeroVatLoading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : "تحديث"}
                </Button>
              </CardTitle>
            </CardHeader>
            <CardContent className="p-0">
              {zeroVatLoading ? (
                <div className="p-4 space-y-2">
                  {[...Array(3)].map((_, i) => <Skeleton key={i} className="h-9 w-full" />)}
                </div>
              ) : zeroVatInvoices.length === 0 ? (
                <div className="py-10 text-center text-sm text-muted-foreground">
                  <p className="text-emerald-600 font-medium">✓ جميع الفواتير تحتوي على ضريبة</p>
                  <p className="text-xs text-muted-foreground mt-1">لا توجد فواتير بقيمة ضريبة صفر</p>
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <Table>
                    <TableHeader>
                      <TableRow className="bg-blue-50/40">
                        <TableHead className="font-semibold">رقم الفاتورة</TableHead>
                        <TableHead className="font-semibold">التصنيف</TableHead>
                        <TableHead className="font-semibold">المورد / العميل</TableHead>
                        <TableHead className="font-semibold">التاريخ</TableHead>
                        <TableHead className="text-right font-semibold">الإجمالي</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {zeroVatInvoices.map((inv) => (
                        <TableRow
                          key={inv.id}
                          className="bg-blue-50/10 cursor-pointer hover:bg-blue-50/40"
                          onClick={() => setLocation(`/invoices/${inv.id}?from=/projects/${projectId}/invoices`)}
                        >
                          <TableCell className="font-mono text-xs text-primary font-medium">
                            {inv.internalNumber}
                          </TableCell>
                          <TableCell>
                            {inv.category === "sales"
                              ? <Badge className="text-xs bg-emerald-100 text-emerald-700 border-emerald-300" variant="outline">مبيعات</Badge>
                              : <Badge className="text-xs bg-orange-100 text-orange-700 border-orange-300" variant="outline">مشتريات</Badge>
                            }
                          </TableCell>
                          <TableCell className="font-medium max-w-[180px] truncate" dir="auto">{inv.supplier}</TableCell>
                          <TableCell className="text-muted-foreground text-xs">{inv.date || "—"}</TableCell>
                          <TableCell className="text-right font-semibold tabular-nums text-xs">
                            {Number(inv.total).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} {inv.currency}
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                  <div className="px-4 py-2 border-t bg-blue-50/30 text-xs text-blue-700">
                    ℹ️ هذه الفواتير ليس عليها ضريبة قيمة مضافة (VAT = 0) — تأكد من صحة البيانات أو أن الفاتورة معفاة فعلاً
                  </div>
                </div>
              )}
            </CardContent>
          </Card>
        )}
      </div>

      {/* ── DUPLICATES SECTION ── */}
      <div>
        <button
          onClick={handleToggleDuplicates}
          className="w-full flex items-center gap-2 px-4 py-2.5 rounded-lg border border-amber-300 bg-amber-50 hover:bg-amber-100 transition-colors text-amber-800 text-sm font-medium"
        >
          <AlertTriangle className="h-4 w-4 text-amber-500 shrink-0" />
          <span>فحص الفواتير المكررة</span>
          {showDuplicates && duplicates.length > 0 && (
            <Badge className="bg-amber-500 text-white text-xs ml-1">{duplicates.length}</Badge>
          )}
          <span className="mr-auto">
            {showDuplicates ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
          </span>
        </button>

        {showDuplicates && (
          <Card className="mt-3 border-amber-200">
            <CardHeader className="pb-2 pt-4 px-4 border-b border-amber-100 bg-amber-50/60 rounded-t-xl">
              <CardTitle className="text-base flex items-center gap-2 text-amber-800">
                <Copy className="h-4 w-4 text-amber-600" />
                الفواتير المكررة
                {!duplicatesLoading && (
                  <span className="text-xs font-normal text-amber-600 bg-amber-100 px-2 py-0.5 rounded-full">
                    {duplicates.length === 0 ? "لا يوجد مكررات ✓" : `${duplicates.length} فاتورة مكررة`}
                  </span>
                )}
                <Button
                  variant="ghost"
                  size="sm"
                  className="mr-auto h-7 text-xs text-amber-700 hover:bg-amber-100"
                  onClick={fetchDuplicates}
                  disabled={duplicatesLoading}
                >
                  {duplicatesLoading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : "تحديث"}
                </Button>
              </CardTitle>
            </CardHeader>
            <CardContent className="p-0">
              {duplicatesLoading ? (
                <div className="p-4 space-y-2">
                  {[...Array(3)].map((_, i) => <Skeleton key={i} className="h-9 w-full" />)}
                </div>
              ) : duplicates.length === 0 ? (
                <div className="py-10 text-center text-sm text-muted-foreground">
                  <p className="text-emerald-600 font-medium">✓ لا توجد فواتير مكررة</p>
                  <p className="text-xs text-muted-foreground mt-1">جميع الفواتير فريدة بناءً على رقم الفاتورة والمورد والتاريخ والضريبة</p>
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <Table>
                    <TableHeader>
                      <TableRow className="bg-amber-50/40">
                        <TableHead className="font-semibold">رقم الفاتورة (الداخلي)</TableHead>
                        <TableHead className="font-semibold">رقم الفاتورة الحقيقي</TableHead>
                        <TableHead className="font-semibold">المورد</TableHead>
                        <TableHead className="font-semibold">التاريخ</TableHead>
                        <TableHead className="font-semibold">الضريبة</TableHead>
                        <TableHead className="text-right font-semibold">الإجمالي</TableHead>
                        <TableHead className="w-24 font-semibold">إجراء</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {duplicates.map((inv) => (
                        <TableRow
                          key={inv.id}
                          className="bg-amber-50/20 cursor-pointer hover:bg-amber-50/60"
                          onClick={() => setLocation(`/invoices/${inv.id}?from=/projects/${projectId}/invoices`)}
                        >
                          <TableCell className="font-mono text-xs text-primary font-medium">
                            {inv.internalNumber}
                          </TableCell>
                          <TableCell className="font-mono text-xs font-semibold text-amber-700">
                            {inv.invoiceNumber || "—"}
                          </TableCell>
                          <TableCell className="font-medium" dir="auto">{inv.supplier}</TableCell>
                          <TableCell className="text-muted-foreground text-xs">{inv.date || "—"}</TableCell>
                          <TableCell className="tabular-nums text-xs">{Number(inv.vat).toFixed(2)}</TableCell>
                          <TableCell className="text-right font-semibold tabular-nums text-xs">
                            {Number(inv.total).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} {inv.currency}
                          </TableCell>
                          <TableCell onClick={(e) => e.stopPropagation()}>
                            <Button
                              variant="destructive"
                              size="sm"
                              className="h-7 text-xs gap-1"
                              onClick={() => setDupDeleteTargetId(inv.id)}
                            >
                              <Trash2 className="h-3 w-3" />
                              حذف المكرر
                            </Button>
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                  <div className="px-4 py-2 border-t bg-amber-50/30 text-xs text-amber-700">
                    ⚠️ هذه الفواتير مكررة — الفاتورة الأصلية (الأقدم) محفوظة في مكانها ولن تتأثر بالحذف
                  </div>
                </div>
              )}
            </CardContent>
          </Card>
        )}
      </div>

      {/* Delete Dup Confirmation */}
      <AlertDialog open={dupDeleteTargetId !== null} onOpenChange={(open) => { if (!open) setDupDeleteTargetId(null); }}>
        <AlertDialogContent dir="rtl">
          <AlertDialogHeader>
            <AlertDialogTitle>حذف الفاتورة المكررة</AlertDialogTitle>
            <AlertDialogDescription>
              هل تريد حذف الفاتورة المكررة{" "}
              <span className="font-mono font-semibold text-foreground">
                {duplicates.find((d) => d.id === dupDeleteTargetId)?.internalNumber}
              </span>؟
              الفاتورة الأصلية ستبقى في مكانها.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter className="flex-row-reverse gap-2 sm:justify-start">
            <AlertDialogCancel>إلغاء</AlertDialogCancel>
            <AlertDialogAction onClick={handleDupDelete} className="bg-destructive text-destructive-foreground hover:bg-destructive/90 gap-2" disabled={deleteMutation.isPending}>
              {deleteMutation.isPending && <Loader2 className="h-4 w-4 animate-spin" />}
              <Trash2 className="h-4 w-4" />
              حذف المكرر
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Delete Confirmation */}
      <AlertDialog open={deleteTargetId !== null} onOpenChange={(open) => { if (!open) setDeleteTargetId(null); }}>
        <AlertDialogContent dir="rtl">
          <AlertDialogHeader>
            <AlertDialogTitle>تأكيد الحذف</AlertDialogTitle>
            <AlertDialogDescription>
              هل أنت متأكد من حذف الفاتورة{" "}
              <span className="font-mono font-semibold text-foreground">{deleteTarget?.internalNumber}</span>؟ لا يمكن التراجع.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter className="flex-row-reverse gap-2 sm:justify-start">
            <AlertDialogCancel>إلغاء</AlertDialogCancel>
            <AlertDialogAction onClick={handleDelete} className="bg-destructive text-destructive-foreground hover:bg-destructive/90 gap-2" disabled={deleteMutation.isPending}>
              {deleteMutation.isPending && <Loader2 className="h-4 w-4 animate-spin" />}
              <Trash2 className="h-4 w-4" />
              حذف
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AddExpenseDialog open={showExpenseDialog} onClose={() => setShowExpenseDialog(false)} projectId={projectId} />
    </div>
  );
}
