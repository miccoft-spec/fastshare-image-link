import { useState, useMemo } from "react";
import { Link } from "wouter";
import {
  useListInvoices,
  getListInvoicesQueryKey,
  useGetInvoiceYears,
  getGetInvoiceYearsQueryKey,
  useGetProject,
  getGetProjectQueryKey,
} from "@workspace/api-client-react";
import { Card, CardContent } from "@/components/ui/card";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Skeleton } from "@/components/ui/skeleton";
import { Button } from "@/components/ui/button";
import { ChevronDown, ChevronUp, BarChart3, ArrowRight } from "lucide-react";

const SUBCATS = [
  { key: "fuel",           label: "وقود",             icon: "⛽", color: "border-orange-400 bg-orange-50 text-orange-800" },
  { key: "purchases",      label: "مشتريات",          icon: "🛒", color: "border-blue-400 bg-blue-50 text-blue-800" },
  { key: "maintenance",    label: "صيانة",             icon: "🔧", color: "border-slate-400 bg-slate-50 text-slate-800" },
  { key: "electricity",    label: "كهرباء",            icon: "💡", color: "border-yellow-400 bg-yellow-50 text-yellow-800" },
  { key: "government",     label: "حكومي",             icon: "🏛️", color: "border-teal-400   bg-teal-50   text-teal-800"   },
  { key: "other_expenses", label: "مصاريف أخرى",      icon: "📋", color: "border-purple-400 bg-purple-50 text-purple-800" },
  { key: "shop_expenses",  label: "مصاريف تشغيلية",   icon: "📋", color: "border-purple-400 bg-purple-50 text-purple-800" },
  { key: "rent",           label: "إيجار",             icon: "🏢", color: "border-emerald-400 bg-emerald-50 text-emerald-800" },
  { key: "salaries",       label: "رواتب وأجور",       icon: "👥", color: "border-indigo-400 bg-indigo-50 text-indigo-800" },
  { key: "item",           label: "مشتريات (ايتم)",    icon: "🛒", color: "border-blue-400 bg-blue-50 text-blue-800" },
  { key: "__unclassified", label: "غير مصنّف",         icon: "❓", color: "border-gray-300 bg-gray-50 text-gray-600" },
];

interface Props {
  projectId?: number;
}

