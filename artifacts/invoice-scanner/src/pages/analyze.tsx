import { useState, useEffect } from "react";
import { useLocation } from "wouter";
import { useForm, useFieldArray } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import * as z from "zod";
import { 
  AnalyzedInvoice, 
  CreateInvoiceBody, 
  useCreateInvoice,
  CreateInvoiceBodyType
} from "@workspace/api-client-react";
import { invoiceStore } from "@/lib/store";
import { useToast } from "@/hooks/use-toast";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Separator } from "@/components/ui/separator";
import { Badge } from "@/components/ui/badge";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from "@/components/ui/form";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Loader2, Plus, Trash2, CheckCircle2, AlertTriangle, Info, ShoppingBag, List, ArrowLeft, TrendingUp, TrendingDown } from "lucide-react";

const invoiceItemSchema = z.object({
  itemName: z.string().min(1, "Item name is required"),
  quantity: z.coerce.number().min(0.01, "Quantity must be > 0"),
  price: z.coerce.number().min(0, "Price must be >= 0"),
  vat: z.coerce.number().min(0, "VAT must be >= 0"),
});

const formSchema = z.object({
  supplier: z.string().min(1, "Supplier name is required"),
  trn: z.string().nullable().optional(),
  invoiceNumber: z.string().nullable().optional(),
  date: z.string().nullable().optional(),
  total: z.coerce.number().min(0, "Total must be >= 0"),
  vat: z.coerce.number().min(0, "VAT must be >= 0"),
  currency: z.string().min(1, "Currency is required"),
  type: z.enum(["shop", "itemized"]),
  year: z.coerce.number().int().min(1900).max(2100),
  category: z.enum(["expenses", "sales"]).nullable().optional(),
  subcategory: z.enum(["rent", "salaries", "shop_expenses", "item", "fuel", "purchases", "maintenance", "other_expenses"]).nullable().optional(),
  items: z.array(invoiceItemSchema).optional(),
});

type FormValues = z.infer<typeof formSchema>;

function ConfidenceBadge({ score }: { score: number }) {
  if (score >= 85) {
    return (
      <div className="flex items-center gap-2 px-3 py-1.5 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-700 text-sm font-medium">
        <CheckCircle2 className="w-4 h-4" />
        <span>High Confidence — {score.toFixed(0)}%</span>
      </div>
    );
  }
  if (score >= 65) {
    return (
      <div className="flex items-center gap-2 px-3 py-1.5 rounded-full bg-amber-50 border border-amber-200 text-amber-700 text-sm font-medium">
        <Info className="w-4 h-4" />
        <span>Medium Confidence — {score.toFixed(0)}%</span>
      </div>
    );
  }
  return (
    <div className="flex items-center gap-2 px-3 py-1.5 rounded-full bg-red-50 border border-red-200 text-red-700 text-sm font-medium">
      <AlertTriangle className="w-4 h-4" />
      <span>Low Confidence — {score.toFixed(0)}%</span>
    </div>
  );
}

