"use client";

import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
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
import { addDaysISO, formatCompactDateLabel, formatDateLabel, formatShortDate, todayISO } from "@/lib/time";
import { nationalHoliday } from "@/lib/holidays";

const WEEKDAYS = ["D", "S", "T", "Q", "Q", "S", "S"];

export function DateNav({
  slug,
  date,
  today: serverToday,
  tab,
  startDateTransition,
}: {
  slug: string;
  date: string;
  today?: string;
  tab?: string | null;
  startDateTransition?: (fn: () => void) => void;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLDivElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);
  const prev = addDaysISO(date, -1);
  const next = addDaysISO(date, 1);
  const today = serverToday ?? todayISO();
  const holiday = nationalHoliday(date);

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
      const target = e.target as Node;
      if (rootRef.current?.contains(target)) return;
      if (popoverRef.current?.contains(target)) return;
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

  const isToday = date === today;

  return (
    <div
      ref={rootRef}
      className="relative flex items-stretch justify-between gap-1 overflow-visible rounded-2xl border border-line bg-white/70 px-1 py-2 sm:gap-3 sm:px-3 sm:py-2.5 animate-fade-up"
    >
      <button
        type="button"
        onClick={() => navigate(prev)}
        className="shrink-0 self-center rounded-xl px-2.5 py-2 text-sm font-semibold text-turf hover:bg-lime-soft/70 sm:px-3"
        aria-label="Dia anterior"
      >
        <span className="sm:hidden">←</span>
        <span className="hidden sm:inline">← {formatShortDate(prev)}</span>
      </button>

      <div className="relative flex min-w-0 flex-1 flex-col items-center justify-center px-1 text-center">
        <div
          ref={triggerRef}
          role="button"
          tabIndex={0}
          aria-expanded={open}
          aria-label="Escolher data"
          onClick={() => setOpen((v) => !v)}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === " ") {
              e.preventDefault();
              setOpen((v) => !v);
            }
          }}
          className="w-full cursor-pointer rounded-xl px-1 py-1.5 transition hover:bg-lime-soft/60 active:scale-[0.99] sm:px-2"
        >
          <span
            className="text-sm font-bold text-ink sm:text-lg"
            style={{ display: "block", lineHeight: 1.4, paddingBottom: "0.15em" }}
          >
            <span className="sm:hidden">{formatCompactDateLabel(date)}</span>
            <span className="hidden sm:inline">{formatDateLabel(date)}</span>
          </span>
          {holiday && <span className="block text-xs font-semibold text-amber-700">Feriado · {holiday}</span>}
        </div>

        {!isToday && !open && (
          <button
            type="button"
            onClick={() => navigate(today)}
            className="mb-0.5 text-[11px] font-semibold text-turf hover:underline"
          >
            Ir para hoje
          </button>
        )}

        {open && (
          <DatePickerPopover
            popoverRef={popoverRef}
            anchorRef={triggerRef}
            selected={date}
            today={today}
            onSelect={goTo}
            onClose={() => setOpen(false)}
            showHolidays
          />
        )}
      </div>

      <button
        type="button"
        onClick={() => navigate(next)}
        className="shrink-0 self-center rounded-xl px-2.5 py-2 text-sm font-semibold text-turf hover:bg-lime-soft/70 sm:px-3"
        aria-label="Próximo dia"
      >
        <span className="sm:hidden">→</span>
        <span className="hidden sm:inline">{formatShortDate(next)} →</span>
      </button>
    </div>
  );
}

