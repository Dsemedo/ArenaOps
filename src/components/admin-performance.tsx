"use client";

import { createContext, useContext, useEffect, useRef, useState } from "react";
import { format, parseISO } from "date-fns";
import { ptBR } from "date-fns/locale";
import { getVenuePerformanceAction } from "@/lib/actions";
import type { FieldCategory } from "@/lib/field-category";
import { formatBRL } from "@/lib/money";
import type {
  PerformancePeriod,
  PerformanceScope,
  PerformanceTotals,
  VenuePerformance,
} from "@/lib/performance";
import { whatsappHref } from "@/lib/whatsapp";
import { WhatsAppIcon } from "./whatsapp-icon";
import { Badge } from "./ui";
import { ClassReportView } from "./class-report-view";

const MIN_OFFSET = -24;
const MAX_OFFSET = 6;

const PERIODS: { id: PerformancePeriod; label: string }[] = [
  { id: "week", label: "Semana" },
  { id: "month", label: "Mês" },
];

const WEEKDAY_SHORT = ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"];

const CATEGORY_SCOPE: Record<FieldCategory, { group: string; all: string }> = {
  futebol: { group: "Futebol", all: "Todo o futebol" },
  areia: { group: "Areia", all: "Toda a areia" },
  evento: { group: "Eventos", all: "Todos os eventos" },
};

