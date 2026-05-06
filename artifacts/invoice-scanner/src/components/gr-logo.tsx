import brandLogo from "@/assets/brand-logo.jpg";

export function GRLogo({ size = 32 }: { size?: number }) {
  return (
    <img
      src={brandLogo}
      alt="الطريق الذهبي"
      width={size}
      height={size}
      style={{ objectFit: "contain", borderRadius: "8px" }}
    />
  );
}

export function GRLogoFull({ className }: { className?: string }) {
  return (
    <div className={`flex items-center gap-2.5 ${className ?? ""}`}>
      <GRLogo size={36} />
      <div className="flex flex-col leading-none gap-0.5">
        <span className="text-sm font-extrabold tracking-tight text-foreground" style={{ color: "#0138FE" }}>
          الطريق الذهبي
        </span>
        <span className="text-[9px] text-muted-foreground font-medium tracking-wide">
          للمحاسبة والضريبة
        </span>
      </div>
    </div>
  );
}
