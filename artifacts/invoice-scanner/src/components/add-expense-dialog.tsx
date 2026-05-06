import { useState, useEffect } from "react";
import { useCreateInvoice, getListInvoicesQueryKey } from "@workspace/api-client-react";
import { useQueryClient } from "@tanstack/react-query";
import { useToast } from "@/hooks/use-toast";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter, DialogDescription } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Plus, Trash2, Loader2, TrendingDown, Receipt, Hash, Building2, Calendar, DollarSign } from "lucide-react";
import { Separator } from "@/components/ui/separator";

const CURRENCIES = ["AED", "USD", "EUR", "SAR", "KWD", "BHD", "OMR", "QAR"];

const SUBCATEGORIES = [
  { value: "fuel",            labelAr: "بترول",            icon: "⛽" },
  { value: "purchases",       labelAr: "مشتريات",          icon: "🛒" },
  { value: "maintenance",     labelAr: "صيانة",            icon: "🔧" },
  { value: "other_expenses",  labelAr: "مصاريف أخرى",      icon: "📋" },
] as const;

type Subcategory = typeof SUBCATEGORIES[number]["value"];

type ItemRow = { description: string; quantity: string; price: string; vatRate: string };

function calcItem(qty: number, price: number, vatRate: number) {
  const subtotal = qty * price;
  const vat = subtotal * (vatRate / 100);
  return { subtotal, vat, total: subtotal + vat };
}

