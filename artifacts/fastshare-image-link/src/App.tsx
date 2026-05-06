/// <reference types="vite/client" />
import { ChangeEvent, FormEvent, useEffect, useMemo, useState } from "react";

const SUPPORTED_TYPES = ["image/png", "image/jpeg", "image/jpg"];

type UploadState = "idle" | "uploading" | "done";

const qrCodeFor = (value: string | null) =>
  value
    ? `https://api.qrserver.com/v1/create-qr-code/?size=220x220&margin=1&data=${encodeURIComponent(
        value,
      )}`
    : null;

const ensureShareLink = (imageUrl: string) => {
  const origin = typeof window !== "undefined" ? window.location.origin : "";
  const base = origin || "";
  return `${base}/?img=${encodeURIComponent(imageUrl)}`;
};

function ShareCanvas({ imageUrl }: { imageUrl: string }) {
  const [copyFeedback, setCopyFeedback] = useState("");
  const sharePageLink =
    typeof window !== "undefined"
      ? window.location.href
      : `/?img=${encodeURIComponent(imageUrl)}`;
  const qrSrc = qrCodeFor(sharePageLink);

  const handleCopyLink = async () => {
    try {
      await navigator.clipboard.writeText(sharePageLink);
      setCopyFeedback("تم نسخ الرابط بنجاح");
    } catch (error) {
      setCopyFeedback("حدث خطأ، يرجى نسخ الرابط يدوياً");
      console.error(error);
    }
  };

  return (
    <div className="min-h-screen w-full bg-slate-950 text-white">
      <div className="mx-auto flex max-w-5xl flex-col gap-8 px-6 py-12 sm:px-10">
        <header className="space-y-2 text-center">
          <p className="text-xs uppercase tracking-[0.3em] text-slate-400">
            رابط مباشر للصورة
          </p>
          <h1 className="text-3xl font-semibold text-white md:text-4xl">
            عرض سلس بدون تحميل معقد
          </h1>
          <p className="text-sm text-slate-400 md:text-base">
            تصل الصورة مباشرة، وتظل سريعة على أي جهاز دون حشو زمني. اقرأ QR أو
            انسخ الرابط.
          </p>
        </header>

        <div className="rounded-3xl border border-white/10 bg-gradient-to-b from-slate-900/60 to-slate-900/90 p-6 shadow-2xl shadow-black/40">
          <div className="relative isolate overflow-hidden rounded-2xl bg-slate-900/60 shadow-xl">
            <img
              src={imageUrl}
              alt="Shared content"
              className="h-[320px] w-full object-cover object-center"
              loading="lazy"
            />
            <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-slate-950/70 via-transparent to-transparent" />
            <div className="absolute bottom-0 left-0 right-0 px-6 py-4 text-sm text-white/70">
              عرض مُحسّن لجميع الشاشات.
            </div>
          </div>
        </div>

        <div className="grid gap-6 rounded-3xl border border-white/10 bg-white/5 p-6 text-slate-200 shadow-lg shadow-black/30 md:grid-cols-2">
          <div className="space-y-3">
            <p>الرابط العام</p>
            <p className="break-words text-sm text-slate-300">{sharePageLink}</p>
            <div className="flex flex-wrap gap-2">
              <button
                onClick={handleCopyLink}
                className="rounded-full bg-white/90 px-4 py-2 text-sm font-semibold text-slate-900 transition hover:bg-white"
              >
                نسخ الرابط
              </button>
              <a
                href="/"
                className="rounded-full border border-white/20 px-4 py-2 text-sm font-semibold text-white transition hover:border-white"
              >
                رفع صورة جديدة
              </a>
            </div>
            {copyFeedback && (
              <p className="text-xs text-emerald-300">{copyFeedback}</p>
            )}
          </div>

          <div className="flex flex-col items-center gap-3">
            {qrSrc && (
              <img
                src={qrSrc}
                alt="QR code"
                className="h-48 w-48 rounded-xl border border-white/10"
              />
            )}
            <p className="text-xs text-slate-400">
              امسح رمز الـ QR لفتح الصورة على هاتفك.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}

export default function App() {
  const searchParams =
    typeof window !== "undefined"
      ? new URLSearchParams(window.location.search)
      : new URLSearchParams();
  const sharedImageParam = searchParams.get("img");

  if (sharedImageParam) {
    return <ShareCanvas imageUrl={sharedImageParam} />;
  }

  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState("");
  const [uploadState, setUploadState] = useState<UploadState>("idle");
  const [statusMessage, setStatusMessage] = useState("");
  const [shareLink, setShareLink] = useState("");
  const [errorMessage, setErrorMessage] = useState("");
  const [copyFeedback, setCopyFeedback] = useState("");
  const imgbbKey = import.meta.env.VITE_IMGBB_KEY;

  useEffect(() => {
    return () => {
      if (previewUrl) {
        URL.revokeObjectURL(previewUrl);
      }
    };
  }, [previewUrl]);

  const qrSrc = useMemo(() => qrCodeFor(shareLink), [shareLink]);

  const handleFileChange = (event: ChangeEvent<HTMLInputElement>) => {
    setErrorMessage("");
    setStatusMessage("");
    setShareLink("");
    if (!event.target.files?.[0]) {
      setSelectedFile(null);
      setPreviewUrl("");
      return;
    }
    const file = event.target.files[0];
    if (!SUPPORTED_TYPES.includes(file.type)) {
      setErrorMessage("اختر صورة بصيغة PNG أو JPG أو JPEG فقط.");
      setSelectedFile(null);
      setPreviewUrl("");
      return;
    }
    setSelectedFile(file);
    setPreviewUrl(URL.createObjectURL(file));
  };

  const handleUpload = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!selectedFile) {
      setErrorMessage("اختر صورة قبل المتابعة.");
      return;
    }
    if (!imgbbKey) {
      setErrorMessage("يرجى تعيين المتغير VITE_IMGBB_KEY في بيئة المشروع.");
      return;
    }

    setUploadState("uploading");
    setStatusMessage("جارٍ رفع الصورة وحفظها على storage...");
    setErrorMessage("");
    setCopyFeedback("");

    try {
      const formData = new FormData();
      formData.append("image", selectedFile);
      const response = await fetch(
        `https://api.imgbb.com/1/upload?key=${imgbbKey}`,
        {
          method: "POST",
          body: formData,
        },
      );

      const payload = await response.json();
      if (!response.ok || !payload?.data?.url) {
        throw new Error(payload?.error?.message || "فشل الرفع، حاول مجدداً.");
      }

      const uploadedUrl = payload.data.url as string;
      const publicLink = ensureShareLink(uploadedUrl);
      setShareLink(publicLink);
      setStatusMessage("تم إنجاز الرابط، الصورة جاهزة للمشاركة.");
      setUploadState("done");
    } catch (error) {
      console.error(error);
      setErrorMessage(
        error instanceof Error
          ? error.message
          : "حدث خطأ غير متوقع أثناء حفظ الصورة.",
      );
      setStatusMessage("");
      setUploadState("idle");
    }
  };

  const handleCopyLink = async () => {
    if (!shareLink) {
      return;
    }
    try {
      await navigator.clipboard.writeText(shareLink);
      setCopyFeedback("تم نسخ الرابط! ✅");
    } catch (error) {
      setCopyFeedback("يتعذر النسخ تلقائياً، انسخ الرابط يدوياً.");
      console.error(error);
    }
  };

  const buttonDisabled = !selectedFile || uploadState === "uploading" || !imgbbKey;

  return (
    <div className="flex min-h-screen w-full flex-col bg-slate-950 text-white">
      <div className="mx-auto flex w-full max-w-6xl flex-col gap-10 px-4 py-10 sm:px-6 lg:px-8">
        <header className="space-y-3 text-center">
          <p className="text-xs uppercase tracking-[0.4em] text-slate-400">
            FastShare
          </p>
          <h1 className="text-3xl font-semibold leading-tight text-white sm:text-4xl">
            أنشئ رابطاً رئيسياً لصورتك في ثوانٍ.
          </h1>
          <p className="text-sm text-slate-300 sm:text-base">
            أصنع صفحة HTML خفيفة تلقائياً، انسخ الرابط، وشارك QR، ثم شاهد الصورة
            فوراً على أي جهاز.
          </p>
        </header>

        <section className="grid gap-6 lg:grid-cols-[1.1fr,0.9fr]">
          <div className="space-y-6 rounded-3xl border border-white/10 bg-gradient-to-br from-slate-900/80 to-slate-900/60 p-6 shadow-[0_25px_80px_rgba(15,23,42,0.55)]">
            <p className="text-sm font-semibold uppercase tracking-[0.3em] text-slate-400">
              1. ارفع الصورة
            </p>
            <form className="space-y-4" onSubmit={handleUpload}>
              <label className="relative block cursor-pointer rounded-2xl border-2 border-dashed border-white/40 bg-white/5 p-6 text-center transition hover:border-white/70">
                <input
                  type="file"
                  accept=".png,.jpg,.jpeg"
                  className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
                  onChange={handleFileChange}
                />
                <div className="space-y-2">
                  <p className="text-lg font-semibold text-white">
                    اسحب الصورة أو اخترها
                  </p>
                  <p className="text-sm text-slate-400">
                    مسموح PNG و JPG فقط، حتى 10 ميغابايت.
                  </p>
                  {selectedFile && (
                    <p className="text-xs text-emerald-300">
                      {selectedFile.name}
                    </p>
                  )}
                </div>
              </label>

              {errorMessage && <p className="text-sm text-rose-300">{errorMessage}</p>}

              <button
                type="submit"
                disabled={buttonDisabled}
                className="w-full rounded-2xl bg-gradient-to-r from-indigo-500 to-violet-500 px-6 py-3 text-sm font-semibold text-white transition disabled:cursor-not-allowed disabled:opacity-70"
              >
                {uploadState === "uploading"
                  ? "جارٍ رفع الصورة..."
                  : "إنشاء الرابط الآن"}
              </button>

              {!imgbbKey && (
                <p className="text-xs text-amber-300">
                  أضف المتغير VITE_IMGBB_KEY في ملف .env أو لوحة التحكم
                  (Vercel/Netlify) لكي تعمل التحميلات.
                </p>
              )}

              {statusMessage && (
                <p className="text-sm text-emerald-300">{statusMessage}</p>
              )}
            </form>

            <div className="grid gap-3 rounded-2xl bg-white/5 p-4 text-xs text-slate-300 sm:text-sm">
              <p>✅ تخزين على خدمة imgbb الآمنة.</p>
              <p>✅ إنشاء صفحة HTML خفيفة تعرض الصورة بكامل العرض.</p>
              <p>✅ روابط QR و "Copy Link" جاهزة للمشاركة.</p>
            </div>
          </div>

          <div className="space-y-6 rounded-3xl border border-white/10 bg-slate-900/60 p-6 shadow-[0_25px_60px_rgba(2,6,23,0.75)]">
            <p className="text-sm font-semibold uppercase tracking-[0.3em] text-slate-400">
              2. معاينة سريعة
            </p>
            <div className="h-[280px] w-full overflow-hidden rounded-2xl border border-white/10 bg-gradient-to-b from-slate-900 to-slate-950">
              {previewUrl ? (
                <img
                  src={previewUrl}
                  alt="معاينة الصورة"
                  className="h-full w-full object-cover object-center"
                />
              ) : (
                <div className="flex h-full flex-col items-center justify-center gap-2 text-center text-sm text-slate-500">
                  <p>لا توجد صورة حتى الآن.</p>
                  <p>اختر صورة وستظهر هنا في الوقت الحقيقي.</p>
                </div>
              )}
            </div>

            {shareLink && (
              <>
                <div className="space-y-2">
                  <p className="text-xs uppercase tracking-[0.3em] text-slate-400">
                    3. الرابط العام
                  </p>
                  <p className="break-words text-sm text-slate-100">{shareLink}</p>
                  <div className="flex flex-wrap gap-2">
                    <button
                      onClick={handleCopyLink}
                      className="rounded-full border border-white/30 bg-white/10 px-4 py-2 text-xs font-semibold uppercase tracking-wide text-white transition hover:border-white"
                    >
                      Copy Link
                    </button>
                    <a
                      href={shareLink}
                      target="_blank"
                      rel="noreferrer"
                      className="rounded-full border border-white/30 px-4 py-2 text-xs font-semibold uppercase tracking-wide text-white transition hover:border-white"
                    >
                      Open Public Page
                    </a>
                  </div>
                  {copyFeedback && (
                    <p className="text-xs text-emerald-300">{copyFeedback}</p>
                  )}
                </div>

                <div className="flex flex-col items-center gap-3 rounded-2xl border border-white/10 bg-slate-900/70 p-4">
                  <p className="text-xs uppercase tracking-[0.3em] text-slate-400">
                    QR Code
                  </p>
                  {qrSrc && (
                    <img src={qrSrc} alt="QR code link" className="h-32 w-32 rounded-xl" />
                  )}
                  <p className="text-[11px] text-slate-400">
                    امسحها من أي هاتف لمشاهدة الصورة فوراً.
                  </p>
                </div>
              </>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
