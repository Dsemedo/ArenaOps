"use client";

import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  addMonths,
  eachDayOfInterval,
  endOfMonth,
  endOfWeek,
  format,
  isSameDay,
  isSameMonth,
  parseISO,
  startOfMonth,
  startOfWeek,
} from "date-fns";
import { ptBR } from "date-fns/locale";
import { addDaysISO, formatDateLabel, formatShortDate, todayISO } from "@/lib/time";

const WEEKDAYS = ["D", "S", "T", "Q", "Q", "S", "S"];

export function DateNav({
  slug,
  date,
  tab,
  startDateTransition,
}: {
  slug: string;
  date: string;
  tab?: string | null;
  startDateTransition?: (fn: () => void) => void;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const prev = addDaysISO(date, -1);
  const next = addDaysISO(date, 1);
  const today = todayISO();

  function href(d: string) {
    const params = new URLSearchParams();
    params.set("date", d);
    if (tab) params.set("tab", tab);
    return `/a/${slug}/admin?${params.toString()}`;
  }

  function navigate(d: string) {
    const run = () => router.push(href(d), { scroll: false });
    if (startDateTransition) startDateTransition(run);
    else run();
  }

  function goTo(d: string) {
    setOpen(false);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(d) || d === date) return;
    navigate(d);
  }

  useEffect(() => {
    if (!open) return;
    function onPointerDown(e: PointerEvent) {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false);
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
    <div
      ref={rootRef}
      className="relative z-20 flex items-center justify-between gap-1 rounded-2xl border border-line bg-white/70 px-1.5 py-2.5 sm:gap-3 sm:px-3 animate-fade-up"
    >
      <button
        type="button"
        onClick={() => navigate(prev)}
        className="shrink-0 rounded-xl px-2 py-2 text-sm font-semibold text-turf hover:bg-lime-soft/70 sm:px-3"
        aria-label="Dia anterior"
      >
        <span className="sm:hidden">←</span>
        <span className="hidden sm:inline">← {formatShortDate(prev)}</span>
      </button>

      <div className="relative min-w-0 flex-1 px-1 text-center">
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          aria-expanded={open}
          className="mx-auto w-full max-w-full rounded-xl px-1 py-1 transition hover:bg-lime-soft/60 active:scale-[0.99] sm:px-2"
        >
          <p className="font-display text-base font-bold leading-snug text-ink sm:text-lg">
            {formatDateLabel(date)}
          </p>
          <p className="text-[11px] font-medium text-muted">Toque para escolher a data</p>
        </button>

        {date !== today && !open && (
          <div>
            <button
              type="button"
              onClick={() => navigate(today)}
              className="mt-0.5 inline-block text-[11px] font-semibold text-turf hover:underline"
            >
              Ir para hoje
            </button>
          </div>
        )}

        {open && (
          <DatePickerPopover
            selected={date}
            today={today}
            onSelect={goTo}
            onClose={() => setOpen(false)}
          />
        )}
      </div>

      <button
        type="button"
        onClick={() => navigate(next)}
        className="shrink-0 rounded-xl px-2 py-2 text-sm font-semibold text-turf hover:bg-lime-soft/70 sm:px-3"
        aria-label="Próximo dia"
      >
        <span className="sm:hidden">→</span>
        <span className="hidden sm:inline">{formatShortDate(next)} →</span>
      </button>
    </div>
  );
}

function DatePickerPopover({
  selected,
  today,
  onSelect,
  onClose,
}: {
  selected: string;
  today: string;
  onSelect: (dateISO: string) => void;
  onClose: () => void;
}) {
  const selectedDate = parseISO(selected);
  const [month, setMonth] = useState(() => startOfMonth(selectedDate));

  const days = useMemo(() => {
    const start = startOfWeek(startOfMonth(month), { weekStartsOn: 0 });
    const end = endOfWeek(endOfMonth(month), { weekStartsOn: 0 });
    return eachDayOfInterval({ start, end });
  }, [month]);

  const monthLabel = format(month, "MMM yyyy", { locale: ptBR });

  return (
    <div
      role="dialog"
      aria-label="Escolher data"
      className="absolute left-1/2 top-full z-30 mt-2 w-[17.5rem] -translate-x-1/2 rounded-2xl border border-line bg-white p-3 shadow-lg animate-fade-up"
    >
      <div className="mb-2 flex items-center justify-between gap-1">
        <button
          type="button"
          onClick={() => setMonth((m) => addMonths(m, -1))}
          className="rounded-lg px-2 py-1 text-sm font-semibold text-turf hover:bg-lime-soft/70"
          aria-label="Mês anterior"
        >
          ←
        </button>
        <h3 className="font-display text-sm font-bold capitalize text-ink">{monthLabel}</h3>
        <button
          type="button"
          onClick={() => setMonth((m) => addMonths(m, 1))}
          className="rounded-lg px-2 py-1 text-sm font-semibold text-turf hover:bg-lime-soft/70"
          aria-label="Próximo mês"
        >
          →
        </button>
      </div>

      <div className="mb-1 grid grid-cols-7 text-center text-[10px] font-semibold uppercase tracking-wide text-muted">
        {WEEKDAYS.map((d, i) => (
          <div key={`${d}-${i}`} className="py-0.5">
            {d}
          </div>
        ))}
      </div>

      <div className="grid grid-cols-7 gap-0.5">
        {days.map((day) => {
          const iso = format(day, "yyyy-MM-dd");
          const inMonth = isSameMonth(day, month);
          const isSelected = isSameDay(day, selectedDate);
          const isToday = iso === today;
          return (
            <button
              key={iso}
              type="button"
              onClick={() => onSelect(iso)}
              className={[
                "h-8 rounded-lg text-xs font-semibold transition",
                inMonth ? "text-ink" : "text-muted/35",
                isSelected
                  ? "bg-turf text-on-turf"
                  : isToday
                    ? "bg-lime-soft text-turf-deep"
                    : "hover:bg-lime-soft/60",
              ].join(" ")}
            >
              {format(day, "d")}
            </button>
          );
        })}
      </div>

      <div className="mt-2 flex items-center justify-between border-t border-line pt-2">
        <button
          type="button"
          onClick={() => onSelect(today)}
          className="rounded-lg px-2 py-1 text-xs font-semibold text-turf hover:bg-lime-soft/70"
        >
          Hoje
        </button>
        <button
          type="button"
          onClick={onClose}
          className="rounded-lg px-2 py-1 text-xs font-semibold text-muted hover:bg-sand"
        >
          Fechar
        </button>
      </div>
    </div>
  );
}
