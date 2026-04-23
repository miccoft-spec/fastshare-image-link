import { useState, useRef } from "react";
import { useUpdateProject, getListProjectsQueryKey, getGetProjectQueryKey } from "@workspace/api-client-react";
import { useQueryClient } from "@tanstack/react-query";
import { useToast } from "@/hooks/use-toast";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter, DialogDescription } from "@/components/ui/dialog";
import { Pencil, Loader2, Building2, Briefcase, Hash, MapPin, Mail, Lock, Eye, EyeOff, Upload, X, ImageIcon, Stamp } from "lucide-react";

const PRESET_COLORS = [
  "#3b82f6", "#10b981", "#f59e0b", "#ef4444", "#8b5cf6",
  "#06b6d4", "#ec4899", "#f97316", "#14b8a6", "#6366f1",
];

type ProjectFull = {
  id: number;
  name: string;
  description?: string | null;
  color: string;
  businessType?: string | null;
  trn?: string | null;
  address?: string | null;
  email?: string | null;
  hasPassword?: boolean;
  logoUrl?: string | null;
  stampUrl?: string | null;
  signatureUrl?: string | null;
};

function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

function ImageUploadField({
  label,
  icon,
  value,
  onChange,
  onClear,
  accept = "image/png,image/jpeg,image/webp,image/svg+xml",
  previewSize = "h-20 w-20",
}: {
  label: string;
  icon: React.ReactNode;
  value: string | null;
  onChange: (base64: string) => void;
  onClear: () => void;
  accept?: string;
  previewSize?: string;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const handleFile = async (file: File) => {
    const base64 = await fileToBase64(file);
    onChange(base64);
  };
  return (
    <div className="space-y-2">
      <Label className="flex items-center gap-1.5">
        {icon}
        {label}
      </Label>
      {value ? (
        <div className="flex items-center gap-3">
          <img
            src={value}
            alt={label}
            className={`${previewSize} object-contain rounded-lg border bg-slate-50 p-1`}
          />
          <div className="flex flex-col gap-1.5">
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="gap-1.5 h-7 text-xs"
              onClick={() => inputRef.current?.click()}
            >
              <Upload className="h-3 w-3" />
              تغيير
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="gap-1.5 h-7 text-xs text-destructive border-destructive/40 hover:bg-destructive/5"
              onClick={onClear}
            >
              <X className="h-3 w-3" />
              حذف
            </Button>
          </div>
        </div>
      ) : (
        <button
          type="button"
          onClick={() => inputRef.current?.click()}
          className="flex flex-col items-center justify-center gap-2 w-full h-20 border-2 border-dashed border-slate-200 rounded-xl bg-slate-50 hover:bg-slate-100 hover:border-primary/40 transition-all text-slate-400 hover:text-primary text-xs"
        >
          <Upload className="h-5 w-5" />
          انقر لرفع {label}
        </button>
      )}
      <input
        ref={inputRef}
        type="file"
        accept={accept}
        className="hidden"
        onChange={(e) => { const f = e.target.files?.[0]; if (f) handleFile(f); e.target.value = ""; }}
      />
    </div>
  );
}

export function EditProjectDialog({ project, trigger }: { project: ProjectFull; trigger?: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState(project.name);
  const [desc, setDesc] = useState(project.description ?? "");
  const [color, setColor] = useState(project.color);
  const [businessType, setBusinessType] = useState(project.businessType ?? "");
  const [trn, setTrn] = useState(project.trn ?? "");
  const [address, setAddress] = useState(project.address ?? "");
  const [email, setEmail] = useState(project.email ?? "");
  const [password, setPassword] = useState("");
  const [clearPassword, setClearPassword] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [oldPassword, setOldPassword] = useState("");
  const [showOldPassword, setShowOldPassword] = useState(false);
  const [oldPasswordError, setOldPasswordError] = useState("");
  const [verifyingOld, setVerifyingOld] = useState(false);

  // Image state
  const [logoUrl, setLogoUrl] = useState<string | null>(project.logoUrl ?? null);
  const [stampUrl, setStampUrl] = useState<string | null>(project.stampUrl ?? null);
  const [signatureUrl, setSignatureUrl] = useState<string | null>(project.signatureUrl ?? null);

  const queryClient = useQueryClient();
  const { toast } = useToast();
  const updateMutation = useUpdateProject();

  const handleOpen = () => {
    setName(project.name);
    setDesc(project.description ?? "");
    setColor(project.color);
    setBusinessType(project.businessType ?? "");
    setTrn(project.trn ?? "");
    setAddress(project.address ?? "");
    setEmail(project.email ?? "");
    setPassword("");
    setClearPassword(false);
    setShowPassword(false);
    setOldPassword("");
    setShowOldPassword(false);
    setOldPasswordError("");
    setVerifyingOld(false);
    setLogoUrl(project.logoUrl ?? null);
    setStampUrl(project.stampUrl ?? null);
    setSignatureUrl(project.signatureUrl ?? null);
    setOpen(true);
  };

  const handleSave = async () => {
    const isChangingPassword = clearPassword || !!password.trim();

    /* If the company already has a password and user wants to change/remove it,
       verify the old password first */
    if (project.hasPassword && isChangingPassword) {
      if (!oldPassword.trim()) {
        setOldPasswordError("يرجى إدخال كلمة المرور الحالية أولاً");
        return;
      }
      setVerifyingOld(true);
      setOldPasswordError("");
      try {
        const res = await fetch(`/api/projects/${project.id}/verify-password`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ password: oldPassword.trim() }),
        });
        const data = await res.json();
        if (!data.success) {
          setOldPasswordError("كلمة المرور الحالية غير صحيحة");
          setVerifyingOld(false);
          return;
        }
      } catch {
        setOldPasswordError("حدث خطأ أثناء التحقق، حاول مرة أخرى");
        setVerifyingOld(false);
        return;
      }
      setVerifyingOld(false);
    }

    const body: Record<string, unknown> = {
      name: name.trim(),
      description: desc.trim() || null,
      color,
      businessType: businessType.trim() || null,
      trn: trn.trim() || null,
      address: address.trim() || null,
      email: email.trim() || null,
      logoUrl: logoUrl ?? null,
      stampUrl: stampUrl ?? null,
      signatureUrl: signatureUrl ?? null,
    };

    if (clearPassword) {
      body.password = null;
    } else if (password.trim()) {
      body.password = password.trim();
    }

    updateMutation.mutate(
      // @ts-ignore — extra fields passed through body
      { id: project.id, data: body },
      {
        onSuccess: () => {
          queryClient.invalidateQueries({ queryKey: getListProjectsQueryKey() });
          queryClient.invalidateQueries({ queryKey: getGetProjectQueryKey(project.id) });
          toast({ title: "تم التحديث", description: "تم حفظ تغييرات الشركة." });
          setOpen(false);
        },
        onError: () => {
          toast({ title: "خطأ", description: "فشل تحديث الشركة.", variant: "destructive" });
        },
      }
    );
  };

  return (
    <>
      <span onClick={handleOpen} className="cursor-pointer">
        {trigger ?? (
          <Button variant="outline" size="sm" data-testid="button-edit-project">
            <Pencil className="h-4 w-4 mr-2" />
            تعديل
          </Button>
        )}
      </span>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-lg max-h-[90vh] overflow-y-auto" dir="rtl">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Building2 className="h-5 w-5" />
              تعديل بيانات الشركة
            </DialogTitle>
            <DialogDescription>عدّل المعلومات ثم اضغط «حفظ»</DialogDescription>
          </DialogHeader>

          <div className="space-y-4 py-2">
            {/* Name */}
            <div className="space-y-1.5">
              <Label className="flex items-center gap-1.5">
                <Building2 className="h-3.5 w-3.5 text-muted-foreground" />
                اسم الشركة *
              </Label>
              <Input value={name} onChange={(e) => setName(e.target.value)} dir="auto" placeholder="اسم الشركة" />
            </div>

            {/* Business Type */}
            <div className="space-y-1.5">
              <Label className="flex items-center gap-1.5">
                <Briefcase className="h-3.5 w-3.5 text-muted-foreground" />
                طبيعة العمل
              </Label>
              <Input
                value={businessType}
                onChange={(e) => setBusinessType(e.target.value)}
                dir="auto"
                placeholder="مثال: تجارة عامة، مقاولات، خدمات..."
              />
            </div>

            {/* TRN */}
            <div className="space-y-1.5">
              <Label className="flex items-center gap-1.5">
                <Hash className="h-3.5 w-3.5 text-muted-foreground" />
                الرقم الضريبي (TRN)
              </Label>
              <Input
                value={trn}
                onChange={(e) => setTrn(e.target.value)}
                dir="ltr"
                placeholder="100123456700003"
              />
            </div>

            {/* Address */}
            <div className="space-y-1.5">
              <Label className="flex items-center gap-1.5">
                <MapPin className="h-3.5 w-3.5 text-muted-foreground" />
                العنوان
              </Label>
              <Textarea
                value={address}
                onChange={(e) => setAddress(e.target.value)}
                dir="auto"
                rows={2}
                placeholder="المدينة، الإمارة، الدولة"
              />
            </div>

            {/* Email */}
            <div className="space-y-1.5">
              <Label className="flex items-center gap-1.5">
                <Mail className="h-3.5 w-3.5 text-muted-foreground" />
                البريد الإلكتروني
              </Label>
              <Input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                dir="ltr"
                placeholder="info@company.ae"
              />
            </div>

            {/* Notes */}
            <div className="space-y-1.5">
              <Label>ملاحظات</Label>
              <Textarea
                value={desc}
                onChange={(e) => setDesc(e.target.value)}
                dir="auto"
                rows={2}
                placeholder="ملاحظات إضافية..."
              />
            </div>

            {/* ── Images Section ─────────────────────────────────────────── */}
            <div className="space-y-4 border-t pt-4">
              <p className="text-sm font-semibold flex items-center gap-2 text-foreground">
                <ImageIcon className="h-4 w-4 text-primary" />
                اللوجو والختم والتوقيع
              </p>
              <p className="text-xs text-muted-foreground -mt-2">
                هذه الصور ستظهر تلقائياً في الفواتير الصادرة عن هذه الشركة
              </p>

              {/* Logo */}
              <ImageUploadField
                label="اللوجو"
                icon={<ImageIcon className="h-3.5 w-3.5 text-muted-foreground" />}
                value={logoUrl}
                onChange={setLogoUrl}
                onClear={() => setLogoUrl(null)}
                previewSize="h-16 w-24"
              />

              {/* Stamp */}
              <ImageUploadField
                label="الختم"
                icon={<Stamp className="h-3.5 w-3.5 text-muted-foreground" />}
                value={stampUrl}
                onChange={setStampUrl}
                onClear={() => setStampUrl(null)}
              />

              {/* Signature */}
              <ImageUploadField
                label="التوقيع"
                icon={<Pencil className="h-3.5 w-3.5 text-muted-foreground" />}
                value={signatureUrl}
                onChange={setSignatureUrl}
                onClear={() => setSignatureUrl(null)}
                previewSize="h-12 w-32"
              />
            </div>

            {/* Color */}
            <div className="space-y-1.5 border-t pt-4">
              <Label>لون الشركة</Label>
              <div className="flex gap-2 flex-wrap">
                {PRESET_COLORS.map((c) => (
                  <button
                    key={c}
                    type="button"
                    onClick={() => setColor(c)}
                    className={`w-8 h-8 rounded-full border-2 transition-all ${color === c ? "border-foreground scale-110" : "border-transparent"}`}
                    style={{ backgroundColor: c }}
                  />
                ))}
              </div>
            </div>

            {/* Password section */}
            <div className="space-y-3 border-t pt-4">
              <Label className="flex items-center gap-1.5">
                <Lock className="h-3.5 w-3.5 text-amber-500" />
                كلمة مرور الشركة
              </Label>

              {project.hasPassword ? (
                <>
                  {/* Old password field — required when changing */}
                  <div className="space-y-1">
                    <Label className="text-xs text-muted-foreground">كلمة المرور الحالية</Label>
                    <div className="relative">
                      <Input
                        type={showOldPassword ? "text" : "password"}
                        value={oldPassword}
                        onChange={(e) => { setOldPassword(e.target.value); setOldPasswordError(""); }}
                        placeholder="أدخل كلمة المرور الحالية"
                        className={`pl-10 ${oldPasswordError ? "border-destructive focus-visible:ring-destructive" : ""}`}
                        disabled={verifyingOld || updateMutation.isPending}
                      />
                      <button
                        type="button"
                        onClick={() => setShowOldPassword(!showOldPassword)}
                        className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                      >
                        {showOldPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                      </button>
                    </div>
                    {oldPasswordError && (
                      <p className="text-xs text-destructive flex items-center gap-1">
                        <Lock className="h-3 w-3" />
                        {oldPasswordError}
                      </p>
                    )}
                  </div>

                  {/* New password field */}
                  <div className="space-y-1">
                    <Label className="text-xs text-muted-foreground">كلمة المرور الجديدة</Label>
                    <div className="relative">
                      <Input
                        type={showPassword ? "text" : "password"}
                        value={password}
                        onChange={(e) => { setPassword(e.target.value); setClearPassword(false); }}
                        disabled={clearPassword || verifyingOld || updateMutation.isPending}
                        placeholder="اتركها فارغة إذا لا تريد التغيير"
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
                    {password && !clearPassword && (
                      <p className="text-xs text-amber-600 flex items-center gap-1">
                        <Lock className="h-3 w-3" />
                        سيُطلب هذا الباسورد عند فتح الشركة
                      </p>
                    )}
                  </div>

                  <label className="flex items-center gap-2 cursor-pointer select-none text-sm text-destructive">
                    <input
                      type="checkbox"
                      checked={clearPassword}
                      onChange={(e) => { setClearPassword(e.target.checked); if (e.target.checked) setPassword(""); }}
                      className="rounded"
                      disabled={verifyingOld || updateMutation.isPending}
                    />
                    إزالة كلمة المرور (فتح الشركة للجميع)
                  </label>
                </>
              ) : (
                /* No existing password — just show new password field */
                <>
                  <div className="relative">
                    <Input
                      type={showPassword ? "text" : "password"}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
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
                  {password && (
                    <p className="text-xs text-amber-600 flex items-center gap-1">
                      <Lock className="h-3 w-3" />
                      سيُطلب هذا الباسورد عند فتح الشركة
                    </p>
                  )}
                </>
              )}
            </div>
          </div>

          <DialogFooter className="gap-2">
            <Button variant="outline" onClick={() => setOpen(false)}>إلغاء</Button>
            <Button onClick={handleSave} disabled={!name.trim() || updateMutation.isPending || verifyingOld} data-testid="button-confirm-edit-project">
              {(updateMutation.isPending || verifyingOld) && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              {verifyingOld ? "جاري التحقق..." : "حفظ التغييرات"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
