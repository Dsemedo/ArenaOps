"use client";

import { useEffect, useRef, useState } from "react";
import { DatePickerPopover } from "./date-nav";

/** Campo de data em dd/mm/aaaa com o calendário do app (o nativo segue o idioma do navegador). */
export function DateField({
  label,
  value,
  today,
  minDate,
  maxDate,
  name,
  hint,
  onChange,
}: {
  label: string;
  value: string;
  today: string;
  minDate?: string;
  maxDate?: string;
  /** Envia a data (yyyy-MM-dd) junto do formulário */
  name?: string;
  hint?: string;
  onChange: (dateISO: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);
  const shown = value.split("-").reverse().join("/");

  useEffect(() => {
    if (!open) return;
    function onPointerDown(e: PointerEvent) {
      const target = e.target as Node;
      if (triggerRef.current?.contains(target) || popoverRef.current?.contains(target)) return;
      setOpen(false);
    }
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") setOpen(false);
    }
    document.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <div className="space-y-1.5">
      <span className="block text-sm font-medium text-ink">{label}</span>
      <button
        ref={triggerRef}
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-haspopup="dialog"
        aria-label={`${label}: ${shown}`}
        className="w-full rounded-xl border border-line bg-white px-3.5 py-2.5 text-left text-sm tabular-nums text-ink outline-none transition hover:border-turf/40 focus:border-turf focus:ring-2 focus:ring-turf/20 disabled:opacity-60"
      >
        {shown}
      </button>
      {name && <input type="hidden" name={name} value={value} />}
      {hint && <span className="block text-xs text-muted">{hint}</span>}
      {open && (
        <DatePickerPopover
          popoverRef={popoverRef}
          anchorRef={triggerRef}
          selected={value}
          today={today}
          minDate={minDate}
          maxDate={maxDate}
          onSelect={(d) => {
            setOpen(false);
            onChange(d);
          }}
          onClose={() => setOpen(false)}
        />
      )}
    </div>
  );
}
