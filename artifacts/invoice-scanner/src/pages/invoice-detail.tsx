import { useState, useRef, useEffect } from "react";
import { useLocation, useParams, useSearch } from "wouter";
import { useForm, useFieldArray } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import * as z from "zod";
import { 
  useGetInvoice, 
  getGetInvoiceQueryKey,
  useUpdateInvoice,
  useDeleteInvoice,
  UpdateInvoiceBodyType
} from "@workspace/api-client-react";
import { useToast } from "@/hooks/use-toast";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Separator } from "@/components/ui/separator";
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from "@/components/ui/form";
import { Switch } from "@/components/ui/switch";
import { Skeleton } from "@/components/ui/skeleton";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger } from "@/components/ui/alert-dialog";
import { Loader2, Plus, Trash2, ArrowLeft, Save, Edit2, CheckCircle2 } from "lucide-react";
import { useQueryClient } from "@tanstack/react-query";

const EXPENSE_SUBCATS = [
  { key: "fuel",           label: "بترول",        icon: "⛽" },
  { key: "purchases",      label: "مشتريات",      icon: "🛒" },
  { key: "maintenance",    label: "صيانة",        icon: "🔧" },
  { key: "other_expenses", label: "مصاريف أخرى",  icon: "📋" },
  { key: "rent",           label: "إيجار",        icon: "🏢" },
  { key: "salaries",       label: "رواتب",        icon: "👥" },
] as const;

type ExpenseSubcat = typeof EXPENSE_SUBCATS[number]["key"];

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
  items: z.array(invoiceItemSchema).optional(),
});

type FormValues = z.infer<typeof formSchema>;

