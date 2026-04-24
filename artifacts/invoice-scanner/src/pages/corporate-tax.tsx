import { useState, useEffect, useCallback } from "react";
import { useParams, useLocation } from "wouter";
import { useListInvoices, useGetProject, getGetProjectQueryKey, getListInvoicesQueryKey } from "@workspace/api-client-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Separator } from "@/components/ui/separator";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  ArrowLeft, Building2, TrendingUp, TrendingDown, Scale, Receipt,
  Landmark, Download, AlertCircle, ChevronDown, ChevronUp,
  Home, Package, Plus, Trash2, Pencil, Check, X, FileText,
} from "lucide-react";
import * as XLSX from "xlsx";
import { useToast } from "@/hooks/use-toast";

const CURRENT_YEAR = new Date().getFullYear();
const YEAR_OPTIONS = Array.from({ length: CURRENT_YEAR - 2019 }, (_, i) => CURRENT_YEAR - i);

const CT_THRESHOLD = 375_000;
const CT_RATE = 0.09;

interface FixedAsset {
  id: string;
  name: string;
  cost: number;
  acquisitionYear: number;
  usefulLifeYears: number;
}

interface ManualExpenseItem {
  id: string;
  category: string;
  description: string;
  amount: number;
  year: number;
}

const MANUAL_EXP_CATS = [
  { key: "real_salaries", label: "رواتب", icon: "👥", color: "border-indigo-200 bg-indigo-50 text-indigo-800", accent: "text-indigo-700", btn: "border-indigo-300 text-indigo-700" },
  { key: "rents",         label: "إيجارات",       icon: "🏢", color: "border-amber-200  bg-amber-50  text-amber-800",  accent: "text-amber-700",  btn: "border-amber-300  text-amber-700"  },
  { key: "marketing",     label: "تسويق",         icon: "📢", color: "border-pink-200   bg-pink-50   text-pink-800",   accent: "text-pink-700",   btn: "border-pink-300   text-pink-700"   },
  { key: "consulting",    label: "استشارات",      icon: "💼", color: "border-purple-200 bg-purple-50 text-purple-800", accent: "text-purple-700", btn: "border-purple-300 text-purple-700" },
  { key: "software",      label: "أنظمة وبرامج", icon: "💻", color: "border-cyan-200   bg-cyan-50   text-cyan-800",   accent: "text-cyan-700",   btn: "border-cyan-300   text-cyan-700"   },
];

function calcCorporateTax(netProfit: number): { taxable: number; tax: number; effective: number } {
  if (netProfit <= 0) return { taxable: 0, tax: 0, effective: 0 };
  const taxable = Math.max(0, netProfit - CT_THRESHOLD);
  const tax = taxable * CT_RATE;
  const effective = tax / netProfit;
  return { taxable, tax, effective };
}

function fmt(n: number, currency = "AED") {
  return `${n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${currency}`;
}

function fmtPct(n: number) {
  return `${(n * 100).toFixed(2)}%`;
}

function Row({ label, value, bold, color, indent, sub }: { label: string; value: string; bold?: boolean; color?: string; indent?: boolean; sub?: string }) {
  return (
    <div className={`flex justify-between items-center py-2 ${indent ? "pr-6" : ""}`} dir="rtl">
      <div>
        <span className={`text-sm ${bold ? "font-bold text-slate-900" : "text-slate-600"}`}>{label}</span>
        {sub && <p className="text-xs text-muted-foreground">{sub}</p>}
      </div>
      <span className={`text-sm font-mono ${bold ? "font-bold" : ""} ${color || "text-slate-800"}`} dir="ltr">{value}</span>
    </div>
  );
}

const SUBCATEGORY_LABELS: Record<string, string> = {
  item: "مشتريات / بضاعة",
  shop_expenses: "مصاريف تشغيلية",
  rent: "إيجار",
  salaries: "رواتب وأجور",
  fuel: "بترول ووقود",
  maintenance: "صيانة",
  electricity: "كهرباء",
  government: "حكومي",
  purchases: "مشتريات عامة",
  other_expenses: "مصاريف أخرى",
};

function calcAssetDepreciation(asset: FixedAsset, year: number): number {
  const endYear = asset.acquisitionYear + asset.usefulLifeYears - 1;
  if (year < asset.acquisitionYear || year > endYear) return 0;
  return asset.cost / asset.usefulLifeYears;
}

