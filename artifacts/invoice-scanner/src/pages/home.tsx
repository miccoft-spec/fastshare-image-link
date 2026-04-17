import { useState, useCallback, useRef } from "react";
import { useLocation } from "wouter";
import { UploadCloud, File, AlertCircle, Loader2 } from "lucide-react";
import { useAnalyzeInvoice, useGetInvoiceStats, getGetInvoiceStatsQueryKey, useListInvoices, getListInvoicesQueryKey } from "@workspace/api-client-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { invoiceStore } from "@/lib/store";
import { useToast } from "@/hooks/use-toast";
import { Skeleton } from "@/components/ui/skeleton";
import { Badge } from "@/components/ui/badge";

export default function Home() {
  const [, setLocation] = useLocation();
  const { toast } = useToast();
  const fileInputRef = useRef<HTMLInputElement>(null);
  
  const [isDragging, setIsDragging] = useState(false);
  const [file, setFile] = useState<File | null>(null);

  const analyzeMutation = useAnalyzeInvoice();
  const { data: stats, isLoading: statsLoading } = useGetInvoiceStats(
    { year: new Date().getFullYear() },
    { query: { queryKey: getGetInvoiceStatsQueryKey({ year: new Date().getFullYear() }) } }
  );

  const { data: recentInvoices, isLoading: recentLoading } = useListInvoices(
    { limit: 5 },
    { query: { queryKey: getListInvoicesQueryKey({ limit: 5 }) } }
  );

  const handleDragOver = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(true);
  }, []);

  const handleDragLeave = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
  }, []);

  const processFile = (selectedFile: File) => {
    if (selectedFile.type !== "application/pdf" && !selectedFile.type.startsWith("image/")) {
      toast({
        title: "Invalid file type",
        description: "Please upload a PDF or an image file.",
        variant: "destructive",
      });
      return;
    }
    setFile(selectedFile);
    
    analyzeMutation.mutate(
      { data: { file: selectedFile } },
      {
        onSuccess: (data) => {
          invoiceStore.setAnalyzedInvoice(data);
          toast({
            title: "Analysis complete",
            description: "Invoice has been successfully analyzed.",
          });
          setLocation("/analyze/new");
        },
        onError: (error) => {
          toast({
            title: "Analysis failed",
            description: (error as { error?: string })?.error || "Failed to analyze the invoice. Please try again.",
            variant: "destructive",
          });
          setFile(null);
        },
      }
    );
  };

  const handleDrop = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
    
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      processFile(e.dataTransfer.files[0]);
    }
  }, []);

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files.length > 0) {
      processFile(e.target.files[0]);
    }
  };

  return (
    <div className="space-y-6 max-w-6xl mx-auto">
      <div className="flex flex-col gap-2">
        <h1 className="text-3xl font-bold tracking-tight text-slate-900 dark:text-slate-50">Upload Invoice</h1>
        <p className="text-muted-foreground text-lg">Upload an invoice to extract data automatically.</p>
      </div>

      {/* Quick Stats */}
      <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-4">
        <Card>
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium">Total Invoices (This Year)</CardTitle>
          </CardHeader>
          <CardContent>
            {statsLoading ? (
              <Skeleton className="h-7 w-20" />
            ) : (
              <div className="text-2xl font-bold text-slate-900 dark:text-slate-50" data-testid="text-total-invoices">
                {stats?.totalInvoices || 0}
              </div>
            )}
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
            <CardTitle className="text-sm font-medium">Total Amount</CardTitle>
          </CardHeader>
          <CardContent>
            {statsLoading ? (
              <Skeleton className="h-7 w-24" />
            ) : (
              <div className="text-2xl font-bold text-slate-900 dark:text-slate-50" data-testid="text-total-amount">
                AED {(stats?.totalAmount || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      <div className="grid gap-6 md:grid-cols-3">
        {/* Upload Zone */}
        <div className="md:col-span-2">
          <Card className="h-full border-dashed border-2 hover:border-primary/50 transition-colors">
            <CardContent className="p-0 h-full min-h-[400px]">
              <div
                className={`flex flex-col items-center justify-center h-full p-12 text-center rounded-xl transition-all ${
                  isDragging ? "bg-primary/5" : "bg-card"
                }`}
                onDragOver={handleDragOver}
                onDragLeave={handleDragLeave}
                onDrop={handleDrop}
                onClick={() => !analyzeMutation.isPending && fileInputRef.current?.click()}
                role="button"
                tabIndex={0}
                data-testid="zone-upload"
              >
                <input
                  type="file"
                  ref={fileInputRef}
                  className="hidden"
                  accept="application/pdf,image/*"
                  onChange={handleFileChange}
                />
                
                {analyzeMutation.isPending ? (
                  <div className="flex flex-col items-center space-y-4">
                    <Loader2 className="h-12 w-12 animate-spin text-primary" />
                    <h3 className="text-xl font-semibold">Analyzing Invoice...</h3>
                    <p className="text-muted-foreground max-w-sm">
                      Our AI is currently reading the document, extracting line items, and validating amounts.
                    </p>
                  </div>
                ) : (
                  <div className="flex flex-col items-center space-y-4 cursor-pointer">
                    <div className="p-4 bg-primary/10 rounded-full">
                      <UploadCloud className="h-10 w-10 text-primary" />
                    </div>
                    <div className="space-y-1">
                      <h3 className="text-xl font-semibold">Drag & Drop Invoice</h3>
                      <p className="text-muted-foreground">or click to browse from your computer</p>
                    </div>
                    <p className="text-sm text-slate-500">Supports PDF, PNG, JPG</p>
                  </div>
                )}
              </div>
            </CardContent>
          </Card>
        </div>

        {/* Recent Invoices Sidebar */}
        <div className="md:col-span-1">
          <Card className="h-full">
            <CardHeader>
              <CardTitle>Recent Activity</CardTitle>
              <CardDescription>Latest processed invoices</CardDescription>
            </CardHeader>
            <CardContent>
              {recentLoading ? (
                <div className="space-y-4">
                  {[...Array(4)].map((_, i) => (
                    <div key={i} className="flex items-center space-x-4">
                      <Skeleton className="h-10 w-10 rounded-full" />
                      <div className="space-y-2">
                        <Skeleton className="h-4 w-[150px]" />
                        <Skeleton className="h-3 w-[100px]" />
                      </div>
                    </div>
                  ))}
                </div>
              ) : recentInvoices?.invoices && recentInvoices.invoices.length > 0 ? (
                <div className="space-y-6">
                  {recentInvoices.invoices.map((inv) => (
                    <div key={inv.id} className="flex items-center gap-4">
                      <div className="bg-primary/10 p-2 rounded-full">
                        <File className="h-4 w-4 text-primary" />
                      </div>
                      <div className="flex-1 space-y-1 overflow-hidden">
                        <p className="text-sm font-medium leading-none truncate" dir="auto">
                          {inv.supplier || "Unknown Supplier"}
                        </p>
                        <p className="text-xs text-muted-foreground">
                          {inv.internalNumber} • {inv.date || "No Date"}
                        </p>
                      </div>
                      <div className="font-medium text-sm">
                        {inv.total.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="flex flex-col items-center justify-center py-8 text-center text-muted-foreground space-y-2">
                  <AlertCircle className="h-8 w-8 text-slate-300" />
                  <p>No recent invoices found.</p>
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}
