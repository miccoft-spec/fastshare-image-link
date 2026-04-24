import { useState, useMemo } from "react";
import { useLocation, useParams, Link } from "wouter";
import { 
  useGetInvoiceStats, 
  getGetInvoiceStatsQueryKey,
  useGetInvoiceYears,
  getGetInvoiceYearsQueryKey,
  useGetProject,
  getGetProjectQueryKey,
} from "@workspace/api-client-react";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Button } from "@/components/ui/button";
import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer } from "recharts";
import { Receipt, DollarSign, ArrowLeft, TrendingDown, TrendingUp, CalendarDays, ShoppingCart, BadgePercent } from "lucide-react";

const COLORS = ['hsl(var(--primary))', 'hsl(var(--chart-3))', 'hsl(var(--chart-4))', 'hsl(var(--chart-5))'];
const CURRENT_YEAR = new Date().getFullYear();

function formatEntryDate(dateStr: string): string {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const yesterday = new Date(today);
  yesterday.setDate(today.getDate() - 1);
  const d = new Date(dateStr + "T00:00:00");
  if (d.getTime() === today.getTime()) return "اليوم";
  if (d.getTime() === yesterday.getTime()) return "أمس";
  return d.toLocaleDateString("ar-AE", { weekday: "long", year: "numeric", month: "long", day: "numeric" });
}

interface DashboardProps {
  projectId?: number;
}