function fmt(n: number) {
  return n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

const BASE = import.meta.env.BASE_URL?.replace(/\/$/, "") || "";

interface Props {
  open: boolean;
  onClose: () => void;
  projectId: number;
}

export function AddExpenseDialog({ open, onClose, projectId }: Props) {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const createMutation = useCreateInvoice();

  const today = new Date().toISOString().split("T")[0];

  const [type, setType] = useState<"shop" | "itemized">("shop");
  const [subcategory, setSubcategory] = useState<Subcategory>("purchases");
  const [supplier, setSupplier] = useState("");
  const [invoiceNumber, setInvoiceNumber] = useState("");
  const [nextNumber, setNextNumber] = useState("");
  const [date, setDate] = useState(today);
  const [currency, setCurrency] = useState("AED");

  // Shop mode: manual total + vat
  const [shopTotal, setShopTotal] = useState("");
  const [shopVat, setShopVat] = useState("");

  // Itemized mode: item rows
  const [items, setItems] = useState<ItemRow[]>([
    { description: "", quantity: "1", price: "", vatRate: "5" },
  ]);

  // Fetch next invoice number
  useEffect(() => {
    if (!open) return;
    const year = new Date(date).getFullYear();
    fetch(`${BASE}/api/invoices/next-number?projectId=${projectId}&year=${year}`)
      .then((r) => r.json())
      .then((d) => { if (d.nextNumber) { setNextNumber(d.nextNumber); setInvoiceNumber(d.nextNumber); } })
      .catch(() => {});
  }, [open, date, projectId]);

  // Reset on close
  const handleClose = () => {
    setType("shop"); setSubcategory("purchases"); setSupplier(""); setDate(today);
    setCurrency("AED"); setShopTotal(""); setShopVat("");
    setItems([{ description: "", quantity: "1", price: "", vatRate: "5" }]);
    onClose();
  };

  // Itemized calculations
  const itemizedTotals = items.reduce((acc, it) => {
    const { subtotal, vat } = calcItem(
      parseFloat(it.quantity) || 0,
      parseFloat(it.price) || 0,
      parseFloat(it.vatRate) || 0,
    );
    return { subtotal: acc.subtotal + subtotal, vat: acc.vat + vat, total: acc.total + subtotal + vat };
  }, { subtotal: 0, vat: 0, total: 0 });

  const addItem = () => setItems((prev) => [...prev, { description: "", quantity: "1", price: "", vatRate: "5" }]);
  const removeItem = (i: number) => setItems((prev) => prev.filter((_, idx) => idx !== i));
  const updateItem = (i: number, field: keyof ItemRow, value: string) =>
    setItems((prev) => prev.map((it, idx) => idx === i ? { ...it, [field]: value } : it));

  const handleSave = () => {
    if (!supplier.trim()) {
      toast({ title: "اسم المورد مطلوب", variant: "destructive" });
      return;
    }
    const year = new Date(date).getFullYear();

    let total: number;
    let vat: number;
    let apiItems: { itemName: string; quantity: number; price: number; vat: number }[];

    if (type === "shop") {
      total = parseFloat(shopTotal) || 0;
      vat = parseFloat(shopVat) || 0;
      if (total <= 0) { toast({ title: "أدخل المبلغ الإجمالي", variant: "destructive" }); return; }
      apiItems = [];
    } else {
      if (items.some((it) => !it.description.trim())) {
        toast({ title: "أدخل وصف كل بند", variant: "destructive" });
        return;
      }
      total = itemizedTotals.total;
      vat = itemizedTotals.vat;
      apiItems = items.map((it) => {
        const { vat: itVat } = calcItem(
          parseFloat(it.quantity) || 0,
          parseFloat(it.price) || 0,
          parseFloat(it.vatRate) || 0,
        );
        return {
          itemName: it.description,
          quantity: parseFloat(it.quantity) || 1,
          price: parseFloat(it.price) || 0,
          vat: itVat,
        };
      });
    }

    createMutation.mutate(
      {
        data: {
          projectId,
          supplier: supplier.trim(),
          invoiceNumber: invoiceNumber.trim() || null,
          date,
          total,
          vat,
          currency,
          type,
          year,
          category: "expenses",
          subcategory,
          confidenceScore: 100,
          items: apiItems,
        },
      },
      {
        onSuccess: (inv) => {
          queryClient.invalidateQueries({ queryKey: getListInvoicesQueryKey({ projectId }) });
          toast({ title: "✓ تم حفظ المصروف", description: `${inv.internalNumber} — ${supplier}` });
          handleClose();
        },
        onError: () => {
          toast({ title: "فشل الحفظ", variant: "destructive" });
        },
      }
    );
  };

  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o) handleClose(); }}>
      <DialogContent className="sm:max-w-lg max-h-[90vh] overflow-y-auto" dir="rtl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <TrendingDown className="h-5 w-5 text-red-500" />
            إضافة مصروف يدوياً
          </DialogTitle>
          <DialogDescription>سجّل فاتورة مصروف وأضفها مباشرةً لقائمة فواتير الشركة</DialogDescription>
        </DialogHeader>

        <div className="space-y-4 py-1">
          {/* Type toggle */}
          <div className="space-y-1.5">
            <Label className="flex items-center gap-1.5 text-xs text-muted-foreground">نوع الفاتورة</Label>
            <div className="flex gap-1">
              {[
                { v: "shop",     ar: "إيصال بسيط",   icon: <Receipt className="h-3.5 w-3.5" /> },
                { v: "itemized", ar: "مفصّلة ببنود",  icon: <List className="h-3.5 w-3.5" /> },
              ].map(({ v, ar, icon }) => (
                <button
                  key={v}
                  type="button"
                  onClick={() => setType(v as "shop" | "itemized")}
                  className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-sm font-medium border transition ${type === v ? "bg-slate-800 text-white border-slate-800" : "bg-white text-slate-600 border-slate-200 hover:border-slate-400"}`}
                >
                  {icon}{ar}
                </button>
              ))}
            </div>
          </div>

          {/* Subcategory */}
          <div className="space-y-1.5">
            <Label className="flex items-center gap-1.5">
              <TrendingDown className="h-3.5 w-3.5 text-red-500" />
              تصنيف المصروف
            </Label>
            <div className="grid grid-cols-2 gap-1.5">
              {SUBCATEGORIES.map((sc) => (
                <button
                  key={sc.value}
                  type="button"
                  onClick={() => setSubcategory(sc.value)}
                  className={`flex items-center gap-2 px-3 py-2.5 rounded-lg text-sm border transition ${subcategory === sc.value ? "bg-red-50 border-red-400 text-red-800 font-semibold" : "bg-white border-slate-200 text-slate-700 hover:border-red-200 hover:bg-red-50/40"}`}
                >
                  <span className="text-base leading-none">{sc.icon}</span>
                  <span>{sc.labelAr}</span>
                </button>
              ))}
            </div>
          </div>

          <Separator />

          {/* Supplier */}
          <div className="space-y-1.5">
            <Label className="flex items-center gap-1.5">
              <Building2 className="h-3.5 w-3.5 text-muted-foreground" />
              اسم المورد / الجهة *
            </Label>
            <Input
              value={supplier}
              onChange={(e) => setSupplier(e.target.value)}
              placeholder="مثال: شركة الكهرباء، مالك المحل..."
              dir="auto"
            />
          </div>

          {/* Invoice number + Date */}
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label className="flex items-center gap-1.5">
                <Hash className="h-3.5 w-3.5 text-muted-foreground" />
                رقم الفاتورة
              </Label>
              <Input
                value={invoiceNumber}
                onChange={(e) => setInvoiceNumber(e.target.value)}
                placeholder={nextNumber || "تلقائي"}
                dir="ltr"
              />
            </div>
            <div className="space-y-1.5">
              <Label className="flex items-center gap-1.5">
                <Calendar className="h-3.5 w-3.5 text-muted-foreground" />
                التاريخ
              </Label>
              <Input type="date" value={date} onChange={(e) => setDate(e.target.value)} dir="ltr" />
            </div>
          </div>

          {/* Currency */}
          <div className="space-y-1.5">
            <Label className="flex items-center gap-1.5">
              <DollarSign className="h-3.5 w-3.5 text-muted-foreground" />
              العملة
            </Label>
            <Select value={currency} onValueChange={setCurrency}>
              <SelectTrigger dir="ltr" className="w-32">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {CURRENCIES.map((c) => <SelectItem key={c} value={c}>{c}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>

          <Separator />

          {/* Amount section */}
          {type === "shop" ? (
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label>الإجمالي شامل الضريبة *</Label>
                <Input
                  type="number"
                  min="0"
                  step="0.01"
                  value={shopTotal}
                  onChange={(e) => setShopTotal(e.target.value)}
                  placeholder="0.00"
                  dir="ltr"
                />
              </div>
              <div className="space-y-1.5">
                <Label>مبلغ الضريبة (VAT)</Label>
                <Input
                  type="number"
                  min="0"
                  step="0.01"
                  value={shopVat}
                  onChange={(e) => setShopVat(e.target.value)}
                  placeholder="0.00"
                  dir="ltr"
                />
              </div>
            </div>
          ) : (
            <div className="space-y-3">
              <Label>البنود</Label>
              <div className="space-y-2">
                {items.map((it, i) => (
                  <div key={i} className="grid gap-1.5" style={{ gridTemplateColumns: "1fr 70px 90px 70px auto" }}>
                    <Input
                      value={it.description}
                      onChange={(e) => updateItem(i, "description", e.target.value)}
                      placeholder="الوصف"
                      dir="auto"
                      className="text-sm"
                    />
                    <Input
                      type="number"
                      value={it.quantity}
                      onChange={(e) => updateItem(i, "quantity", e.target.value)}
                      placeholder="الكمية"
                      dir="ltr"
                      className="text-sm text-center"
                    />
                    <Input
                      type="number"
                      value={it.price}
                      onChange={(e) => updateItem(i, "price", e.target.value)}
                      placeholder="السعر"
                      dir="ltr"
                      className="text-sm"
                    />
                    <Input
                      type="number"
                      value={it.vatRate}
                      onChange={(e) => updateItem(i, "vatRate", e.target.value)}
                      placeholder="ضريبة%"
                      dir="ltr"
                      className="text-sm text-center"
                    />
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      className="h-9 w-9 text-destructive"
                      onClick={() => removeItem(i)}
                      disabled={items.length === 1}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                ))}
                {/* Header labels */}
                <div className="grid text-[10px] text-muted-foreground px-0.5" style={{ gridTemplateColumns: "1fr 70px 90px 70px auto" }}>
                  <span>الوصف</span><span className="text-center">الكمية</span><span>السعر</span><span className="text-center">الضريبة %</span><span />
                </div>
              </div>
              <Button type="button" variant="outline" size="sm" onClick={addItem} className="gap-1">
                <Plus className="h-3.5 w-3.5" /> إضافة بند
              </Button>

              {/* Totals */}
              <div className="bg-slate-50 rounded-lg p-3 space-y-1 text-sm border">
                <div className="flex justify-between text-muted-foreground">
                  <span>قبل الضريبة</span>
                  <span dir="ltr">{fmt(itemizedTotals.subtotal)} {currency}</span>
                </div>
                <div className="flex justify-between text-muted-foreground">
                  <span>الضريبة</span>
                  <span dir="ltr">{fmt(itemizedTotals.vat)} {currency}</span>
                </div>
                <div className="flex justify-between font-semibold text-base border-t pt-1 mt-1">
                  <span>الإجمالي</span>
                  <span dir="ltr">{fmt(itemizedTotals.total)} {currency}</span>
                </div>
              </div>
            </div>
          )}
        </div>

        <DialogFooter className="gap-2">
          <Button variant="outline" onClick={handleClose}>إلغاء</Button>
          <Button
            onClick={handleSave}
            disabled={createMutation.isPending}
            className="bg-red-600 hover:bg-red-700 text-white gap-1.5"
            data-testid="button-confirm-expense"
          >
            {createMutation.isPending && <Loader2 className="h-4 w-4 animate-spin" />}
            <TrendingDown className="h-4 w-4" />
            حفظ المصروف
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// Small helper icon for itemized type button
function List({ className }: { className?: string }) {
  return (
    <svg className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
      <path strokeLinecap="round" strokeLinejoin="round" d="M4 6h16M4 10h16M4 14h16M4 18h16" />
    </svg>
  );
}
