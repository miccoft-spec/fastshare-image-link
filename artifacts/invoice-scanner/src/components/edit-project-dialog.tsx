import { useState } from "react";
import { useUpdateProject, getListProjectsQueryKey, getGetProjectQueryKey, Project } from "@workspace/api-client-react";
import { useQueryClient } from "@tanstack/react-query";
import { useToast } from "@/hooks/use-toast";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Settings2, Loader2 } from "lucide-react";

const PRESET_COLORS = [
  "#3b82f6", "#10b981", "#f59e0b", "#ef4444", "#8b5cf6",
  "#06b6d4", "#ec4899", "#f97316", "#14b8a6", "#6366f1",
];

export function EditProjectDialog({ project }: { project: Project }) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState(project.name);
  const [desc, setDesc] = useState(project.description ?? "");
  const [color, setColor] = useState(project.color);
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const updateMutation = useUpdateProject();

  const handleSave = () => {
    updateMutation.mutate(
      { id: project.id, data: { name: name.trim(), description: desc.trim() || null, color } },
      {
        onSuccess: () => {
          queryClient.invalidateQueries({ queryKey: getListProjectsQueryKey() });
          queryClient.invalidateQueries({ queryKey: getGetProjectQueryKey(project.id) });
          toast({ title: "تم التحديث", description: "تم حفظ تغييرات المشروع." });
          setOpen(false);
        },
        onError: () => {
          toast({ title: "خطأ", description: "فشل تحديث المشروع.", variant: "destructive" });
        },
      }
    );
  };

  return (
    <>
      <Button variant="outline" size="sm" onClick={() => setOpen(true)} data-testid="button-edit-project">
        <Settings2 className="h-4 w-4 mr-2" />
        تعديل
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-md" dir="rtl">
          <DialogHeader>
            <DialogTitle>تعديل المشروع</DialogTitle>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <div className="space-y-1.5">
              <Label>اسم المشروع *</Label>
              <Input
                value={name}
                onChange={(e) => setName(e.target.value)}
                dir="auto"
                placeholder="اسم المشروع"
              />
            </div>
            <div className="space-y-1.5">
              <Label>وصف (اختياري)</Label>
              <Textarea
                value={desc}
                onChange={(e) => setDesc(e.target.value)}
                dir="auto"
                rows={2}
                placeholder="وصف مختصر"
              />
            </div>
            <div className="space-y-1.5">
              <Label>اللون</Label>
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
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)}>إلغاء</Button>
            <Button onClick={handleSave} disabled={!name.trim() || updateMutation.isPending}>
              {updateMutation.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              حفظ
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
