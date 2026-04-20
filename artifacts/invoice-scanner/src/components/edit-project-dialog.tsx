import { useState } from "react";
import { useUpdateProject, getListProjectsQueryKey, getGetProjectQueryKey } from "@workspace/api-client-react";
import { useQueryClient } from "@tanstack/react-query";
import { useToast } from "@/hooks/use-toast";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter, DialogDescription } from "@/components/ui/dialog";
import { Pencil, Loader2, Building2, Briefcase, Hash, MapPin, Mail, Lock, Eye, EyeOff } from "lucide-react";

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
};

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
    setOpen(true);
  };

  const handleSave = () => {
    const body: Record<string, unknown> = {
      name: name.trim(),
      description: desc.trim() || null,
      color,
      businessType: businessType.trim() || null,
      trn: trn.trim() || null,
      address: address.trim() || null,
      email: email.trim() || null,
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

            {/* Color */}
            <div className="space-y-1.5">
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
            <div className="space-y-2 border-t pt-4">
              <Label className="flex items-center gap-1.5">
                <Lock className="h-3.5 w-3.5 text-amber-500" />
                كلمة مرور الشركة
              </Label>

              {project.hasPassword && (
                <div className="flex items-center gap-2 text-sm p-2 bg-amber-50 dark:bg-amber-950/30 rounded-md border border-amber-200 dark:border-amber-800">
                  <Lock className="h-3.5 w-3.5 text-amber-600 flex-shrink-0" />
                  <span className="text-amber-700 dark:text-amber-300">هذه الشركة محمية بكلمة مرور</span>
                </div>
              )}

              <div className="relative">
                <Input
                  type={showPassword ? "text" : "password"}
                  value={password}
                  onChange={(e) => { setPassword(e.target.value); setClearPassword(false); }}
                  disabled={clearPassword}
                  placeholder={project.hasPassword ? "أدخل كلمة مرور جديدة للتغيير" : "اتركها فارغة إذا لا تريد حماية"}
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

              {project.hasPassword && (
                <label className="flex items-center gap-2 cursor-pointer select-none text-sm text-destructive">
                  <input
                    type="checkbox"
                    checked={clearPassword}
                    onChange={(e) => { setClearPassword(e.target.checked); if (e.target.checked) setPassword(""); }}
                    className="rounded"
                  />
                  إزالة كلمة المرور (فتح الشركة للجميع)
                </label>
              )}

              {password && !clearPassword && (
                <p className="text-xs text-amber-600 flex items-center gap-1">
                  <Lock className="h-3 w-3" />
                  سيُطلب هذا الباسورد عند فتح الشركة
                </p>
              )}
            </div>
          </div>

          <DialogFooter className="gap-2">
            <Button variant="outline" onClick={() => setOpen(false)}>إلغاء</Button>
            <Button onClick={handleSave} disabled={!name.trim() || updateMutation.isPending} data-testid="button-confirm-edit-project">
              {updateMutation.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              حفظ التغييرات
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