export default function CorporateTax() {
  const params = useParams<{ id: string }>();
  const projectId = Number(params.id);
  const [, setLocation] = useLocation();
  const { toast } = useToast();
  const [yearFilter, setYearFilter] = useState<string>(String(CURRENT_YEAR));
  const [expandedSection, setExpandedSection] = useState<string | null>(null);

  // ── Fixed Assets State ────────────────────────────────────────────────────
  const storageKey = `fixed_assets_project_${projectId}`;
  const [assets, setAssets] = useState<FixedAsset[]>(() => {
    try { return JSON.parse(localStorage.getItem(storageKey) ?? "[]"); } catch { return []; }
  });
  const [editingAsset, setEditingAsset] = useState<Partial<FixedAsset> & { isNew?: boolean } | null>(null);

  const saveAssets = useCallback((updated: FixedAsset[]) => {
    setAssets(updated);
    localStorage.setItem(storageKey, JSON.stringify(updated));
  }, [storageKey]);

  useEffect(() => {
    try { setAssets(JSON.parse(localStorage.getItem(storageKey) ?? "[]")); } catch { setAssets([]); }
  }, [storageKey]);

  // ── Manual Expenses State ─────────────────────────────────────────────────
  const manualKey = `manual_expenses_project_${projectId}`;
  const [manualItems, setManualItems] = useState<ManualExpenseItem[]>(() => {
    try { return JSON.parse(localStorage.getItem(manualKey) ?? "[]"); } catch { return []; }
  });
  const [editingManual, setEditingManual] = useState<Partial<ManualExpenseItem> & { isNew?: boolean } | null>(null);

  const saveManual = useCallback((updated: ManualExpenseItem[]) => {
    setManualItems(updated);
    localStorage.setItem(manualKey, JSON.stringify(updated));
  }, [manualKey]);

  useEffect(() => {
    try { setManualItems(JSON.parse(localStorage.getItem(manualKey) ?? "[]")); } catch { setManualItems([]); }
  }, [manualKey]);

  const selectedYear = yearFilter !== "all" ? Number(yearFilter) : undefined;

  const { data: project, isLoading: projectLoading } = useGetProject(
    projectId,
    { query: { queryKey: getGetProjectQueryKey(projectId) } }
  );

  const { data: allInvoices, isLoading } = useListInvoices(
    { projectId, year: selectedYear, page: 1, limit: 9999 },
    { query: { queryKey: getListInvoicesQueryKey({ projectId, year: selectedYear, page: 1, limit: 9999 }) } }
  );

  const invoices = allInvoices?.invoices ?? [];

  // ── Aggregates ──────────────────────────────────────────────────────────────
  const salesInvoices      = invoices.filter((i) => i.category === "sales");
  const expenseInvoices    = invoices.filter((i) => i.category === "expenses");
  const rentInvoices       = expenseInvoices.filter((i) => i.subcategory === "rent");

  // Zero-VAT groups
  const salesZeroVat       = salesInvoices.filter((i) => Number(i.vat ?? 0) === 0);
  const expensesZeroVat    = expenseInvoices.filter((i) => Number(i.vat ?? 0) === 0);
  const salesWithVat       = salesInvoices.filter((i) => Number(i.vat ?? 0) > 0);
  const expensesWithVat    = expenseInvoices.filter((i) => Number(i.vat ?? 0) > 0);

  const salesZeroRevenue   = salesZeroVat.reduce((s, i) => s + Number(i.total ?? 0), 0);
  const expensesZeroTotal  = expensesZeroVat.reduce((s, i) => s + Number(i.total ?? 0), 0);

  const grossRevenue    = salesInvoices.reduce((s, i) => s + Number(i.total ?? 0), 0);
  const vatCollected    = salesWithVat.reduce((s, i) => s + Number(i.vat ?? 0), 0);
  const revenueExVat    = grossRevenue - vatCollected;

  const totalExpenses   = expenseInvoices.reduce((s, i) => s + Number(i.total ?? 0), 0);
  const vatPaid         = expensesWithVat.reduce((s, i) => s + Number(i.vat ?? 0), 0);
  const expensesExVat   = totalExpenses - vatPaid;

  const rentTotal       = rentInvoices.reduce((s, i) => s + Number(i.total ?? 0), 0);
  const rentVat         = rentInvoices.reduce((s, i) => s + Number(i.vat ?? 0), 0);
  const rentExVat       = rentTotal - rentVat;

  const netVat          = vatCollected - vatPaid;

  // Depreciation for selected year
  const totalDepreciation = selectedYear
    ? assets.reduce((sum, a) => sum + calcAssetDepreciation(a, selectedYear), 0)
    : assets.reduce((sum, a) => sum + a.cost / a.usefulLifeYears, 0);

  // Manual expenses filtered by year
  const filteredManual = manualItems.filter((m) => selectedYear ? m.year === selectedYear : true);
  const totalManualExpenses = filteredManual.reduce((s, m) => s + m.amount, 0);

  // Manual expenses grouped by category
  const manualByCategory = MANUAL_EXP_CATS.reduce<Record<string, ManualExpenseItem[]>>((acc, cat) => {
    acc[cat.key] = filteredManual.filter((m) => m.category === cat.key);
    return acc;
  }, {});

  // Expense sub-totals
  const expBySubcat = expenseInvoices.reduce<Record<string, { total: number; vat: number; count: number }>>((acc, inv) => {
    const key = (inv.subcategory as string) || "other";
    if (!acc[key]) acc[key] = { total: 0, vat: 0, count: 0 };
    acc[key].total += Number(inv.total ?? 0);
    acc[key].vat   += Number(inv.vat ?? 0);
    acc[key].count += 1;
    return acc;
  }, {});

  const totalDeductible   = expensesExVat + totalDepreciation + totalManualExpenses;
  const netProfit         = revenueExVat - totalDeductible;
  const { taxable, tax: corporateTax, effective } = calcCorporateTax(netProfit);
  const netProfitAfterTax = netProfit - corporateTax;

  // ── Asset editing helpers ─────────────────────────────────────────────────
  const startNewAsset = () => setEditingAsset({ isNew: true, acquisitionYear: CURRENT_YEAR, usefulLifeYears: 5, cost: 0, name: "" });

  const saveAsset = () => {
    if (!editingAsset?.name || !editingAsset.cost || !editingAsset.usefulLifeYears) return;
    const updated = editingAsset.isNew
      ? [...assets, { id: Date.now().toString(), name: editingAsset.name!, cost: Number(editingAsset.cost), acquisitionYear: Number(editingAsset.acquisitionYear ?? CURRENT_YEAR), usefulLifeYears: Number(editingAsset.usefulLifeYears) }]
      : assets.map(a => a.id === editingAsset.id ? { ...a, name: editingAsset.name!, cost: Number(editingAsset.cost), acquisitionYear: Number(editingAsset.acquisitionYear ?? a.acquisitionYear), usefulLifeYears: Number(editingAsset.usefulLifeYears) } : a);
    saveAssets(updated);
    setEditingAsset(null);
  };

  const deleteAsset = (id: string) => saveAssets(assets.filter(a => a.id !== id));

  // ── Manual Expense editing helpers ────────────────────────────────────────
  const startNewManual = (categoryKey: string) => {
    setEditingManual({ isNew: true, category: categoryKey, description: "", amount: 0, year: selectedYear ?? CURRENT_YEAR });
  };

  const saveManualItem = () => {
    if (!editingManual?.description || !editingManual.amount || !editingManual.category) return;
    const updated = editingManual.isNew
      ? [...manualItems, {
          id: Date.now().toString(),
          category: editingManual.category!,
          description: editingManual.description!,
          amount: Number(editingManual.amount),
          year: Number(editingManual.year ?? selectedYear ?? CURRENT_YEAR),
        }]
      : manualItems.map(m => m.id === editingManual.id
          ? { ...m, description: editingManual.description!, amount: Number(editingManual.amount), year: Number(editingManual.year ?? m.year) }
          : m
        );
    saveManual(updated);
    setEditingManual(null);
  };

  const deleteManualItem = (id: string) => saveManual(manualItems.filter(m => m.id !== id));

  // ── Export ───────────────────────────────────────────────────────────────────
  const handleExport = () => {
    const wb = XLSX.utils.book_new();
    const yearLabel = yearFilter !== "all" ? yearFilter : "كل السنوات";
    const companyName = project?.name ?? "شركة";

    const incomeRows = [
      { "البند": "الإيرادات الإجمالية (شامل الضريبة)", "المبلغ (AED)": grossRevenue },
      { "البند": "  منها: مبيعات صفر ضريبة (" + salesZeroVat.length + " فاتورة)", "المبلغ (AED)": salesZeroRevenue },
      { "البند": "ضريبة القيمة المضافة المحصّلة", "المبلغ (AED)": vatCollected },
      { "البند": "الإيرادات صافية من الضريبة", "المبلغ (AED)": revenueExVat },
      { "البند": "──────────────────────", "المبلغ (AED)": "" },
      { "البند": "إجمالي المصاريف (شامل الضريبة)", "المبلغ (AED)": totalExpenses },
      { "البند": "  منها: مصاريف صفر ضريبة (" + expensesZeroVat.length + " فاتورة)", "المبلغ (AED)": expensesZeroTotal },
      { "البند": "ضريبة القيمة المضافة المدفوعة", "المبلغ (AED)": vatPaid },
      { "البند": "المصاريف صافية من الضريبة", "المبلغ (AED)": expensesExVat },
      { "البند": "استهلاك الأصول الثابتة (السنة " + yearLabel + ")", "المبلغ (AED)": totalDepreciation },
      { "البند": "المصاريف اليدوية الإضافية", "المبلغ (AED)": totalManualExpenses },
      { "البند": "إجمالي المصاريف والاستهلاك", "المبلغ (AED)": totalDeductible },
      { "البند": "──────────────────────", "المبلغ (AED)": "" },
      { "البند": "صافي الربح / الخسارة قبل الضريبة", "المبلغ (AED)": netProfit },
      { "البند": "الدخل الخاضع للضريبة (ما فوق 375,000 AED)", "المبلغ (AED)": taxable },
      { "البند": "ضريبة الشركات (9%)", "المبلغ (AED)": corporateTax },
      { "البند": "صافي الربح بعد ضريبة الشركات", "المبلغ (AED)": netProfitAfterTax },
    ];
    const wsIncome = XLSX.utils.json_to_sheet(incomeRows);
    wsIncome["!cols"] = [{ wch: 48 }, { wch: 18 }];
    XLSX.utils.book_append_sheet(wb, wsIncome, "قائمة الدخل");

    const vatRows = [
      { "البند": "ضريبة القيمة المضافة المحصّلة (مبيعات)", "المبلغ (AED)": vatCollected },
      { "البند": "ضريبة القيمة المضافة المدفوعة (مصاريف)", "المبلغ (AED)": vatPaid },
      { "البند": "صافي الضريبة المستحقة للهيئة", "المبلغ (AED)": netVat },
    ];
    const wsVat = XLSX.utils.json_to_sheet(vatRows);
    wsVat["!cols"] = [{ wch: 44 }, { wch: 18 }];
    XLSX.utils.book_append_sheet(wb, wsVat, "ملخص ضريبة القيمة المضافة");

    const rentRows = rentInvoices.map((inv, i) => ({
      "#": i + 1,
      "المورد": inv.supplier ?? "",
      "رقم الفاتورة": inv.invoiceNumber ?? "",
      "التاريخ": inv.date ?? "",
      "الإجمالي (AED)": Number(inv.total ?? 0),
      "الضريبة (AED)": Number(inv.vat ?? 0),
      "الصافي (AED)": Number(inv.total ?? 0) - Number(inv.vat ?? 0),
    }));
    const wsRent = XLSX.utils.json_to_sheet(rentRows.length > 0 ? rentRows : [{ "#": "لا توجد فواتير إيجار" }]);
    wsRent["!cols"] = [{ wch: 5 }, { wch: 28 }, { wch: 18 }, { wch: 14 }, { wch: 14 }, { wch: 14 }, { wch: 14 }];
    XLSX.utils.book_append_sheet(wb, wsRent, "فواتير الإيجار");

    const depKey = `استهلاك ${yearLabel}`;
    const assetRows = assets.map((a) => {
      const row: Record<string, string | number> = {
        "الأصل": a.name,
        "التكلفة (AED)": a.cost,
        "سنة الاقتناء": a.acquisitionYear,
        "العمر الإنتاجي (سنة)": a.usefulLifeYears,
        "الاستهلاك السنوي (AED)": a.cost / a.usefulLifeYears,
        "انتهاء الاستهلاك": a.acquisitionYear + a.usefulLifeYears - 1,
      };
      row[depKey] = selectedYear ? calcAssetDepreciation(a, selectedYear) : a.cost / a.usefulLifeYears;
      return row;
    });
    const wsAssets = XLSX.utils.json_to_sheet(assetRows.length > 0 ? assetRows : [{ "الأصل": "لا توجد أصول مسجّلة" }]);
    wsAssets["!cols"] = [{ wch: 28 }, { wch: 16 }, { wch: 16 }, { wch: 18 }, { wch: 22 }, { wch: 20 }, { wch: 20 }];
    XLSX.utils.book_append_sheet(wb, wsAssets, "جدول الأصول الثابتة");

    const expRows = Object.entries(expBySubcat).map(([key, val]) => ({
      "التصنيف": SUBCATEGORY_LABELS[key] ?? key,
      "عدد الفواتير": val.count,
      "الضريبة (AED)": val.vat,
      "الإجمالي (AED)": val.total,
      "الصافي من الضريبة": val.total - val.vat,
    }));
    const wsExp = XLSX.utils.json_to_sheet(expRows.length > 0 ? expRows : [{}]);
    wsExp["!cols"] = [{ wch: 22 }, { wch: 14 }, { wch: 14 }, { wch: 14 }, { wch: 18 }];
    XLSX.utils.book_append_sheet(wb, wsExp, "تفصيل المصاريف");

    // Manual expenses sheet
    const manualRows = filteredManual.map((m, i) => ({
      "#": i + 1,
      "الفئة": MANUAL_EXP_CATS.find(c => c.key === m.category)?.label ?? m.category,
      "البيان": m.description,
      "السنة": m.year,
      "المبلغ (AED)": m.amount,
    }));
    const wsManual = XLSX.utils.json_to_sheet(manualRows.length > 0 ? manualRows : [{ "#": "لا توجد مصاريف يدوية" }]);
    wsManual["!cols"] = [{ wch: 5 }, { wch: 20 }, { wch: 32 }, { wch: 10 }, { wch: 16 }];
    XLSX.utils.book_append_sheet(wb, wsManual, "المصاريف اليدوية");

    // Zero-VAT Sales sheet
    const salesZeroRows = salesZeroVat.map((inv, i) => ({
      "#": i + 1,
      "رقم الفاتورة": inv.invoiceNumber ?? "",
      "المورد / العميل": inv.supplier ?? "",
      "التاريخ": inv.date ?? "",
      "الإجمالي (AED)": Number(inv.total ?? 0),
      "ضريبة (AED)": 0,
    }));
    const wsSalesZero = XLSX.utils.json_to_sheet(salesZeroRows.length > 0 ? salesZeroRows : [{ "#": "لا توجد مبيعات صفر ضريبة" }]);
    wsSalesZero["!cols"] = [{ wch: 5 }, { wch: 20 }, { wch: 30 }, { wch: 14 }, { wch: 16 }, { wch: 14 }];
    XLSX.utils.book_append_sheet(wb, wsSalesZero, "مبيعات صفر ضريبة");

    // Zero-VAT Expenses sheet
    const expensesZeroRows = expensesZeroVat.map((inv, i) => ({
      "#": i + 1,
      "رقم الفاتورة": inv.invoiceNumber ?? "",
      "المورد / العميل": inv.supplier ?? "",
      "التاريخ": inv.date ?? "",
      "الإجمالي (AED)": Number(inv.total ?? 0),
      "ضريبة (AED)": 0,
    }));
    const wsExpZero = XLSX.utils.json_to_sheet(expensesZeroRows.length > 0 ? expensesZeroRows : [{ "#": "لا توجد مصاريف صفر ضريبة" }]);
    wsExpZero["!cols"] = [{ wch: 5 }, { wch: 20 }, { wch: 30 }, { wch: 14 }, { wch: 16 }, { wch: 14 }];
    XLSX.utils.book_append_sheet(wb, wsExpZero, "مصاريف صفر ضريبة");

    XLSX.writeFile(wb, `${companyName}_ضريبة_شركات_${yearLabel}.xlsx`);
    toast({ title: "✓ تم تصدير القوائم المالية" });
  };

  // ── Render ────────────────────────────────────────────────────────────────
  if (projectLoading || isLoading) {
    return (
      <div className="max-w-3xl mx-auto space-y-4 py-8">
        {[...Array(5)].map((_, i) => <Skeleton key={i} className="h-32 rounded-xl" />)}
      </div>
    );
  }

  if (!project) {
    return (
      <div className="flex flex-col items-center justify-center py-20 text-center">
        <AlertCircle className="h-12 w-12 text-muted-foreground mb-4" />
        <h2 className="text-xl font-semibold">الشركة غير موجودة</h2>
      </div>
    );
  }

  const toggle = (s: string) => setExpandedSection(expandedSection === s ? null : s);

  return (
    <div className="max-w-3xl mx-auto space-y-6" dir="rtl">
      {/* Header */}
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div className="flex items-center gap-2">
          <Button variant="ghost" size="sm" className="h-8 px-2 text-muted-foreground" onClick={() => setLocation(`/projects/${projectId}`)}>
            <ArrowLeft className="h-4 w-4 ml-1" />
            {project.name}
          </Button>
          <span className="text-muted-foreground">/</span>
          <div className="flex items-center gap-2">
            <Landmark className="h-5 w-5 text-indigo-600" />
            <h1 className="text-xl font-bold text-slate-900">ضريبة الشركات</h1>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <Select value={yearFilter} onValueChange={setYearFilter}>
            <SelectTrigger className="h-8 w-32 text-sm" dir="ltr">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">كل السنوات</SelectItem>
              {YEAR_OPTIONS.map((y) => <SelectItem key={y} value={String(y)}>{y}</SelectItem>)}
            </SelectContent>
          </Select>
          <Button size="sm" variant="outline" className="h-8 gap-1.5" onClick={handleExport}>
            <Download className="h-3.5 w-3.5" />
            تصدير Excel
          </Button>
        </div>
      </div>

      {/* UAE Corporate Tax Notice */}
      <div className="bg-indigo-50 border border-indigo-200 rounded-xl p-4 flex gap-3 text-sm text-indigo-800" dir="rtl">
        <Landmark className="h-5 w-5 flex-shrink-0 mt-0.5 text-indigo-600" />
        <div>
          <p className="font-semibold mb-1">ضريبة الشركات في الإمارات — Federal Corporate Tax</p>
          <p>0% على الأرباح الخاضعة حتى <strong>375,000 درهم</strong> &nbsp;|&nbsp; 9% على ما يتجاوز ذلك. يُحتسب الإيجار واستهلاك الأصول ضمن المصاريف المعفاة تلقائياً.</p>
        </div>
      </div>

      {/* ── INCOME STATEMENT ──────────────────────────────── */}
      <Card className="shadow-sm">
        <CardHeader className="pb-2 cursor-pointer select-none" onClick={() => toggle("income")}>
          <CardTitle className="flex items-center justify-between text-base">
            <div className="flex items-center gap-2">
              <Scale className="h-5 w-5 text-slate-600" />
              قائمة الدخل
            </div>
            {expandedSection === "income" ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
          </CardTitle>
        </CardHeader>
        <CardContent className="pt-0">
          <div className="space-y-0 divide-y divide-slate-100">
            <Row label="الإيرادات (صافي من الضريبة)"  value={fmt(revenueExVat)}  color="text-emerald-700" />
            {salesZeroVat.length > 0 && (
              <Row label={`مبيعات صفر ضريبة (${salesZeroVat.length} فاتورة)`} value={fmt(salesZeroRevenue)} color="text-sky-600" sub="مشمولة في الإيرادات — ضريبة 0%" indent />
            )}
            <Row label="المصاريف التشغيلية (صافي)"    value={fmt(expensesExVat)} color="text-red-600" />
            {expensesZeroVat.length > 0 && (
              <Row label={`مصاريف صفر ضريبة (${expensesZeroVat.length} فاتورة)`} value={fmt(expensesZeroTotal)} color="text-slate-600" sub="مشمولة في المصاريف — ضريبة 0%" indent />
            )}
            {totalManualExpenses > 0 && (
              <Row label="المصاريف اليدوية الإضافية" value={fmt(totalManualExpenses)} color="text-violet-600" />
            )}
            {totalDepreciation > 0 && (
              <Row
                label="استهلاك الأصول الثابتة"
                value={fmt(totalDepreciation)}
                color="text-orange-600"
                sub={selectedYear ? `سنة ${selectedYear}` : "متوسط سنوي"}
              />
            )}
          </div>
          <Separator className="my-3" />
          <div className={`rounded-xl p-3 text-center ${netProfit >= 0 ? "bg-emerald-50 border border-emerald-200" : "bg-red-50 border border-red-200"}`}>
            <p className="text-xs text-muted-foreground mb-1">صافي الربح / الخسارة</p>
            <p className={`text-2xl font-bold ${netProfit >= 0 ? "text-emerald-700" : "text-red-700"}`} dir="ltr">
              {netProfit >= 0 ? "+" : ""}{fmt(netProfit)}
            </p>
          </div>

          {expandedSection === "income" && (
            <div className="mt-4 space-y-0 divide-y divide-slate-100 text-sm bg-slate-50 rounded-xl px-3 py-1">
              <Row label="الإيرادات الإجمالية (شامل الضريبة)"  value={fmt(grossRevenue)} indent />
              <Row label="ضريبة القيمة المضافة المحصّلة"         value={fmt(vatCollected)}  indent color="text-muted-foreground" />
              <Row label="الإيرادات صافية من الضريبة"            value={fmt(revenueExVat)}  indent bold />
              <div className="py-1" />
              <Row label="إجمالي المصاريف (شامل الضريبة)"       value={fmt(totalExpenses)} indent />
              <Row label="ضريبة القيمة المضافة المدفوعة"         value={fmt(vatPaid)}       indent color="text-muted-foreground" />
              <Row label="المصاريف صافية من الضريبة"             value={fmt(expensesExVat)} indent />
              {totalManualExpenses > 0 && (
                <Row label="المصاريف اليدوية الإضافية"           value={fmt(totalManualExpenses)} indent color="text-violet-600" />
              )}
              {totalDepreciation > 0 && (
                <Row label="استهلاك الأصول الثابتة"              value={fmt(totalDepreciation)} indent color="text-orange-600" />
              )}
              <Row label="إجمالي المصاريف + الاستهلاك"           value={fmt(totalDeductible)} indent bold />
            </div>
          )}
        </CardContent>
      </Card>

      {/* ── MANUAL EXPENSES ────────────────────────────────── */}
      <Card className="shadow-sm border-violet-200">
        <CardHeader className="pb-2 cursor-pointer select-none" onClick={() => toggle("manual")}>
          <CardTitle className="flex items-center justify-between text-base">
            <div className="flex items-center gap-2">
              <FileText className="h-5 w-5 text-violet-600" />
              المصاريف اليدوية القابلة للخصم
            </div>
            <div className="flex items-center gap-3">
              {totalManualExpenses > 0 && (
                <span className="text-sm font-normal text-violet-700 bg-violet-50 border border-violet-200 rounded-full px-3 py-0.5">
                  {filteredManual.length} بند — {fmt(totalManualExpenses)}
                </span>
              )}
              {expandedSection === "manual" ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
            </div>
          </CardTitle>
        </CardHeader>
        <CardContent className="pt-0 space-y-3">
          {filteredManual.length === 0 && expandedSection !== "manual" && (
            <p className="text-sm text-muted-foreground text-center py-2">
              أضف مصاريف يدوية (رواتب، إيجارات، تسويق...) لتُخصم من الربح الخاضع للضريبة.
            </p>
          )}

          {expandedSection === "manual" && (
            <div className="space-y-4 pt-1">
              {MANUAL_EXP_CATS.map((cat) => {
                const items = manualByCategory[cat.key] ?? [];
                const catTotal = items.reduce((s, m) => s + m.amount, 0);
                const isAddingThis = editingManual?.isNew && editingManual.category === cat.key;

                return (
                  <div key={cat.key} className={`rounded-xl border p-3 ${cat.color}`}>
                    <div className="flex items-center justify-between mb-2">
                      <div className="flex items-center gap-2">
                        <span className="text-base">{cat.icon}</span>
                        <span className="font-semibold text-sm">{cat.label}</span>
                        {items.length > 0 && (
                          <span className="text-xs bg-white/60 rounded-full px-2 py-0.5 font-mono">
                            {fmt(catTotal)}
                          </span>
                        )}
                      </div>
                      {!editingManual && (
                        <Button
                          size="sm"
                          variant="outline"
                          className={`h-7 gap-1 text-xs bg-white/70 ${cat.btn}`}
                          onClick={() => startNewManual(cat.key)}
                        >
                          <Plus className="h-3 w-3" /> إضافة
                        </Button>
                      )}
                    </div>

                    {items.length > 0 && (
                      <div className="space-y-1.5 mb-2">
                        {items.map((item) => {
                          const isEditingThis = editingManual?.id === item.id && !editingManual.isNew;
                          return (
                            <div key={item.id}>
                              {isEditingThis ? (
                                <ManualExpenseForm
                                  value={editingManual!}
                                  onChange={setEditingManual}
                                  onSave={saveManualItem}
                                  onCancel={() => setEditingManual(null)}
                                  selectedYear={selectedYear}
                                />
                              ) : (
                                <div className="flex items-center justify-between bg-white/70 rounded-lg px-3 py-2 text-sm">
                                  <div>
                                    <p className="font-medium text-slate-800">{item.description}</p>
                                    <p className="text-xs text-muted-foreground">سنة {item.year}</p>
                                  </div>
                                  <div className="flex items-center gap-2">
                                    <span className="font-mono font-semibold" dir="ltr">{fmt(item.amount)}</span>
                                    <Button size="icon" variant="ghost" className="h-6 w-6 text-slate-400 hover:text-blue-600"
                                      onClick={() => setEditingManual({ ...item })}>
                                      <Pencil className="h-3 w-3" />
                                    </Button>
                                    <Button size="icon" variant="ghost" className="h-6 w-6 text-slate-400 hover:text-red-600"
                                      onClick={() => deleteManualItem(item.id)}>
                                      <Trash2 className="h-3 w-3" />
                                    </Button>
                                  </div>
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    )}

                    {isAddingThis && (
                      <ManualExpenseForm
                        value={editingManual!}
                        onChange={setEditingManual}
                        onSave={saveManualItem}
                        onCancel={() => setEditingManual(null)}
                        selectedYear={selectedYear}
                      />
                    )}

                    {items.length === 0 && !isAddingThis && (
                      <p className="text-xs text-center py-1 opacity-60">لا توجد بنود — اضغط إضافة</p>
                    )}
                  </div>
                );
              })}

              {filteredManual.length > 0 && (
                <>
                  <Separator />
                  <div className="flex justify-between items-center px-1">
                    <span className="text-sm font-semibold text-slate-700">إجمالي المصاريف اليدوية</span>
                    <span className="font-mono font-bold text-violet-700" dir="ltr">{fmt(totalManualExpenses)}</span>
                  </div>
                </>
              )}
            </div>
          )}

          {expandedSection !== "manual" && filteredManual.length > 0 && (
            <div className="divide-y divide-slate-100">
              {MANUAL_EXP_CATS.filter(cat => (manualByCategory[cat.key]?.length ?? 0) > 0).map(cat => {
                const catTotal = (manualByCategory[cat.key] ?? []).reduce((s, m) => s + m.amount, 0);
                return (
                  <div key={cat.key} className="flex justify-between items-center py-2 text-sm">
                    <span className="text-slate-600">{cat.icon} {cat.label}</span>
                    <span className="font-mono text-slate-800" dir="ltr">{fmt(catTotal)}</span>
                  </div>
                );
              })}
              <Row label="الإجمالي" value={fmt(totalManualExpenses)} bold color="text-violet-700" />
            </div>
          )}
        </CardContent>
      </Card>

      {/* ── RENT INVOICES ─────────────────────────────────── */}
      <Card className="shadow-sm border-amber-200">
        <CardHeader className="pb-2 cursor-pointer select-none" onClick={() => toggle("rent")}>
          <CardTitle className="flex items-center justify-between text-base">
            <div className="flex items-center gap-2">
              <Home className="h-5 w-5 text-amber-600" />
              فواتير الإيجار
            </div>
            <div className="flex items-center gap-3">
              <span className="text-sm font-normal text-amber-700 bg-amber-50 border border-amber-200 rounded-full px-3 py-0.5">
                {rentInvoices.length} فاتورة — {fmt(rentExVat)}
              </span>
              {expandedSection === "rent" ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
            </div>
          </CardTitle>
        </CardHeader>
        <CardContent className="pt-0">
          <div className="divide-y divide-slate-100">
            <Row label="إجمالي الإيجار (شامل الضريبة)"  value={fmt(rentTotal)}  />
            <Row label="ضريبة القيمة المضافة"             value={fmt(rentVat)}    color="text-muted-foreground" />
            <Row label="صافي الإيجار (مصروف معفى)"        value={fmt(rentExVat)}  bold color="text-amber-700" />
          </div>

          {expandedSection === "rent" && (
            <div className="mt-4">
              {rentInvoices.length === 0 ? (
                <p className="text-sm text-muted-foreground text-center py-4">
                  لا توجد فواتير إيجار مسجّلة. أضف فواتير بتصنيف <strong>مصاريف &gt; إيجار</strong>.
                </p>
              ) : (
                <div className="space-y-2">
                  {rentInvoices.map((inv) => (
                    <div key={inv.id} className="flex items-center justify-between rounded-lg bg-amber-50 border border-amber-100 px-3 py-2 text-sm">
                      <div>
                        <p className="font-medium text-slate-800">{inv.supplier || "—"}</p>
                        <p className="text-xs text-muted-foreground">{inv.invoiceNumber ?? inv.internalNumber} · {inv.date ?? "—"}</p>
                      </div>
                      <div className="text-left" dir="ltr">
                        <p className="font-mono font-semibold text-amber-700">{fmt(Number(inv.total ?? 0))}</p>
                        {Number(inv.vat ?? 0) > 0 && (
                          <p className="text-xs text-muted-foreground">ضريبة: {fmt(Number(inv.vat ?? 0))}</p>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </CardContent>
      </Card>

      {/* ── FIXED ASSETS ─────────────────────────────────── */}
      <Card className="shadow-sm border-orange-200">
        <CardHeader className="pb-2 cursor-pointer select-none" onClick={() => toggle("assets")}>
          <CardTitle className="flex items-center justify-between text-base">
            <div className="flex items-center gap-2">
              <Package className="h-5 w-5 text-orange-600" />
              الأصول الثابتة واستهلاكها
            </div>
            <div className="flex items-center gap-3">
              {totalDepreciation > 0 && (
                <span className="text-sm font-normal text-orange-700 bg-orange-50 border border-orange-200 rounded-full px-3 py-0.5">
                  استهلاك {selectedYear ?? "سنوي"}: {fmt(totalDepreciation)}
                </span>
              )}
              {expandedSection === "assets" ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
            </div>
          </CardTitle>
        </CardHeader>
        <CardContent className="pt-0">
          {assets.length === 0 && !editingAsset ? (
            <div className="text-center py-4 space-y-3">
              <p className="text-sm text-muted-foreground">لا توجد أصول ثابتة مسجّلة. أضف أصولك لحساب الاستهلاك السنوي.</p>
              <Button size="sm" variant="outline" className="gap-1.5 border-orange-300 text-orange-700" onClick={startNewAsset}>
                <Plus className="h-4 w-4" /> إضافة أصل
              </Button>
            </div>
          ) : (
            <div className="space-y-3">
              {assets.map((asset) => {
                const annualDep = asset.cost / asset.usefulLifeYears;
                const depThisYear = selectedYear ? calcAssetDepreciation(asset, selectedYear) : annualDep;
                const isEditing = editingAsset?.id === asset.id && !editingAsset.isNew;
                const endYear = asset.acquisitionYear + asset.usefulLifeYears - 1;
                const isActive = !selectedYear || (selectedYear >= asset.acquisitionYear && selectedYear <= endYear);
                return (
                  <div key={asset.id} className={`rounded-lg border px-3 py-2.5 ${isActive ? "bg-orange-50 border-orange-200" : "bg-slate-50 border-slate-200 opacity-60"}`}>
                    {isEditing ? (
                      <AssetForm
                        value={editingAsset!}
                        onChange={setEditingAsset}
                        onSave={saveAsset}
                        onCancel={() => setEditingAsset(null)}
                      />
                    ) : (
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex-1 min-w-0">
                          <p className="font-medium text-slate-800 text-sm">{asset.name}</p>
                          <p className="text-xs text-muted-foreground mt-0.5">
                            تكلفة: {fmt(asset.cost)} · عمر إنتاجي: {asset.usefulLifeYears} سنة · {asset.acquisitionYear} – {endYear}
                          </p>
                          <div className="flex gap-3 mt-1.5 text-xs">
                            <span className="text-orange-700 font-medium">استهلاك سنوي: {fmt(annualDep)}</span>
                            {selectedYear && (
                              <span className={depThisYear > 0 ? "text-orange-600" : "text-slate-400"}>
                                {selectedYear}: {fmt(depThisYear)}
                              </span>
                            )}
                          </div>
                        </div>
                        <div className="flex gap-1 flex-shrink-0">
                          <Button size="icon" variant="ghost" className="h-7 w-7 text-slate-400 hover:text-blue-600"
                            onClick={(e) => { e.stopPropagation(); setEditingAsset({ ...asset }); }}>
                            <Pencil className="h-3.5 w-3.5" />
                          </Button>
                          <Button size="icon" variant="ghost" className="h-7 w-7 text-slate-400 hover:text-red-600"
                            onClick={(e) => { e.stopPropagation(); deleteAsset(asset.id); }}>
                            <Trash2 className="h-3.5 w-3.5" />
                          </Button>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}

              {editingAsset?.isNew && (
                <div className="rounded-lg border border-orange-300 bg-orange-50 px-3 py-3">
                  <AssetForm
                    value={editingAsset}
                    onChange={setEditingAsset}
                    onSave={saveAsset}
                    onCancel={() => setEditingAsset(null)}
                  />
                </div>
              )}

              {!editingAsset && (
                <Button size="sm" variant="outline" className="w-full gap-1.5 border-orange-300 text-orange-700 mt-1" onClick={startNewAsset}>
                  <Plus className="h-4 w-4" /> إضافة أصل جديد
                </Button>
              )}

              {assets.length > 0 && (
                <>
                  <Separator className="my-1" />
                  <div className="flex justify-between items-center px-1 pt-1">
                    <span className="text-sm text-slate-600">إجمالي الاستهلاك ({selectedYear ?? "سنوي"})</span>
                    <span className="font-mono font-bold text-orange-700" dir="ltr">{fmt(totalDepreciation)}</span>
                  </div>
                </>
              )}
            </div>
          )}
        </CardContent>
      </Card>

      {/* ── CORPORATE TAX ─────────────────────────────────── */}
      <Card className="shadow-sm">
        <CardHeader className="pb-2 cursor-pointer select-none" onClick={() => toggle("ct")}>
          <CardTitle className="flex items-center justify-between text-base">
            <div className="flex items-center gap-2">
              <Landmark className="h-5 w-5 text-indigo-600" />
              حساب ضريبة الشركات
            </div>
            {expandedSection === "ct" ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
          </CardTitle>
        </CardHeader>
        <CardContent className="pt-0 space-y-3">
          <div className="divide-y divide-slate-100">
            <Row label="صافي الربح قبل الضريبة"                 value={fmt(netProfit)}      bold />
            <Row label="الإعفاء (أول 375,000 درهم)"             value={fmt(Math.min(netProfit > 0 ? CT_THRESHOLD : 0, netProfit > 0 ? netProfit : 0))}
                 color="text-emerald-600" />
            <Row label="الدخل الخاضع للضريبة (بعد الإعفاء)"     value={fmt(taxable)} />
            <Row label="نسبة الضريبة"                            value="9%" />
            <Row label="ضريبة الشركات المستحقة"                  value={fmt(corporateTax)} bold color="text-indigo-700" />
          </div>
          <Separator />
          {expandedSection === "ct" && (
            <div className="text-xs text-muted-foreground bg-indigo-50 rounded-lg p-3" dir="rtl">
              المعدل الفعلي على إجمالي الربح: <strong>{fmtPct(effective)}</strong>
            </div>
          )}
          <div className={`rounded-xl p-4 text-center border ${netProfit > 0 ? "bg-indigo-50 border-indigo-200" : "bg-slate-50 border-slate-200"}`}>
            <p className="text-xs text-muted-foreground mb-1">صافي الربح بعد ضريبة الشركات</p>
            <p className={`text-2xl font-bold ${netProfitAfterTax >= 0 ? "text-indigo-700" : "text-red-700"}`} dir="ltr">
              {netProfitAfterTax >= 0 ? "+" : ""}{fmt(netProfitAfterTax)}
            </p>
            {netProfit > 0 && (
              <p className="text-xs text-muted-foreground mt-1">المعدل الفعلي: {fmtPct(effective)}</p>
            )}
          </div>
        </CardContent>
      </Card>

      {/* ── VAT SUMMARY ───────────────────────────────────── */}
      <Card className="shadow-sm">
        <CardHeader className="pb-2 cursor-pointer select-none" onClick={() => toggle("vat")}>
          <CardTitle className="flex items-center justify-between text-base">
            <div className="flex items-center gap-2">
              <Receipt className="h-5 w-5 text-amber-600" />
              ملخص ضريبة القيمة المضافة (VAT)
            </div>
            {expandedSection === "vat" ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
          </CardTitle>
        </CardHeader>
        <CardContent className="pt-0">
          <div className="divide-y divide-slate-100">
            <Row label="ضريبة محصّلة (من المبيعات)"  value={fmt(vatCollected)} color="text-emerald-700" />
            <Row label="ضريبة مدفوعة (على المصاريف)" value={fmt(vatPaid)}      color="text-red-600" />
          </div>
          <Separator className="my-3" />
          <div className={`rounded-xl p-3 text-center ${netVat >= 0 ? "bg-amber-50 border border-amber-200" : "bg-green-50 border border-green-200"}`}>
            <p className="text-xs text-muted-foreground mb-1">
              {netVat >= 0 ? "صافي الضريبة المستحقة للهيئة" : "رصيد ضريبي لصالحك"}
            </p>
            <p className={`text-2xl font-bold ${netVat >= 0 ? "text-amber-700" : "text-green-700"}`} dir="ltr">
              {fmt(Math.abs(netVat))}
            </p>
          </div>
        </CardContent>
      </Card>

      {/* ── EXPENSE BREAKDOWN ─────────────────────────────── */}
      <Card className="shadow-sm">
        <CardHeader className="pb-2 cursor-pointer select-none" onClick={() => toggle("expenses")}>
          <CardTitle className="flex items-center justify-between text-base">
            <div className="flex items-center gap-2">
              <TrendingDown className="h-5 w-5 text-red-500" />
              تفصيل المصاريف
            </div>
            {expandedSection === "expenses" ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
          </CardTitle>
        </CardHeader>
        <CardContent className="pt-0">
          {Object.keys(expBySubcat).length === 0 ? (
            <p className="text-sm text-muted-foreground text-center py-4">لا توجد مصاريف مسجّلة للفترة المحددة</p>
          ) : (
            <div className="space-y-2">
              {Object.entries(expBySubcat)
                .sort((a, b) => b[1].total - a[1].total)
                .map(([key, val]) => {
                  const pct = totalExpenses > 0 ? (val.total / totalExpenses) * 100 : 0;
                  return (
                    <div key={key} className="space-y-1">
                      <div className="flex justify-between items-center text-sm">
                        <span className="text-slate-700">{SUBCATEGORY_LABELS[key] ?? key}</span>
                        <div className="flex items-center gap-3">
                          <span className="text-xs text-muted-foreground">{val.count} فاتورة</span>
                          <span className="font-mono font-medium text-slate-800" dir="ltr">{fmt(val.total)}</span>
                        </div>
                      </div>
                      <div className="h-2 bg-slate-100 rounded-full overflow-hidden">
                        <div className="h-full bg-red-400 rounded-full transition-all" style={{ width: `${pct}%` }} />
                      </div>
                      {expandedSection === "expenses" && (
                        <div className="flex justify-between text-xs text-muted-foreground pr-1">
                          <span>ضريبة: {fmt(val.vat)}</span>
                          <span>الصافي: {fmt(val.total - val.vat)}</span>
                          <span>{pct.toFixed(1)}% من الإجمالي</span>
                        </div>
                      )}
                    </div>
                  );
                })}
              <Separator className="my-2" />
              <Row label="الإجمالي" value={fmt(totalExpenses)} bold />
            </div>
          )}
        </CardContent>
      </Card>

      {/* ── REVENUE SUMMARY ─────────────────────────────────── */}
      <Card className="shadow-sm">
        <CardHeader className="pb-2">
          <CardTitle className="flex items-center gap-2 text-base">
            <TrendingUp className="h-5 w-5 text-emerald-600" />
            ملخص الإيرادات
          </CardTitle>
        </CardHeader>
        <CardContent className="pt-0">
          {salesInvoices.length === 0 ? (
            <p className="text-sm text-muted-foreground text-center py-4">لا توجد فواتير مبيعات للفترة المحددة</p>
          ) : (
            <div className="divide-y divide-slate-100">
              <Row label="فواتير المبيعات"                       value={`${salesInvoices.length} فاتورة`}  />
              <Row label="الإيرادات الإجمالية (شامل الضريبة)"   value={fmt(grossRevenue)} />
              <Row label="ضريبة القيمة المضافة المحصّلة"         value={fmt(vatCollected)} color="text-muted-foreground" />
              <Row label="صافي الإيرادات"                        value={fmt(revenueExVat)} bold color="text-emerald-700" />
            </div>
          )}
        </CardContent>
      </Card>

      <div className="h-8" />
    </div>
  );
}

// ── Asset Form Component ──────────────────────────────────────────────────────
function AssetForm({
  value,
  onChange,
  onSave,
  onCancel,
}: {
  value: Partial<FixedAsset> & { isNew?: boolean };
  onChange: (v: Partial<FixedAsset> & { isNew?: boolean }) => void;
  onSave: () => void;
  onCancel: () => void;
}) {
  const annualDep = value.cost && value.usefulLifeYears ? Number(value.cost) / Number(value.usefulLifeYears) : 0;
  return (
    <div className="space-y-3" dir="rtl">
      <p className="text-sm font-semibold text-orange-800">{value.isNew ? "إضافة أصل جديد" : "تعديل الأصل"}</p>
      <div className="grid grid-cols-2 gap-2">
        <div className="col-span-2">
          <Label className="text-xs text-slate-600 mb-1 block">اسم الأصل</Label>
          <Input
            placeholder="مثال: سيارة، آلة، معدات"
            value={value.name ?? ""}
            onChange={(e) => onChange({ ...value, name: e.target.value })}
            className="h-8 text-sm"
          />
        </div>
        <div>
          <Label className="text-xs text-slate-600 mb-1 block">التكلفة (AED)</Label>
          <Input
            type="number"
            placeholder="0"
            value={value.cost ?? ""}
            onChange={(e) => onChange({ ...value, cost: Number(e.target.value) })}
            className="h-8 text-sm"
            dir="ltr"
          />
        </div>
        <div>
          <Label className="text-xs text-slate-600 mb-1 block">سنة الاقتناء</Label>
          <Input
            type="number"
            placeholder={String(new Date().getFullYear())}
            value={value.acquisitionYear ?? ""}
            onChange={(e) => onChange({ ...value, acquisitionYear: Number(e.target.value) })}
            className="h-8 text-sm"
            dir="ltr"
          />
        </div>
        <div>
          <Label className="text-xs text-slate-600 mb-1 block">العمر الإنتاجي (سنوات)</Label>
          <Input
            type="number"
            placeholder="5"
            min={1}
            value={value.usefulLifeYears ?? ""}
            onChange={(e) => onChange({ ...value, usefulLifeYears: Number(e.target.value) })}
            className="h-8 text-sm"
            dir="ltr"
          />
        </div>
        <div className="flex items-end">
          {annualDep > 0 && (
            <p className="text-xs text-orange-700 font-medium pb-1.5">
              استهلاك سنوي: {annualDep.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} AED
            </p>
          )}
        </div>
      </div>
      <div className="flex gap-2 justify-end">
        <Button size="sm" variant="ghost" className="h-7 gap-1 text-slate-600" onClick={onCancel}>
          <X className="h-3.5 w-3.5" /> إلغاء
        </Button>
        <Button size="sm" className="h-7 gap-1 bg-orange-600 hover:bg-orange-700 text-white" onClick={onSave}
          disabled={!value.name || !value.cost || !value.usefulLifeYears}>
          <Check className="h-3.5 w-3.5" /> حفظ
        </Button>
      </div>
    </div>
  );
}

// ── Manual Expense Form Component ─────────────────────────────────────────────
function ManualExpenseForm({
  value,
  onChange,
  onSave,
  onCancel,
  selectedYear,
}: {
  value: Partial<ManualExpenseItem> & { isNew?: boolean };
  onChange: (v: Partial<ManualExpenseItem> & { isNew?: boolean }) => void;
  onSave: () => void;
  onCancel: () => void;
  selectedYear?: number;
}) {
  return (
    <div className="space-y-2 bg-white/80 rounded-lg p-3 border border-white" dir="rtl">
      <p className="text-xs font-semibold text-slate-700">{value.isNew ? "إضافة بند" : "تعديل البند"}</p>
      <div className="grid grid-cols-2 gap-2">
        <div className="col-span-2">
          <Label className="text-xs text-slate-500 mb-1 block">البيان / الوصف</Label>
          <Input
            placeholder="مثال: راتب مدير، إيجار مكتب..."
            value={value.description ?? ""}
            onChange={(e) => onChange({ ...value, description: e.target.value })}
            className="h-8 text-sm"
          />
        </div>
        <div>
          <Label className="text-xs text-slate-500 mb-1 block">المبلغ (AED)</Label>
          <Input
            type="number"
            placeholder="0"
            min={0}
            value={value.amount ?? ""}
            onChange={(e) => onChange({ ...value, amount: Number(e.target.value) })}
            className="h-8 text-sm"
            dir="ltr"
          />
        </div>
        <div>
          <Label className="text-xs text-slate-500 mb-1 block">السنة</Label>
          <Input
            type="number"
            placeholder={String(selectedYear ?? CURRENT_YEAR)}
            value={value.year ?? selectedYear ?? CURRENT_YEAR}
            onChange={(e) => onChange({ ...value, year: Number(e.target.value) })}
            className="h-8 text-sm"
            dir="ltr"
          />
        </div>
      </div>
      <div className="flex gap-2 justify-end">
        <Button size="sm" variant="ghost" className="h-7 gap-1 text-slate-600" onClick={onCancel}>
          <X className="h-3.5 w-3.5" /> إلغاء
        </Button>
        <Button size="sm" className="h-7 gap-1 bg-violet-600 hover:bg-violet-700 text-white" onClick={onSave}
          disabled={!value.description || !value.amount}>
          <Check className="h-3.5 w-3.5" /> حفظ
        </Button>
      </div>
    </div>
  );
}