export function DatePickerPopover({
  popoverRef,
  anchorRef,
  selected,
  today,
  minDate,
  maxDate,
  onSelect,
  onClose,
  showHolidays = false,
}: {
  popoverRef: React.RefObject<HTMLDivElement | null>;
  anchorRef: React.RefObject<HTMLElement | null>;
  selected: string;
  today: string;
  minDate?: string;
  maxDate?: string;
  onSelect: (dateISO: string) => void;
  onClose: () => void;
  /** Marca os feriados nacionais (só aparece; não fecha o dia) */
  showHolidays?: boolean;
}) {
  const selectedDate = parseISO(selected);
  const [month, setMonth] = useState(() => startOfMonth(selectedDate));
  const canGoPrevMonth = !minDate || format(month, "yyyy-MM") > minDate.slice(0, 7);
  const canGoNextMonth = !maxDate || format(month, "yyyy-MM") < maxDate.slice(0, 7);
  const [mounted, setMounted] = useState(false);
  const [pos, setPos] = useState({ top: 0, left: 0 });

  const days = useMemo(() => {
    const start = startOfWeek(startOfMonth(month), { weekStartsOn: 0 });
    const end = endOfWeek(endOfMonth(month), { weekStartsOn: 0 });
    return eachDayOfInterval({ start, end });
  }, [month]);

  const monthLabel = format(month, "MMM yyyy", { locale: ptBR });

  useEffect(() => {
    setMounted(true);
    function updatePosition() {
      const el = anchorRef.current;
      if (!el) return;
      const r = el.getBoundingClientRect();
      setPos({ top: r.bottom + 8, left: r.left + r.width / 2 });
    }
    updatePosition();
    window.addEventListener("resize", updatePosition);
    window.addEventListener("scroll", updatePosition, true);
    return () => {
      window.removeEventListener("resize", updatePosition);
      window.removeEventListener("scroll", updatePosition, true);
    };
  }, [anchorRef]);

  if (!mounted) return null;

  return createPortal(
    <div
      ref={popoverRef}
      role="dialog"
      aria-label="Escolher data"
      style={{ top: pos.top, left: pos.left }}
      className="fixed z-[110] w-[17.5rem] -translate-x-1/2 rounded-2xl border border-line bg-white p-3 shadow-lg animate-fade-up"
    >
      <div className="mb-2 flex items-center justify-between gap-1">
        <button
          type="button"
          onClick={() => setMonth((m) => addMonths(m, -1))}
          disabled={!canGoPrevMonth}
          className="rounded-lg px-2 py-1 text-sm font-semibold text-turf hover:bg-lime-soft/70 disabled:invisible"
          aria-label="Mês anterior"
        >
          ←
        </button>
        <h3 className="font-display text-sm font-bold capitalize text-ink">{monthLabel}</h3>
        <button
          type="button"
          onClick={() => setMonth((m) => addMonths(m, 1))}
          disabled={!canGoNextMonth}
          className="rounded-lg px-2 py-1 text-sm font-semibold text-turf hover:bg-lime-soft/70 disabled:invisible"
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
          const outOfRange = (minDate && iso < minDate) || (maxDate && iso > maxDate);
          const holidayName = showHolidays ? nationalHoliday(iso) : null;
          return (
            <button
              key={iso}
              type="button"
              onClick={() => onSelect(iso)}
              disabled={!!outOfRange}
              title={holidayName ? `Feriado · ${holidayName}` : undefined}
              aria-label={holidayName ? `${format(day, "d")}, feriado: ${holidayName}` : undefined}
              className={[
                "relative h-8 rounded-lg text-xs font-semibold transition",
                outOfRange
                  ? "cursor-not-allowed text-muted/30"
                  : inMonth
                    ? "text-ink"
                    : "text-muted/35",
                outOfRange
                  ? ""
                  : isSelected
                    ? "bg-turf text-on-turf"
                    : isToday
                      ? "bg-lime-soft text-turf-deep"
                      : "hover:bg-lime-soft/60",
              ].join(" ")}
            >
              {format(day, "d")}
              {holidayName && (
                <span aria-hidden className="absolute bottom-1 left-1/2 h-1 w-1 -translate-x-1/2 rounded-full bg-amber-500" />
              )}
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
    </div>,
    document.body,
  );
}
