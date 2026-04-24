import { useState, useEffect } from "react";
import { useParams, useLocation } from "wouter";
import { useGetProject, getGetProjectQueryKey } from "@workspace/api-client-react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Separator } from "@/components/ui/separator";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter, DialogDescription,
} from "@/components/ui/dialog";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from "@/components/ui/table";
import {
  ArrowLeft, Users, Plus, Pencil, Trash2, Loader2, UserCheck, UserX,
  Wallet, TrendingDown, TrendingUp, HandCoins, ChevronRight, Calendar,
  Download, DollarSign, ReceiptText, FileText,
} from "lucide-react";
import { useToast } from "@/hooks/use-toast";
import * as XLSX from "xlsx";
import jsPDF from "jspdf";
import html2canvas from "html2canvas";

const BASE = import.meta.env.BASE_URL?.replace(/\/$/, "") || "";
const CURRENCIES = ["AED", "USD", "EUR", "SAR", "KWD"];
const CURRENT_YEAR = new Date().getFullYear();
const YEAR_OPTIONS = Array.from({ length: CURRENT_YEAR - 2019 }, (_, i) => CURRENT_YEAR - i);
const MONTHS = [
  "يناير","فبراير","مارس","أبريل","مايو","يونيو",
  "يوليو","أغسطس","سبتمبر","أكتوبر","نوفمبر","ديسمبر",
];

function fmt(n: number, cur = "AED") {
  return `${n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${cur}`;
}

type Employee = {
  id: number; projectId: number; name: string; position?: string;
  baseSalary: string; currency: string; joinDate?: string;
  status: string; notes?: string; createdAt: string;
  totalSalary: number; totalAdvance: number; totalDeduct: number;
  totalPaid: number; balance: number;
};

type PayrollTx = {
  id: number; employeeId: number; type: string; amount: string;
  description?: string; date?: string; month?: number; year?: number; createdAt: string;
};

const TX_CONFIG: Record<string, { label: string; color: string; bg: string; icon: React.ReactNode }> = {
  salary:    { label: "راتب",    color: "text-emerald-700", bg: "bg-emerald-50 border-emerald-200",  icon: <Wallet className="h-3.5 w-3.5" /> },
  advance:   { label: "سلفة",    color: "text-amber-700",   bg: "bg-amber-50 border-amber-200",      icon: <HandCoins className="h-3.5 w-3.5" /> },
  deduction: { label: "حسم",     color: "text-red-700",     bg: "bg-red-50 border-red-200",          icon: <TrendingDown className="h-3.5 w-3.5" /> },
  payment:   { label: "دفعة",    color: "text-blue-700",    bg: "bg-blue-50 border-blue-200",        icon: <TrendingUp className="h-3.5 w-3.5" /> },
};