export default function CategoryReport({ projectId }: Props) {
  const [year, setYear] = useState<string>(new Date().getFullYear().toString());
  const [expanded, setExpanded] = useState<string | null>(null);

  const { data: yearsData } = useGetInvoiceYears({
    query: { queryKey: getGetInvoiceYearsQueryKey() }
  });

  const { data: project } = useGetProject(
    projectId!,
    { query: { queryKey: getGetProjectQueryKey(projectId!), enabled: !!projectId } }
  );

  const queryParams = useMemo(() => {
    const p: any = { category: "expenses", limit: 1000, page: 1 };
    if (year !== "all") p.year = parseInt(year, 10);
    if (projectId) p.projectId = projectId;
    return p;
  }, [year, projectId]);

  const { data, isLoading } = useListInvoices(queryParams, {
    query: { queryKey: getListInvoicesQueryKey(queryParams) }
  });

  const invoices = data?.invoices ?? [];

  const grouped = useMemo(() => {
    const map: Record<string, typeof invoices> = {};
    for (const inv of invoices) {
      const key = inv.subcategory || "__unclassified";
      if (!map[key]) map[key] = [];
      map[key].push(inv);
    }
    return map;
  }, [invoices]);

  const summary = useMemo(() => {
    return SUBCATS.map(sc => {
      const list = grouped[sc.key] ?? [];
      const total = list.reduce((s, i) => s + (i.total || 0), 0);
      const vat = list.reduce((s, i) => s + (i.vat || 0), 0);
      return { ...sc, count: list.length, total, vat, invoices: list };
    }).filter(sc => sc.count > 0);
  }, [grouped]);

  const grandTotal = useMemo(() => summary.reduce((s, sc) => s + sc.total, 0), [summary]);
  const grandCount = useMemo(() => summary.reduce((s, sc) => s + sc.count, 0), [summary]);

  return (
    <div className="space-y-6" dir="rtl">
      {/* Header */}
      <div className="flex items-start justify-between flex-wrap gap-4">
        <div className="flex items-start gap-3">
          {projectId && (
            <Button asChild variant="ghost" size="sm" className="mt-1">
              <Link href={`/projects/${projectId}`}>
                <ArrowRight className="h-4 w-4 ml-1" />
                رجوع
              </Link>
            </Button>
          )}
          <div>
            <h1 className="text-2xl font-bold flex items-center gap-2">
              <BarChart3 className="h-6 w-6 text-primary" />
              تقارير الأصناف
            </h1>
            {projectId && project && (
              <p className="text-muted-foreground text-sm mt-0.5 flex items-center gap-1.5">
                <span
                  className="inline-block w-2.5 h-2.5 rounded-full"
                  style={{ backgroundColor: project.color }}
                />
                {project.name}
              </p>
            )}
            {!projectId && (
              <p className="text-muted-foreground text-sm mt-1">
                ملخص المصاريف مقسّمة حسب نوع الصنف — كل المشاريع
              </p>
            )}
          </div>
        </div>
        <Select value={year} onValueChange={setYear}>
          <SelectTrigger className="w-36">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">كل السنوات</SelectItem>
            {yearsData?.years?.map((y: number) => (
              <SelectItem key={y} value={y.toString()}>{y}</SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      {/* Grand totals */}
      {!isLoading && invoices.length > 0 && (
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-4">
          <Card className="border-primary/30 bg-primary/5">
            <CardContent className="pt-4 pb-4">
              <p className="text-xs text-muted-foreground">إجمالي المصاريف</p>
              <p className="text-xl font-bold text-primary mt-1">
                {grandTotal.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} AED
              </p>
            </CardContent>
          </Card>
          <Card className="border-primary/30 bg-primary/5">
            <CardContent className="pt-4 pb-4">
              <p className="text-xs text-muted-foreground">عدد الفواتير</p>
              <p className="text-xl font-bold text-primary mt-1">{grandCount}</p>
            </CardContent>
          </Card>
          <Card className="border-primary/30 bg-primary/5">
            <CardContent className="pt-4 pb-4">
              <p className="text-xs text-muted-foreground">عدد الأصناف</p>
              <p className="text-xl font-bold text-primary mt-1">{summary.length}</p>
            </CardContent>
          </Card>
        </div>
      )}

      {/* Loading */}
      {isLoading && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {[1, 2, 3, 4].map(i => (
            <Card key={i}><CardContent className="pt-4 pb-4"><Skeleton className="h-16 w-full" /></CardContent></Card>
          ))}
        </div>
      )}

      {/* Empty state */}
      {!isLoading && invoices.length === 0 && (
        <Card>
          <CardContent className="py-12 text-center text-muted-foreground">
            <p className="text-4xl mb-3">📂</p>
            <p className="font-medium">لا توجد فواتير مصاريف{projectId ? " لهذا المشروع" : ""}</p>
            <p className="text-sm mt-1">قم بمسح فواتير وتصنيفها كمصاريف لتظهر هنا</p>
          </CardContent>
        </Card>
      )}

      {/* Category cards + expandable tables */}
      {!isLoading && summary.map(sc => (
        <div key={sc.key} className="rounded-xl border overflow-hidden">
          <button
            type="button"
            className={`w-full flex items-center justify-between p-4 hover:opacity-90 transition-opacity ${sc.color}`}
            onClick={() => setExpanded(prev => prev === sc.key ? null : sc.key)}
          >
            <div className="flex items-center gap-3">
              <span className="text-2xl">{sc.icon}</span>
              <div className="text-right">
                <p className="font-bold text-base">{sc.label}</p>
                <p className="text-xs opacity-70">{sc.count} فاتورة</p>
              </div>
            </div>
            <div className="flex items-center gap-4">
              <div className="text-left">
                <p className="font-bold text-lg tabular-nums">
                  {sc.total.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                  <span className="text-xs font-normal mr-1">AED</span>
                </p>
                <p className="text-xs opacity-70">
                  ضريبة: {sc.vat.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} AED
                </p>
              </div>
              {expanded === sc.key
                ? <ChevronUp className="h-5 w-5 opacity-60" />
                : <ChevronDown className="h-5 w-5 opacity-60" />
              }
            </div>
          </button>

          {expanded === sc.key && (
            <div className="overflow-x-auto bg-white">
              <Table>
                <TableHeader>
                  <TableRow className="bg-muted/40">
                    <TableHead className="text-right">رقم الفاتورة</TableHead>
                    <TableHead className="text-right">المورد</TableHead>
                    <TableHead className="text-right">التاريخ</TableHead>
                    <TableHead className="text-right">المبلغ</TableHead>
                    <TableHead className="text-right">الضريبة</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {sc.invoices.map(inv => (
                    <TableRow key={inv.id} className="hover:bg-muted/30 cursor-pointer">
                      <TableCell className="font-mono text-xs text-primary font-medium">
                        <Link href={`/invoices/${inv.id}`}>{inv.internalNumber}</Link>
                      </TableCell>
                      <TableCell dir="auto">
                        <Link href={`/invoices/${inv.id}`}>{inv.supplier || "—"}</Link>
                      </TableCell>
                      <TableCell className="text-muted-foreground">
                        <Link href={`/invoices/${inv.id}`}>{inv.date || "—"}</Link>
                      </TableCell>
                      <TableCell className="font-semibold tabular-nums">
                        <Link href={`/invoices/${inv.id}`}>
                          {inv.total.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} {inv.currency}
                        </Link>
                      </TableCell>
                      <TableCell className="text-muted-foreground tabular-nums">
                        <Link href={`/invoices/${inv.id}`}>
                          {inv.vat.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                        </Link>
                      </TableCell>
                    </TableRow>
                  ))}
                  <TableRow className="bg-muted/30 font-bold">
                    <TableCell colSpan={3} className="text-right text-sm">المجموع</TableCell>
                    <TableCell className="tabular-nums text-primary">
                      {sc.total.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} AED
                    </TableCell>
                    <TableCell className="tabular-nums text-muted-foreground">
                      {sc.vat.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                    </TableCell>
                  </TableRow>
                </TableBody>
              </Table>
            </div>
          )}
        </div>
      ))}
    </div>
  );
}
