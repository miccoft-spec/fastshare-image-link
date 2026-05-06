import { useState } from "react";
import { useParams, useLocation } from "wouter";
import { useGetProject, getGetProjectQueryKey } from "@workspace/api-client-react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter, DialogDescription,
} from "@/components/ui/dialog";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from "@/components/ui/table";
import { ArrowLeft, Users, Plus, Pencil, Trash2, Loader2, Phone, Mail, Building2 } from "lucide-react";
import { useToast } from "@/hooks/use-toast";

const BASE = import.meta.env.BASE_URL?.replace(/\/$/, "") || "";

type Customer = {
  id: number;
  projectId: number;
  nameAr: string;
  nameEn?: string;
  trn?: string;
  address?: string;
  addressEn?: string;
  phone?: string;
  email?: string;
  notes?: string;
  createdAt: string;
};

const emptyForm = {
  nameAr: "",
  nameEn: "",
  trn: "",
  address: "",
  addressEn: "",
  phone: "",
  email: "",
  notes: "",
};

export default function ProjectCustomers() {
  const params = useParams<{ id: string }>();
  const projectId = Number(params.id);
  const [, setLocation] = useLocation();
  const { toast } = useToast();
  const qc = useQueryClient();

  const [dialogOpen, setDialogOpen] = useState(false);
  const [editCustomer, setEditCustomer] = useState<Customer | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Customer | null>(null);
  const [form, setForm] = useState(emptyForm);
  const [saving, setSaving] = useState(false);

  const { data: project } = useGetProject(
    projectId,
    { query: { queryKey: getGetProjectQueryKey(projectId) } }
  );

  const customersKey = ["customers", projectId];

  const { data, isLoading } = useQuery<{ customers: Customer[] }>({
    queryKey: customersKey,
    queryFn: async () => {
      const r = await fetch(`${BASE}/api/customers?projectId=${projectId}`);
      if (!r.ok) throw new Error("فشل تحميل العملاء");
      return r.json();
    },
  });

  const customers = data?.customers ?? [];

  const createMutation = useMutation({
    mutationFn: async (body: typeof emptyForm) => {
      const r = await fetch(`${BASE}/api/customers`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ projectId, ...body }),
      });
      if (!r.ok) throw new Error("فشل الحفظ");
      return r.json();
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: customersKey });
      toast({ title: "تم إضافة العميل" });
      setDialogOpen(false);
      setForm(emptyForm);
    },
    onError: () => toast({ title: "خطأ", description: "فشل حفظ العميل", variant: "destructive" }),
  });

  const updateMutation = useMutation({
    mutationFn: async ({ id, body }: { id: number; body: typeof emptyForm }) => {
      const r = await fetch(`${BASE}/api/customers/${id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      if (!r.ok) throw new Error("فشل التحديث");
      return r.json();
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: customersKey });
      toast({ title: "تم تحديث العميل" });
      setDialogOpen(false);
      setEditCustomer(null);
      setForm(emptyForm);
    },
    onError: () => toast({ title: "خطأ", description: "فشل تحديث العميل", variant: "destructive" }),
  });

  const deleteMutation = useMutation({
    mutationFn: async (id: number) => {
      const r = await fetch(`${BASE}/api/customers/${id}`, { method: "DELETE" });
      if (!r.ok) throw new Error("فشل الحذف");
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: customersKey });
      toast({ title: "تم حذف العميل" });
      setDeleteTarget(null);
    },
    onError: () => toast({ title: "خطأ", description: "فشل حذف العميل", variant: "destructive" }),
  });

  function openAdd() {
    setEditCustomer(null);
    setForm(emptyForm);
    setDialogOpen(true);
  }

  function openEdit(c: Customer) {
    setEditCustomer(c);
    setForm({
      nameAr: c.nameAr ?? "",
      nameEn: c.nameEn ?? "",
      trn: c.trn ?? "",
      address: c.address ?? "",
      addressEn: c.addressEn ?? "",
      phone: c.phone ?? "",
      email: c.email ?? "",
      notes: c.notes ?? "",
    });
    setDialogOpen(true);
  }

  async function handleSave() {
    if (!form.nameAr.trim()) {
      toast({ title: "اسم العميل بالعربي مطلوب", variant: "destructive" });
      return;
    }
    setSaving(true);
    try {
      if (editCustomer) {
        await updateMutation.mutateAsync({ id: editCustomer.id, body: form });
      } else {
        await createMutation.mutateAsync(form);
      }
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-6 max-w-5xl mx-auto" dir="rtl">
      {/* Header */}
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <Button variant="ghost" size="sm" onClick={() => setLocation(`/projects/${projectId}`)} className="h-8 px-2 text-muted-foreground">
            <ArrowLeft className="h-4 w-4 ml-1" />
            {project?.name ?? "الشركة"}
          </Button>
          <span className="text-muted-foreground">/</span>
          <div className="flex items-center gap-2">
            <Users className="h-5 w-5 text-emerald-600" />
            <h1 className="text-2xl font-bold tracking-tight">عملاء الشركة</h1>
          </div>
        </div>
        <Button onClick={openAdd} className="bg-emerald-600 hover:bg-emerald-700 text-white gap-2">
          <Plus className="h-4 w-4" />
          إضافة عميل
        </Button>
      </div>

      {/* Table */}
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base flex items-center gap-2">
            <Users className="h-4 w-4 text-emerald-600" />
            قائمة العملاء
            {customers.length > 0 && (
              <span className="text-xs font-normal text-muted-foreground bg-muted px-2 py-0.5 rounded-full">
                {customers.length} عميل
              </span>
            )}
          </CardTitle>
        </CardHeader>
        <CardContent className="p-0">
          {isLoading ? (
            <div className="p-4 space-y-3">
              {[...Array(4)].map((_, i) => <Skeleton key={i} className="h-12 w-full" />)}
            </div>
          ) : customers.length === 0 ? (
            <div className="flex flex-col items-center py-16 text-center text-muted-foreground gap-3">
              <div className="p-4 rounded-full bg-emerald-50">
                <Users className="h-8 w-8 text-emerald-300" />
              </div>
              <p className="text-sm font-medium">لا يوجد عملاء بعد</p>
              <p className="text-xs">أضف أول عميل للشركة أو سيتم حفظه تلقائياً عند إصدار فاتورة مبيعات</p>
              <Button onClick={openAdd} variant="outline" size="sm" className="mt-2 border-emerald-300 text-emerald-700">
                <Plus className="h-4 w-4 mr-1" />
                إضافة عميل
              </Button>
            </div>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="text-right">اسم العميل</TableHead>
                  <TableHead className="text-right hidden md:table-cell">الرقم الضريبي</TableHead>
                  <TableHead className="text-right hidden lg:table-cell">العنوان</TableHead>
                  <TableHead className="text-right hidden sm:table-cell">الهاتف</TableHead>
                  <TableHead className="text-right hidden sm:table-cell">البريد</TableHead>
                  <TableHead className="text-right w-24">إجراءات</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {customers.map((c) => (
                  <TableRow key={c.id} className="hover:bg-muted/40">
                    <TableCell>
                      <div>
                        <p className="font-medium text-sm">{c.nameAr}</p>
                        {c.nameEn && <p className="text-xs text-muted-foreground">{c.nameEn}</p>}
                      </div>
                    </TableCell>
                    <TableCell className="hidden md:table-cell text-sm text-muted-foreground">
                      {c.trn || "—"}
                    </TableCell>
                    <TableCell className="hidden lg:table-cell text-sm text-muted-foreground max-w-[180px] truncate">
                      {c.address || c.addressEn || "—"}
                    </TableCell>
                    <TableCell className="hidden sm:table-cell">
                      {c.phone ? (
                        <a href={`tel:${c.phone}`} className="text-sm text-emerald-600 hover:underline flex items-center gap-1">
                          <Phone className="h-3 w-3" />{c.phone}
                        </a>
                      ) : <span className="text-sm text-muted-foreground">—</span>}
                    </TableCell>
                    <TableCell className="hidden sm:table-cell">
                      {c.email ? (
                        <a href={`mailto:${c.email}`} className="text-sm text-blue-600 hover:underline flex items-center gap-1">
                          <Mail className="h-3 w-3" />{c.email}
                        </a>
                      ) : <span className="text-sm text-muted-foreground">—</span>}
                    </TableCell>
                    <TableCell>
                      <div className="flex items-center gap-1">
                        <Button variant="ghost" size="icon" className="h-7 w-7 text-blue-600 hover:bg-blue-50" onClick={() => openEdit(c)}>
                          <Pencil className="h-3.5 w-3.5" />
                        </Button>
                        <Button variant="ghost" size="icon" className="h-7 w-7 text-red-500 hover:bg-red-50" onClick={() => setDeleteTarget(c)}>
                          <Trash2 className="h-3.5 w-3.5" />
                        </Button>
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      {/* Add/Edit Dialog */}
      <Dialog open={dialogOpen} onOpenChange={(o) => { if (!saving) { setDialogOpen(o); if (!o) { setEditCustomer(null); setForm(emptyForm); } } }}>
        <DialogContent className="sm:max-w-lg" dir="rtl">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Users className="h-5 w-5 text-emerald-600" />
              {editCustomer ? "تعديل بيانات العميل" : "إضافة عميل جديد"}
            </DialogTitle>
            <DialogDescription>
              {editCustomer ? "عدّل البيانات ثم احفظ" : "أدخل بيانات العميل ليتم حفظه في قائمة عملاء الشركة"}
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-3 py-2">
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label className="text-xs font-semibold">اسم العميل (عربي) *</Label>
                <Input
                  placeholder="اسم العميل بالعربية"
                  value={form.nameAr}
                  onChange={(e) => setForm({ ...form, nameAr: e.target.value })}
                />
              </div>
              <div className="space-y-1.5">
                <Label className="text-xs font-semibold">Customer Name (EN)</Label>
                <Input
                  placeholder="Customer name in English"
                  value={form.nameEn}
                  onChange={(e) => setForm({ ...form, nameEn: e.target.value })}
                  dir="ltr"
                />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label className="text-xs font-semibold">الرقم الضريبي / TRN</Label>
                <Input
                  placeholder="100xxxxxxxxx00003"
                  value={form.trn}
                  onChange={(e) => setForm({ ...form, trn: e.target.value })}
                  dir="ltr"
                />
              </div>
              <div className="space-y-1.5">
                <Label className="text-xs font-semibold">الهاتف / Phone</Label>
                <Input
                  placeholder="+971 50 000 0000"
                  value={form.phone}
                  onChange={(e) => setForm({ ...form, phone: e.target.value })}
                  dir="ltr"
                />
              </div>
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs font-semibold">البريد الإلكتروني / Email</Label>
              <Input
                placeholder="example@email.com"
                value={form.email}
                onChange={(e) => setForm({ ...form, email: e.target.value })}
                dir="ltr"
                type="email"
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label className="text-xs font-semibold">العنوان (عربي)</Label>
                <Input
                  placeholder="دبي، الإمارات"
                  value={form.address}
                  onChange={(e) => setForm({ ...form, address: e.target.value })}
                />
              </div>
              <div className="space-y-1.5">
                <Label className="text-xs font-semibold">Address (EN)</Label>
                <Input
                  placeholder="Dubai, UAE"
                  value={form.addressEn}
                  onChange={(e) => setForm({ ...form, addressEn: e.target.value })}
                  dir="ltr"
                />
              </div>
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs font-semibold">ملاحظات / Notes</Label>
              <Input
                placeholder="أي ملاحظات إضافية..."
                value={form.notes}
                onChange={(e) => setForm({ ...form, notes: e.target.value })}
              />
            </div>
          </div>

          <DialogFooter className="gap-2">
            <Button variant="outline" onClick={() => setDialogOpen(false)} disabled={saving}>إلغاء</Button>
            <Button onClick={handleSave} disabled={saving} className="bg-emerald-600 hover:bg-emerald-700 text-white">
              {saving && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
              {editCustomer ? "حفظ التعديلات" : "إضافة العميل"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Delete Confirm */}
      <AlertDialog open={!!deleteTarget} onOpenChange={(o) => { if (!o) setDeleteTarget(null); }}>
        <AlertDialogContent dir="rtl">
          <AlertDialogHeader>
            <AlertDialogTitle>تأكيد الحذف</AlertDialogTitle>
            <AlertDialogDescription>
              هل أنت متأكد من حذف العميل <strong>{deleteTarget?.nameAr}</strong>؟ لا يمكن التراجع.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>إلغاء</AlertDialogCancel>
            <AlertDialogAction
              className="bg-red-600 hover:bg-red-700"
              onClick={() => deleteTarget && deleteMutation.mutate(deleteTarget.id)}
            >
              حذف
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
