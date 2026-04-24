import { useState, useCallback, useRef } from "react";
import { useLocation, useParams, Link } from "wouter";
import { useGetProject, useAnalyzeInvoice, useListInvoices, useCreateInvoice, getListInvoicesQueryKey, getGetProjectQueryKey, type AnalyzedInvoice } from "@workspace/api-client-react";
import { useQueryClient } from "@tanstack/react-query";
import { useToast } from "@/hooks/use-toast";
import { invoiceStore } from "@/lib/store";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { Badge } from "@/components/ui/badge";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import {
  UploadCloud, Loader2, File, AlertCircle, ChevronLeft, ChevronRight,
  Receipt, TrendingUp, ShoppingBag, List, ArrowLeft, BarChart3, Landmark, Users, PieChart,
  CheckCircle2, XCircle, Clock, Images, Layers, LayoutDashboard,
} from "lucide-react";
import { EditProjectDialog } from "@/components/edit-project-dialog";

type BatchStatus = "pending" | "analyzing" | "saving" | "done" | "error";
type BatchItem = {
  file: File;
  status: BatchStatus;
  supplier?: string;
  internalNumber?: string;
  total?: number;
  error?: string;
};

export default function ProjectDetail() {
  const params = useParams<{ id: string }>();
  const projectId = Number(params.id);
  const [, setLocation] = useLocation();
  const { toast } = useToast();
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [isDragging, setIsDragging] = useState(false);
  const [file, setFile]             = useState<File | null>(null);
  const [batchItems, setBatchItems] = useState<BatchItem[]>([]);
  const [batchOpen, setBatchOpen]   = useState(false);
  const [batchRunning, setBatchRunning] = useState(false);
  const [batchDone, setBatchDone]   = useState(false);
  const [batchCategory, setBatchCategory] = useState<"sales" | "expenses" | null>(null);
  const [batchSubcategory, setBatchSubcategory] = useState<string>("");

  const { data: project, isLoading: projectLoading } = useGetProject(
    projectId,
    { query: { queryKey: getGetProjectQueryKey(projectId) } }
  );

  const { data: invoices, isLoading: invoicesLoading } = useListInvoices(
    { projectId, limit: 10 },
    { query: { queryKey: getListInvoicesQueryKey({ projectId, limit: 10 }) } }
  );

  const analyzeMutation = useAnalyzeInvoice();
  const createMutation  = useCreateInvoice();
  const qc = useQueryClient();

  // ── Single file (original flow) ─────────────────────────────────────────
  const processFile = useCallback((selectedFile: File) => {
    if (selectedFile.type !== "application/pdf" && !selectedFile.type.startsWith("image/")) {
      toast({ title: "نوع ملف غير مدعوم", description: "يرجى رفع صورة أو ملف PDF.", variant: "destructive" });
      return;
    }
    setFile(selectedFile);
    analyzeMutation.mutate(
      { data: { file: selectedFile } },
      {
        onSuccess: (data) => {
          invoiceStore.setAnalyzedInvoice(data);
          invoiceStore.setCurrentProjectId(projectId);
          toast({ title: "تم تحليل الفاتورة", description: "راجع البيانات المستخرجة قبل الحفظ." });
          setLocation("/analyze/new");
        },
        onError: (error) => {
          toast({
            title: "فشل التحليل",
            description: (error as { error?: string })?.error || "حدث خطأ. يرجى المحاولة مجدداً.",
            variant: "destructive",
          });
          setFile(null);
        },
      }
    );
  }, [analyzeMutation, projectId, setLocation, toast]);

  // ── Batch processing ─────────────────────────────────────────────────────
  const processFiles = useCallback((files: File[]) => {
    const valid = files
      .filter((f) => f.type.startsWith("image/") || f.type === "application/pdf")
      .slice(0, 50);

    if (valid.length === 0) {
      toast({ title: "لا توجد ملفات صالحة", description: "يجب أن تكون الملفات صوراً (PNG, JPG, WebP) أو ملفات PDF.", variant: "destructive" });
      return;
    }
    // Single file → use the regular single-analyze flow
    if (valid.length === 1) {
      processFile(valid[0]);
      return;
    }
    // Multiple → batch mode
    const items: BatchItem[] = valid.map((f) => ({ file: f, status: "pending" }));
    setBatchItems(items);
    setBatchOpen(true);
    setBatchRunning(false);
    setBatchDone(false);
  }, [processFile, toast]);

  const startBatch = useCallback(async () => {
    setBatchRunning(true);

    for (let i = 0; i < batchItems.length; i++) {
      const item = batchItems[i];
      if (item.status !== "pending") continue;

      // Mark as analyzing
      setBatchItems((prev) => prev.map((it, idx) => idx === i ? { ...it, status: "analyzing" } : it));

      try {
        // Step 1: OCR analyze
        const analyzed = await new Promise<AnalyzedInvoice>((resolve, reject) => {
          analyzeMutation.mutate(
            { data: { file: item.file } },
            { onSuccess: resolve, onError: reject }
          );
        });

        // Mark as saving
        setBatchItems((prev) => prev.map((it, idx) => idx === i ? { ...it, status: "saving" } : it));

        // Step 2: Save to DB with user-chosen category
        const extractBatchYear = (dateStr: string | null | undefined): number => {
          if (!dateStr) return new Date().getFullYear();
          const isoMatch = dateStr.match(/^(\d{4})-/);
          if (isoMatch) return parseInt(isoMatch[1], 10);
          const anyMatch = dateStr.match(/\b(20\d{2}|19\d{2})\b/);
          if (anyMatch) return parseInt(anyMatch[1], 10);
          return new Date().getFullYear();
        };
        const year = extractBatchYear(analyzed.date);
        const saved = await new Promise<{ internalNumber: string }>((resolve, reject) => {
          createMutation.mutate(
            {
              data: {
                projectId,
                supplier: analyzed.supplier || item.file.name,
                trn: analyzed.trn ?? null,
                invoiceNumber: analyzed.invoiceNumber ?? null,
                date: analyzed.date ?? null,
                total: analyzed.total ?? 0,
                vat: analyzed.vat ?? 0,
                currency: analyzed.currency || "AED",
                type: analyzed.type || "shop",
                year,
                category: batchCategory,
                subcategory: (batchCategory === "expenses" && batchSubcategory) ? batchSubcategory as any : null,
                confidenceScore: analyzed.confidenceScore ?? null,
                items: (analyzed.items ?? []).map((it) => ({
                  itemName: it.itemName,
                  quantity: it.quantity,
                  price: it.price,
                  vat: it.vat,
                })),
              } as Parameters<typeof createMutation.mutate>[0]["data"],
            },
            { onSuccess: resolve as (v: unknown) => void, onError: reject }
          );
        });

        setBatchItems((prev) => prev.map((it, idx) =>
          idx === i ? {
            ...it, status: "done",
            supplier: analyzed.supplier || item.file.name,
            internalNumber: saved.internalNumber,
            total: analyzed.total ?? 0,
          } : it
        ));
      } catch (err) {
        setBatchItems((prev) => prev.map((it, idx) =>
          idx === i ? { ...it, status: "error", error: "فشل التحليل أو الحفظ" } : it
        ));
      }
    }

    qc.invalidateQueries({ queryKey: getListInvoicesQueryKey({ projectId, limit: 10 }) });
    qc.invalidateQueries({ queryKey: getGetProjectQueryKey(projectId) });
    setBatchRunning(false);
    setBatchDone(true);
  }, [batchItems, batchCategory, batchSubcategory, analyzeMutation, createMutation, projectId, qc]);

  const handleDragOver   = useCallback((e: React.DragEvent) => { e.preventDefault(); setIsDragging(true); }, []);
  const handleDragLeave  = useCallback((e: React.DragEvent) => { e.preventDefault(); setIsDragging(false); }, []);
  const handleDrop       = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
    const files = Array.from(e.dataTransfer.files);
    if (files.length) processFiles(files);
  }, [processFiles]);
  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? []);
    if (files.length) processFiles(files);
    e.target.value = ""; // reset so same files can be re-selected
  };

  if (projectLoading) {
    return (
      <div className="space-y-6 max-w-6xl mx-auto">
        <Skeleton className="h-10 w-64" />
        <div className="grid grid-cols-3 gap-4">
          {[...Array(3)].map((_, i) => <Skeleton key={i} className="h-24 rounded-xl" />)}
        </div>
        <Skeleton className="h-64 rounded-xl" />
      </div>
    );
  }

  if (!project) {
    return (
      <div className="flex flex-col items-center justify-center py-20 text-center">
        <AlertCircle className="h-12 w-12 text-muted-foreground mb-4" />
        <h2 className="text-xl font-semibold mb-2">الشركة غير موجودة</h2>
        <Button variant="outline" onClick={() => setLocation("/")}>
          <ArrowLeft className="h-4 w-4 mr-2" />
          العودة للشركات
        </Button>
      </div>
    );
  }

  const totalInvoices = project.invoiceCount;
  const totalAmount = project.totalAmount;

  return (
    <div className="space-y-6 max-w-6xl mx-auto">
      {/* Header */}
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <Button variant="ghost" size="sm" onClick={() => setLocation("/")} className="h-8 px-2 text-muted-foreground">
            <ArrowLeft className="h-4 w-4 mr-1" />
            الشركات
          </Button>
          <span className="text-muted-foreground">/</span>
          <div className="flex items-center gap-2">
            <div
              className="w-7 h-7 rounded-md flex-shrink-0"
              style={{ backgroundColor: project.color + "30", border: `2px solid ${project.color}` }}
            />
            <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-50" dir="auto">
              {project.name}
            </h1>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <EditProjectDialog project={project} />
          <Button asChild variant="outline" size="sm" className="border-sky-300 text-sky-700 hover:bg-sky-50">
            <Link href={`/projects/${projectId}/dashboard`}>
              <LayoutDashboard className="h-4 w-4 mr-2" />
              لوحة التحكم
            </Link>
          </Button>
          <Button asChild variant="outline" size="sm">
            <Link href={`/projects/${projectId}/report`}>
              <BarChart3 className="h-4 w-4 mr-2" />
              التقرير
            </Link>
          </Button>
          <Button asChild variant="outline" size="sm" className="border-orange-300 text-orange-700 hover:bg-orange-50">
            <Link href={`/projects/${projectId}/category-report`}>
              <PieChart className="h-4 w-4 mr-2" />
              تقارير الأصناف
            </Link>
          </Button>
          <Button asChild size="sm" className="bg-emerald-600 hover:bg-emerald-700 text-white">
            <Link href={`/projects/${projectId}/customers`}>
              <Users className="h-4 w-4 mr-2" />
              العملاء
            </Link>
          </Button>
          <Button asChild size="sm" className="bg-violet-600 hover:bg-violet-700 text-white">
            <Link href={`/projects/${projectId}/employees`}>
              <Users className="h-4 w-4 mr-2" />
              الموظفون
            </Link>
          </Button>
          <Button asChild size="sm" className="bg-indigo-600 hover:bg-indigo-700 text-white">
            <Link href={`/projects/${projectId}/corporate-tax`}>
              <Landmark className="h-4 w-4 mr-2" />
              ضريبة الشركات
            </Link>
          </Button>
          <Button asChild variant="outline" size="sm">
            <Link href={`/projects/${projectId}/invoices`}>
              <Receipt className="h-4 w-4 mr-2" />
              كل الفواتير
            </Link>
          </Button>
        </div>
      </div>

      {project.description && (
        <p className="text-muted-foreground text-sm" dir="auto">{project.description}</p>
      )}

      {/* Stats */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <Card>
          <CardHeader className="pb-2 pt-4 px-4">
            <CardDescription className="flex items-center gap-1.5 text-xs">
              <Receipt className="h-3.5 w-3.5" /> إجمالي الفواتير
            </CardDescription>
          </CardHeader>
          <CardContent className="px-4 pb-4">
            <div className="text-2xl font-bold">{totalInvoices}</div>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2 pt-4 px-4">
            <CardDescription className="flex items-center gap-1.5 text-xs">
              <TrendingUp className="h-3.5 w-3.5" /> إجمالي المبالغ
            </CardDescription>
          </CardHeader>
          <CardContent className="px-4 pb-4">
            <div className="text-2xl font-bold">
              {totalAmount.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} AED
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2 pt-4 px-4">
            <CardDescription className="flex items-center gap-1.5 text-xs">
              <File className="h-3.5 w-3.5" /> آخر فاتورة
            </CardDescription>
          </CardHeader>
          <CardContent className="px-4 pb-4">
            <div className="text-sm font-medium" dir="auto">
              {invoices?.invoices?.[0]?.internalNumber ?? "—"}
            </div>
          </CardContent>
        </Card>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Upload Zone */}
        <div className="lg:col-span-2">
          <Card className={`border-dashed border-2 transition-colors ${isDragging ? "border-primary bg-primary/5" : "hover:border-primary/40"}`}>
            <CardContent className="p-0">
              <div
                className="flex flex-col items-center justify-center min-h-[300px] p-10 text-center rounded-xl cursor-pointer"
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
                  accept="image/*,application/pdf"
                  multiple
                  onChange={handleFileChange}
                />
                {analyzeMutation.isPending ? (
                  <div className="flex flex-col items-center space-y-4">
                    <Loader2 className="h-12 w-12 animate-spin text-primary" />
                    <h3 className="text-lg font-semibold">جاري تحليل الفاتورة...</h3>
                    <p className="text-muted-foreground text-sm max-w-sm">
                      الذكاء الاصطناعي يقرأ الفاتورة ويستخرج البيانات والضريبة والمورد
                    </p>
                  </div>
                ) : (
                  <div className="flex flex-col items-center space-y-4">
                    <div className="p-4 rounded-full" style={{ backgroundColor: project.color + "15" }}>
                      <Images className="h-10 w-10" style={{ color: project.color }} />
                    </div>
                    <div>
                      <h3 className="text-lg font-semibold">رفع فواتير لـ {project.name}</h3>
                      <p className="text-muted-foreground text-sm mt-1">اسحب وأفلت أو اضغط للاختيار — حتى 50 صور دفعة واحدة</p>
                    </div>
                    <div className="flex items-center gap-2">
                      <Badge variant="outline" className="text-xs gap-1">
                        <Layers className="h-3 w-3" />صورة واحدة: مراجعة يدوية
                      </Badge>
                      <Badge variant="outline" className="text-xs gap-1 bg-primary/5 border-primary/30 text-primary">
                        <Images className="h-3 w-3" />صور متعددة: تصنيف يدوي
                      </Badge>
                    </div>
                    <p className="text-xs text-slate-500">PNG • JPG • WebP • PDF (حتى 50 ملف)</p>
                  </div>
                )}
              </div>
            </CardContent>
          </Card>
        </div>

        {/* Recent Invoices */}
        <div className="lg:col-span-1">
          <Card className="h-full">
            <CardHeader>
              <div className="flex items-center justify-between">
                <CardTitle className="text-base">آخر الفواتير</CardTitle>
                {totalInvoices > 5 && (
                  <Button variant="ghost" size="sm" asChild className="h-7 text-xs">
                    <Link href={`/projects/${projectId}/invoices`}>
                      عرض الكل
                      <ChevronLeft className="h-3.5 w-3.5 ml-1" />
                    </Link>
                  </Button>
                )}
              </div>
            </CardHeader>
            <CardContent>
              {invoicesLoading ? (
                <div className="space-y-4">
                  {[...Array(4)].map((_, i) => (
                    <div key={i} className="flex items-center gap-3">
                      <Skeleton className="h-9 w-9 rounded-full" />
                      <div className="space-y-1.5 flex-1">
                        <Skeleton className="h-3.5 w-3/4" />
                        <Skeleton className="h-3 w-1/2" />
                      </div>
                    </div>
                  ))}
                </div>
              ) : invoices?.invoices && invoices.invoices.length > 0 ? (
                <div className="space-y-4">
                  {invoices.invoices.map((inv) => (
                    <Link key={inv.id} href={`/invoices/${inv.id}`}>
                      <div className="flex items-center gap-3 py-1 hover:bg-muted/50 rounded-md px-1 -mx-1 cursor-pointer transition-colors">
                        <div className="p-2 rounded-full flex-shrink-0" style={{ backgroundColor: project.color + "15" }}>
                          {inv.type === "itemized" ? (
                            <List className="h-3.5 w-3.5" style={{ color: project.color }} />
                          ) : (
                            <ShoppingBag className="h-3.5 w-3.5" style={{ color: project.color }} />
                          )}
                        </div>
                        <div className="flex-1 min-w-0">
                          <p className="text-sm font-medium truncate" dir="auto">{inv.supplier}</p>
                          <p className="text-xs text-muted-foreground">{inv.internalNumber} • {inv.date || "بدون تاريخ"}</p>
                        </div>
                        <div className="text-sm font-medium tabular-nums flex-shrink-0">
                          {inv.total.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                        </div>
                      </div>
                    </Link>
                  ))}
                </div>
              ) : (
                <div className="flex flex-col items-center py-8 text-center text-muted-foreground gap-2">
                  <AlertCircle className="h-7 w-7 text-slate-300" />
                  <p className="text-sm">لا توجد فواتير بعد</p>
                  <p className="text-xs">ارفع أول فاتورة لهذه الشركة</p>
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      </div>

      {/* ── Batch Upload Dialog ──────────────────────────────────────────── */}
      <Dialog open={batchOpen} onOpenChange={(o) => { if (!o && !batchRunning) { setBatchOpen(false); setBatchItems([]); setBatchCategory(null); setBatchSubcategory(""); setBatchDone(false); } }}>
        <DialogContent className="sm:max-w-lg" dir="rtl">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Images className="h-5 w-5 text-primary" />
              رفع {batchItems.length} فاتورة دفعة واحدة
            </DialogTitle>
            <DialogDescription>
              سيتم تحليل كل صورة بالذكاء الاصطناعي — اختر التصنيف قبل البدء
            </DialogDescription>
          </DialogHeader>

          {/* Category Selection — shown before starting */}
          {!batchRunning && !batchDone && (
            <div className="space-y-2">
              <p className="text-sm font-bold text-foreground">اختر تصنيف الفواتير:</p>
              <div className="grid grid-cols-2 gap-3">
                <button
                  type="button"
                  onClick={() => setBatchCategory("sales")}
                  className={`flex items-center justify-center gap-2 p-3 rounded-xl border-2 font-bold transition-all text-sm ${
                    batchCategory === "sales"
                      ? "border-emerald-500 bg-emerald-50 text-emerald-700 shadow-sm"
                      : "border-slate-200 bg-slate-50 text-slate-500 hover:border-emerald-300 hover:bg-emerald-50/50"
                  }`}
                >
                  📈 مبيعات
                </button>
                <button
                  type="button"
                  onClick={() => setBatchCategory("expenses")}
                  className={`flex items-center justify-center gap-2 p-3 rounded-xl border-2 font-bold transition-all text-sm ${
                    batchCategory === "expenses"
                      ? "border-orange-500 bg-orange-50 text-orange-700 shadow-sm"
                      : "border-slate-200 bg-slate-50 text-slate-500 hover:border-orange-300 hover:bg-orange-50/50"
                  }`}
                >
                  📦 مشتريات
                </button>
              </div>
              {/* Subcategory — shown when expenses selected */}
              {batchCategory === "expenses" && (
                <Select value={batchSubcategory} onValueChange={setBatchSubcategory}>
                  <SelectTrigger className="border-orange-200 bg-orange-50/60 text-orange-800 focus:ring-orange-400 text-sm" dir="rtl">
                    <SelectValue placeholder="التصنيف الفرعي للمشتريات (اختياري)..." />
                  </SelectTrigger>
                  <SelectContent dir="rtl">
                    {[
                      { value: "rent",           label: "🏢 إيجار" },
                      { value: "salaries",       label: "👥 رواتب" },
                      { value: "shop_expenses",  label: "🏪 مصاريف متجر" },
                      { value: "item",           label: "📦 بضاعة" },
                      { value: "fuel",           label: "⛽ وقود" },
                      { value: "purchases",      label: "🛒 مشتريات عامة" },
                      { value: "maintenance",    label: "🔧 صيانة" },
                      { value: "electricity",    label: "💡 كهرباء" },
                      { value: "government",     label: "🏛️ حكومي" },
                      { value: "other_expenses", label: "📋 مصاريف أخرى" },
                    ].map((s) => (
                      <SelectItem key={s.value} value={s.value}>{s.label}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            </div>
          )}

          <div className="space-y-2 max-h-72 overflow-y-auto pl-1">
            {batchItems.map((item, idx) => (
              <div key={idx} className="flex items-center gap-3 rounded-lg border p-2.5 bg-slate-50">
                {/* Status icon */}
                <div className="flex-shrink-0">
                  {item.status === "pending"   && <Clock className="h-5 w-5 text-slate-400" />}
                  {item.status === "analyzing" && <Loader2 className="h-5 w-5 animate-spin text-amber-500" />}
                  {item.status === "saving"    && <Loader2 className="h-5 w-5 animate-spin text-blue-500" />}
                  {item.status === "done"      && <CheckCircle2 className="h-5 w-5 text-emerald-600" />}
                  {item.status === "error"     && <XCircle className="h-5 w-5 text-red-500" />}
                </div>
                {/* File info */}
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-medium truncate text-slate-700">{item.file.name}</p>
                  <p className="text-xs text-muted-foreground">
                    {item.status === "pending"   && "في الانتظار..."}
                    {item.status === "analyzing" && "جاري التحليل بالذكاء الاصطناعي..."}
                    {item.status === "saving"    && "جاري الحفظ..."}
                    {item.status === "done"      && `✓ ${item.internalNumber} — ${item.supplier}`}
                    {item.status === "error"     && item.error}
                  </p>
                </div>
                {/* Amount */}
                {item.status === "done" && item.total !== undefined && (
                  <span className="text-sm font-mono font-semibold text-emerald-700 flex-shrink-0" dir="ltr">
                    {item.total.toFixed(2)}
                  </span>
                )}
                {/* Index badge */}
                {item.status === "pending" && (
                  <span className="text-xs text-muted-foreground flex-shrink-0">{idx + 1}/{batchItems.length}</span>
                )}
              </div>
            ))}
          </div>

          {/* Summary after done */}
          {batchDone && (
            <div className="bg-emerald-50 border border-emerald-200 rounded-lg p-3 text-sm text-emerald-800 text-center">
              ✓ تم الانتهاء — {batchItems.filter((i) => i.status === "done").length} فاتورة محفوظة
              {batchItems.filter((i) => i.status === "error").length > 0 && (
                <span className="text-red-700">
                  {" "}| {batchItems.filter((i) => i.status === "error").length} أخطاء
                </span>
              )}
            </div>
          )}

          {/* Progress bar */}
          {batchRunning && (
            <div className="space-y-1">
              <div className="h-2 bg-slate-100 rounded-full overflow-hidden">
                <div
                  className="h-full bg-primary rounded-full transition-all duration-300"
                  style={{ width: `${(batchItems.filter((i) => ["done","error"].includes(i.status)).length / batchItems.length) * 100}%` }}
                />
              </div>
              <p className="text-xs text-muted-foreground text-center">
                {batchItems.filter((i) => ["done","error"].includes(i.status)).length} / {batchItems.length}
              </p>
            </div>
          )}

          <div className="flex gap-2 justify-end">
            {!batchRunning && !batchDone && (
              <>
                <Button variant="outline" onClick={() => { setBatchOpen(false); setBatchItems([]); setBatchCategory(null); setBatchSubcategory(""); }}>إلغاء</Button>
                <Button
                  onClick={startBatch}
                  disabled={!batchCategory}
                  className="gap-1.5"
                  title={!batchCategory ? "اختر التصنيف أولاً" : ""}
                >
                  <Images className="h-4 w-4" />
                  {batchCategory
                    ? `ابدأ — ${batchCategory === "sales" ? "مبيعات" : "مشتريات"} (${batchItems.length} صور)`
                    : "اختر التصنيف أولاً"}
                </Button>
              </>
            )}
            {batchDone && (
              <Button onClick={() => { setBatchOpen(false); setBatchItems([]); setBatchDone(false); }}>
                إغلاق
              </Button>
            )}
            {batchRunning && (
              <Button disabled variant="outline">
                <Loader2 className="h-4 w-4 animate-spin ml-2" />جاري المعالجة...
              </Button>
            )}
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
