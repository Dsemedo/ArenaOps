import { ReactNode } from "react";
import { BrandLogo } from "./brand-logo";

export function Button({
  children,
  variant = "primary",
  className = "",
  type = "button",
  disabled,
  onClick,
  formAction,
}: {
  children: ReactNode;
  variant?: "primary" | "secondary" | "ghost" | "danger" | "lime";
  className?: string;
  type?: "button" | "submit" | "reset";
  disabled?: boolean;
  onClick?: () => void;
  formAction?: (formData: FormData) => void | Promise<void>;
}) {
  const base =
    "inline-flex items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-sm font-semibold transition active:scale-[0.98] disabled:opacity-50 disabled:pointer-events-none";
  const variants: Record<string, string> = {
    primary: "bg-turf text-on-turf hover:bg-turf-deep",
    secondary: "bg-white text-ink border border-line hover:bg-lime-soft/60",
    ghost: "bg-transparent text-muted hover:text-ink hover:bg-white/50",
    danger: "bg-danger text-white hover:opacity-90",
    lime: "bg-lime text-turf-deep hover:bg-lime-soft",
  };
  return (
    <button
      type={type}
      disabled={disabled}
      onClick={onClick}
      formAction={formAction}
      className={`${base} ${variants[variant]} ${className}`}
    >
      {children}
    </button>
  );
}

export function FieldLabel({ label, required }: { label?: string; required?: boolean }) {
  if (!label) return null;
  return (
    <span className="text-sm font-medium text-ink">
      {label}
      {required ? (
        <span className="ml-0.5 text-danger" aria-hidden>
          *
        </span>
      ) : null}
    </span>
  );
}

export function Input({
  label,
  hint,
  className = "",
  required,
  ...props
}: React.InputHTMLAttributes<HTMLInputElement> & {
  label?: string;
  hint?: string;
}) {
  return (
    <label className={`block space-y-1.5 ${className}`}>
      <FieldLabel label={label} required={required} />
      <input
        {...props}
        required={required}
        className="w-full rounded-xl border border-line bg-white px-3.5 py-2.5 text-sm text-ink outline-none transition focus:border-turf focus:ring-2 focus:ring-turf/20"
      />
      {hint && <span className="block text-xs text-muted">{hint}</span>}
    </label>
  );
}

export function Select({
  label,
  hint,
  children,
  className = "",
  required,
  ...props
}: React.SelectHTMLAttributes<HTMLSelectElement> & {
  label?: string;
  hint?: string;
  children: ReactNode;
}) {
  return (
    <label className={`block space-y-1.5 ${className}`}>
      <FieldLabel label={label} required={required} />
      <select
        {...props}
        required={required}
        className="w-full rounded-xl border border-line bg-white px-3.5 py-2.5 text-sm text-ink outline-none transition focus:border-turf focus:ring-2 focus:ring-turf/20"
      >
        {children}
      </select>
      {hint && <span className="block text-xs text-muted">{hint}</span>}
    </label>
  );
}

export function Textarea({
  label,
  hint,
  className = "",
  required,
  ...props
}: React.TextareaHTMLAttributes<HTMLTextAreaElement> & {
  label?: string;
  hint?: string;
}) {
  return (
    <label className={`block space-y-1.5 ${className}`}>
      <FieldLabel label={label} required={required} />
      <textarea
        {...props}
        required={required}
        className="w-full rounded-xl border border-line bg-white px-3.5 py-2 text-sm text-ink outline-none transition focus:border-turf focus:ring-2 focus:ring-turf/20 min-h-[56px]"
      />
      {hint && <span className="block text-xs text-muted">{hint}</span>}
    </label>
  );
}

export function Card({
  children,
  className = "",
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <div className={`rounded-2xl border border-line bg-white/80 p-4 shadow-sm ${className}`}>
      {children}
    </div>
  );
}

export function Badge({
  children,
  tone = "default",
}: {
  children: ReactNode;
  tone?: "default" | "lime" | "muted" | "danger" | "warning";
}) {
  const tones = {
    default: "bg-turf/10 text-turf",
    lime: "bg-lime-soft text-turf-deep",
    muted: "bg-line/80 text-muted",
    danger: "bg-danger/10 text-danger",
    warning: "bg-amber-100 text-amber-800",
  };
  return (
    <span
      className={`inline-flex items-center rounded-md px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wide ${tones[tone]}`}
    >
      {children}
    </span>
  );
}

export function Brand({ size = "md" }: { size?: "sm" | "md" | "lg" }) {
  const sizes = {
    sm: { mark: "h-5 w-5", text: "text-xl" },
    md: { mark: "h-6 w-6", text: "text-2xl" },
    lg: { mark: "h-9 w-9", text: "text-4xl" },
  };
  return (
    <a href="/" aria-label="ArenaOps" className="inline-flex text-ink">
      <BrandLogo markClassName={sizes[size].mark} textClassName={sizes[size].text} />
    </a>
  );
}

export function Notice({
  children,
  tone = "info",
}: {
  children: ReactNode;
  tone?: "info" | "error" | "success";
}) {
  const tones = {
    info: "border-line bg-white/70 text-muted",
    error: "border-danger/30 bg-danger/10 text-danger",
    success: "border-turf/30 bg-turf/10 text-turf",
  };
  return (
    <div className={`rounded-xl border px-3.5 py-2.5 text-sm ${tones[tone]}`}>
      {children}
    </div>
  );
}
