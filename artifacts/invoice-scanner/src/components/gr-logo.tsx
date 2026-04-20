export function GRLogo({ size = 32 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 40 40"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
    >
      <rect width="40" height="40" rx="10" fill="#0F172A" />
      <rect x="4" y="4" width="32" height="32" rx="7" fill="#1E293B" />
      <path
        d="M20 36 L20 4"
        stroke="#334155"
        strokeWidth="1"
        strokeDasharray="2 3"
      />
      <text
        x="20"
        y="26"
        textAnchor="middle"
        fontFamily="'Inter', 'Arial', sans-serif"
        fontWeight="800"
        fontSize="16"
        letterSpacing="-0.5"
        fill="white"
      >
        GR
      </text>
      <rect x="8" y="30" width="10" height="2.5" rx="1.25" fill="#3B82F6" />
      <rect x="22" y="30" width="10" height="2.5" rx="1.25" fill="#3B82F6" />
    </svg>
  );
}

export function GRLogoFull({ className }: { className?: string }) {
  return (
    <div className={`flex items-center gap-2.5 ${className ?? ""}`}>
      <GRLogo size={34} />
      <div className="flex flex-col leading-none">
        <span className="text-base font-extrabold tracking-tight text-foreground">GR</span>
        <span className="text-[10px] text-muted-foreground font-medium tracking-widest uppercase">الطريق</span>
      </div>
    </div>
  );
}