export default function InvoiceDetail() {
  const params = useParams();
  const id = parseInt(params.id || "0", 10);
  const [, setLocation] = useLocation();
  const searchStr = useSearch();
  const backUrl = new URLSearchParams(searchStr).get("from") || "/invoices";
  const { toast } = useToast();
  const queryClient = useQueryClient();
  
  const [isEditing, setIsEditing] = useState(false);
  const [subcatSaving, setSubcatSaving] = useState<string | null>(null);

  const { data: invoice, isLoading } = useGetInvoice(id, {
    query: { queryKey: getGetInvoiceQueryKey(id), enabled: !!id }
  });

  const updateMutation = useUpdateInvoice();
  const deleteMutation = useDeleteInvoice();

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
      items: [],
    },
  });

  const { fields, append, remove } = useFieldArray({
    control: form.control,
    name: "items",
  });

  const type = form.watch("type");

  // Reset form when invoice loads
  useEffect(() => {
    if (invoice && !isEditing) {
      form.reset({
        supplier: invoice.supplier || "",
        trn: invoice.trn || "",
        invoiceNumber: invoice.invoiceNumber || "",
        date: invoice.date || "",
        total: invoice.total || 0,
        vat: invoice.vat || 0,
        currency: invoice.currency || "AED",
        type: invoice.type as UpdateInvoiceBodyType,
        items: invoice.items || [],
      });
    }
  }, [invoice, form, isEditing]);

  const onSubmit = (values: FormValues) => {
    const payload = {
      ...values,
      type: values.type as UpdateInvoiceBodyType,
      items: values.type === "itemized" ? (values.items || []) : [],
    };

    updateMutation.mutate({ id, data: payload }, {
      onSuccess: (data) => {
        toast({ title: "Invoice Updated", description: "Changes have been saved." });
        setIsEditing(false);
        queryClient.invalidateQueries({ queryKey: getGetInvoiceQueryKey(id) });
      },
      onError: (error) => {
        toast({ title: "Error", description: (error as { error?: string })?.error || "Failed to update invoice.", variant: "destructive" });
      }
    });
  };

  const quickUpdateSubcat = (subcat: ExpenseSubcat) => {
    setSubcatSaving(subcat);
    updateMutation.mutate(
      { id, data: { subcategory: subcat, category: "expenses" } as Parameters<typeof updateMutation.mutate>[0]["data"] },
      {
        onSuccess: () => {
          queryClient.invalidateQueries({ queryKey: getGetInvoiceQueryKey(id) });
          toast({ title: "✓ تم تحديث التصنيف", description: EXPENSE_SUBCATS.find(s => s.key === subcat)?.icon + " " + EXPENSE_SUBCATS.find(s => s.key === subcat)?.label });
          setSubcatSaving(null);
        },
        onError: () => { setSubcatSaving(null); },
      }
    );
  };

  const handleDelete = () => {
    deleteMutation.mutate({ id }, {
      onSuccess: () => {
        toast({ title: "Invoice Deleted", description: "The invoice has been removed." });
        setLocation(backUrl);
      },
      onError: (error) => {
        toast({ title: "Error", description: (error as { error?: string })?.error || "Failed to delete invoice.", variant: "destructive" });
      }
    });
  };

  if (isLoading) {
    return (
      <div className="space-y-6 max-w-4xl mx-auto">
        <div className="flex gap-4 items-center">
          <Skeleton className="h-10 w-10" />
          <Skeleton className="h-10 w-64" />
        </div>
        <Skeleton className="h-[400px] w-full" />
      </div>
    );
  }

  if (!invoice) {
    return (
      <div className="flex flex-col items-center justify-center py-20 text-center">
        <h2 className="text-2xl font-semibold mb-2">Invoice Not Found</h2>
        <p className="text-muted-foreground mb-6">The invoice you are looking for does not exist or has been deleted.</p>
        <Button onClick={() => setLocation(backUrl)}>Back to Invoices</Button>
      </div>
    );
  }

  return (
    <div className="space-y-6 max-w-4xl mx-auto pb-10">
      {/* Header Actions */}
      <div className="flex flex-col sm:flex-row gap-4 items-start sm:items-center justify-between">
        <div className="flex items-center gap-3">
          <Button variant="ghost" size="icon" onClick={() => setLocation(backUrl)} className="shrink-0">
            <ArrowLeft className="h-5 w-5" />
          </Button>
          <div className="flex flex-col">
            <div className="flex items-center gap-2">
              <h1 className="text-2xl font-bold tracking-tight">{invoice.internalNumber}</h1>
              <Badge variant={invoice.type === 'shop' ? 'secondary' : 'default'}>{invoice.type}</Badge>
            </div>
            <p className="text-sm text-muted-foreground">Added on {new Date(invoice.createdAt).toLocaleDateString()}</p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {!isEditing ? (
            <>
              <Button variant="outline" onClick={() => setIsEditing(true)}>
                <Edit2 className="h-4 w-4 mr-2" />
                Edit Details
              </Button>
              <AlertDialog>
                <AlertDialogTrigger asChild>
                  <Button variant="destructive">
                    <Trash2 className="h-4 w-4 mr-2" />
                    Delete
                  </Button>
                </AlertDialogTrigger>
                <AlertDialogContent>
                  <AlertDialogHeader>
                    <AlertDialogTitle>Are you sure?</AlertDialogTitle>
                    <AlertDialogDescription>
                      This action cannot be undone. This will permanently delete invoice {invoice.internalNumber} and all its itemized data.
                    </AlertDialogDescription>
                  </AlertDialogHeader>
                  <AlertDialogFooter>
                    <AlertDialogCancel>Cancel</AlertDialogCancel>
                    <AlertDialogAction onClick={handleDelete} className="bg-destructive text-destructive-foreground hover:bg-destructive/90">
                      {deleteMutation.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                      Delete
                    </AlertDialogAction>
                  </AlertDialogFooter>
                </AlertDialogContent>
              </AlertDialog>
            </>
          ) : (
            <>
              <Button variant="outline" onClick={() => {
                setIsEditing(false);
                form.reset();
              }}>
                Cancel
              </Button>
              <Button onClick={form.handleSubmit(onSubmit)} disabled={updateMutation.isPending}>
                {updateMutation.isPending ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Save className="mr-2 h-4 w-4" />}
                Save Changes
              </Button>
            </>
          )}
        </div>
      </div>

      {/* ── Subcategory Quick-Select (expense invoices) ─────────────────── */}
      <Card dir="rtl" className="border-red-100 bg-red-50/30">
        <CardContent className="pt-4 pb-3 px-4">
          <div className="flex items-center gap-2 mb-3">
            <span className="text-sm font-semibold text-red-700">نوع الإيصال / التصنيف</span>
            {invoice.subcategory && (() => {
              const sc = EXPENSE_SUBCATS.find(s => s.key === invoice.subcategory);
              return sc ? (
                <Badge variant="outline" className="border-red-300 text-red-700 bg-white gap-1 text-xs">
                  {sc.icon} {sc.label}
                </Badge>
              ) : (
                <Badge variant="outline" className="text-muted-foreground text-xs">{invoice.subcategory}</Badge>
              );
            })()}
            {!invoice.subcategory && (
              <Badge variant="outline" className="text-muted-foreground text-xs">غير مصنّف</Badge>
            )}
          </div>
          <div className="grid grid-cols-3 sm:grid-cols-6 gap-1.5">
            {EXPENSE_SUBCATS.map((sc) => {
              const isActive = invoice.subcategory === sc.key;
              const isSaving = subcatSaving === sc.key;
              return (
                <button
                  key={sc.key}
                  type="button"
                  onClick={() => quickUpdateSubcat(sc.key)}
                  disabled={!!subcatSaving}
                  className={`flex items-center justify-center gap-1.5 py-2 px-1 rounded-lg border text-xs font-medium transition-all disabled:opacity-60
                    ${isActive
                      ? "bg-red-100 border-red-400 text-red-800 font-semibold shadow-sm"
                      : "bg-white border-slate-200 text-slate-600 hover:border-red-300 hover:bg-red-50"
                    }`}
                >
                  {isSaving ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <span>{sc.icon}</span>
                  )}
                  <span>{sc.label}</span>
                </button>
              );
            })}
          </div>
        </CardContent>
      </Card>

      <Form {...form}>
        <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-6">
          <Card>
            <CardHeader>
              <div className="flex items-center justify-between">
                <CardTitle>Invoice Information</CardTitle>
                {isEditing && (
                  <div className="flex items-center space-x-2">
                    <Label htmlFor="invoice-type" className="text-sm text-muted-foreground">Receipt (Shop)</Label>
                    <Switch
                      id="invoice-type"
                      checked={type === "itemized"}
                      onCheckedChange={(checked) => form.setValue("type", checked ? "itemized" : "shop")}
                    />
                    <Label htmlFor="invoice-type" className="text-sm font-medium">Itemized</Label>
                  </div>
                )}
              </div>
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
                        {isEditing ? <Input {...field} dir="auto" /> : <div className="p-2 border rounded-md bg-muted/30 min-h-[40px]" dir="auto">{field.value}</div>}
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
                      <FormLabel>Tax Registration Number (TRN)</FormLabel>
                      <FormControl>
                        {isEditing ? <Input {...field} value={field.value || ""} /> : <div className="p-2 border rounded-md bg-muted/30 min-h-[40px]">{field.value || "-"}</div>}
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
                        {isEditing ? <Input {...field} value={field.value || ""} /> : <div className="p-2 border rounded-md bg-muted/30 min-h-[40px]">{field.value || "-"}</div>}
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
                      <FormLabel>Date</FormLabel>
                      <FormControl>
                        {isEditing ? <Input {...field} value={field.value || ""} /> : <div className="p-2 border rounded-md bg-muted/30 min-h-[40px]">{field.value || "-"}</div>}
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
              </div>

              <Separator className="my-4" />

              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <FormField
                  control={form.control}
                  name="total"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Total Amount</FormLabel>
                      <FormControl>
                        {isEditing ? <Input type="number" step="0.01" {...field} /> : <div className="p-2 border rounded-md bg-muted/30 min-h-[40px] font-medium">{field.value.toLocaleString(undefined, {minimumFractionDigits: 2})} {form.getValues('currency')}</div>}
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
                      <FormLabel>VAT Amount</FormLabel>
                      <FormControl>
                        {isEditing ? <Input type="number" step="0.01" {...field} /> : <div className="p-2 border rounded-md bg-muted/30 min-h-[40px] text-muted-foreground">{field.value.toLocaleString(undefined, {minimumFractionDigits: 2})} {form.getValues('currency')}</div>}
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
                        {isEditing ? <Input {...field} /> : <div className="p-2 border rounded-md bg-muted/30 min-h-[40px]">{field.value}</div>}
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
              </div>
            </CardContent>
          </Card>

          {type === "itemized" && (
            <Card>
              <CardHeader className="flex flex-row items-center justify-between">
                <CardTitle>Line Items</CardTitle>
                {isEditing && (
                  <Button 
                    type="button" 
                    variant="outline" 
                    size="sm" 
                    onClick={() => append({ itemName: "", quantity: 1, price: 0, vat: 0 })}
                  >
                    <Plus className="h-4 w-4 mr-2" />
                    Add Item
                  </Button>
                )}
              </CardHeader>
              <CardContent>
                <div className="rounded-md border">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead className="w-[45%]">Item Name</TableHead>
                        <TableHead>Qty</TableHead>
                        <TableHead>Price</TableHead>
                        <TableHead>VAT</TableHead>
                        {isEditing && <TableHead className="w-[50px]"></TableHead>}
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {fields.length === 0 ? (
                        <TableRow>
                          <TableCell colSpan={isEditing ? 5 : 4} className="text-center text-muted-foreground py-6">
                            No items.
                          </TableCell>
                        </TableRow>
                      ) : fields.map((field, index) => (
                        <TableRow key={field.id}>
                          <TableCell className={isEditing ? "p-2" : "py-3"}>
                            {isEditing ? (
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
                            ) : (
                              <span dir="auto">{field.itemName}</span>
                            )}
                          </TableCell>
                          <TableCell className={isEditing ? "p-2" : "py-3"}>
                            {isEditing ? (
                              <FormField
                                control={form.control}
                                name={`items.${index}.quantity`}
                                render={({ field }) => (
                                  <FormItem>
                                    <FormControl>
                                      <Input type="number" step="0.01" {...field} className="h-8" />
                                    </FormControl>
                                  </FormItem>
                                )}
                              />
                            ) : field.quantity}
                          </TableCell>
                          <TableCell className={isEditing ? "p-2" : "py-3"}>
                            {isEditing ? (
                              <FormField
                                control={form.control}
                                name={`items.${index}.price`}
                                render={({ field }) => (
                                  <FormItem>
                                    <FormControl>
                                      <Input type="number" step="0.01" {...field} className="h-8" />
                                    </FormControl>
                                  </FormItem>
                                )}
                              />
                            ) : field.price.toLocaleString(undefined, {minimumFractionDigits: 2})}
                          </TableCell>
                          <TableCell className={isEditing ? "p-2" : "py-3"}>
                            {isEditing ? (
                              <FormField
                                control={form.control}
                                name={`items.${index}.vat`}
                                render={({ field }) => (
                                  <FormItem>
                                    <FormControl>
                                      <Input type="number" step="0.01" {...field} className="h-8" />
                                    </FormControl>
                                  </FormItem>
                                )}
                              />
                            ) : field.vat.toLocaleString(undefined, {minimumFractionDigits: 2})}
                          </TableCell>
                          {isEditing && (
                            <TableCell className="p-2">
                              <Button 
                                type="button" 
                                variant="ghost" 
                                size="icon" 
                                className="h-8 w-8 text-destructive hover:text-destructive hover:bg-destructive/10"
                                onClick={() => remove(index)}
                              >
                                <Trash2 className="h-4 w-4" />
                              </Button>
                            </TableCell>
                          )}
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              </CardContent>
            </Card>
          )}
        </form>
      </Form>
    </div>
  );
}
