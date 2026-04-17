import { useState } from "react";
import { useParams, useLocation, Link } from "wouter";
import { useListInvoices, useGetProject, getListInvoicesQueryKey, getGetProjectQueryKey } from "@workspace/api-client-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { ArrowLeft, ShoppingBag, List, ChevronLeft, ChevronRight } from "lucide-react";

export default function ProjectInvoices() {
  const params = useParams<{ id: string }>();
  const projectId = Number(params.id);
  const [, setLocation] = useLocation();
  const [page, setPage] = useState(1);
  const [typeFilter, setTypeFilter] = useState<string>("all");
  const LIMIT = 20;

  const { data: project } = useGetProject(
    projectId,
    { query: { queryKey: getGetProjectQueryKey(projectId) } }
  );

  const { data, isLoading } = useListInvoices(
    { projectId, page, limit: LIMIT, type: typeFilter === "all" ? undefined : (typeFilter as "shop" | "itemized") },
    {
      query: {
        queryKey: getListInvoicesQueryKey({ projectId, page, limit: LIMIT, type: typeFilter === "all" ? undefined : (typeFilter as "shop" | "itemized") }),
      },
    }
  );

  const totalPages = data ? Math.ceil(data.total / LIMIT) : 1;

  return (
    <div className="space-y-6 max-w-6xl mx-auto">
      {/* Header */}
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
        <div className="flex items-center gap-2">
          <Button variant="ghost" size="sm" onClick={() => setLocation(`/projects/${projectId}`)} className="h-8 px-2 text-muted-foreground">
            <ArrowLeft className="h-4 w-4 mr-1" />
            {project?.name ?? "المشروع"}
          </Button>
          <span className="text-muted-foreground">/</span>
          <h1 className="text-xl font-bold">الفواتير</h1>
        </div>
        <div className="flex items-center gap-2">
          <Select value={typeFilter} onValueChange={(v) => { setTypeFilter(v); setPage(1); }}>
            <SelectTrigger className="w-36 h-8 text-sm">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">كل الأنواع</SelectItem>
              <SelectItem value="shop">إيصالات</SelectItem>
              <SelectItem value="itemized">مفصّلة</SelectItem>
            </SelectContent>
          </Select>
        </div>
      </div>

      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base">
            {data ? `${data.total} فاتورة` : "الفواتير"}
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
                    <TableHead>الرقم الداخلي</TableHead>
                    <TableHead>المورد</TableHead>
                    <TableHead>التاريخ</TableHead>
                    <TableHead>النوع</TableHead>
                    <TableHead>الضريبة</TableHead>
                    <TableHead className="text-right">الإجمالي</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {data.invoices.map((inv) => (
                    <TableRow
                      key={inv.id}
                      className="cursor-pointer hover:bg-muted/50"
                      onClick={() => setLocation(`/invoices/${inv.id}`)}
                    >
                      <TableCell className="font-mono text-xs">{inv.internalNumber}</TableCell>
                      <TableCell className="font-medium" dir="auto">{inv.supplier}</TableCell>
                      <TableCell className="text-muted-foreground">{inv.date || "—"}</TableCell>
                      <TableCell>
                        <Badge variant={inv.type === "itemized" ? "default" : "secondary"} className="text-xs gap-1">
                          {inv.type === "itemized" ? <List className="h-3 w-3" /> : <ShoppingBag className="h-3 w-3" />}
                          {inv.type === "itemized" ? "مفصّلة" : "إيصال"}
                        </Badge>
                      </TableCell>
                      <TableCell className="tabular-nums">{inv.vat.toFixed(2)}</TableCell>
                      <TableCell className="text-right font-semibold tabular-nums">
                        {inv.total.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} {inv.currency}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          ) : (
            <div className="py-12 text-center text-muted-foreground">
              <p>لا توجد فواتير لهذا المشروع بعد</p>
            </div>
          )}

          {/* Pagination */}
          {totalPages > 1 && (
            <div className="flex items-center justify-between px-4 py-3 border-t">
              <p className="text-sm text-muted-foreground">
                صفحة {page} من {totalPages}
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
        </CardContent>
      </Card>
    </div>
  );
}