export default function Analyze() {
  const [, setLocation] = useLocation();
  const { toast } = useToast();

  const [analyzedData, setAnalyzedData] = useState<AnalyzedInvoice | null>(null);
  const [currentProjectId] = useState(() => invoiceStore.getCurrentProjectId());
  const [showExpensesSub, setShowExpensesSub] = useState(false);

  const createMutation = useCreateInvoice();

  useEffect(() => {
    const data = invoiceStore.getAnalyzedInvoice();
    if (!data) {
      toast({
        title: "No analysis data",
        description: "Please upload an invoice first.",
        variant: "destructive",
      });
      setLocation("/");
      return;
    }
    setAnalyzedData(data);
  }, [setLocation, toast]);

  const form = useForm<FormValues>({
    resolver: zodResolver(formSchema),
    defaultValues: {
      supplier: "",
      trn: "",
      invoiceNumber: "",
      date: "",
      total: 0,
      vat: 0,
      currency: "AED",
      type: "shop",
      year: new Date().getFullYear(),
      category: null,
      subcategory: null,
      items: [],
    },
  });

  const { fields, append, remove } = useFieldArray({
    control: form.control,
    name: "items",
  });

  const type = form.watch("type");

  useEffect(() => {
    if (analyzedData) {
      const yearStr = analyzedData.date
        ? analyzedData.date.substring(0, 4)
        : new Date().getFullYear().toString();
      form.reset({
        supplier: analyzedData.supplier || "",
        trn: analyzedData.trn || "",
        invoiceNumber: analyzedData.invoiceNumber || "",
        date: analyzedData.date || "",
        total: analyzedData.total || 0,
        vat: analyzedData.vat || 0,
        currency: analyzedData.currency || "AED",
        type: analyzedData.type as CreateInvoiceBodyType,
        year: parseInt(yearStr, 10) || new Date().getFullYear(),
        category: null,
        subcategory: null,
        items: analyzedData.items || [],
      });
    }
  }, [analyzedData, form]);

  const onSubmit = (values: FormValues) => {
    const projectId = invoiceStore.getCurrentProjectId();
    const payload: CreateInvoiceBody = {
      ...values,
      projectId: projectId ?? null,
      confidenceScore: analyzedData?.confidenceScore || 0,
      type: values.type as CreateInvoiceBodyType,
      category: values.category ?? null,
      subcategory: values.subcategory ?? null,
      items: values.type === "itemized" ? values.items || [] : [],
    };

    createMutation.mutate(
      { data: payload },
      {
        onSuccess: (res) => {
          toast({
            title: "تم حفظ الفاتورة",
            description: `تم حفظ الفاتورة ${res.internalNumber} بنجاح.`,
          });
          invoiceStore.setAnalyzedInvoice(null);
          invoiceStore.setCurrentProjectId(null);
          if (currentProjectId) {
            setLocation(`/projects/${currentProjectId}`);
          } else {
            setLocation(`/invoices/${res.id}`);
          }
        },
        onError: (error) => {
          toast({
            title: "Error saving invoice",
            description: (error as { error?: string })?.error || "An unexpected error occurred.",
            variant: "destructive",
          });
        },
      }
    );
  };

  if (!analyzedData) return null;

  const score = analyzedData.confidenceScore || 0;
  const hasValidationIssues =
    analyzedData.validationNotes && analyzedData.validationNotes.length > 0;
  const suggestedType = analyzedData.type;

  return (
    <div className="space-y-6 max-w-6xl mx-auto pb-10">
      {/* Page Header */}
      <div className="flex flex-col sm:flex-row gap-4 items-start sm:items-center justify-between">
        <div className="space-y-1">
          <div className="flex items-center gap-3">
            <Button
              variant="ghost"
              size="sm"
              onClick={() => setLocation(currentProjectId ? `/projects/${currentProjectId}` : "/")}
              className="h-8 px-2 text-muted-foreground"
              data-testid="button-back"
            >
              <ArrowLeft className="h-4 w-4 mr-1" />
              {currentProjectId ? "الشركة" : "الرئيسية"}
            </Button>
          </div>
          <h1 className="text-3xl font-bold tracking-tight text-slate-900 dark:text-slate-50">
            Review & Confirm
          </h1>
          <p className="text-muted-foreground">
            Verify all extracted fields before saving. All fields are editable.
          </p>
        </div>
        <ConfidenceBadge score={score} />
      </div>

      {/* Validation Warnings */}
      {hasValidationIssues && (
        <Alert variant="destructive" className="border-amber-200 bg-amber-50 text-amber-900" data-testid="alert-validation">
          <AlertTriangle className="h-4 w-4 text-amber-600" />
          <AlertTitle className="text-amber-800 font-semibold">
            Validation Issues Detected
          </AlertTitle>
          <AlertDescription className="text-amber-700">
            <p className="mb-2 text-sm">
              The AI detected the following issues. Please review and correct before saving:
            </p>
            <ul className="list-disc list-inside space-y-1 text-sm">
              {analyzedData.validationNotes!.map((note, i) => (
                <li key={i}>{note}</li>
              ))}
            </ul>
          </AlertDescription>
        </Alert>
      )}

      <Form {...form}>
        <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-6">
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            {/* Left: Form fields */}
            <div className="lg:col-span-2 space-y-6">

              {/* Classification Toggle */}
              <Card>
                <CardHeader className="pb-3">
                  <CardTitle className="text-base">Invoice Type</CardTitle>
                  <CardDescription className="text-xs">
                    AI suggested: <span className="font-semibold uppercase">{suggestedType}</span>. You can change this.
                  </CardDescription>
                </CardHeader>
                <CardContent>
                  <div className="grid grid-cols-2 gap-3">
                    <button
                      type="button"
                      data-testid="toggle-shop"
                      onClick={() => form.setValue("type", "shop")}
                      className={`flex items-center gap-3 p-4 rounded-lg border-2 transition-all text-left ${
                        type === "shop"
                          ? "border-primary bg-primary/5 text-primary"
                          : "border-border text-muted-foreground hover:border-primary/40"
                      }`}
                    >
                      <ShoppingBag className="h-5 w-5 flex-shrink-0" />
                      <div>
                        <div className="font-semibold text-sm">Shop / Receipt</div>
                        <div className="text-xs opacity-70">
                          Simple expense — supermarket, restaurant, petrol
                        </div>
                      </div>
                      {type === "shop" && (
                        <CheckCircle2 className="h-4 w-4 ml-auto flex-shrink-0" />
                      )}
                    </button>
                    <button
                      type="button"
                      data-testid="toggle-itemized"
                      onClick={() => form.setValue("type", "itemized")}
                      className={`flex items-center gap-3 p-4 rounded-lg border-2 transition-all text-left ${
                        type === "itemized"
                          ? "border-primary bg-primary/5 text-primary"
                          : "border-border text-muted-foreground hover:border-primary/40"
                      }`}
                    >
                      <List className="h-5 w-5 flex-shrink-0" />
                      <div>
                        <div className="font-semibold text-sm">Itemized Invoice</div>
                        <div className="text-xs opacity-70">
                          Contains detailed line items with quantities
                        </div>
                      </div>
                      {type === "itemized" && (
                        <CheckCircle2 className="h-4 w-4 ml-auto flex-shrink-0" />
                      )}
                    </button>
                  </div>
                </CardContent>
              </Card>

              {/* Invoice Fields */}
              <Card>
                <CardHeader>
                  <CardTitle>Invoice Details</CardTitle>
                </CardHeader>
                <CardContent className="space-y-4">
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <FormField
                      control={form.control}
                      name="supplier"
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel>Supplier Name</FormLabel>
                          <FormControl>
                            <Input {...field} dir="auto" data-testid="input-supplier" placeholder="e.g. Carrefour UAE" />
                          </FormControl>
                          <FormMessage />
                        </FormItem>
                      )}
                    />
                    <FormField
                      control={form.control}
                      name="trn"
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel>
                            TRN{" "}
                            <span className="text-muted-foreground font-normal text-xs">
                              (Tax Registration Number)
                            </span>
                          </FormLabel>
                          <FormControl>
                            <Input {...field} value={field.value || ""} placeholder="e.g. 100123456700003" />
                          </FormControl>
                          <FormMessage />
                        </FormItem>
                      )}
                    />
                    <FormField
                      control={form.control}
                      name="invoiceNumber"
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel>Invoice Number</FormLabel>
                          <FormControl>
                            <Input {...field} value={field.value || ""} placeholder="Supplier's invoice number" />
                          </FormControl>
                          <FormMessage />
                        </FormItem>
                      )}
                    />
                    <FormField
                      control={form.control}
                      name="date"
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel>Invoice Date</FormLabel>
                          <FormControl>
                            <Input
                              {...field}
                              value={field.value || ""}
                              placeholder="YYYY-MM-DD"
                              type="text"
                            />
                          </FormControl>
                          <FormMessage />
                        </FormItem>
                      )}
                    />
                  </div>

                  <Separator />

                  <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                    <FormField
                      control={form.control}
                      name="total"
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel>Total Amount</FormLabel>
                          <FormControl>
                            <Input
                              type="number"
                              step="0.01"
                              {...field}
                              data-testid="input-total"
                            />
                          </FormControl>
                          <FormMessage />
                        </FormItem>
                      )}
                    />
                    <FormField
                      control={form.control}
                      name="vat"
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel>
                            VAT Amount{" "}
                            {analyzedData.vatRate != null && (
                              <Badge variant="secondary" className="text-xs ml-1 font-normal">
                                {analyzedData.vatRate}%
                              </Badge>
                            )}
                          </FormLabel>
                          <FormControl>
                            <Input
                              type="number"
                              step="0.01"
                              {...field}
                              data-testid="input-vat"
                            />
                          </FormControl>
                          <FormMessage />
                        </FormItem>
                      )}
                    />
                    <FormField
                      control={form.control}
                      name="currency"
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel>Currency</FormLabel>
                          <FormControl>
                            <Input {...field} placeholder="AED" />
                          </FormControl>
                          <FormMessage />
                        </FormItem>
                      )}
                    />
                  </div>
                </CardContent>
              </Card>

              {/* Line Items (Itemized only) */}
              {type === "itemized" && (
                <Card>
                  <CardHeader className="flex flex-row items-center justify-between">
                    <div>
                      <CardTitle>Line Items</CardTitle>
                      <CardDescription className="mt-1">
                        {fields.length} item{fields.length !== 1 ? "s" : ""} — Total:{" "}
                        {fields
                          .reduce((sum, _, i) => {
                            const qty = form.getValues(`items.${i}.quantity`) || 0;
                            const price = form.getValues(`items.${i}.price`) || 0;
                            const vat = form.getValues(`items.${i}.vat`) || 0;
                            return sum + qty * price + vat;
                          }, 0)
                          .toFixed(2)}
                      </CardDescription>
                    </div>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => append({ itemName: "", quantity: 1, price: 0, vat: 0 })}
                      data-testid="button-add-item"
                    >
                      <Plus className="h-4 w-4 mr-2" />
                      Add Item
                    </Button>
                  </CardHeader>
                  <CardContent>
                    <div className="rounded-md border overflow-hidden">
                      <Table>
                        <TableHeader>
                          <TableRow className="bg-muted/50">
                            <TableHead className="w-[40%]">Item Name</TableHead>
                            <TableHead>Qty</TableHead>
                            <TableHead>Unit Price</TableHead>
                            <TableHead>VAT</TableHead>
                            <TableHead>Line Total</TableHead>
                            <TableHead className="w-[40px]"></TableHead>
                          </TableRow>
                        </TableHeader>
                        <TableBody>
                          {fields.length === 0 ? (
                            <TableRow>
                              <TableCell
                                colSpan={6}
                                className="text-center text-muted-foreground py-8"
                              >
                                No items. Add a row or switch to Shop mode.
                              </TableCell>
                            </TableRow>
                          ) : (
                            fields.map((field, index) => {
                              const qty = form.watch(`items.${index}.quantity`) || 0;
                              const price = form.watch(`items.${index}.price`) || 0;
                              const vat = form.watch(`items.${index}.vat`) || 0;
                              const lineTotal = qty * price + vat;
                              return (
                                <TableRow key={field.id} data-testid={`row-item-${index}`}>
                                  <TableCell className="p-2">
                                    <FormField
                                      control={form.control}
                                      name={`items.${index}.itemName`}
                                      render={({ field }) => (
                                        <FormItem>
                                          <FormControl>
                                            <Input {...field} className="h-8" dir="auto" />
                                          </FormControl>
                                        </FormItem>
                                      )}
                                    />
                                  </TableCell>
                                  <TableCell className="p-2">
                                    <FormField
                                      control={form.control}
                                      name={`items.${index}.quantity`}
                                      render={({ field }) => (
                                        <FormItem>
                                          <FormControl>
                                            <Input
                                              type="number"
                                              step="0.01"
                                              {...field}
                                              className="h-8 w-20"
                                            />
                                          </FormControl>
                                        </FormItem>
                                      )}
                                    />
                                  </TableCell>
                                  <TableCell className="p-2">
                                    <FormField
                                      control={form.control}
                                      name={`items.${index}.price`}
                                      render={({ field }) => (
                                        <FormItem>
                                          <FormControl>
                                            <Input
                                              type="number"
                                              step="0.01"
                                              {...field}
                                              className="h-8 w-24"
                                            />
                                          </FormControl>
                                        </FormItem>
                                      )}
                                    />
                                  </TableCell>
                                  <TableCell className="p-2">
                                    <FormField
                                      control={form.control}
                                      name={`items.${index}.vat`}
                                      render={({ field }) => (
                                        <FormItem>
                                          <FormControl>
                                            <Input
                                              type="number"
                                              step="0.01"
                                              {...field}
                                              className="h-8 w-20"
                                            />
                                          </FormControl>
                                        </FormItem>
                                      )}
                                    />
                                  </TableCell>
                                  <TableCell className="p-2 text-sm font-medium tabular-nums text-right">
                                    {lineTotal.toFixed(2)}
                                  </TableCell>
                                  <TableCell className="p-2">
                                    <Button
                                      type="button"
                                      variant="ghost"
                                      size="icon"
                                      className="h-8 w-8 text-destructive hover:text-destructive hover:bg-destructive/10"
                                      onClick={() => remove(index)}
                                      data-testid={`button-remove-item-${index}`}
                                    >
                                      <Trash2 className="h-4 w-4" />
                                    </Button>
                                  </TableCell>
                                </TableRow>
                              );
                            })
                          )}
                        </TableBody>
                      </Table>
                    </div>
                  </CardContent>
                </Card>
              )}

              {/* Action Buttons — Category + Save combined */}
              {(() => {
                type AllSubcats = "rent" | "salaries" | "shop_expenses" | "item" | "fuel" | "purchases" | "maintenance" | "other_expenses";
                const saveWith = (category: "expenses" | "sales" | null, subcategory: AllSubcats | null = null) => {
                  form.setValue("category", category);
                  form.setValue("subcategory", subcategory);
                  form.handleSubmit(onSubmit)();
                };

                const EXPENSE_SUBS: { key: AllSubcats; label: string; icon: string }[] = [
                  { key: "fuel",           label: "⛽ بترول",         icon: "⛽" },
                  { key: "purchases",      label: "🛒 مشتريات",       icon: "🛒" },
                  { key: "maintenance",    label: "🔧 صيانة",         icon: "🔧" },
                  { key: "other_expenses", label: "📋 مصاريف أخرى",   icon: "📋" },
                  { key: "rent",           label: "🏢 إيجار",         icon: "🏢" },
                  { key: "salaries",       label: "👥 رواتب",         icon: "👥" },
                ];

                return (
                  <div className="space-y-3 pt-2" dir="rtl">
                    <p className="text-sm font-semibold text-foreground">اختر تصنيف الفاتورة واحفظها:</p>

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      {/* Expenses Button — toggles sub-menu */}
                      <button
                        type="button"
                        disabled={createMutation.isPending}
                        data-testid="button-save-expenses"
                        onClick={() => setShowExpensesSub((v) => !v)}
                        className={`flex items-center justify-center gap-3 p-4 rounded-xl border-2 font-bold transition-all disabled:opacity-50 disabled:cursor-not-allowed ${
                          showExpensesSub
                            ? "border-red-500 bg-red-100 text-red-800"
                            : "border-red-300 bg-red-50 hover:bg-red-100 hover:border-red-500 text-red-700"
                        }`}
                      >
                        <TrendingDown className="h-5 w-5" />
                        <span className="text-base">مصاريف</span>
                        <span className="text-xs opacity-70">{showExpensesSub ? "▲" : "▼"}</span>
                      </button>

                      {/* Save as Sales */}
                      <button
                        type="button"
                        disabled={createMutation.isPending}
                        data-testid="button-save-sales"
                        onClick={() => { setShowExpensesSub(false); saveWith("sales", null); }}
                        className="flex items-center justify-center gap-3 p-4 rounded-xl border-2 border-emerald-300 bg-emerald-50 hover:bg-emerald-100 hover:border-emerald-500 text-emerald-700 font-bold transition-all disabled:opacity-50 disabled:cursor-not-allowed"
                      >
                        {createMutation.isPending && form.getValues("category") === "sales" ? (
                          <Loader2 className="h-5 w-5 animate-spin" />
                        ) : (
                          <TrendingUp className="h-5 w-5" />
                        )}
                        <span className="text-base">حفظ كمبيعات</span>
                      </button>

                      {/* Save without category */}
                      <button
                        type="button"
                        disabled={createMutation.isPending}
                        data-testid="button-save-confirm"
                        onClick={() => { setShowExpensesSub(false); saveWith(null, null); }}
                        className="flex items-center justify-center gap-3 p-4 rounded-xl border-2 border-slate-200 bg-slate-50 hover:bg-slate-100 hover:border-slate-400 text-slate-600 font-medium transition-all disabled:opacity-50 disabled:cursor-not-allowed"
                      >
                        {createMutation.isPending && !form.getValues("category") ? (
                          <Loader2 className="h-5 w-5 animate-spin" />
                        ) : null}
                        <span className="text-base">حفظ بدون تصنيف</span>
                      </button>
                    </div>

                    {/* Expenses Sub-options */}
                    {showExpensesSub && (
                      <div className="grid grid-cols-3 gap-2 border-2 border-red-100 rounded-xl p-3 bg-red-50/50">
                        <p className="col-span-3 text-xs text-red-600 font-semibold mb-1 text-right">اختر نوع المصروف:</p>
                        {EXPENSE_SUBS.map((sub) => (
                          <button
                            key={sub.key}
                            type="button"
                            disabled={createMutation.isPending}
                            data-testid={`button-save-expenses-${sub.key}`}
                            onClick={() => { setShowExpensesSub(false); saveWith("expenses", sub.key); }}
                            className="flex items-center justify-center gap-1.5 py-2.5 px-2 rounded-xl border-2 border-red-200 bg-white hover:bg-red-50 hover:border-red-400 text-red-700 font-semibold transition-all disabled:opacity-50 disabled:cursor-not-allowed text-sm"
                          >
                            {createMutation.isPending && form.getValues("subcategory") === sub.key ? (
                              <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            ) : (
                              <span>{sub.icon}</span>
                            )}
                            <span>{sub.label.split(" ").slice(1).join(" ")}</span>
                          </button>
                        ))}
                      </div>
                    )}

                    {/* Cancel */}
                    <div className="flex justify-start pt-1">
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={() => setLocation(currentProjectId ? `/projects/${currentProjectId}` : "/")}
                        data-testid="button-cancel"
                        className="text-muted-foreground"
                      >
                        إلغاء
                      </Button>
                    </div>
                  </div>
                );
              })()}
            </div>

            {/* Right: Raw Text + Summary */}
            <div className="lg:col-span-1 space-y-4">
              {/* AI Analysis Summary */}
              <Card>
                <CardHeader className="pb-3">
                  <CardTitle className="text-sm font-semibold text-muted-foreground uppercase tracking-wider">
                    AI Analysis Summary
                  </CardTitle>
                </CardHeader>
                <CardContent className="space-y-3 text-sm">
                  <div className="flex justify-between items-center py-2 border-b">
                    <span className="text-muted-foreground">Confidence</span>
                    <div className="flex items-center gap-2">
                      <div className="w-16 h-1.5 rounded-full bg-muted overflow-hidden">
                        <div
                          className={`h-full rounded-full transition-all ${
                            score >= 85
                              ? "bg-emerald-500"
                              : score >= 65
                              ? "bg-amber-500"
                              : "bg-red-500"
                          }`}
                          style={{ width: `${score}%` }}
                        />
                      </div>
                      <span className="font-medium tabular-nums">{score.toFixed(0)}%</span>
                    </div>
                  </div>
                  {analyzedData.vatRate != null && (
                    <div className="flex justify-between items-center py-2 border-b">
                      <span className="text-muted-foreground">Detected VAT Rate</span>
                      <Badge variant="secondary">{analyzedData.vatRate}%</Badge>
                    </div>
                  )}
                  <div className="flex justify-between items-center py-2 border-b">
                    <span className="text-muted-foreground">Suggested Type</span>
                    <Badge variant={suggestedType === "itemized" ? "default" : "secondary"}>
                      {suggestedType === "itemized" ? "Itemized" : "Shop"}
                    </Badge>
                  </div>
                  <div className="flex justify-between items-center py-2 border-b">
                    <span className="text-muted-foreground">Issues Found</span>
                    <span className={hasValidationIssues ? "text-amber-600 font-medium" : "text-emerald-600"}>
                      {hasValidationIssues
                        ? `${analyzedData.validationNotes!.length} warning${analyzedData.validationNotes!.length > 1 ? "s" : ""}`
                        : "None"}
                    </span>
                  </div>
                  {analyzedData.items.length > 0 && (
                    <div className="flex justify-between items-center py-2 border-b">
                      <span className="text-muted-foreground">Items Extracted</span>
                      <span className="font-medium">{analyzedData.items.length}</span>
                    </div>
                  )}
                </CardContent>
              </Card>

              {/* Raw OCR Text */}
              <Card>
                <CardHeader className="pb-3">
                  <CardTitle className="text-sm font-semibold text-muted-foreground uppercase tracking-wider">
                    Raw OCR Text
                  </CardTitle>
                  <CardDescription className="text-xs">Reference only — not editable</CardDescription>
                </CardHeader>
                <CardContent>
                  <div
                    className="bg-slate-50 dark:bg-slate-900 border rounded-md p-3 h-[400px] overflow-y-auto font-mono text-xs whitespace-pre-wrap leading-relaxed text-slate-600 dark:text-slate-400"
                    dir="auto"
                    data-testid="text-raw-ocr"
                  >
                    {analyzedData.rawText || "No raw text extracted."}
                  </div>
                </CardContent>
              </Card>
            </div>
          </div>
        </form>
      </Form>
    </div>
  );
}
