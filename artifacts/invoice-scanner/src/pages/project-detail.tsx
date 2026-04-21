import { useState, useCallback, useRef } from "react";
import { useLocation, useParams, Link } from "wouter";
import { useGetProject, useAnalyzeInvoice, useListInvoices, getListInvoicesQueryKey, getGetProjectQueryKey } from "@workspace/api-client-react";
import { useToast } from "@/hooks/use-toast";
import { invoiceStore } from "@/lib/store";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import {
  UploadCloud, Loader2, File, AlertCircle, ChevronLeft, ChevronRight,
  Receipt, TrendingUp, ShoppingBag, List, ArrowLeft, BarChart3, Landmark, Users,
} from "lucide-react";
import { EditProjectDialog } from "@/components/edit-project-dialog";

export default function ProjectDetail() {
  const params = useParams<{ id: string }>();
  const projectId = Number(params.id);
  const [, setLocation] = useLocation();
  const { toast } = useToast();
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [isDragging, setIsDragging] = useState(false);
  const [file, setFile] = useState<File | null>(null);

  const { data: project, isLoading: projectLoading } = useGetProject(
    projectId,
    { query: { queryKey: getGetProjectQueryKey(projectId) } }
  );

  const { data: invoices, isLoading: invoicesLoading } = useListInvoices(
    { projectId, limit: 10 },
    { query: { queryKey: getListInvoicesQueryKey({ projectId, limit: 10 }) } }
  );

  const analyzeMutation = useAnalyzeInvoice();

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

  const handleDragOver = useCallback((e: React.DragEvent) => { e.preventDefault(); setIsDragging(true); }, []);
  const handleDragLeave = useCallback((e: React.DragEvent) => { e.preventDefault(); setIsDragging(false); }, []);
  const handleDrop = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
    if (e.dataTransfer.files?.[0]) processFile(e.dataTransfer.files[0]);
  }, [processFile]);
  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files?.[0]) processFile(e.target.files[0]);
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
          <Button asChild variant="outline" size="sm">
            <Link href={`/projects/${projectId}/report`}>
              <BarChart3 className="h-4 w-4 mr-2" />
              التقرير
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
                  accept="application/pdf,image/*"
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
                      <UploadCloud className="h-10 w-10" style={{ color: project.color }} />
                    </div>
                    <div>
                      <h3 className="text-lg font-semibold">رفع فاتورة لـ {project.name}</h3>
                      <p className="text-muted-foreground text-sm mt-1">اسحب وأفلت أو اضغط للاختيار</p>
                    </div>
                    <p className="text-xs text-slate-500">PDF • PNG • JPG • WebP</p>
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
    </div>
  );
}
