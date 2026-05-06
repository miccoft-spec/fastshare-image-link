import { useState } from "react";
import { useLocation } from "wouter";
import { useListProjects, useCreateProject, useDeleteProject, getListProjectsQueryKey } from "@workspace/api-client-react";
import { useQueryClient } from "@tanstack/react-query";
import { useToast } from "@/hooks/use-toast";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger } from "@/components/ui/alert-dialog";
import { Skeleton } from "@/components/ui/skeleton";
import { Plus, Building2, Trash2, ChevronRight, Receipt, Lock, Eye, EyeOff, Mail, MapPin, Hash, Briefcase, Pencil } from "lucide-react";
import { Loader2 } from "lucide-react";
import { EditProjectDialog } from "@/components/edit-project-dialog";

const PRESET_COLORS = [
  "#3b82f6", "#10b981", "#f59e0b", "#ef4444", "#8b5cf6",
  "#06b6d4", "#ec4899", "#f97316", "#14b8a6", "#6366f1",
];

const API_BASE = import.meta.env.BASE_URL?.replace(/\/$/, "") || "";

export default function Projects() {
  const [, setLocation] = useLocation();
  const { toast } = useToast();
  const queryClient = useQueryClient();

  /* ── Create dialog state ── */
  const [showCreate, setShowCreate] = useState(false);
  const [newName, setNewName] = useState("");
  const [newBusinessType, setNewBusinessType] = useState("");
  const [newTrn, setNewTrn] = useState("");
  const [newAddress, setNewAddress] = useState("");
  const [newEmail, setNewEmail] = useState("");
  const [newDesc, setNewDesc] = useState("");
  const [newColor, setNewColor] = useState(PRESET_COLORS[0]);
  const [newPassword, setNewPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);

  /* ── Password prompt state (open project) ── */
  const [promptProject, setPromptProject] = useState<{ id: number; name: string } | null>(null);
  const [promptInput, setPromptInput] = useState("");
  const [promptError, setPromptError] = useState("");
  const [promptLoading, setPromptLoading] = useState(false);
  const [showPromptPassword, setShowPromptPassword] = useState(false);

  /* ── Delete with password state ── */
  const [deleteTarget, setDeleteTarget] = useState<{ id: number; name: string; hasPassword: boolean } | null>(null);
  const [deletePasswordInput, setDeletePasswordInput] = useState("");
  const [deletePasswordError, setDeletePasswordError] = useState("");
  const [deletePasswordLoading, setDeletePasswordLoading] = useState(false);
  const [showDeletePasswordField, setShowDeletePasswordField] = useState(false);

  const { data, isLoading } = useListProjects(
    { query: { queryKey: getListProjectsQueryKey() } }
  );

  const createMutation = useCreateProject();
  const deleteMutation = useDeleteProject();

  const resetCreateForm = () => {
    setNewName(""); setNewBusinessType(""); setNewTrn(""); setNewAddress("");
    setNewEmail(""); setNewDesc(""); setNewColor(PRESET_COLORS[0]); setNewPassword(""); setShowPassword(false);
  };

  const handleCreate = () => {
    if (!newName.trim()) return;
    createMutation.mutate(
      {
        data: {
          name: newName.trim(),
          description: newDesc.trim() || null,
          color: newColor,
          // @ts-ignore — extra fields passed through body
          businessType: newBusinessType.trim() || null,
          trn: newTrn.trim() || null,
          address: newAddress.trim() || null,
          email: newEmail.trim() || null,
          password: newPassword.trim() || null,
        },
      },
      {
        onSuccess: () => {
          queryClient.invalidateQueries({ queryKey: getListProjectsQueryKey() });
          toast({ title: "تم إنشاء الشركة", description: `تم إنشاء "${newName}" بنجاح.` });
          setShowCreate(false);
          resetCreateForm();
        },
        onError: () => {
          toast({ title: "خطأ", description: "فشل إنشاء الشركة.", variant: "destructive" });
        },
      }
    );
  };

  const handleDelete = (id: number, name: string) => {
    deleteMutation.mutate(
      { id },
      {
        onSuccess: () => {
          queryClient.invalidateQueries({ queryKey: getListProjectsQueryKey() });
          toast({ title: "تم الحذف", description: `تم حذف "${name}".` });
        },
        onError: () => {
          toast({ title: "خطأ", description: "فشل حذف الشركة.", variant: "destructive" });
        },
      }
    );
  };

  /* ── Delete with password ── */
  const openDeleteDialog = (p: { id: number; name: string; hasPassword?: boolean }) => {
    setDeleteTarget({ id: p.id, name: p.name, hasPassword: !!p.hasPassword });
    setDeletePasswordInput("");
    setDeletePasswordError("");
    setShowDeletePasswordField(false);
  };

  const handleDeleteWithPassword = async () => {
    if (!deleteTarget) return;
    if (deleteTarget.hasPassword) {
      if (!deletePasswordInput.trim()) {
        setDeletePasswordError("يرجى إدخال كلمة المرور");
        return;
      }
      setDeletePasswordLoading(true);
      setDeletePasswordError("");
      try {
        const res = await fetch(`${API_BASE}/api/projects/${deleteTarget.id}/verify-password`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ password: deletePasswordInput }),
        });
        const data = await res.json();
        if (!data.success) {
          setDeletePasswordError("كلمة المرور غير صحيحة");
          setDeletePasswordLoading(false);
          return;
        }
      } catch {
        setDeletePasswordError("حدث خطأ، حاول مجدداً");
        setDeletePasswordLoading(false);
        return;
      }
      setDeletePasswordLoading(false);
    }
    handleDelete(deleteTarget.id, deleteTarget.name);
    setDeleteTarget(null);
  };

  /* ── Navigate to project (with password check if needed) ── */
  const handleProjectClick = (project: { id: number; name: string; hasPassword?: boolean }) => {
    if (project.hasPassword) {
      setPromptProject({ id: project.id, name: project.name });
      setPromptInput("");
      setPromptError("");
      setShowPromptPassword(false);
    } else {
      setLocation(`/projects/${project.id}`);
    }
  };

  const handleVerifyPassword = async () => {
    if (!promptProject) return;
    setPromptLoading(true);
    setPromptError("");
    try {
      const res = await fetch(`${API_BASE}/api/projects/${promptProject.id}/verify-password`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password: promptInput }),
      });
      const data = await res.json();
      if (data.success) {
        setPromptProject(null);
        setLocation(`/projects/${promptProject.id}`);
      } else {
        setPromptError("كلمة المرور غير صحيحة");
      }
    } catch {
      setPromptError("حدث خطأ، حاول مجدداً");
    } finally {
      setPromptLoading(false);
    }
  };

  return (
    <div className="space-y-6 max-w-5xl mx-auto">
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold tracking-tight text-slate-900 dark:text-slate-50">الشركات</h1>
          <p className="text-muted-foreground mt-1">كل شركة لها ملف فواتير مستقل بترقيم خاص لكل سنة</p>
        </div>
        <Button onClick={() => setShowCreate(true)} data-testid="button-create-project">
          <Plus className="h-4 w-4 mr-2" />
          شركة جديدة
        </Button>
      </div>

      {isLoading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {[...Array(3)].map((_, i) => <Skeleton key={i} className="h-40 rounded-xl" />)}
        </div>
      ) : data?.projects && data.projects.length > 0 ? (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {data.projects.map((project) => {
            const p = project as typeof project & { hasPassword?: boolean; trn?: string | null; businessType?: string | null };
            return (
              <Card
                key={p.id}
                className="group cursor-pointer hover:shadow-md transition-all border hover:border-primary/30"
                onClick={() => handleProjectClick(p)}
                data-testid={`card-project-${p.id}`}
              >
                <CardHeader className="pb-3">
                  <div className="flex items-start justify-between">
                    <div className="flex items-center gap-3">
                      <div
                        className="w-10 h-10 rounded-lg flex items-center justify-center flex-shrink-0"
                        style={{ backgroundColor: p.color + "20", border: `2px solid ${p.color}40` }}
                      >
                        <Building2 className="h-5 w-5" style={{ color: p.color }} />
                      </div>
                      <div>
                        <div className="flex items-center gap-1.5">
                          <CardTitle className="text-base leading-tight" dir="auto">{p.name}</CardTitle>
                          {p.hasPassword && <Lock className="h-3 w-3 text-amber-500 flex-shrink-0" />}
                        </div>
                        {(p as { businessType?: string | null }).businessType && (
                          <CardDescription className="text-xs mt-0.5" dir="auto">
                            {(p as { businessType?: string | null }).businessType}
                          </CardDescription>
                        )}
                        {p.description && !(p as { businessType?: string | null }).businessType && (
                          <CardDescription className="text-xs mt-0.5 line-clamp-2" dir="auto">
                            {p.description}
                          </CardDescription>
                        )}
                      </div>
                    </div>
                    <div className="flex items-center gap-1 opacity-0 group-hover:opacity-100" onClick={(e) => e.stopPropagation()}>
                      <EditProjectDialog
                        project={p as { id: number; name: string; description?: string | null; color: string; businessType?: string | null; trn?: string | null; address?: string | null; email?: string | null; hasPassword?: boolean }}
                        trigger={
                          <Button variant="ghost" size="icon" className="h-7 w-7 text-muted-foreground hover:text-foreground" data-testid={`button-edit-project-${p.id}`}>
                            <Pencil className="h-3.5 w-3.5" />
                          </Button>
                        }
                      />
                    <Button
                      variant="ghost" size="icon"
                      className="h-7 w-7 text-muted-foreground hover:text-destructive"
                      data-testid={`button-delete-project-${p.id}`}
                      onClick={(e) => { e.stopPropagation(); openDeleteDialog(p); }}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </Button>
                    </div>
                  </div>
                </CardHeader>
                <CardContent>
                  <div className="flex items-center justify-between text-sm text-muted-foreground">
                    <div className="flex items-center gap-4">
                      <div className="flex items-center gap-1.5">
                        <Receipt className="h-3.5 w-3.5" />
                        <span>{p.invoiceCount} فاتورة</span>
                      </div>
                      <div className="font-medium text-foreground">
                        {p.totalAmount.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} AED
                      </div>
                    </div>
                    <ChevronRight className="h-4 w-4 group-hover:translate-x-0.5 transition-transform" />
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>
      ) : (
        <Card className="border-dashed">
          <CardContent className="flex flex-col items-center justify-center py-16 text-center">
            <div className="p-4 bg-muted rounded-full mb-4">
              <Building2 className="h-10 w-10 text-muted-foreground" />
            </div>
            <h3 className="text-lg font-semibold mb-2">لا توجد شركات بعد</h3>
            <p className="text-muted-foreground text-sm mb-6 max-w-sm">
              أنشئ شركة لكل جهة — كل شركة لها ملف فواتير مستقل وترقيم خاص لكل سنة.
            </p>
            <Button onClick={() => setShowCreate(true)}>
              <Plus className="h-4 w-4 mr-2" />
              أنشئ شركتك الأولى
            </Button>
          </CardContent>
        </Card>
      )}

      {/* ── Create Company Dialog ── */}
      <Dialog open={showCreate} onOpenChange={(o) => { setShowCreate(o); if (!o) resetCreateForm(); }}>
        <DialogContent className="sm:max-w-lg max-h-[90vh] overflow-y-auto" dir="rtl">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Building2 className="h-5 w-5" />
              شركة جديدة
            </DialogTitle>
          </DialogHeader>

          <div className="space-y-4 py-2">
            {/* Name */}
            <div className="space-y-1.5">
              <Label htmlFor="project-name" className="flex items-center gap-1.5">
                <Building2 className="h-3.5 w-3.5 text-muted-foreground" />
                اسم الشركة *
              </Label>
              <Input
                id="project-name"
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder="مثال: شركة الطريق للتجارة"
                dir="auto"
                data-testid="input-project-name"
              />
            </div>

            {/* Business Type */}
            <div className="space-y-1.5">
              <Label htmlFor="business-type" className="flex items-center gap-1.5">
                <Briefcase className="h-3.5 w-3.5 text-muted-foreground" />
                طبيعة العمل
              </Label>
              <Input
                id="business-type"
                value={newBusinessType}
                onChange={(e) => setNewBusinessType(e.target.value)}
                placeholder="مثال: تجارة عامة، مقاولات، خدمات..."
                dir="auto"
              />
            </div>

            {/* TRN */}
            <div className="space-y-1.5">
              <Label htmlFor="trn" className="flex items-center gap-1.5">
                <Hash className="h-3.5 w-3.5 text-muted-foreground" />
                الرقم الضريبي (TRN)
              </Label>
              <Input
                id="trn"
                value={newTrn}
                onChange={(e) => setNewTrn(e.target.value)}
                placeholder="100123456700003"
                dir="ltr"
              />
            </div>

            {/* Address */}
            <div className="space-y-1.5">
              <Label htmlFor="address" className="flex items-center gap-1.5">
                <MapPin className="h-3.5 w-3.5 text-muted-foreground" />
                العنوان
              </Label>
              <Textarea
                id="address"
                value={newAddress}
                onChange={(e) => setNewAddress(e.target.value)}
                placeholder="المدينة، الإمارة، الدولة"
                dir="auto"
                rows={2}
              />
            </div>

            {/* Email */}
            <div className="space-y-1.5">
              <Label htmlFor="email" className="flex items-center gap-1.5">
                <Mail className="h-3.5 w-3.5 text-muted-foreground" />
                البريد الإلكتروني
              </Label>
              <Input
                id="email"
                type="email"
                value={newEmail}
                onChange={(e) => setNewEmail(e.target.value)}
                placeholder="info@company.ae"
                dir="ltr"
              />
            </div>

            {/* Description */}
            <div className="space-y-1.5">
              <Label htmlFor="project-desc">ملاحظات (اختياري)</Label>
              <Textarea
                id="project-desc"
                value={newDesc}
                onChange={(e) => setNewDesc(e.target.value)}
                placeholder="أي ملاحظات إضافية..."
                dir="auto"
                rows={2}
              />
            </div>

            {/* Color */}
            <div className="space-y-1.5">
              <Label>لون الشركة</Label>
              <div className="flex gap-2 flex-wrap">
                {PRESET_COLORS.map((c) => (
                  <button
                    key={c}
                    type="button"
                    onClick={() => setNewColor(c)}
                    className={`w-8 h-8 rounded-full border-2 transition-all ${newColor === c ? "border-foreground scale-110" : "border-transparent"}`}
                    style={{ backgroundColor: c }}
                  />
                ))}
              </div>
            </div>

            {/* Password */}
            <div className="space-y-1.5 border-t pt-4">
              <Label htmlFor="password" className="flex items-center gap-1.5">
                <Lock className="h-3.5 w-3.5 text-amber-500" />
                كلمة مرور الشركة
                <span className="text-xs text-muted-foreground font-normal">(اختياري — لحماية الملف)</span>
              </Label>
              <div className="relative">
                <Input
                  id="password"
                  type={showPassword ? "text" : "password"}
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder="اتركها فارغة إذا لا تريد حماية"
                  className="pl-10"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword(!showPassword)}
                  className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                >
                  {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
              {newPassword && (
                <p className="text-xs text-amber-600 flex items-center gap-1">
                  <Lock className="h-3 w-3" />
                  سيُطلب هذا الباسورد عند فتح الشركة
                </p>
              )}
            </div>
          </div>

          <DialogFooter className="gap-2">
            <Button variant="outline" onClick={() => { setShowCreate(false); resetCreateForm(); }}>إلغاء</Button>
            <Button
              onClick={handleCreate}
              disabled={!newName.trim() || createMutation.isPending}
              data-testid="button-confirm-create-project"
            >
              {createMutation.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              إنشاء الشركة
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ── Password Prompt Dialog ── */}
      <Dialog open={!!promptProject} onOpenChange={(o) => { if (!o) setPromptProject(null); }}>
        <DialogContent className="sm:max-w-sm" dir="rtl">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Lock className="h-5 w-5 text-amber-500" />
              شركة محمية بكلمة مرور
            </DialogTitle>
          </DialogHeader>
          <div className="space-y-3 py-2">
            <p className="text-sm text-muted-foreground">
              أدخل كلمة مرور شركة <strong>"{promptProject?.name}"</strong> للمتابعة
            </p>
            <div className="relative">
              <Input
                type={showPromptPassword ? "text" : "password"}
                value={promptInput}
                onChange={(e) => { setPromptInput(e.target.value); setPromptError(""); }}
                placeholder="كلمة المرور"
                className={`pl-10 ${promptError ? "border-destructive" : ""}`}
                onKeyDown={(e) => e.key === "Enter" && handleVerifyPassword()}
                autoFocus
              />
              <button
                type="button"
                onClick={() => setShowPromptPassword(!showPromptPassword)}
                className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
              >
                {showPromptPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
            {promptError && <p className="text-xs text-destructive">{promptError}</p>}
          </div>
          <DialogFooter className="gap-2">
            <Button variant="outline" onClick={() => setPromptProject(null)}>إلغاء</Button>
            <Button onClick={handleVerifyPassword} disabled={!promptInput || promptLoading}>
              {promptLoading && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              دخول
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ── Delete Company Dialog (with password if protected) ── */}
      <Dialog open={!!deleteTarget} onOpenChange={(o) => { if (!o) setDeleteTarget(null); }}>
        <DialogContent className="sm:max-w-sm" dir="rtl">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-destructive">
              <Trash2 className="h-5 w-5" />
              حذف الشركة
            </DialogTitle>
          </DialogHeader>
          <div className="space-y-3 py-2">
            <p className="text-sm text-muted-foreground">
              إذا ضغط على تأكيد ستفقد كل البيانات المحفوظة لشركة <strong>"{deleteTarget?.name}"</strong>. هل أنت متأكد من الحذف؟
            </p>
            {deleteTarget?.hasPassword && (
              <div className="space-y-2 pt-1">
                <p className="text-sm font-medium flex items-center gap-1.5">
                  <Lock className="h-3.5 w-3.5 text-amber-500" />
                  هذه الشركة محمية — أدخل كلمة المرور لتأكيد الحذف
                </p>
                <div className="relative">
                  <Input
                    type={showDeletePasswordField ? "text" : "password"}
                    value={deletePasswordInput}
                    onChange={(e) => { setDeletePasswordInput(e.target.value); setDeletePasswordError(""); }}
                    placeholder="كلمة المرور"
                    className={`pl-10 ${deletePasswordError ? "border-destructive" : ""}`}
                    onKeyDown={(e) => e.key === "Enter" && handleDeleteWithPassword()}
                    autoFocus
                  />
                  <button
                    type="button"
                    onClick={() => setShowDeletePasswordField(!showDeletePasswordField)}
                    className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                  >
                    {showDeletePasswordField ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
                {deletePasswordError && <p className="text-xs text-destructive">{deletePasswordError}</p>}
              </div>
            )}
          </div>
          <DialogFooter className="gap-2">
            <Button variant="outline" onClick={() => setDeleteTarget(null)}>إلغاء</Button>
            <Button
              variant="destructive"
              onClick={handleDeleteWithPassword}
              disabled={deletePasswordLoading || (!!deleteTarget?.hasPassword && !deletePasswordInput)}
            >
              {deletePasswordLoading && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              حذف الشركة
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