function capitalize(text: string) {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

function periodTitle(period: PerformancePeriod, offset: number) {
  if (period === "week") {
    if (offset === 0) return "Esta semana";
    if (offset === -1) return "Semana passada";
    if (offset === 1) return "Próxima semana";
    return null;
  }
  if (offset === 0) return "Este mês";
  if (offset === -1) return "Mês passado";
  if (offset === 1) return "Próximo mês";
  return null;
}

function rangeLabel(d: VenuePerformance) {
  if (d.period === "month") {
    return capitalize(format(parseISO(d.start), "MMMM 'de' yyyy", { locale: ptBR }));
  }
  return `${format(parseISO(d.start), "dd/MM")} a ${format(parseISO(d.end), "dd/MM")}`;
}

const BRL_WHOLE = new Intl.NumberFormat("pt-BR", {
  style: "currency",
  currency: "BRL",
  minimumFractionDigits: 0,
  maximumFractionDigits: 0,
});

/** Valor em destaque que precisa caber no celular: sem ",00" e, a partir de R$ 10 mil, sem centavos. */
function formatBRLShort(cents: number) {
  if (cents % 100 === 0 || Math.abs(cents) >= 1_000_000) return BRL_WHOLE.format(Math.round(cents / 100));
  return formatBRL(cents);
}

function percent(value: number) {
  return `${Math.round(value * 100)}%`;
}

function formatHours(minutes: number) {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return m === 0 ? `${h}h` : `${h}h${String(m).padStart(2, "0")}`;
}

function Delta({
  current,
  previous,
  points = false,
  inverted = false,
  label,
  pointsLabel,
  scope,
}: {
  current: number | null;
  previous: number | null;
  /** Para taxas: mostra o valor anterior ("era 3% na semana anterior") em vez da variação relativa */
  points?: boolean;
  /** Para métricas em que subir é ruim (cancelamentos) */
  inverted?: boolean;
  /** Ex.: "semana anterior" */
  label: string;
  /** Ex.: "na semana anterior" */
  pointsLabel?: string;
  /** Ex.: "de 1 a 14/10", antes do "vs." */
  scope?: string;
}) {
  if (current === null || previous === null) return null;
  let change: number;
  let text: React.ReactNode;
  if (points) {
    change = Math.round(current * 100) - Math.round(previous * 100);
    text = (
      <>
        era {percent(previous)} <span className="font-normal text-muted">{pointsLabel}</span>
      </>
    );
  } else {
    if (previous === 0) return null;
    change = Math.round(((current - previous) / previous) * 100);
    text = (
      <>
        {Math.abs(change)}%{" "}
        <span className="font-normal text-muted">
          {scope && `${scope} `}vs. {label}
        </span>
      </>
    );
  }
  const good = inverted ? change < 0 : change > 0;
  // Variação relativa pequena não merece alarme verde/vermelho.
  const small = change === 0 || (!points && Math.abs(change) < 5);
  const tone = small ? "text-muted" : good ? "text-turf" : "text-danger";
  const arrow = change > 0 ? "▲" : change < 0 ? "▼" : "•";
  return (
    <p className={`text-xs font-semibold ${tone}`}>
      {arrow} {text}
    </p>
  );
}

function Kpi({
  label,
  value,
  children,
}: {
  label: string;
  value: string;
  children?: React.ReactNode;
}) {
  return (
    <div className="min-w-0 space-y-1 rounded-2xl border border-line bg-white/80 p-3 sm:p-4">
      <p className="text-xs font-semibold uppercase tracking-wide text-muted">{label}</p>
      <p className="font-display text-xl font-bold tabular-nums text-ink sm:text-2xl">{value}</p>
      {children}
    </div>
  );
}

/** Nome do recorte aplicado (campo ou modalidade); null com a arena toda. */
const ScopeLabelContext = createContext<string | null>(null);

function ScopeTag() {
  const label = useContext(ScopeLabelContext);
  if (!label) return null;
  return (
    <span className="max-w-40 truncate rounded-full bg-lime-soft px-2 py-0.5 text-xs font-semibold text-turf-deep">
      {label}
    </span>
  );
}

function Card({
  title,
  action,
  children,
  className = "",
  wholeArena = false,
}: {
  title: string;
  action?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
  /** Seção que ignora o recorte */
  wholeArena?: boolean;
}) {
  return (
    <section className={`space-y-3 rounded-2xl border border-line bg-white/80 p-4 ${className}`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <h3 className="font-display text-base font-bold text-ink">{title}</h3>
          {!wholeArena && <ScopeTag />}
        </div>
        {action}
      </div>
      {children}
    </section>
  );
}

function Toggle<T extends string>({
  options,
  value,
  onChange,
  small = false,
}: {
  options: { id: T; label: string }[];
  value: T;
  onChange: (id: T) => void;
  small?: boolean;
}) {
  return (
    <div className="flex rounded-full border border-line bg-white p-0.5" role="group">
      {options.map((o) => (
        <button
          key={o.id}
          type="button"
          aria-pressed={value === o.id}
          onClick={() => onChange(o.id)}
          className={`rounded-full font-semibold transition ${
            small ? "px-3 py-1 text-xs" : "px-4 py-1.5 text-sm"
          } ${value === o.id ? "bg-turf text-on-turf" : "text-muted hover:text-ink"}`}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

function monthName(dateISO: string) {
  return format(parseISO(dateISO), "MMMM", { locale: ptBR });
}

/** Faturamento realizado: reservas que já aconteceram mais as mensalidades recebidas. */
const realizedWithFees = (t: PerformanceTotals) => t.realizedCents + t.classFeesCents + t.dayUseCents;

function RevenueHero({ data }: { data: VenuePerformance }) {
  const c = data.current;
  const isWeek = data.period === "week";
  const notStarted = data.start > data.today;
  const previousClosed =
    data.previousEnd < data.today &&
    (data.previous.bookings > 0 || data.previous.classFeesCents > 0 || data.previous.dayUseCents > 0);
  const prevMonth = monthName(data.previousStart);
  const cmp = comparison(data);
  const upcomingCents = Math.max(0, c.revenueCents - c.realizedCents - c.notRealizedCents);
  const totalCents = c.revenueCents + c.classFeesCents + c.dayUseCents;
  const segments = [
    { key: "realized", value: c.realizedCents, color: "bg-turf" },
    { key: "fees", value: c.classFeesCents, color: "bg-amber-300" },
    { key: "dayuse", value: c.dayUseCents, color: "bg-lime" },
    { key: "missed", value: c.notRealizedCents, color: "bg-danger" },
    { key: "upcoming", value: upcomingCents, color: "bg-turf/30" },
  ];

  return (
    <section className="space-y-3 rounded-2xl border border-line bg-white/80 p-4 sm:p-5">
      <div className="flex flex-wrap items-center gap-2">
        <p className="text-xs font-semibold uppercase tracking-wide text-muted">
          {isWeek ? "Faturamento da semana" : `Faturamento de ${monthName(data.start)}`}
        </p>
        <ScopeTag />
      </div>
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <p className="font-display text-3xl font-bold tabular-nums text-ink sm:text-4xl">
          {formatBRLShort(notStarted ? totalCents : realizedWithFees(c))}
        </p>
        <p className="text-sm text-muted">
          {notStarted
            ? `já marcado · ${isWeek ? "a semana" : "o mês"} ainda não começou`
            : data.ongoing
              ? "realizado até agora"
              : "realizado"}
        </p>
      </div>
      {cmp.show && (
        <Delta
          current={realizedWithFees(cmp.base.current)}
          previous={realizedWithFees(cmp.base.previous)}
          label={cmp.label}
          scope={cmp.currentRange ? `de ${cmp.currentRange}` : undefined}
        />
      )}

      {totalCents > 0 && (
        <>
          <div className="flex h-3 overflow-hidden rounded-full bg-line/60">
            {segments.map(
              (s) =>
                s.value > 0 && (
                  <div
                    key={s.key}
                    className={s.color}
                    style={{ width: `${(s.value / totalCents) * 100}%` }}
                  />
                ),
            )}
          </div>
          <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted">
            {c.realizedCents > 0 && (
              <li className="flex items-center gap-1.5">
                <span className="inline-block h-2.5 w-2.5 rounded-sm bg-turf" />
                {c.classFeesCents > 0 || c.dayUseCents > 0
                  ? `Reservas realizadas · ${formatBRLShort(c.realizedCents)}`
                  : "Realizado"}
              </li>
            )}
            {c.classFeesCents > 0 && (
              <li className="flex items-center gap-1.5">
                <span className="inline-block h-2.5 w-2.5 rounded-sm bg-amber-300" /> Mensalidades de turmas ·{" "}
                {formatBRLShort(c.classFeesCents)}
              </li>
            )}
            {c.dayUseCents > 0 && (
              <li className="flex items-center gap-1.5">
                <span className="inline-block h-2.5 w-2.5 rounded-sm bg-lime" /> Day use · {formatBRLShort(c.dayUseCents)}
              </li>
            )}
            {c.notRealized > 0 && (
              <li className="flex items-center gap-1.5 font-semibold text-danger">
                <span className="inline-block h-2.5 w-2.5 rounded-sm bg-danger" />
                {c.notRealized} {c.notRealized === 1 ? "não pagou / não veio" : "não pagaram / não vieram"}
                {c.notRealizedCents > 0 && ` · ${formatBRLShort(c.notRealizedCents)}`}
              </li>
            )}
            {upcomingCents > 0 && (
              <li className="flex items-center gap-1.5">
                <span className="inline-block h-2.5 w-2.5 rounded-sm bg-turf/30" /> Ainda vai acontecer ·{" "}
                {formatBRLShort(upcomingCents)}
              </li>
            )}
          </ul>
        </>
      )}

      {((!notStarted && upcomingCents > 0) || previousClosed) && (
        <div className="flex flex-wrap justify-between gap-x-4 gap-y-1 border-t border-line pt-3 text-xs text-muted">
          {!notStarted && upcomingCents > 0 && (
            <p>
              <span className="font-semibold tabular-nums text-ink">{formatBRLShort(totalCents)}</span> com
              o que já está marcado até {format(parseISO(data.end), "dd/MM")}
            </p>
          )}
          {previousClosed && (
            <p>
              {isWeek ? "A semana anterior" : capitalize(prevMonth)} fechou em{" "}
              <span className="font-semibold tabular-nums text-ink">
                {formatBRLShort(realizedWithFees(data.previous))}
              </span>
            </p>
          )}
        </div>
      )}
    </section>
  );
}

/** "14/10", "1 a 14/10" ou "28/09 a 4/10" */
function dayRange(start: string, end: string) {
  const s = parseISO(start);
  const e = parseISO(end);
  if (start === end) return format(e, "d/MM");
  return format(s, "MM") === format(e, "MM")
    ? `${format(s, "d")} a ${format(e, "d/MM")}`
    : `${format(s, "d/MM")} a ${format(e, "d/MM")}`;
}

/**
 * Base e rótulos das comparações. Período em andamento: só os dias que já terminaram,
 * contra os mesmos dias do anterior. Período fechado: inteiro contra inteiro.
 */
function comparison(data: VenuePerformance) {
  const isWeek = data.period === "week";
  const notStarted = data.start > data.today;
  if (data.toDate) {
    const previousRange = dayRange(data.previousStart, data.toDate.previousEnd);
    return {
      show: true,
      base: { current: data.toDate.current, previous: data.toDate.previous },
      currentRange: dayRange(data.start, data.toDate.currentEnd),
      previousRange,
      label: previousRange,
      pointsLabel: `de ${previousRange}`,
    };
  }
  const label = isWeek ? "semana anterior" : monthName(data.previousStart);
  return {
    show: !notStarted && !data.ongoing,
    base: { current: data.current, previous: data.previous },
    currentRange: null,
    previousRange: null,
    label,
    pointsLabel: isWeek ? "na semana anterior" : `em ${label}`,
  };
}

function KpiGrid({ data }: { data: VenuePerformance }) {
  const c: PerformanceTotals = data.current;
  const cmp = comparison(data);
  const base = cmp.base;
  const delta = (pick: (t: PerformanceTotals) => number | null) =>
    cmp.show ? <Delta current={pick(base.current)} previous={pick(base.previous)} label={cmp.label} /> : null;

  return (
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
      <Kpi label="Reservas" value={String(c.bookings)}>
        {delta((t) => t.bookings)}
      </Kpi>
      <Kpi
        label="Ticket médio"
        value={c.averageTicketCents === null ? "—" : formatBRLShort(c.averageTicketCents)}
      >
        {delta((t) => t.averageTicketCents)}
      </Kpi>
      <Kpi label="Horas reservadas" value={formatHours(c.bookedMinutes)}>
        {delta((t) => t.bookedMinutes)}
      </Kpi>
      <Kpi label="Cancelamentos" value={String(c.cancelled)}>
        {base.current.cancellationRate !== null && base.current.cancelled > 0 && (
          <p className="text-xs text-muted">
            {percent(base.current.cancellationRate)} das reservas
            {cmp.currentRange && ` de ${cmp.currentRange}`}
          </p>
        )}
        {cmp.show && (
          <Delta
            current={base.current.cancellationRate}
            previous={base.previous.cancellationRate}
            points
            inverted
            label={cmp.label}
            pointsLabel={cmp.pointsLabel}
          />
        )}
      </Kpi>
    </div>
  );
}

type ChartMetric = "revenue" | "bookings";

function dayDetail(d: VenuePerformance["daily"][number]) {
  const day = capitalize(format(parseISO(d.date), "EEE, dd/MM", { locale: ptBR }));
  return `${day} · ${d.bookings} ${d.bookings === 1 ? "reserva" : "reservas"} · ${formatBRL(d.revenueCents)}`;
}

function DailyChart({ data }: { data: VenuePerformance }) {
  const [metric, setMetric] = useState<ChartMetric>("revenue");
  const [selectedDate, setSelectedDate] = useState<string | null>(null);
  const valueOf = (d: VenuePerformance["daily"][number]) =>
    metric === "revenue" ? d.revenueCents : d.bookings;
  const max = Math.max(0, ...data.daily.map(valueOf));
  const isWeek = data.period === "week";
  const selected = data.daily.find((d) => d.date === selectedDate) ?? null;

  return (
    <Card
      title="Por dia"
      action={
        <Toggle
          small
          value={metric}
          onChange={setMetric}
          options={[
            { id: "revenue", label: "Faturamento" },
            { id: "bookings", label: "Reservas" },
          ]}
        />
      }
    >
      {max === 0 ? (
        <p className="py-10 text-center text-sm text-muted">Sem reservas neste período.</p>
      ) : (
        <>
          <p className="min-h-5 text-xs tabular-nums text-muted" aria-live="polite">
            {selected ? (
              <span className="font-semibold text-ink">{dayDetail(selected)}</span>
            ) : (
              "Toque numa barra para ver o dia."
            )}
          </p>
          <div className={`flex h-44 items-end ${isWeek ? "gap-1 sm:gap-1.5" : "gap-0.5 sm:gap-1"}`}>
            {data.daily.map((d, i) => {
              const value = valueOf(d);
              const date = parseISO(d.date);
              const future = d.date > data.today;
              const today = d.date === data.today;
              const isSelected = d.date === selectedDate;
              const showDayLabel = isWeek || i === 0 || (i + 1) % 5 === 0;
              return (
                <button
                  key={d.date}
                  type="button"
                  aria-pressed={isSelected}
                  aria-label={dayDetail(d)}
                  title={dayDetail(d)}
                  onClick={() => setSelectedDate(isSelected ? null : d.date)}
                  className={`flex h-full min-w-0 flex-1 flex-col items-center justify-end gap-1 rounded-md transition ${
                    isSelected ? "bg-lime-soft/70" : "hover:bg-lime-soft/40"
                  }`}
                >
                  {isWeek && value > 0 && (
                    <span className="hidden truncate text-[0.65rem] font-semibold tabular-nums text-muted sm:block">
                      {metric === "revenue" ? formatBRLShort(d.revenueCents) : String(d.bookings)}
                    </span>
                  )}
                  <span
                    className={`block w-full rounded-t-md ${future ? "bg-turf/30" : "bg-turf"} ${
                      today ? "ring-2 ring-lime ring-offset-1" : ""
                    }`}
                    style={{ height: value > 0 ? `${Math.max(4, (value / max) * 100)}%` : "2px" }}
                  />
                  <span
                    className={`text-[0.65rem] tabular-nums ${today || isSelected ? "font-bold text-ink" : "text-muted"} ${
                      showDayLabel || isSelected ? "" : "invisible"
                    }`}
                  >
                    {isWeek ? WEEKDAY_SHORT[date.getDay()] : format(date, "d")}
                  </span>
                </button>
              );
            })}
          </div>
        </>
      )}
      {data.daily.some((d) => d.date > data.today && valueOf(d) > 0) && (
        <p className="flex items-center gap-1.5 text-xs text-muted">
          <span className="inline-block h-2.5 w-2.5 rounded-sm bg-turf/30" /> Próximos dias (reservas já
          marcadas)
        </p>
      )}
    </Card>
  );
}

type HeatmapView = "bands" | "hours";

function BandsTable({ data }: { data: VenuePerformance }) {
  const { bands, rows } = data.heatmap;
  return (
    <table className="w-full table-fixed border-separate border-spacing-1 text-xs">
      <thead>
        <tr>
          <th className="w-9" />
          {bands.map((b) => (
            <th key={b.label} className="pb-1 text-center font-medium text-muted">
              <span className="block font-semibold text-ink">{b.label}</span>
              {b.from}h–{b.to}h
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map((row) => (
          <tr key={row.weekday}>
            <th className="pr-1 text-left font-semibold text-muted">{WEEKDAY_SHORT[row.weekday]}</th>
            {row.bands.map((value, i) => (
              <td key={bands[i].label} className="p-0">
                <div className="relative h-9 overflow-hidden rounded-lg bg-line/60">
                  {value !== null && value > 0 && (
                    <div
                      className="absolute inset-0"
                      style={{ backgroundColor: "var(--turf)", opacity: 0.15 + 0.85 * value }}
                    />
                  )}
                  <span
                    className={`relative flex h-full items-center justify-center tabular-nums ${
                      value !== null && value >= 0.45 ? "font-semibold text-on-turf" : "text-ink"
                    }`}
                  >
                    {value === null ? "—" : percent(value)}
                  </span>
                </div>
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function Heatmap({ data }: { data: VenuePerformance }) {
  const [view, setView] = useState<HeatmapView>("bands");
  const { hours, rows } = data.heatmap;
  if (hours.length === 0) return null;
  const hasData = rows.some((r) => r.cells.some((c) => (c ?? 0) > 0));
  const windowLabel = `Taxa de ocupação dos campos em cada horário · últimas 4 semanas (${format(
    parseISO(data.heatmap.start),
    "dd/MM",
  )} a ${format(parseISO(data.heatmap.end), "dd/MM")})`;

  return (
    <Card
      title="Horários mais cheios"
      action={
        <Toggle
          small
          value={view}
          onChange={setView}
          options={[
            { id: "bands", label: "Por faixa" },
            { id: "hours", label: "Hora a hora" },
          ]}
        />
      }
    >
      <p className="text-xs text-muted">{windowLabel}</p>
      {!hasData ? (
        <p className="py-6 text-center text-sm text-muted">Sem reservas nessas semanas.</p>
      ) : view === "bands" ? (
        <BandsTable data={data} />
      ) : (
        <>
          <div className="pb-1">
            <table className="w-full table-fixed border-separate border-spacing-0.5 text-[0.65rem]">
              <thead>
                <tr>
                  <th className="w-8" />
                  {hours.map((h, i) => (
                    <th key={h} className="overflow-visible whitespace-nowrap text-left font-medium text-muted">
                      {i % 2 === 0 ? `${h}h` : ""}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={row.weekday}>
                    <th className="pr-1.5 text-left font-semibold text-muted">
                      {WEEKDAY_SHORT[row.weekday]}
                    </th>
                    {row.cells.map((value, i) => (
                      <td key={hours[i]} className="p-0">
                        <div
                          className="h-6 w-full rounded bg-line/60 sm:h-7"
                          title={`${WEEKDAY_SHORT[row.weekday]} ${String(hours[i]).padStart(2, "0")}h — ${
                            value === null ? "sem campo ativo" : `${percent(value)} ocupado`
                          }`}
                        >
                          {value !== null && value > 0 && (
                            <div
                              className="h-full w-full rounded"
                              style={{
                                backgroundColor: "var(--turf)",
                                opacity: 0.15 + 0.85 * value,
                              }}
                            />
                          )}
                        </div>
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="flex items-center gap-1.5 text-xs text-muted">
            Vazio
            {[0, 0.25, 0.5, 0.75, 1].map((v) => (
              <span key={v} className="inline-block h-3 w-4 rounded-sm bg-line/60">
                {v > 0 && (
                  <span
                    className="block h-full w-full rounded-sm"
                    style={{ backgroundColor: "var(--turf)", opacity: 0.15 + 0.85 * v }}
                  />
                )}
              </span>
            ))}
            Cheio
          </div>
        </>
      )}
    </Card>
  );
}

function FieldsCard({
  data,
  onSelect,
}: {
  data: VenuePerformance;
  onSelect: (scope: PerformanceScope, name: string) => void;
}) {
  // Com um campo escolhido, a página inteira já é dele.
  if (data.byField.length === 0 || data.scope.startsWith("campo:")) return null;
  const selectable = data.byField.length > 1;
  return (
    <Card title="Por campo">
      {selectable && <p className="text-xs text-muted">Toque num campo para ver só ele.</p>}
      <ul className="space-y-1">
        {data.byField.map((f) => {
          const content = (
            <>
              <div className="flex flex-wrap items-baseline justify-between gap-x-3">
                <p className="flex items-center gap-1.5 text-sm font-semibold text-ink">
                  {f.name}
                  {!f.active && <Badge tone="muted">Desativado</Badge>}
                </p>
                <p className="text-sm font-semibold tabular-nums text-ink">
                  {formatBRL(f.revenueCents)}
                </p>
              </div>
              {f.occupancy !== null && (
                <div className="flex items-center gap-2">
                  <div className="h-2 flex-1 overflow-hidden rounded-full bg-line/60">
                    <div className="h-full rounded-full bg-turf" style={{ width: percent(f.occupancy) }} />
                  </div>
                  <span className="w-9 text-right text-xs font-semibold tabular-nums text-muted">
                    {percent(f.occupancy)}
                  </span>
                </div>
              )}
              <p className="text-xs tabular-nums text-muted">
                {f.bookings} {f.bookings === 1 ? "reserva" : "reservas"} · {formatHours(f.bookedMinutes)}
              </p>
            </>
          );
          return (
            <li key={f.id}>
              {selectable ? (
                <button
                  type="button"
                  onClick={() => onSelect(`campo:${f.id}`, f.name)}
                  className="block w-full space-y-1.5 rounded-xl px-2 py-2 text-left transition hover:bg-lime-soft/50"
                >
                  {content}
                </button>
              ) : (
                <div className="space-y-1.5 px-2 py-2">{content}</div>
              )}
            </li>
          );
        })}
      </ul>
    </Card>
  );
}

function SourcesCard({ data }: { data: VenuePerformance }) {
  const total = data.current.bookings;
  const revenue = data.current.revenueCents;
  const r = data.bySourceRevenueCents;
  const sources = [
    { label: "Link", value: data.bySource.link, cents: r.link, color: "bg-turf" },
    { label: "Painel", value: data.bySource.panel, cents: r.panel, color: "bg-lime" },
    { label: "Mensalistas", value: data.bySource.mensalista, cents: r.mensalista, color: "bg-amber-300" },
    // Só aparece quando houve evento no período (arenas sem o módulo não veem a linha).
    ...(data.bySource.evento > 0
      ? [{ label: "Eventos", value: data.bySource.evento, cents: r.evento, color: "bg-turf-deep" }]
      : []),
  ];
  const share = (cents: number) => (revenue > 0 ? Math.round((cents / revenue) * 100) : 0);
  return (
    <Card title="Origem das reservas">
      {total === 0 ? (
        <p className="text-sm text-muted">Sem reservas neste período.</p>
      ) : (
        <>
          {(r.link > 0 || r.mensalista > 0) && (
            <div className="space-y-1">
              {r.link > 0 && (
                <p className="text-sm text-ink">
                  O link trouxe <span className="font-semibold tabular-nums">{formatBRL(r.link)}</span>{" "}
                  <span className="text-muted">· {share(r.link)}% do faturamento</span>
                </p>
              )}
              {r.mensalista > 0 && (
                <p className="text-sm text-ink">
                  {data.mensalistas} {data.mensalistas === 1 ? "mensalista garante" : "mensalistas garantem"}{" "}
                  <span className="font-semibold tabular-nums">{formatBRL(r.mensalista)}</span>{" "}
                  <span className="text-muted">· {share(r.mensalista)}%</span>
                </p>
              )}
            </div>
          )}
          <div className="flex h-3 overflow-hidden rounded-full bg-line/60">
            {sources.map((s) => {
              const width = revenue > 0 ? s.cents / revenue : s.value / total;
              return width > 0 && <div key={s.label} className={s.color} style={{ width: `${width * 100}%` }} />;
            })}
          </div>
          <ul className="space-y-1.5">
            {sources.map((s) => (
              <li key={s.label} className="flex items-center justify-between gap-2 text-sm">
                <span className="flex items-center gap-2 text-ink">
                  <span className={`inline-block h-2.5 w-2.5 rounded-full ${s.color}`} />
                  {s.label}
                </span>
                <span className="tabular-nums text-muted">
                  {s.value} {s.value === 1 ? "reserva" : "reservas"} ·{" "}
                  <span className="font-semibold text-ink">{formatBRL(s.cents)}</span>
                </span>
              </li>
            ))}
          </ul>
        </>
      )}
    </Card>
  );
}

function ConsumoCard({ data }: { data: VenuePerformance }) {
  const c = data.consumo;
  if (!c) return null;
  return (
    <Card title="Consumo das comandas">
      {c.comandas === 0 ? (
        <p className="text-sm text-muted">Nenhuma comanda fechada neste período.</p>
      ) : (
        <div className="space-y-3">
          <p className="text-sm text-ink">
            <span className="font-display text-xl font-bold tabular-nums">{formatBRL(c.totalCents)}</span>{" "}
            <span className="text-muted">
              em {c.comandas} {c.comandas === 1 ? "comanda" : "comandas"} · média{" "}
              {formatBRL(Math.round(c.totalCents / c.comandas))}
            </span>
          </p>
          <ol className="space-y-1.5">
            {c.topItems.map((item) => (
              <li key={item.name} className="flex items-center justify-between gap-3 text-sm">
                <span className="truncate text-ink">{item.name}</span>
                <span className="shrink-0 tabular-nums text-muted">
                  {item.quantity} un. · <span className="font-semibold text-ink">{formatBRL(item.totalCents)}</span>
                </span>
              </li>
            ))}
          </ol>
          <p className="text-xs text-muted">Fora do faturamento dos espaços acima.</p>
        </div>
      )}
    </Card>
  );
}

function ClassFeesCard({ data, onOpen }: { data: VenuePerformance; onOpen: () => void }) {
  const f = data.classFees;
  if (!f) return null;
  return (
    <Card
      title="Mensalidades de turmas"
      action={
        <button type="button" onClick={onOpen} className="text-xs font-semibold text-turf underline">
          Ver por professor e turma
        </button>
      }
    >
      <p className="text-sm text-muted">
        {f.payments === 0 ? (
          "Nenhuma mensalidade recebida neste período."
        ) : (
          <>
            <span className="font-display text-xl font-bold tabular-nums text-ink">{formatBRLShort(f.totalCents)}</span>{" "}
            · {f.payments} {f.payments === 1 ? "pagamento" : "pagamentos"}
          </>
        )}
      </p>
    </Card>
  );
}

function TopCustomersCard({ data }: { data: VenuePerformance }) {
  if (data.topCustomers.length === 0) return null;
  return (
    <Card title="Clientes que mais jogam">
      <ol className="space-y-2">
        {data.topCustomers.map((c, i) => (
          <li key={`${c.name}-${i}`} className="flex items-center justify-between gap-3 text-sm">
            <span className="flex min-w-0 items-center gap-2">
              <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-lime-soft text-xs font-bold text-turf-deep">
                {i + 1}
              </span>
              <span className="truncate font-medium text-ink">{c.name}</span>
            </span>
            <span className="shrink-0 tabular-nums text-muted">
              {c.bookings} jogos ·{" "}
              <span className="font-semibold text-ink">{formatBRL(c.revenueCents)}</span>
            </span>
          </li>
        ))}
      </ol>
    </Card>
  );
}

function LapsedCustomersCard({ data }: { data: VenuePerformance }) {
  if (data.lapsedCustomers.length === 0) return null;
  return (
    <Card title="Clientes que sumiram" wholeArena>
      <p className="text-xs text-muted">
        Jogaram 3 vezes ou mais e não voltam há mais de 2 semanas
        {data.scope === "all" ? "." : " (considerando a arena toda)."}
      </p>
      <ul className="space-y-2.5">
        {data.lapsedCustomers.map((c, i) => {
          const firstName = c.name.split(" ")[0];
          const href = whatsappHref(
            c.phone,
            `Olá, ${firstName}! Faz tempo que você não joga com a gente. Quer marcar um horário?`,
          );
          return (
            <li key={`${c.name}-${i}`} className="flex items-center justify-between gap-3 text-sm">
              <span className="min-w-0">
                <span className="block truncate font-medium text-ink">{c.name}</span>
                <span className="text-xs tabular-nums text-muted">
                  {c.games} jogos · {formatBRL(c.revenueCents)} · último em{" "}
                  {format(parseISO(c.lastDate), "dd/MM")}
                </span>
              </span>
              {href && (
                <a
                  href={href}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label={`WhatsApp ${c.name}`}
                  title="Abrir WhatsApp"
                  className="flex h-9 shrink-0 items-center justify-center rounded-xl border border-turf/20 bg-lime-soft/50 px-3 text-turf transition hover:border-turf/40 hover:bg-lime-soft"
                >
                  <WhatsAppIcon className="h-5 w-5" />
                </a>
              )}
            </li>
          );
        })}
      </ul>
    </Card>
  );
}

function scopeName(data: VenuePerformance): string | null {
  if (data.scope === "all") return null;
  if (data.scope.startsWith("campo:")) {
    const id = data.scope.slice("campo:".length);
    return data.fieldOptions.find((f) => f.id === id)?.name ?? data.byField.find((f) => f.id === id)?.name ?? null;
  }
  return CATEGORY_SCOPE[data.scope.slice("modalidade:".length) as FieldCategory]?.all ?? null;
}

function ScopeSelect({
  options,
  value,
  inactiveName,
  onChange,
}: {
  options: VenuePerformance["fieldOptions"];
  value: PerformanceScope;
  /** Espaço desativado escolhido pelo "Por campo" (não está na lista dos ativos) */
  inactiveName?: string | null;
  onChange: (scope: PerformanceScope) => void;
}) {
  if (options.length < 2 && value === "all") return null;
  const categories = [...new Set(options.map((f) => f.category))];
  const active = value !== "all";
  const inactivePicked =
    value.startsWith("campo:") && !options.some((f) => `campo:${f.id}` === value);
  return (
    <div className="relative">
      <select
        aria-label="Filtrar por espaço"
        value={value}
        onChange={(e) => onChange(e.target.value as PerformanceScope)}
        className={`max-w-44 appearance-none truncate rounded-full border py-1.5 pl-3 text-sm font-semibold transition ${
          active
            ? "border-turf bg-lime-soft pr-9 text-turf-deep"
            : "border-line bg-white pr-7 text-ink hover:bg-lime-soft/60"
        }`}
      >
        <option value="all">Todos os espaços</option>
        {inactivePicked && <option value={value}>{`${inactiveName ?? "Espaço"} (desativado)`}</option>}
        {categories.length > 1
          ? categories.map((c) => (
              <optgroup key={c} label={CATEGORY_SCOPE[c].group}>
                <option value={`modalidade:${c}`}>{CATEGORY_SCOPE[c].all}</option>
                {options
                  .filter((f) => f.category === c)
                  .map((f) => (
                    <option key={f.id} value={`campo:${f.id}`}>
                      {f.name}
                    </option>
                  ))}
              </optgroup>
            ))
          : options.map((f) => (
              <option key={f.id} value={`campo:${f.id}`}>
                {f.name}
              </option>
            ))}
      </select>
      {active ? (
        <button
          type="button"
          aria-label="Ver todos os espaços"
          title="Ver todos os espaços"
          onClick={() => onChange("all")}
          className="absolute right-1 top-1/2 flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-full text-xs text-turf-deep transition hover:bg-turf/10"
        >
          ✕
        </button>
      ) : (
        <span
          aria-hidden
          className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-xs text-muted"
        >
          ▾
        </span>
      )}
    </div>
  );
}

const VIEWS: { id: "geral" | "turmas"; label: string }[] = [
  { id: "geral", label: "Visão geral" },
  { id: "turmas", label: "Turmas" },
];

export function AdminPerformancePanel({ slug }: { slug: string }) {
  const [period, setPeriod] = useState<PerformancePeriod>("week");
  const [offset, setOffset] = useState(0);
  const [view, setView] = useState<"geral" | "turmas">("geral");
  const [hasClassFees, setHasClassFees] = useState(false);
  const [scope, setScope] = useState<PerformanceScope>("all");
  const [pickedName, setPickedName] = useState<string | null>(null);
  const [cache, setCache] = useState<Record<string, VenuePerformance>>({});
  const [shown, setShown] = useState<VenuePerformance | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const topRef = useRef<HTMLDivElement>(null);
  const key = `${period}|${offset}|${scope}`;

  useEffect(() => {
    let active = true;
    setError(null);
    setLoading(true);
    getVenuePerformanceAction(slug, period, offset, scope)
      .then((result) => {
        if (!active) return;
        if (result.ok) {
          setCache((prev) => ({ ...prev, [`${period}|${offset}|${scope}`]: result.data }));
          setShown(result.data);
          if (result.data.classFees) setHasClassFees(true);
        } else {
          setError(result.error);
        }
      })
      .catch(() => {
        if (active) setError("Não foi possível carregar o desempenho.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [slug, period, offset, scope]);

  // Mostra o período já visto (ou o último carregado) enquanto busca o novo, sem piscar.
  const display = cache[key] ?? shown;
  const title = periodTitle(period, offset);
  const isCurrent =
    !!display && display.period === period && display.offset === offset && display.scope === scope;
  const stale = loading && !isCurrent;

  const scopeLabel = shown
    ? (scopeName(shown) ?? (shown.scope.startsWith("campo:") ? pickedName : null))
    : null;

  const selectFromCard = (next: PerformanceScope, name: string) => {
    setPickedName(name);
    setScope(next);
    topRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  return (
    <div ref={topRef} className="scroll-mt-4 space-y-4 animate-fade-up" style={{ animationDelay: "60ms" }}>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <h2 className="w-full font-display text-xl font-bold text-ink sm:w-auto">Desempenho</h2>
        {hasClassFees && <Toggle options={VIEWS} value={view} onChange={setView} small />}
        {shown && view === "geral" && (
          <ScopeSelect options={shown.fieldOptions} value={scope} inactiveName={pickedName} onChange={setScope} />
        )}
        <div className="ml-auto">
          <Toggle
            options={PERIODS}
            value={period}
            onChange={(p) => {
              setPeriod(p);
              setOffset(0);
            }}
          />
        </div>
      </div>

      <div className="flex items-center gap-2">
        <button
          type="button"
          aria-label="Período anterior"
          disabled={offset <= MIN_OFFSET}
          onClick={() => setOffset((o) => o - 1)}
          className="flex h-9 w-9 items-center justify-center rounded-xl border border-line bg-white text-ink transition hover:bg-lime-soft/60 disabled:opacity-40"
        >
          ‹
        </button>
        <div className="min-w-0 flex-1 text-center">
          {shown && shown.period === period && shown.offset === offset ? (
            <>
              <p className="text-sm font-semibold text-ink">{title ?? rangeLabel(shown)}</p>
              {title && <p className="text-xs text-muted">{rangeLabel(shown)}</p>}
            </>
          ) : (
            <p className="text-sm font-semibold text-muted">{title ?? "Carregando…"}</p>
          )}
        </div>
        <button
          type="button"
          aria-label="Próximo período"
          disabled={offset >= MAX_OFFSET}
          onClick={() => setOffset((o) => o + 1)}
          className="flex h-9 w-9 items-center justify-center rounded-xl border border-line bg-white text-ink transition hover:bg-lime-soft/60 disabled:opacity-40"
        >
          ›
        </button>
        {offset !== 0 && (
          <button
            type="button"
            onClick={() => setOffset(0)}
            className="rounded-xl border border-line bg-white px-3 py-2 text-xs font-semibold text-ink transition hover:bg-lime-soft/60"
          >
            Atual
          </button>
        )}
      </div>

      {error && (
        <p className="rounded-xl bg-danger/10 px-3 py-2 text-sm text-danger" role="alert">
          {error}
        </p>
      )}

      {view === "turmas" ? (
        <ClassReportView slug={slug} period={period} offset={offset} />
      ) : !shown ? (
        !error && (
          <div className="space-y-3">
            <div className="h-44 animate-pulse rounded-2xl border border-line bg-white/50" />
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              {[0, 1, 2, 3].map((i) => (
                <div key={i} className="h-24 animate-pulse rounded-2xl border border-line bg-white/50" />
              ))}
            </div>
          </div>
        )
      ) : (
        <ScopeLabelContext.Provider value={scopeLabel}>
          <div className={`space-y-4 transition-opacity ${stale ? "opacity-50" : ""}`}>
            <RevenueHero data={shown} />
            <div className="space-y-2">
              <KpiGrid data={shown} />
              {shown.toDate && (
                <p className="text-xs text-muted">
                  Comparações com os dias que já terminaram:{" "}
                  {dayRange(shown.start, shown.toDate.currentEnd)} contra{" "}
                  {dayRange(shown.previousStart, shown.toDate.previousEnd)}.
                </p>
              )}
            </div>
            <DailyChart data={shown} />
            <Heatmap data={shown} />
            <div
              className={`grid grid-cols-1 gap-4 ${shown.scope.startsWith("campo:") ? "" : "lg:grid-cols-2"}`}
            >
              <FieldsCard data={shown} onSelect={selectFromCard} />
              <div className="space-y-4">
                <SourcesCard data={shown} />
                <ClassFeesCard
                  data={shown}
                  onOpen={() => {
                    setView("turmas");
                    topRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
                  }}
                />
                <ConsumoCard data={shown} />
                <TopCustomersCard data={shown} />
                <LapsedCustomersCard data={shown} />
              </div>
            </div>
            {(shown.estimatedCents > 0 || shown.withoutPrice > 0) && (
              <p className="text-xs text-muted">
                {shown.estimatedCents > 0 &&
                  `${formatBRL(shown.estimatedCents)} do faturamento foi estimado pelo preço do campo (reservas sem valor informado). `}
                {shown.withoutPrice > 0 &&
                  (shown.withoutPrice === 1
                    ? "1 reserva sem valor ficou fora."
                    : `${shown.withoutPrice} reservas sem valor ficaram fora.`)}
              </p>
            )}
          </div>
        </ScopeLabelContext.Provider>
      )}
    </div>
  );
}