export default function Employees() {
  const params = useParams<{ id: string }>();
  const projectId = Number(params.id);
  const [, setLocation] = useLocation();
  const { toast } = useToast();
  const qc = useQueryClient();

  const [selectedEmpId, setSelectedEmpId] = useState<number | null>(null);
  const [yearFilter, setYearFilter] = useState<string>(String(CURRENT_YEAR));
  const [monthFilter, setMonthFilter] = useState<string>("all");

  const [pdfLoading, setPdfLoading] = useState(false);

  // Dialogs
  const [showAddEmp, setShowAddEmp]     = useState(false);
  const [editEmp, setEditEmp]           = useState<Employee | null>(null);
  const [deleteEmpId, setDeleteEmpId]   = useState<number | null>(null);
  const [showAddTx, setShowAddTx]       = useState(false);
  const [editTx, setEditTx]             = useState<PayrollTx | null>(null);
  const [deleteTxId, setDeleteTxId]     = useState<number | null>(null);

  // Forms
  const emptyEmpForm = { name: "", position: "", baseSalary: "", currency: "AED", joinDate: "", status: "active", notes: "" };
  const [empForm, setEmpForm] = useState(emptyEmpForm);

  const today = new Date().toISOString().split("T")[0];
  const emptyTxForm = { type: "salary", amount: "", description: "", date: today, month: String(new Date().getMonth() + 1), year: String(CURRENT_YEAR) };
  const [txForm, setTxForm] = useState(emptyTxForm);

  const { data: project } = useGetProject(projectId, { query: { queryKey: getGetProjectQueryKey(projectId) } });

  const empQueryKey = ["employees", projectId];
  const { data: empData, isLoading: empLoading } = useQuery({
    queryKey: empQueryKey,
    queryFn: async () => {
      const r = await fetch(`${BASE}/api/employees?projectId=${projectId}`);
      return r.json() as Promise<{ employees: Employee[] }>;
    },
  });

  const employees = empData?.employees ?? [];
  const selectedEmp = employees.find((e) => e.id === selectedEmpId) ?? null;

  const payrollQueryKey = ["payroll", selectedEmpId, yearFilter, monthFilter];
  const { data: payrollData, isLoading: payrollLoading } = useQuery({
    queryKey: payrollQueryKey,
    enabled: !!selectedEmpId,
    queryFn: async () => {
      const year  = yearFilter  !== "all" ? `&year=${yearFilter}`  : "";
      const month = monthFilter !== "all" ? `&month=${monthFilter}` : "";
      const r = await fetch(`${BASE}/api/employees/${selectedEmpId}/payroll?${year}${month}`);
      return r.json() as Promise<{ transactions: PayrollTx[]; summary: { totalSalary: number; totalAdvance: number; totalDeduct: number; totalPaid: number; balance: number } }>;
    },
  });

  const txs     = payrollData?.transactions ?? [];
  const summary = payrollData?.summary ?? { totalSalary: 0, totalAdvance: 0, totalDeduct: 0, totalPaid: 0, balance: 0 };

  // ── Mutations ──────────────────────────────────────────────────────────────

  const createEmpMut = useMutation({
    mutationFn: async (body: object) => {
      const r = await fetch(`${BASE}/api/employees`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      if (!r.ok) throw new Error(await r.text());
      return r.json();
    },
    onSuccess: () => { qc.invalidateQueries({ queryKey: empQueryKey }); toast({ title: "✓ تم إضافة الموظف" }); setShowAddEmp(false); setEmpForm(emptyEmpForm); },
    onError: () => toast({ title: "فشل الحفظ", variant: "destructive" }),
  });

  const updateEmpMut = useMutation({
    mutationFn: async ({ id, body }: { id: number; body: object }) => {
      const r = await fetch(`${BASE}/api/employees/${id}`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      if (!r.ok) throw new Error(await r.text());
      return r.json();
    },
    onSuccess: () => { qc.invalidateQueries({ queryKey: empQueryKey }); toast({ title: "✓ تم التحديث" }); setEditEmp(null); },
    onError: () => toast({ title: "فشل التحديث", variant: "destructive" }),
  });

  const deleteEmpMut = useMutation({
    mutationFn: async (id: number) => {
      await fetch(`${BASE}/api/employees/${id}`, { method: "DELETE" });
    },
    onSuccess: () => { qc.invalidateQueries({ queryKey: empQueryKey }); toast({ title: "تم الحذف" }); setDeleteEmpId(null); if (selectedEmpId === deleteEmpId) setSelectedEmpId(null); },
  });

  const createTxMut = useMutation({
    mutationFn: async (body: object) => {
      const r = await fetch(`${BASE}/api/employees/${selectedEmpId}/payroll`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      if (!r.ok) throw new Error(await r.text());
      return r.json();
    },
    onSuccess: () => { qc.invalidateQueries({ queryKey: payrollQueryKey }); qc.invalidateQueries({ queryKey: empQueryKey }); toast({ title: "✓ تم تسجيل الحركة" }); setShowAddTx(false); setTxForm(emptyTxForm); },
    onError: () => toast({ title: "فشل الحفظ", variant: "destructive" }),
  });

  const deleteTxMut = useMutation({
    mutationFn: async (id: number) => { await fetch(`${BASE}/api/employees/payroll/${id}`, { method: "DELETE" }); },
    onSuccess: () => { qc.invalidateQueries({ queryKey: payrollQueryKey }); qc.invalidateQueries({ queryKey: empQueryKey }); toast({ title: "تم الحذف" }); setDeleteTxId(null); },
  });

  const updateTxMut = useMutation({
    mutationFn: async ({ id, body }: { id: number; body: object }) => {
      const r = await fetch(`${BASE}/api/employees/payroll/${id}`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      if (!r.ok) throw new Error(await r.text());
      return r.json();
    },
    onSuccess: () => { qc.invalidateQueries({ queryKey: payrollQueryKey }); qc.invalidateQueries({ queryKey: empQueryKey }); toast({ title: "✓ تم تحديث الحركة" }); setEditTx(null); },
    onError: () => toast({ title: "فشل التحديث", variant: "destructive" }),
  });

  // Fill edit form when editEmp changes
  useEffect(() => {
    if (editEmp) {
      setEmpForm({
        name: editEmp.name, position: editEmp.position ?? "", baseSalary: editEmp.baseSalary,
        currency: editEmp.currency, joinDate: editEmp.joinDate ?? "", status: editEmp.status, notes: editEmp.notes ?? "",
      });
    }
  }, [editEmp]);

  // Prefill salary amount when opening add dialog
  useEffect(() => {
    if (showAddTx && txForm.type === "salary" && selectedEmp) {
      setTxForm((f) => ({ ...f, amount: selectedEmp.baseSalary }));
    }
  }, [showAddTx, txForm.type, selectedEmp]);

  // Fill txForm when editTx changes
  useEffect(() => {
    if (editTx) {
      setTxForm({
        type: editTx.type,
        amount: editTx.amount,
        description: editTx.description ?? "",
        date: editTx.date ?? today,
        month: editTx.month ? String(editTx.month) : "all",
        year: editTx.year ? String(editTx.year) : String(CURRENT_YEAR),
      });
    }
  }, [editTx]);

  // ── Handlers ───────────────────────────────────────────────────────────────

  const handleSaveEmp = () => {
    if (!empForm.name.trim()) { toast({ title: "الاسم مطلوب", variant: "destructive" }); return; }
    const body = {
      projectId, name: empForm.name.trim(), position: empForm.position || null,
      baseSalary: parseFloat(empForm.baseSalary) || 0, currency: empForm.currency,
      joinDate: empForm.joinDate || null, status: empForm.status, notes: empForm.notes || null,
    };
    if (editEmp) updateEmpMut.mutate({ id: editEmp.id, body });
    else createEmpMut.mutate(body);
  };

  const handleSaveTx = () => {
    if (!txForm.amount || parseFloat(txForm.amount) <= 0) { toast({ title: "أدخل مبلغاً صحيحاً", variant: "destructive" }); return; }
    const body = {
      projectId, type: txForm.type, amount: parseFloat(txForm.amount),
      description: txForm.description || null, date: txForm.date || null,
      month: txForm.month !== "all" ? parseInt(txForm.month) : null,
      year: parseInt(txForm.year),
    };
    if (editTx) {
      updateTxMut.mutate({ id: editTx.id, body });
    } else {
      createTxMut.mutate(body);
    }
  };

  const handlePdfExport = async () => {
    if (!selectedEmp || !txs) return;
    setPdfLoading(true);
    try {
      const periodLabel = monthFilter !== "all"
        ? `${MONTHS[parseInt(monthFilter) - 1]} ${yearFilter !== "all" ? yearFilter : ""}`
        : yearFilter !== "all" ? yearFilter : "كل الفترات";

      const fmtN = (n: number) => n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

      const container = document.createElement("div");
      container.style.cssText = "position:fixed;left:-9999px;top:0;width:794px;font-family:'Segoe UI',Tahoma,Arial,sans-serif;direction:rtl;background:#fff;padding:0;";
      document.body.appendChild(container);

      const typeLabel: Record<string, string> = { salary: "راتب", advance: "سلفة", deduction: "حسم", payment: "دفعة" };
      const typeColor: Record<string, string> = { salary: "#059669", advance: "#d97706", deduction: "#dc2626", payment: "#7c3aed" };

      const txRows = txs.map((tx) => `
        <tr style="border-bottom:1px solid #f1f5f9;">
          <td style="padding:8px 10px;font-size:12px;color:#64748b;">${tx.date ?? "—"}</td>
          <td style="padding:8px 10px;font-size:12px;">
            <span style="color:${typeColor[tx.type] ?? "#334155"};font-weight:600;">${typeLabel[tx.type] ?? tx.type}</span>
          </td>
          <td style="padding:8px 10px;font-size:12px;color:#334155;">${tx.description ?? "—"}</td>
          <td style="padding:8px 10px;font-size:12px;color:#64748b;">${tx.month ? MONTHS[tx.month - 1] : "—"} ${tx.year ?? ""}</td>
          <td style="padding:8px 10px;font-size:13px;font-weight:700;text-align:left;color:${["advance","deduction"].includes(tx.type) ? "#dc2626" : "#059669"};" dir="ltr">
            ${["advance","deduction"].includes(tx.type) ? "-" : "+"}${fmtN(Number(tx.amount))} ${selectedEmp.currency}
          </td>
        </tr>
      `).join("");

      container.innerHTML = `
        <div style="background:#fff;min-height:1122px;">
          <!-- Header -->
          <div style="background:linear-gradient(135deg,#7c3aed,#4f46e5);padding:32px 40px;color:#fff;">
            <div style="display:flex;justify-content:space-between;align-items:flex-start;">
              <div>
                <div style="font-size:22px;font-weight:800;margin-bottom:4px;">${project?.name ?? "الشركة"}</div>
                <div style="font-size:13px;opacity:0.85;">كشف رواتب الموظفين</div>
              </div>
              <div style="text-align:left;font-size:12px;opacity:0.85;">
                <div>تاريخ الإصدار</div>
                <div style="font-weight:700;font-size:14px;">${new Date().toLocaleDateString("ar-SA")}</div>
              </div>
            </div>
          </div>

          <div style="padding:32px 40px;">
            <!-- Employee Info -->
            <div style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:12px;padding:20px;margin-bottom:24px;">
              <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:12px;">
                <div>
                  <div style="font-size:18px;font-weight:800;color:#1e293b;">${selectedEmp.name}</div>
                  <div style="font-size:13px;color:#64748b;margin-top:2px;">${selectedEmp.position ?? ""}</div>
                  <div style="font-size:12px;color:#94a3b8;margin-top:4px;">
                    الراتب الأساسي: <strong dir="ltr">${fmtN(Number(selectedEmp.baseSalary))} ${selectedEmp.currency}</strong>
                    ${selectedEmp.joinDate ? ` | تاريخ الالتحاق: ${selectedEmp.joinDate}` : ""}
                  </div>
                </div>
                <div style="background:#7c3aed;color:#fff;padding:8px 18px;border-radius:8px;font-size:13px;font-weight:600;">
                  ${periodLabel}
                </div>
              </div>
            </div>

            <!-- Summary Cards -->
            <div style="display:grid;grid-template-columns:repeat(4,1fr);gap:14px;margin-bottom:24px;">
              ${[
                { label: "إجمالي الرواتب",  val: summary?.totalSalary  ?? 0, color: "#059669", bg: "#f0fdf4" },
                { label: "إجمالي السلف",     val: summary?.totalAdvance ?? 0, color: "#d97706", bg: "#fffbeb" },
                { label: "إجمالي الحسومات", val: summary?.totalDeduct  ?? 0, color: "#dc2626", bg: "#fef2f2" },
                { label: "الرصيد المستحق",   val: summary?.balance      ?? 0, color: (summary?.balance ?? 0) >= 0 ? "#7c3aed" : "#dc2626", bg: "#faf5ff" },
              ].map(({ label, val, color, bg }) => `
                <div style="background:${bg};border:1px solid ${color}22;border-radius:10px;padding:14px;text-align:center;">
                  <div style="font-size:11px;color:#64748b;margin-bottom:4px;">${label}</div>
                  <div style="font-size:14px;font-weight:800;color:${color};" dir="ltr">${fmtN(val)} ${selectedEmp.currency}</div>
                </div>
              `).join("")}
            </div>

            <!-- Transactions Table -->
            <div style="font-size:14px;font-weight:700;color:#1e293b;margin-bottom:10px;border-right:3px solid #7c3aed;padding-right:10px;">
              تفصيل الحركات (${txs.length} حركة)
            </div>
            <table style="width:100%;border-collapse:collapse;border:1px solid #e2e8f0;border-radius:10px;overflow:hidden;">
              <thead>
                <tr style="background:#f8fafc;">
                  <th style="padding:10px;font-size:12px;color:#64748b;text-align:right;font-weight:600;border-bottom:2px solid #e2e8f0;">التاريخ</th>
                  <th style="padding:10px;font-size:12px;color:#64748b;text-align:right;font-weight:600;border-bottom:2px solid #e2e8f0;">النوع</th>
                  <th style="padding:10px;font-size:12px;color:#64748b;text-align:right;font-weight:600;border-bottom:2px solid #e2e8f0;">الوصف</th>
                  <th style="padding:10px;font-size:12px;color:#64748b;text-align:right;font-weight:600;border-bottom:2px solid #e2e8f0;">الفترة</th>
                  <th style="padding:10px;font-size:12px;color:#64748b;text-align:left;font-weight:600;border-bottom:2px solid #e2e8f0;">المبلغ</th>
                </tr>
              </thead>
              <tbody>
                ${txRows.length > 0 ? txRows : `<tr><td colspan="5" style="text-align:center;padding:24px;color:#94a3b8;font-size:13px;">لا توجد حركات للفترة المحددة</td></tr>`}
              </tbody>
            </table>

            <!-- Footer -->
            <div style="margin-top:32px;padding-top:16px;border-top:1px solid #e2e8f0;display:flex;justify-content:space-between;align-items:center;">
              <div style="font-size:11px;color:#94a3b8;">الطريق الذهبي للمحاسبة والضريبة</div>
              <div style="font-size:11px;color:#94a3b8;">تم الإصدار بتاريخ ${new Date().toLocaleDateString("ar-SA")}</div>
            </div>
          </div>
        </div>
      `;

      const canvas = await html2canvas(container, { scale: 2, useCORS: true, backgroundColor: "#ffffff" });
      document.body.removeChild(container);

      const imgData = canvas.toDataURL("image/png");
      const pdf = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4" });
      const pageW = pdf.internal.pageSize.getWidth();
      const pageH = pdf.internal.pageSize.getHeight();
      const imgW  = pageW;
      const imgH  = (canvas.height * imgW) / canvas.width;

      let srcY = 0;
      const pageImgH = (pageH * canvas.width) / imgW;
      while (srcY < canvas.height) {
        const sliceH = Math.min(pageImgH, canvas.height - srcY);
        const sliceCanvas = document.createElement("canvas");
        sliceCanvas.width  = canvas.width;
        sliceCanvas.height = sliceH;
        const ctx = sliceCanvas.getContext("2d")!;
        ctx.drawImage(canvas, 0, srcY, canvas.width, sliceH, 0, 0, canvas.width, sliceH);
        if (srcY > 0) pdf.addPage();
        pdf.addImage(sliceCanvas.toDataURL("image/png"), "PNG", 0, 0, imgW, (sliceH * imgW) / canvas.width);
        srcY += pageImgH;
      }
      pdf.save(`كشف_${selectedEmp.name}_${periodLabel}.pdf`);
      toast({ title: "✓ تم تصدير PDF", description: `كشف_${selectedEmp.name}.pdf` });
    } catch (e) {
      toast({ title: "فشل تصدير PDF", variant: "destructive" });
    } finally {
      setPdfLoading(false);
    }
  };

  const handleExport = () => {
    if (!selectedEmp) return;
    const wb = XLSX.utils.book_new();
    const rows = txs.map((tx) => ({
      "التاريخ": tx.date ?? "", "النوع": TX_CONFIG[tx.type]?.label ?? tx.type,
      "الوصف": tx.description ?? "", "المبلغ": Number(tx.amount),
      "الشهر": tx.month ? MONTHS[tx.month - 1] : "", "السنة": tx.year ?? "",
    }));
    const ws = XLSX.utils.json_to_sheet(rows);
    ws["!cols"] = [{ wch: 14 }, { wch: 10 }, { wch: 28 }, { wch: 12 }, { wch: 10 }, { wch: 8 }];
    XLSX.utils.book_append_sheet(wb, ws, `${selectedEmp.name}`);
    const summary2 = [
      { "البند": "إجمالي الرواتب", "المبلغ": summary.totalSalary },
      { "البند": "إجمالي السلف",   "المبلغ": summary.totalAdvance },
      { "البند": "إجمالي الحسومات","المبلغ": summary.totalDeduct },
      { "البند": "إجمالي الدفعات", "المبلغ": summary.totalPaid },
      { "البند": "الرصيد المستحق", "المبلغ": summary.balance },
    ];
    const ws2 = XLSX.utils.json_to_sheet(summary2);
    ws2["!cols"] = [{ wch: 20 }, { wch: 14 }];
    XLSX.utils.book_append_sheet(wb, ws2, "الملخص");
    XLSX.writeFile(wb, `${selectedEmp.name}_دفتر_الرواتب.xlsx`);
    toast({ title: "✓ تم التصدير" });
  };

  // ── Render ─────────────────────────────────────────────────────────────────
  return (
    <div className="max-w-6xl mx-auto" dir="rtl">
      {/* Header */}
      <div className="flex items-center justify-between flex-wrap gap-3 mb-6">
        <div className="flex items-center gap-2">
          <Button variant="ghost" size="sm" className="h-8 px-2 text-muted-foreground" onClick={() => setLocation(`/projects/${projectId}`)}>
            <ArrowLeft className="h-4 w-4 ml-1" />{project?.name ?? "الشركة"}
          </Button>
          <span className="text-muted-foreground">/</span>
          <div className="flex items-center gap-2">
            <Users className="h-5 w-5 text-violet-600" />
            <h1 className="text-xl font-bold text-slate-900">الموظفون</h1>
          </div>
        </div>
        <Button size="sm" onClick={() => setShowAddEmp(true)} className="bg-violet-600 hover:bg-violet-700 text-white gap-1.5">
          <Plus className="h-4 w-4" />إضافة موظف
        </Button>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        {/* ── LEFT: Employee list ─────────────────────────────────────── */}
        <div className="space-y-3">
          <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">
            {employees.length} موظف
          </p>
          {empLoading ? (
            [...Array(3)].map((_, i) => <Skeleton key={i} className="h-20 rounded-xl" />)
          ) : employees.length === 0 ? (
            <div className="text-center py-10 text-muted-foreground text-sm">
              <Users className="h-10 w-10 mx-auto mb-3 opacity-30" />
              لا يوجد موظفون بعد
            </div>
          ) : (
            employees.map((emp) => (
              <button
                key={emp.id}
                className={`w-full text-right p-3.5 rounded-xl border transition cursor-pointer ${selectedEmpId === emp.id ? "bg-violet-50 border-violet-300 shadow-sm" : "bg-white border-slate-200 hover:border-violet-200"}`}
                onClick={() => setSelectedEmpId(emp.id)}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <div className={`w-8 h-8 rounded-full flex items-center justify-center text-sm font-bold flex-shrink-0 ${emp.status === "active" ? "bg-violet-100 text-violet-700" : "bg-slate-100 text-slate-500"}`}>
                      {emp.name.charAt(0)}
                    </div>
                    <div className="min-w-0">
                      <p className="font-semibold text-slate-900 text-sm truncate">{emp.name}</p>
                      {emp.position && <p className="text-xs text-muted-foreground truncate">{emp.position}</p>}
                    </div>
                  </div>
                  <div className="flex flex-col items-end flex-shrink-0">
                    <Badge variant="outline" className={`text-xs ${emp.status === "active" ? "border-emerald-300 text-emerald-700" : "border-slate-300 text-slate-500"}`}>
                      {emp.status === "active" ? "نشط" : "غير نشط"}
                    </Badge>
                    <ChevronRight className="h-4 w-4 text-muted-foreground mt-1" />
                  </div>
                </div>
                <div className="mt-2 flex items-center justify-between text-xs">
                  <span className="text-muted-foreground">الراتب الأساسي</span>
                  <span className="font-mono font-medium" dir="ltr">{fmt(Number(emp.baseSalary), emp.currency)}</span>
                </div>
                <div className="flex items-center justify-between text-xs mt-0.5">
                  <span className="text-muted-foreground">الرصيد المستحق</span>
                  <span className={`font-mono font-medium ${emp.balance >= 0 ? "text-emerald-700" : "text-red-700"}`} dir="ltr">
                    {fmt(emp.balance, emp.currency)}
                  </span>
                </div>
              </button>
            ))
          )}
        </div>

        {/* ── RIGHT: Payroll ledger ──────────────────────────────────── */}
        <div className="lg:col-span-2">
          {!selectedEmp ? (
            <div className="flex flex-col items-center justify-center h-64 text-muted-foreground text-sm bg-slate-50 rounded-xl border border-dashed border-slate-200">
              <ReceiptText className="h-10 w-10 mb-3 opacity-30" />
              اختر موظفاً من القائمة لعرض دفتر الرواتب
            </div>
          ) : (
            <div className="space-y-4">
              {/* Employee header */}
              <Card className="shadow-sm">
                <CardHeader className="pb-3">
                  <div className="flex items-start justify-between flex-wrap gap-2">
                    <div>
                      <CardTitle className="text-lg">{selectedEmp.name}</CardTitle>
                      <p className="text-sm text-muted-foreground mt-0.5">{selectedEmp.position ?? "—"}</p>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <Button size="icon" variant="ghost" className="h-8 w-8 text-muted-foreground" onClick={() => setEditEmp(selectedEmp)}>
                        <Pencil className="h-3.5 w-3.5" />
                      </Button>
                      <Button size="icon" variant="ghost" className="h-8 w-8 text-red-500 hover:text-red-700" onClick={() => setDeleteEmpId(selectedEmp.id)}>
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                  </div>
                  {/* Stats */}
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 mt-3">
                    {[
                      { label: "إجمالي الرواتب",   val: selectedEmp.totalSalary,   color: "text-emerald-700" },
                      { label: "إجمالي السلف",      val: selectedEmp.totalAdvance,  color: "text-amber-700" },
                      { label: "إجمالي الحسومات",   val: selectedEmp.totalDeduct,   color: "text-red-600" },
                      { label: "الرصيد المستحق",    val: selectedEmp.balance,       color: selectedEmp.balance >= 0 ? "text-violet-700" : "text-red-700" },
                    ].map(({ label, val, color }) => (
                      <div key={label} className="bg-slate-50 rounded-lg p-2 text-center border">
                        <p className="text-[10px] text-muted-foreground">{label}</p>
                        <p className={`text-sm font-bold font-mono mt-0.5 ${color}`} dir="ltr">{fmt(val, selectedEmp.currency)}</p>
                      </div>
                    ))}
                  </div>
                </CardHeader>
              </Card>

              {/* Filters + actions */}
              <div className="flex items-center gap-2 flex-wrap">
                <Select value={yearFilter} onValueChange={setYearFilter}>
                  <SelectTrigger className="h-8 w-28 text-sm" dir="ltr"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">كل السنوات</SelectItem>
                    {YEAR_OPTIONS.map((y) => <SelectItem key={y} value={String(y)}>{y}</SelectItem>)}
                  </SelectContent>
                </Select>
                <Select value={monthFilter} onValueChange={setMonthFilter}>
                  <SelectTrigger className="h-8 w-32 text-sm" dir="rtl"><SelectValue placeholder="الشهر" /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">كل الشهور</SelectItem>
                    {MONTHS.map((m, i) => <SelectItem key={i + 1} value={String(i + 1)}>{m}</SelectItem>)}
                  </SelectContent>
                </Select>
                <div className="flex-1" />
                <Button size="sm" variant="outline" className="h-8 gap-1.5" onClick={handleExport}>
                  <Download className="h-3.5 w-3.5" />Excel
                </Button>
                <Button size="sm" variant="outline" className="h-8 gap-1.5 border-violet-300 text-violet-700 hover:bg-violet-50" onClick={handlePdfExport} disabled={pdfLoading}>
                  {pdfLoading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <FileText className="h-3.5 w-3.5" />}
                  PDF
                </Button>
                <Button size="sm" onClick={() => setShowAddTx(true)} className="h-8 gap-1.5 bg-violet-600 hover:bg-violet-700 text-white">
                  <Plus className="h-3.5 w-3.5" />إضافة حركة
                </Button>
              </div>

              {/* Ledger table */}
              <Card className="shadow-sm">
                <CardContent className="p-0">
                  {payrollLoading ? (
                    <div className="p-6 space-y-2">
                      {[...Array(4)].map((_, i) => <Skeleton key={i} className="h-10" />)}
                    </div>
                  ) : txs.length === 0 ? (
                    <div className="text-center py-10 text-muted-foreground text-sm">
                      <Wallet className="h-8 w-8 mx-auto mb-2 opacity-30" />
                      لا توجد حركات للفترة المحددة
                    </div>
                  ) : (
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead className="text-right">التاريخ</TableHead>
                          <TableHead className="text-right">النوع</TableHead>
                          <TableHead className="text-right">الوصف</TableHead>
                          <TableHead className="text-right">الشهر</TableHead>
                          <TableHead className="text-right font-mono">المبلغ</TableHead>
                          <TableHead />
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {txs.map((tx) => {
                          const cfg = TX_CONFIG[tx.type] ?? { label: tx.type, color: "", bg: "", icon: null };
                          return (
                            <TableRow key={tx.id}>
                              <TableCell className="text-sm text-muted-foreground" dir="ltr">{tx.date ?? "—"}</TableCell>
                              <TableCell>
                                <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-medium border ${cfg.bg} ${cfg.color}`}>
                                  {cfg.icon}{cfg.label}
                                </span>
                              </TableCell>
                              <TableCell className="text-sm text-slate-700 max-w-[180px] truncate">{tx.description ?? "—"}</TableCell>
                              <TableCell className="text-sm text-muted-foreground">
                                {tx.month ? `${MONTHS[tx.month - 1]} ${tx.year ?? ""}` : (tx.year ?? "—")}
                              </TableCell>
                              <TableCell className={`text-sm font-mono font-semibold ${cfg.color}`} dir="ltr">
                                {["advance","deduction"].includes(tx.type) ? "-" : "+"}{fmt(Number(tx.amount), selectedEmp.currency)}
                              </TableCell>
                              <TableCell>
                                <div className="flex items-center gap-0.5">
                                  <Button size="icon" variant="ghost" className="h-7 w-7 text-slate-400 hover:text-violet-600" onClick={() => setEditTx(tx)}>
                                    <Pencil className="h-3.5 w-3.5" />
                                  </Button>
                                  <Button size="icon" variant="ghost" className="h-7 w-7 text-red-400 hover:text-red-600" onClick={() => setDeleteTxId(tx.id)}>
                                    <Trash2 className="h-3.5 w-3.5" />
                                  </Button>
                                </div>
                              </TableCell>
                            </TableRow>
                          );
                        })}
                      </TableBody>
                    </Table>
                  )}
                </CardContent>
              </Card>

              {/* Summary footer */}
              {txs.length > 0 && (
                <Card className="bg-slate-50 shadow-sm">
                  <CardContent className="p-3">
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-sm">
                      <div className="text-center">
                        <p className="text-xs text-muted-foreground">رواتب</p>
                        <p className="font-mono font-semibold text-emerald-700" dir="ltr">+{fmt(summary.totalSalary, selectedEmp.currency)}</p>
                      </div>
                      <div className="text-center">
                        <p className="text-xs text-muted-foreground">سلف</p>
                        <p className="font-mono font-semibold text-amber-700" dir="ltr">+{fmt(summary.totalAdvance, selectedEmp.currency)}</p>
                      </div>
                      <div className="text-center">
                        <p className="text-xs text-muted-foreground">حسومات</p>
                        <p className="font-mono font-semibold text-red-700" dir="ltr">-{fmt(summary.totalDeduct, selectedEmp.currency)}</p>
                      </div>
                      <div className="text-center border-r border-slate-200">
                        <p className="text-xs text-muted-foreground">الرصيد المستحق</p>
                        <p className={`font-mono font-bold ${summary.balance >= 0 ? "text-violet-700" : "text-red-700"}`} dir="ltr">
                          {fmt(summary.balance, selectedEmp.currency)}
                        </p>
                      </div>
                    </div>
                  </CardContent>
                </Card>
              )}
            </div>
          )}
        </div>
      </div>

      {/* ── Add / Edit Employee Dialog ────────────────────────────────────── */}
      <Dialog open={showAddEmp || !!editEmp} onOpenChange={(o) => { if (!o) { setShowAddEmp(false); setEditEmp(null); setEmpForm(emptyEmpForm); } }}>
        <DialogContent className="sm:max-w-md" dir="rtl">
          <DialogHeader>
            <DialogTitle>{editEmp ? "تعديل الموظف" : "إضافة موظف جديد"}</DialogTitle>
            <DialogDescription>{editEmp ? "عدّل بيانات الموظف" : "أضف موظفاً جديداً للشركة"}</DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div className="space-y-1.5">
              <Label>الاسم الكامل *</Label>
              <Input value={empForm.name} onChange={(e) => setEmpForm((f) => ({ ...f, name: e.target.value }))} placeholder="مثال: أحمد محمد" dir="auto" />
            </div>
            <div className="space-y-1.5">
              <Label>المسمى الوظيفي</Label>
              <Input value={empForm.position} onChange={(e) => setEmpForm((f) => ({ ...f, position: e.target.value }))} placeholder="محاسب، مدير مبيعات..." dir="auto" />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label>الراتب الأساسي</Label>
                <Input type="number" min="0" step="0.01" value={empForm.baseSalary} onChange={(e) => setEmpForm((f) => ({ ...f, baseSalary: e.target.value }))} placeholder="0.00" dir="ltr" />
              </div>
              <div className="space-y-1.5">
                <Label>العملة</Label>
                <Select value={empForm.currency} onValueChange={(v) => setEmpForm((f) => ({ ...f, currency: v }))}>
                  <SelectTrigger dir="ltr"><SelectValue /></SelectTrigger>
                  <SelectContent>{CURRENCIES.map((c) => <SelectItem key={c} value={c}>{c}</SelectItem>)}</SelectContent>
                </Select>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label>تاريخ الالتحاق</Label>
                <Input type="date" value={empForm.joinDate} onChange={(e) => setEmpForm((f) => ({ ...f, joinDate: e.target.value }))} dir="ltr" />
              </div>
              <div className="space-y-1.5">
                <Label>الحالة</Label>
                <Select value={empForm.status} onValueChange={(v) => setEmpForm((f) => ({ ...f, status: v }))}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="active">نشط</SelectItem>
                    <SelectItem value="inactive">غير نشط</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>
            <div className="space-y-1.5">
              <Label>ملاحظات</Label>
              <Input value={empForm.notes} onChange={(e) => setEmpForm((f) => ({ ...f, notes: e.target.value }))} placeholder="أي ملاحظات إضافية..." dir="auto" />
            </div>
          </div>
          <DialogFooter className="gap-2">
            <Button variant="outline" onClick={() => { setShowAddEmp(false); setEditEmp(null); setEmpForm(emptyEmpForm); }}>إلغاء</Button>
            <Button onClick={handleSaveEmp} disabled={createEmpMut.isPending || updateEmpMut.isPending} className="bg-violet-600 hover:bg-violet-700 text-white gap-1">
              {(createEmpMut.isPending || updateEmpMut.isPending) && <Loader2 className="h-4 w-4 animate-spin" />}
              {editEmp ? "حفظ التعديلات" : "إضافة الموظف"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ── Add Transaction Dialog ─────────────────────────────────────────── */}
      <Dialog open={showAddTx || !!editTx} onOpenChange={(o) => { if (!o) { setShowAddTx(false); setEditTx(null); setTxForm(emptyTxForm); } }}>
        <DialogContent className="sm:max-w-sm" dir="rtl">
          <DialogHeader>
            <DialogTitle>{editTx ? "تعديل الحركة" : "إضافة حركة"} — {selectedEmp?.name}</DialogTitle>
            <DialogDescription>{editTx ? "عدّل بيانات الحركة ثم احفظ" : "سجّل راتب، سلفة، حسم، أو دفعة"}</DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            {/* Type buttons */}
            <div className="space-y-1.5">
              <Label>نوع الحركة</Label>
              <div className="grid grid-cols-2 gap-1.5">
                {Object.entries(TX_CONFIG).map(([key, cfg]) => (
                  <button key={key} type="button" onClick={() => setTxForm((f) => ({ ...f, type: key }))}
                    className={`flex items-center gap-1.5 px-3 py-2 rounded-lg border text-sm font-medium transition ${txForm.type === key ? `${cfg.bg} ${cfg.color} border-current` : "bg-white border-slate-200 text-slate-600 hover:border-slate-400"}`}>
                    {cfg.icon}{cfg.label}
                  </button>
                ))}
              </div>
            </div>
            <div className="space-y-1.5">
              <Label>المبلغ *</Label>
              <Input type="number" min="0" step="0.01" value={txForm.amount} onChange={(e) => setTxForm((f) => ({ ...f, amount: e.target.value }))} placeholder="0.00" dir="ltr" />
            </div>
            <div className="space-y-1.5">
              <Label>الوصف</Label>
              <Input value={txForm.description} onChange={(e) => setTxForm((f) => ({ ...f, description: e.target.value }))} placeholder="مثال: راتب أبريل، سلفة عاجلة..." dir="auto" />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label>الشهر</Label>
                <Select value={txForm.month} onValueChange={(v) => setTxForm((f) => ({ ...f, month: v }))}>
                  <SelectTrigger dir="rtl"><SelectValue /></SelectTrigger>
                  <SelectContent>{MONTHS.map((m, i) => <SelectItem key={i + 1} value={String(i + 1)}>{m}</SelectItem>)}</SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label>السنة</Label>
                <Select value={txForm.year} onValueChange={(v) => setTxForm((f) => ({ ...f, year: v }))}>
                  <SelectTrigger dir="ltr"><SelectValue /></SelectTrigger>
                  <SelectContent>{YEAR_OPTIONS.map((y) => <SelectItem key={y} value={String(y)}>{y}</SelectItem>)}</SelectContent>
                </Select>
              </div>
            </div>
            <div className="space-y-1.5">
              <Label>التاريخ</Label>
              <Input type="date" value={txForm.date} onChange={(e) => setTxForm((f) => ({ ...f, date: e.target.value }))} dir="ltr" />
            </div>
          </div>
          <DialogFooter className="gap-2">
            <Button variant="outline" onClick={() => { setShowAddTx(false); setEditTx(null); setTxForm(emptyTxForm); }}>إلغاء</Button>
            <Button onClick={handleSaveTx} disabled={createTxMut.isPending || updateTxMut.isPending} className="bg-violet-600 hover:bg-violet-700 text-white gap-1">
              {(createTxMut.isPending || updateTxMut.isPending) && <Loader2 className="h-4 w-4 animate-spin" />}
              {editTx ? "حفظ التعديلات" : "تسجيل"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ── Delete Employee Confirm ─────────────────────────────────────────── */}
      <AlertDialog open={!!deleteEmpId} onOpenChange={(o) => { if (!o) setDeleteEmpId(null); }}>
        <AlertDialogContent dir="rtl">
          <AlertDialogHeader>
            <AlertDialogTitle>حذف الموظف</AlertDialogTitle>
            <AlertDialogDescription>سيتم حذف الموظف وجميع حركاته. هذا الإجراء لا يمكن التراجع عنه.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter className="flex-row-reverse gap-2">
            <AlertDialogCancel>إلغاء</AlertDialogCancel>
            <AlertDialogAction onClick={() => deleteEmpId && deleteEmpMut.mutate(deleteEmpId)} className="bg-destructive text-white gap-1">
              {deleteEmpMut.isPending && <Loader2 className="h-4 w-4 animate-spin" />}
              <Trash2 className="h-4 w-4" />حذف
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* ── Delete Transaction Confirm ──────────────────────────────────────── */}
      <AlertDialog open={!!deleteTxId} onOpenChange={(o) => { if (!o) setDeleteTxId(null); }}>
        <AlertDialogContent dir="rtl">
          <AlertDialogHeader>
            <AlertDialogTitle>حذف الحركة</AlertDialogTitle>
            <AlertDialogDescription>هل أنت متأكد من حذف هذه الحركة؟</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter className="flex-row-reverse gap-2">
            <AlertDialogCancel>إلغاء</AlertDialogCancel>
            <AlertDialogAction onClick={() => deleteTxId && deleteTxMut.mutate(deleteTxId)} className="bg-destructive text-white">
              {deleteTxMut.isPending && <Loader2 className="h-4 w-4 animate-spin" />}حذف
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
