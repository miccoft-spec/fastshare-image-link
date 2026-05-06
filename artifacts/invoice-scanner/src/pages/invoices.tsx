import { useState, useMemo } from "react";
import { Link } from "wouter";
import { 
  useListInvoices, 
  getListInvoicesQueryKey, 
  useGetInvoiceYears, 
  getGetInvoiceYearsQueryKey,
  ListInvoicesType 
} from "@workspace/api-client-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { Search, Filter, FileText, ChevronLeft, ChevronRight } from "lucide-react";
import { format } from "date-fns";

function subcategoryLabel(sub: string | undefined): string {
  const map: Record<string, string> = {
    fuel:           "⛽ بترول",
    purchases:      "🛒 مشتريات",
    maintenance:    "🔧 صيانة",
    other_expenses: "📋 مصاريف أخرى",
    item:           "🛒 مشتريات",
    shop_expenses:  "📋 مصاريف تشغيلية",
    rent:           "🏢 إيجار",
    salaries:       "👥 رواتب",
  };
  return sub ? (map[sub] ?? sub) : "";
}

export default function Invoices() {
  const [page, setPage] = useState(1);
  const [year, setYear] = useState<string>("all");
  const [type, setType] = useState<string>("all");
  const limit = 10;

  const { data: yearsData } = useGetInvoiceYears({
    query: { queryKey: getGetInvoiceYearsQueryKey() }
  });

  const queryParams = useMemo(() => {
    const params: any = { page, limit };
    if (year !== "all") params.year = parseInt(year, 10);
    if (type !== "all") params.type = type as ListInvoicesType;
    return params;
  }, [page, year, type, limit]);

  const { data: listData, isLoading } = useListInvoices(queryParams, {
    query: { queryKey: getListInvoicesQueryKey(queryParams) }
  });

  const handlePrevious = () => {
    if (page > 1) setPage(p => p - 1);
  };

  const handleNext = () => {
    if (listData && page * limit < listData.total) setPage(p => p + 1);
  };

  return (
    <div className="space-y-6 max-w-6xl mx-auto">
      <div className="flex flex-col gap-2">
        <h1 className="text-3xl font-bold tracking-tight text-slate-900 dark:text-slate-50">Invoices</h1>
        <p className="text-muted-foreground text-lg">Manage and view all your scanned invoices.</p>
      </div>

      <Card>
        <CardHeader className="pb-4">
          <div className="flex flex-col sm:flex-row gap-4 items-end sm:items-center justify-between">
            <CardTitle>All Invoices</CardTitle>
            <div className="flex flex-wrap gap-3 items-center">
              <div className="flex items-center gap-2">
                <Filter className="h-4 w-4 text-muted-foreground" />
                <Select value={year} onValueChange={(val) => { setYear(val); setPage(1); }}>
                  <SelectTrigger className="w-[120px]" data-testid="select-year">
                    <SelectValue placeholder="Year" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">All Years</SelectItem>
                    {yearsData?.years.map(y => (
                      <SelectItem key={y} value={y.toString()}>{y}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <Select value={type} onValueChange={(val) => { setType(val); setPage(1); }}>
                <SelectTrigger className="w-[140px]" data-testid="select-type">
                  <SelectValue placeholder="Type" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All Types</SelectItem>
                  <SelectItem value="shop">Shop</SelectItem>
                  <SelectItem value="itemized">Itemized</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>
        </CardHeader>
        <CardContent>
          <div className="rounded-md border">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Invoice #</TableHead>
                  <TableHead>Supplier</TableHead>
                  <TableHead>Date</TableHead>
                  <TableHead>Type</TableHead>
                  <TableHead className="text-right">Total</TableHead>
                  <TableHead className="text-right">VAT</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {isLoading ? (
                  [...Array(5)].map((_, i) => (
                    <TableRow key={i}>
                      <TableCell><Skeleton className="h-4 w-24" /></TableCell>
                      <TableCell><Skeleton className="h-4 w-40" /></TableCell>
                      <TableCell><Skeleton className="h-4 w-24" /></TableCell>
                      <TableCell><Skeleton className="h-5 w-16 rounded-full" /></TableCell>
                      <TableCell className="text-right"><Skeleton className="h-4 w-16 ml-auto" /></TableCell>
                      <TableCell className="text-right"><Skeleton className="h-4 w-16 ml-auto" /></TableCell>
                    </TableRow>
                  ))
                ) : listData?.invoices.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={6} className="text-center py-8 text-muted-foreground">
                      No invoices found matching your filters.
                    </TableCell>
                  </TableRow>
                ) : (
                  listData?.invoices.map((invoice) => (
                    <TableRow key={invoice.id} className="hover:bg-muted/50 cursor-pointer">
                      <TableCell className="font-medium">
                        <Link href={`/invoices/${invoice.id}`}>
                          <div className="flex items-center gap-2">
                            <FileText className="h-4 w-4 text-muted-foreground" />
                            {invoice.internalNumber}
                          </div>
                        </Link>
                      </TableCell>
                      <TableCell>
                        <Link href={`/invoices/${invoice.id}`}>
                          <span dir="auto">{invoice.supplier}</span>
                        </Link>
                      </TableCell>
                      <TableCell>
                        <Link href={`/invoices/${invoice.id}`}>
                          {invoice.date || "-"}
                        </Link>
                      </TableCell>
                      <TableCell>
                        <Link href={`/invoices/${invoice.id}`}>
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <Badge variant={invoice.type === 'shop' ? 'secondary' : 'default'}>
                              {invoice.type === 'itemized' ? 'مفصّلة' : 'إيصال'}
                            </Badge>
                            {invoice.subcategory && (
                              <Badge variant="outline" className="text-xs border-orange-300 text-orange-700 bg-orange-50">
                                {subcategoryLabel(invoice.subcategory as string)}
                              </Badge>
                            )}
                          </div>
                        </Link>
                      </TableCell>
                      <TableCell className="text-right font-medium">
                        <Link href={`/invoices/${invoice.id}`}>
                          {invoice.total.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} {invoice.currency}
                        </Link>
                      </TableCell>
                      <TableCell className="text-right text-muted-foreground">
                        <Link href={`/invoices/${invoice.id}`}>
                          {invoice.vat.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} {invoice.currency}
                        </Link>
                      </TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          </div>

          {!isLoading && listData && listData.total > 0 && (
            <div className="flex items-center justify-between mt-4">
              <div className="text-sm text-muted-foreground">
                Showing {((page - 1) * limit) + 1} to {Math.min(page * limit, listData.total)} of {listData.total} entries
              </div>
              <div className="flex items-center space-x-2">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={handlePrevious}
                  disabled={page === 1}
                  data-testid="button-prev-page"
                >
                  <ChevronLeft className="h-4 w-4" />
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={handleNext}
                  disabled={page * limit >= listData.total}
                  data-testid="button-next-page"
                >
                  <ChevronRight className="h-4 w-4" />
                </Button>
              </div>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