export default function Dashboard({ projectId }: DashboardProps = {}) {
  const [year, setYear] = useState<string>(CURRENT_YEAR.toString());
  const [, setLocation] = useLocation();

  const { data: project } = useGetProject(
    projectId!,
    { query: { queryKey: getGetProjectQueryKey(projectId!), enabled: !!projectId } }
  );

  const { data: yearsData } = useGetInvoiceYears({
    query: { queryKey: getGetInvoiceYearsQueryKey() }
  });

  const queryParams = useMemo(() => {
    const params: { year?: number; projectId?: number } = {};
    if (year !== "all") params.year = parseInt(year, 10);
    if (projectId) params.projectId = projectId;
    return params;
  }, [year, projectId]);

  const { data: stats, isLoading } = useGetInvoiceStats(queryParams, {
    query: { queryKey: getGetInvoiceStatsQueryKey(queryParams), staleTime: 0 }
  });

  const pieData = useMemo(() => {
    if (!stats) return [];
    return [
      { name: 'إيصالات متجر', value: stats.shopInvoices },
      { name: 'فواتير مفصّلة', value: stats.itemizedInvoices },
    ];
  }, [stats]);

  const barData = useMemo(() => {
    if (!stats?.byYear) return [];
    return stats.byYear.map(y => ({
      name: y.year.toString(),
      total: y.totalAmount,
      count: y.count
    })).sort((a, b) => parseInt(a.name) - parseInt(b.name));
  }, [stats]);

  return (
    <div className="space-y-6 max-w-6xl mx-auto" dir="rtl">
      {/* Header */}
      <div className="flex flex-col sm:flex-row gap-4 items-start sm:items-center justify-between">
        <div className="flex items-center gap-3">
          {projectId && (
            <>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => setLocation(`/projects/${projectId}`)}
                className="h-8 px-2 text-muted-foreground"
              >
                <ArrowLeft className="h-4 w-4 ml-1" />
                {project?.name ?? "الشركة"}
              </Button>
              <span className="text-muted-foreground">/</span>
            </>
          )}
          <div>
            <h1 className="text-2xl font-bold tracking-tight">لوحة التحكم</h1>
            {project && (
              <p className="text-muted-foreground text-sm">{project.name}</p>
            )}
          </div>
        </div>

        <Select value={year} onValueChange={setYear}>
          <SelectTrigger className="w-[150px]" data-testid="select-dashboard-year">
            <SelectValue placeholder="السنة" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">كل السنوات</SelectItem>
            {yearsData?.years.map(y => (
              <SelectItem key={y} value={y.toString()}>{y}</SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      {/* KPI Cards — Row 1: Sales */}
      <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
        {/* Sales (taxable) */}
        <Card className="border-emerald-200">
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium text-emerald-800">المبيعات (بضريبة)</CardTitle>
            <TrendingUp className="h-4 w-4 text-emerald-600" />
          </CardHeader>
          <CardContent>
            {isLoading ? <Skeleton className="h-8 w-24" /> : (
              <div className="text-2xl font-bold text-emerald-700" data-testid="stat-sales-amount" dir="ltr">
                {(stats?.salesAmount ?? 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} AED
              </div>
            )}
            <p className="text-xs text-muted-foreground mt-1">{stats?.salesCount ?? 0} فاتورة مبيعات</p>
          </CardContent>
        </Card>

        {/* Sales zero-VAT */}
        <Card className="border-sky-200 bg-sky-50/30">
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium text-sky-800">مبيعات صفر ضريبة</CardTitle>
            <BadgePercent className="h-4 w-4 text-sky-600" />
          </CardHeader>
          <CardContent>
            {isLoading ? <Skeleton className="h-8 w-24" /> : (
              <div className="text-2xl font-bold text-sky-700" data-testid="stat-sales-zero-amount" dir="ltr">
                {(stats?.salesZeroAmount ?? 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} AED
              </div>
            )}
            <p className="text-xs text-muted-foreground mt-1">{stats?.salesZeroCount ?? 0} فاتورة — VAT 0%</p>
          </CardContent>
        </Card>

        {/* VAT */}
        <Card>
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium">ضريبة القيمة المضافة</CardTitle>
            <DollarSign className="h-4 w-4 text-muted-foreground" />
          </CardHeader>
          <CardContent>
            {isLoading ? <Skeleton className="h-8 w-20" /> : (
              <div className="text-2xl font-bold" data-testid="stat-total-vat" dir="ltr">
                {(stats?.totalVat ?? 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} AED
              </div>
            )}
            <p className="text-xs text-muted-foreground mt-1">صافي الضريبة (مبيعات − مصاريف)</p>
          </CardContent>
        </Card>
      </div>

      {/* KPI Cards — Row 2: Expenses */}
      <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
        {/* Expenses (taxable) */}
        <Card className="border-orange-200">
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium text-orange-800">المصاريف (بضريبة)</CardTitle>
            <TrendingDown className="h-4 w-4 text-orange-600" />
          </CardHeader>
          <CardContent>
            {isLoading ? <Skeleton className="h-8 w-24" /> : (
              <div className="text-2xl font-bold text-orange-700" data-testid="stat-expenses-amount" dir="ltr">
                {(stats?.expensesAmount ?? 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} AED
              </div>
            )}
            <p className="text-xs text-muted-foreground mt-1">{stats?.expensesCount ?? 0} فاتورة مصاريف</p>
          </CardContent>
        </Card>

        {/* Expenses zero-VAT */}
        <Card className="border-slate-300 bg-slate-50/40">
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium text-slate-700">مصاريف صفر ضريبة</CardTitle>
            <ShoppingCart className="h-4 w-4 text-slate-500" />
          </CardHeader>
          <CardContent>
            {isLoading ? <Skeleton className="h-8 w-24" /> : (
              <div className="text-2xl font-bold text-slate-700" data-testid="stat-expenses-zero-amount" dir="ltr">
                {(stats?.expensesZeroAmount ?? 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} AED
              </div>
            )}
            <p className="text-xs text-muted-foreground mt-1">{stats?.expensesZeroCount ?? 0} فاتورة — VAT 0%</p>
          </CardContent>
        </Card>

        {/* Invoice count */}
        <Card>
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium">عدد الفواتير</CardTitle>
            <Receipt className="h-4 w-4 text-muted-foreground" />
          </CardHeader>
          <CardContent>
            {isLoading ? <Skeleton className="h-8 w-16" /> : (
              <div className="text-2xl font-bold" data-testid="stat-total-invoices">
                {stats?.totalInvoices}
              </div>
            )}
            <p className="text-xs text-muted-foreground mt-1">
              <span className="text-blue-600">{stats?.shopInvoices} إيصال</span>
              {" · "}
              <span className="text-emerald-600">{stats?.itemizedInvoices} مفصّلة</span>
            </p>
          </CardContent>
        </Card>
      </div>

      {/* Charts */}
      <div className="grid gap-4 md:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>المصاريف حسب السنة</CardTitle>
            <CardDescription>إجمالي قيمة الفواتير لكل سنة</CardDescription>
          </CardHeader>
          <CardContent className="h-[300px]">
            {isLoading ? (
              <div className="h-full flex items-center justify-center"><Skeleton className="h-[250px] w-full" /></div>
            ) : barData.length > 0 ? (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={barData} margin={{ top: 20, right: 30, left: 20, bottom: 5 }}>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="hsl(var(--border))" />
                  <XAxis dataKey="name" axisLine={false} tickLine={false} />
                  <YAxis 
                    axisLine={false} 
                    tickLine={false}
                    tickFormatter={(value) => `${value >= 1000 ? (value/1000).toFixed(0) + 'k' : value}`}
                  />
                  <Tooltip 
                    cursor={{ fill: 'hsl(var(--muted))' }}
                    contentStyle={{ borderRadius: '8px', border: '1px solid hsl(var(--border))' }}
                    formatter={(value: number) => [`AED ${value.toLocaleString()}`, 'المبلغ']}
                  />
                  <Bar dataKey="total" fill="hsl(var(--primary))" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            ) : (
              <div className="h-full flex items-center justify-center text-muted-foreground">لا توجد بيانات</div>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>أنواع الفواتير</CardTitle>
            <CardDescription>إيصالات متجر مقابل فواتير مفصّلة</CardDescription>
          </CardHeader>
          <CardContent className="h-[300px] flex flex-col justify-center gap-6 px-6">
            {isLoading ? (
              <div className="flex flex-col gap-3">
                <Skeleton className="h-10 w-full rounded-lg" />
                <Skeleton className="h-10 w-full rounded-lg" />
              </div>
            ) : stats ? (
              <div className="space-y-4">
                {[
                  { label: "إيصالات متجر", value: stats.shopInvoices, color: COLORS[0] },
                  { label: "فواتير مفصّلة", value: stats.itemizedInvoices, color: COLORS[1] },
                ].map(({ label, value, color }) => {
                  const pct = stats.totalInvoices > 0 ? Math.round((value / stats.totalInvoices) * 100) : 0;
                  return (
                    <div key={label} className="space-y-1.5">
                      <div className="flex justify-between text-sm">
                        <span className="font-medium">{label}</span>
                        <span className="text-muted-foreground">{value} فاتورة ({pct}%)</span>
                      </div>
                      <div className="h-3 w-full rounded-full bg-muted overflow-hidden">
                        <div
                          className="h-full rounded-full transition-all duration-500"
                          style={{ width: `${pct}%`, backgroundColor: color }}
                        />
                      </div>
                    </div>
                  );
                })}
                <div className="pt-2 border-t text-sm text-muted-foreground text-center">
                  إجمالي: {stats.totalInvoices} فاتورة
                </div>
              </div>
            ) : (
              <div className="h-full flex items-center justify-center text-muted-foreground">لا توجد بيانات</div>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Entry Date History */}
      <Card>
        <CardHeader className="pb-3">
          <div className="flex items-center gap-2">
            <CalendarDays className="h-5 w-5 text-muted-foreground" />
            <CardTitle>تاريخ إدخال الفاتورة</CardTitle>
          </div>
          <CardDescription>عدد الفواتير المُدخلة في كل يوم</CardDescription>
        </CardHeader>
        <CardContent>
          {isLoading ? (
            <div className="space-y-3">
              {[1,2,3,4].map(i => (
                <div key={i} className="flex justify-between items-center">
                  <Skeleton className="h-5 w-40" />
                  <Skeleton className="h-6 w-16 rounded-full" />
                </div>
              ))}
            </div>
          ) : stats?.byEntryDate && stats.byEntryDate.length > 0 ? (
            <div className="divide-y divide-border">
              {stats.byEntryDate.map((item) => (
                <div key={item.entryDate} className="flex items-center justify-between py-3 first:pt-0 last:pb-0">
                  <div className="flex items-center gap-3">
                    <div className="flex flex-col items-center justify-center w-12 h-12 rounded-lg bg-muted text-center">
                      <span className="text-lg font-bold leading-none">{new Date(item.entryDate + "T00:00:00").getDate()}</span>
                      <span className="text-[10px] text-muted-foreground leading-none mt-0.5">
                        {new Date(item.entryDate + "T00:00:00").toLocaleDateString("ar-AE", { month: "short" })}
                      </span>
                    </div>
                    <div>
                      <p className="font-medium text-sm">{formatEntryDate(item.entryDate)}</p>
                      <p className="text-xs text-muted-foreground">{item.entryDate}</p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="inline-flex items-center justify-center rounded-full bg-primary/10 text-primary text-sm font-semibold px-3 py-1 min-w-[3rem]">
                      {item.count} {item.count === 1 ? "فاتورة" : "فواتير"}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div className="text-center py-8 text-muted-foreground text-sm">لا توجد فواتير مُدخلة بعد</div>
          )}
        </CardContent>
      </Card>

      {/* Quick links */}
      {projectId && (
        <div className="flex gap-2 flex-wrap">
          <Button asChild variant="outline" size="sm">
            <Link href={`/projects/${projectId}/invoices`}>
              <Receipt className="h-4 w-4 ml-2" />
              كل فواتير الشركة
            </Link>
          </Button>
          <Button asChild variant="outline" size="sm">
            <Link href={`/projects/${projectId}/report`}>
              <TrendingUp className="h-4 w-4 ml-2" />
              التقرير المالي
            </Link>
          </Button>
          <Button asChild variant="outline" size="sm">
            <Link href={`/projects/${projectId}/category-report`}>
              تقارير الأصناف
            </Link>
          </Button>
        </div>
      )}
    </div>
  );
}
