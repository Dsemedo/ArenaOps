/** Monograma da marca: “A” geométrico com um ponto no lugar da barra. Neutro para society e areia. */
export function MonogramMark({
  className = "",
  accent = "var(--ouro)",
}: {
  className?: string;
  accent?: string;
}) {
  return (
    <svg viewBox="0 0 32 32" aria-hidden className={className}>
      <path
        d="M5 28 L16 4 L27 28"
        fill="none"
        stroke="currentColor"
        strokeWidth="3.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle cx="16" cy="20.5" r="3" style={{ fill: accent }} />
    </svg>
  );
}

export function BrandLogo({
  className = "",
  markClassName = "h-6 w-6",
  textClassName = "text-xl",
}: {
  className?: string;
  markClassName?: string;
  textClassName?: string;
}) {
  return (
    <span className={`inline-flex items-center gap-2 ${className}`}>
      <MonogramMark className={markClassName} />
      <span className={`font-sans font-bold leading-none tracking-tight ${textClassName}`}>arenaops</span>
    </span>
  );
}
