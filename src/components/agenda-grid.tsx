"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { minuteToTime } from "@/lib/time";

/** Altura de uma hora na grade (px). */
const HOUR_PX = 64;
const SLOT_MINUTES = 30;

export type GridField = { id: string; name: string };
export type GridItem = { id: string; fieldId: string; startMinute: number; endMinute: number };
export type GridClosed = { fieldId: string; startMinute: number; endMinute: number; reason: string | null };

/**
 * Agenda em grade: espaços lado a lado e horários descendo. Só layout; o conteúdo de cada
 * marcação vem de `renderItem` (mesmas cores e etiquetas da lista).
 */
export function AgendaGrid<T extends GridItem>({
  fields,
  items,
  closed,
  openMinute,
  closeMinute,
  nowMinute,
  canCreate,
  renderItem,
  onItemClick,
  onSlotClick,
  surface = "white",
}: {
  /** Fundo do horário vazio: "sand" deixa as marcações mais destacadas */
  surface?: "white" | "sand";
  fields: GridField[];
  items: T[];
  closed: GridClosed[];
  openMinute: number;
  closeMinute: number;
  /** Minuto atual quando o dia exibido é hoje; null nos outros dias */
  nowMinute: number | null;
  canCreate: boolean;
  renderItem: (item: T, heightPx: number) => ReactNode;
  onItemClick: (item: T) => void;
  /** Toque num horário vazio (início arredondado para meia hora) */
  onSlotClick: (fieldId: string, minute: number) => void;
}) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const [hover, setHover] = useState<{ fieldId: string; minute: number } | null>(null);

  // A grade cobre o funcionamento do dia e qualquer marcação fora dele, em horas cheias.
  const start = Math.floor(Math.min(openMinute, ...items.map((i) => i.startMinute)) / 60) * 60;
  const end = Math.ceil(Math.max(closeMinute, ...items.map((i) => i.endMinute)) / 60) * 60;
  const px = (minute: number) => ((minute - start) / 60) * HOUR_PX;
  const height = px(end);
  const hours: number[] = [];
  for (let m = start; m < end; m += 60) hours.push(m);
  const showNow = nowMinute !== null && nowMinute >= start && nowMinute <= end;

  const firstItem = items.length ? Math.min(...items.map((i) => i.startMinute)) : null;
  const anchor = nowMinute !== null ? nowMinute - 60 : (firstItem ?? openMinute) - 30;
  useEffect(() => {
    if (scrollRef.current) scrollRef.current.scrollTop = Math.max(0, px(anchor));
    // Só ao trocar de dia/faixa: rolar a cada minuto atrapalharia quem está olhando outra hora.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [start, end, fields.length]);

  function minuteAt(e: React.MouseEvent<HTMLDivElement>) {
    const rect = e.currentTarget.getBoundingClientRect();
    const raw = start + ((e.clientY - rect.top) / HOUR_PX) * 60;
    return Math.floor(raw / SLOT_MINUTES) * SLOT_MINUTES;
  }

  function isBusy(fieldId: string, minute: number) {
    const inside = (r: { startMinute: number; endMinute: number }) => minute < r.endMinute && minute + SLOT_MINUTES > r.startMinute;
    return (
      minute < openMinute ||
      minute >= closeMinute ||
      items.some((i) => i.fieldId === fieldId && inside(i)) ||
      closed.some((c) => c.fieldId === fieldId && inside(c))
    );
  }

  // Colunas dividem a largura; abaixo do mínimo, a grade rola para o lado (horários ficam fixos).
  const minColumn = "5.75rem";
  const columns = `3.5rem repeat(${fields.length}, minmax(0, 1fr))`;
  const minWidth = `calc(3.5rem + ${fields.length} * ${minColumn})`;

  return (
    <div
      ref={scrollRef}
      className={`relative max-h-[calc(100dvh-14rem)] min-h-80 overflow-auto rounded-2xl border border-line ${
        surface === "sand" ? "bg-sand" : "bg-white/60"
      }`}
    >
      <div className="grid w-full" style={{ gridTemplateColumns: columns, minWidth }}>
        <div className="sticky left-0 top-0 z-30 border-b border-line bg-white" />
        {fields.map((f) => {
          const count = items.filter((i) => i.fieldId === f.id).length;
          return (
            <div
              key={f.id}
              className="sticky top-0 z-20 flex min-w-0 items-center gap-1.5 border-b border-l border-line bg-white px-2 py-2.5"
            >
              <span className="hidden h-2 w-2 shrink-0 rounded-full bg-lime sm:block" aria-hidden />
              <span className="line-clamp-2 break-words font-display text-xs font-bold leading-tight text-ink sm:text-sm">
                {f.name}
              </span>
              <span className="ml-auto hidden shrink-0 text-xs font-medium text-muted sm:inline" aria-label={`${count} marcações`}>
                {count}
              </span>
            </div>
          );
        })}

        <div className="sticky left-0 z-10 border-r border-line bg-sand" style={{ height }}>
          {hours.map((m) => (
            <div key={m} className="pr-1.5 pt-0.5 text-right text-[11px] tabular-nums text-muted" style={{ height: HOUR_PX }}>
              {minuteToTime(m)}
            </div>
          ))}
          {showNow && (
            <span
              className="absolute right-1 z-10 -translate-y-1/2 rounded-md bg-danger px-1 text-[10px] font-bold tabular-nums text-white"
              style={{ top: px(nowMinute!) }}
            >
              {minuteToTime(nowMinute!)}
            </span>
          )}
        </div>

        {fields.map((f) => (
          <div
            key={f.id}
            className={`relative border-l border-line ${canCreate ? "cursor-pointer" : ""}`}
            style={{
              height,
              backgroundImage: `repeating-linear-gradient(to bottom, transparent 0 ${HOUR_PX - 1}px, var(--line) ${HOUR_PX - 1}px ${HOUR_PX}px)`,
            }}
            onMouseMove={(e) => {
              if (!canCreate) return;
              const minute = minuteAt(e);
              setHover(isBusy(f.id, minute) ? null : { fieldId: f.id, minute });
            }}
            onMouseLeave={() => setHover(null)}
            onClick={(e) => {
              if (!canCreate) return;
              const minute = minuteAt(e);
              if (!isBusy(f.id, minute)) onSlotClick(f.id, minute);
            }}
          >
            {openMinute > start && (
              <div
                className={`absolute inset-x-0 top-0 ${surface === "sand" ? "bg-line/50" : "bg-sand/80"}`}
                style={{ height: px(openMinute) }}
                aria-hidden
              />
            )}
            {closeMinute < end && (
              <div
                className={`absolute inset-x-0 bottom-0 ${surface === "sand" ? "bg-line/50" : "bg-sand/80"}`}
                style={{ top: px(closeMinute) }}
                aria-hidden
              />
            )}
            {closed
              .filter((c) => c.fieldId === f.id)
              .map((c) => (
                <div
                  key={`${c.startMinute}-${c.endMinute}`}
                  className="absolute inset-x-0 overflow-hidden border-y border-danger/25 px-2 py-1 text-[11px] font-semibold text-danger"
                  style={{
                    top: px(c.startMinute),
                    height: px(c.endMinute) - px(c.startMinute),
                    backgroundImage:
                      "repeating-linear-gradient(135deg, rgb(184 59 46 / 0.06) 0 8px, rgb(184 59 46 / 0.13) 8px 16px)",
                  }}
                >
                  Fechado{c.reason ? ` · ${c.reason}` : ""}
                </div>
              ))}
            {hover?.fieldId === f.id && (
              <div
                className="pointer-events-none absolute inset-x-1 flex items-center justify-center rounded-lg border border-dashed border-turf/40 bg-lime-soft/70 text-xs font-semibold text-turf"
                style={{ top: px(hover.minute) + 1, height: (SLOT_MINUTES / 60) * HOUR_PX - 2 }}
              >
                + {minuteToTime(hover.minute)}
              </div>
            )}
            {items
              .filter((i) => i.fieldId === f.id)
              .map((i) => {
                const h = Math.max(px(i.endMinute) - px(i.startMinute) - 3, 22);
                return (
                  <button
                    key={i.id}
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onItemClick(i);
                    }}
                    onMouseMove={(e) => e.stopPropagation()}
                    className="absolute inset-x-1 overflow-hidden text-left"
                    style={{ top: px(i.startMinute) + 1.5, height: h }}
                  >
                    {renderItem(i, h)}
                  </button>
                );
              })}
            {showNow && (
              <div
                className="pointer-events-none absolute inset-x-0 z-10 border-t-2 border-danger"
                style={{ top: px(nowMinute!) }}
                aria-hidden
              />
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
