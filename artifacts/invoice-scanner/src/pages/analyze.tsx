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
import { Card, CardContent, CardHeader, CardTitle, CardDescription, CardFooter } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Separator } from "@/components/ui/separator";
import { Badge } from "@/components/ui/badge";
import { Textarea } from "@/components/ui/textarea";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from "@/components/ui/form";
import { Switch } from "@/components/ui/switch";
import { Loader2, Plus, Trash2, CheckCircle2, AlertTriangle, Info } from "lucide-react";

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
  items: z.array(invoiceItemSchema).optional(),
});

type FormValues = z.infer<typeof formSchema>;

export default function Analyze() {
  const [, setLocation] = useLocation();
  const { toast } = useToast();
  
  const [analyzedData, setAnalyzedData] = useState<AnalyzedInvoice | null>(null);

  const createMutation = useCreateInvoice();

  useEffect(() => {
    const data = invoiceStore.getAnalyzedInvoice();
    if (!data) {
      toast({
        title: "No analysis data",
        description: "Please upload an invoice first.",
        variant: "destructive"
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
      const yearStr = analyzedData.date ? analyzedData.date.substring(0, 4) : new Date().getFullYear().toString();
      form.reset({
        supplier: analyzedData.supplier || "",
        trn: analyzedData.trn || "",
        invoiceNumber: analyzedData.invoiceNumber || "",
        date: analyzedData.date || "",
        total: analyzedData.total || 0,
        vat: analyzedData.vat || 0,
        currency: analyzedData.currency || "AED",
        type: analyzedData.type as CreateInvoiceBodyType,
        year: parseInt(yearStr, 10),
        items: analyzedData.items || [],
      });
    }
  }, [analyzedData, form]);

  const onSubmit = (values: FormValues) => {
    const payload: CreateInvoiceBody = {
      ...values,
      confidenceScore: analyzedData?.confidenceScore || 0,
      type: values.type as CreateInvoiceBodyType,
      items: values.type === "itemized" ? (values.items || []) : [],
    };

    createMutation.mutate({ data: payload }, {
      onSuccess: (res) => {
        toast({
          title: "Invoice Saved",
          description: "The invoice has been successfully saved to the database.",
        });
        invoiceStore.setAnalyzedInvoice(null);
        setLocation(`/invoices/${res.id}`);
      },
      onError: (error) => {
        toast({
          title: "Error saving invoice",
          description: error?.error || "An unexpected error occurred.",
          variant: "destructive"
        });
      }
    });
  };

  if (!analyzedData) return null;

  const score = analyzedData.confidenceScore || 0;
  const scoreColor = score >= 90 ? "bg-green-500/10 text-green-700 dark:text-green-400" : 
                    score >= 70 ? "bg-yellow-500/10 text-yellow-700 dark:text-yellow-400" : 
                    "bg-red-500/10 text-red-700 dark:text-red-400";
  const ScoreIcon = score >= 90 ? CheckCircle2 : score >= 70 ? Info : AlertTriangle;

  return (
    <div className="space-y-6 max-w-6xl mx-auto pb-10">
      <div className="flex flex-col sm:flex-row gap-4 items-start sm:items-center justify-between">
        <div className="flex flex-col gap-2">
          <h1 className="text-3xl font-bold tracking-tight text-slate-900 dark:text-slate-50">Review Details</h1>
          <p className="text-muted-foreground text-lg">Verify the extracted data before saving.</p>
        </div>
        
        <Badge variant="outline" className={`px-3 py-1.5 text-sm flex items-center gap-2 border-0 ${scoreColor}`}>
          <ScoreIcon className="w-4 h-4" />
          AI Confidence: {score.toFixed(0)}%
        </Badge>
      </div>

      <Form {...form}>
        <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-6">
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            
            {/* Left Column: Form Fields */}
            <div className="lg:col-span-2 space-y-6">
              <Card>
                <CardHeader>
                  <div className="flex items-center justify-between">
                    <CardTitle>Invoice Information</CardTitle>
                    <div className="flex items-center space-x-2">
                      <Label htmlFor="invoice-type" className="text-sm text-muted-foreground">Receipt (Shop)</Label>
                      <Switch
                        id="invoice-type"
                        checked={type === "itemized"}
                        onCheckedChange={(checked) => form.setValue("type", checked ? "itemized" : "shop")}
                        data-testid="toggle-type"
                      />
                      <Label htmlFor="invoice-type" className="text-sm font-medium">Itemized</Label>
                    </div>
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
                            <Input {...field} dir="auto" data-testid="input-supplier" />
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
                            <Input {...field} value={field.value || ""} />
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
                            <Input {...field} value={field.value || ""} />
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
                          <FormLabel>Date (YYYY-MM-DD)</FormLabel>
                          <FormControl>
                            <Input {...field} value={field.value || ""} placeholder="e.g. 2024-01-15" />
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
                            <Input type="number" step="0.01" {...field} data-testid="input-total" />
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
                            <Input type="number" step="0.01" {...field} data-testid="input-vat" />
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
                            <Input {...field} />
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
                    <div className="rounded-md border">
                      <Table>
                        <TableHeader>
                          <TableRow>
                            <TableHead className="w-[40%]">Item Name</TableHead>
                            <TableHead>Qty</TableHead>
                            <TableHead>Price</TableHead>
                            <TableHead>VAT</TableHead>
                            <TableHead className="w-[50px]"></TableHead>
                          </TableRow>
                        </TableHeader>
                        <TableBody>
                          {fields.length === 0 ? (
                            <TableRow>
                              <TableCell colSpan={5} className="text-center text-muted-foreground py-6">
                                No items added. Add items or switch to Shop mode.
                              </TableCell>
                            </TableRow>
                          ) : fields.map((field, index) => (
                            <TableRow key={field.id}>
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
                                        <Input type="number" step="0.01" {...field} className="h-8" />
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
                                        <Input type="number" step="0.01" {...field} className="h-8" />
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
                                        <Input type="number" step="0.01" {...field} className="h-8" />
                                      </FormControl>
                                    </FormItem>
                                  )}
                                />
                              </TableCell>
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
                            </TableRow>
                          ))}
                        </TableBody>
                      </Table>
                    </div>
                  </CardContent>
                </Card>
              )}
              
              <div className="flex justify-end gap-4">
                <Button type="button" variant="outline" onClick={() => setLocation("/")}>
                  Cancel
                </Button>
                <Button type="submit" disabled={createMutation.isPending} data-testid="button-save-confirm">
                  {createMutation.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                  Save & Confirm
                </Button>
              </div>
            </div>

            {/* Right Column: Raw Text Reference */}
            <div className="lg:col-span-1">
              <Card className="h-full">
                <CardHeader>
                  <CardTitle className="text-lg">Extracted Text</CardTitle>
                  <CardDescription>Raw OCR text for reference</CardDescription>
                </CardHeader>
                <CardContent>
                  <div className="bg-muted p-4 rounded-md h-[400px] lg:h-[600px] overflow-y-auto font-mono text-xs whitespace-pre-wrap leading-relaxed" dir="auto">
                    {analyzedData.rawText || "No raw text available."}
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
