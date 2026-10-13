"use client";

import { useEffect, useState } from "react";
import { format, parseISO } from "date-fns";
import { ptBR } from "date-fns/locale";
import { getVenuePerformanceAction } from "@/lib/actions";
import { formatBRL } from "@/lib/money";
import type { PerformancePeriod, PerformanceTotals, VenuePerformance } from "@/lib/performance";

const MIN_OFFSET = -24;
const MAX_OFFSET = 6;

const PERIODS: { id: PerformancePeriod; label: string }[] = [
  { id: "week", label: "Semana" },
  { id: "month", label: "Mês" },
];

const WEEKDAY_SHORT = ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"];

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
        {Math.abs(change)}% <span className="font-normal text-muted">vs. {label}</span>
      </>
    );
  }
  const good = inverted ? change < 0 : change > 0;
  const tone = change === 0 ? "text-muted" : good ? "text-turf" : "text-danger";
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

function Card({
  title,
  action,
  children,
  className = "",
}: {
  title: string;
  action?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <section className={`space-y-3 rounded-2xl border border-line bg-white/80 p-4 ${className}`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-display text-base font-bold text-ink">{title}</h3>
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

function KpiGrid({ data }: { data: VenuePerformance }) {
  const c: PerformanceTotals = data.current;
  const p: PerformanceTotals = data.previous;
  const isWeek = data.period === "week";
  const previousLabel = isWeek ? "semana anterior" : "mês anterior";
  const pointsLabel = isWeek ? "na semana anterior" : "no mês anterior";
  const notStarted = data.start > data.today;
  const ongoing = !notStarted && data.end >= data.today;
  return (
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
      <Kpi label="Faturamento previsto" value={formatBRLShort(c.revenueCents)}>
        <Delta current={c.revenueCents} previous={p.revenueCents} label={previousLabel} />
      </Kpi>
      <Kpi
        label="Faturamento realizado"
        value={notStarted ? "—" : formatBRLShort(c.realizedCents)}
      >
        {notStarted ? (
          <p className="text-xs text-muted">
            {isWeek ? "A semana ainda não começou" : "O mês ainda não começou"}
          </p>
        ) : ongoing ? (
          <p className="text-xs text-muted">Até agora</p>
        ) : (
          <Delta current={c.realizedCents} previous={p.realizedCents} label={previousLabel} />
        )}
        {c.notRealized > 0 && (
          <p className="text-xs font-semibold text-danger">
            {c.notRealized} {c.notRealized === 1 ? "não pagou / não veio" : "não pagaram / não vieram"}
            {c.notRealizedCents > 0 && ` · ${formatBRLShort(c.notRealizedCents)}`}
          </p>
        )}
      </Kpi>
      <Kpi label="Reservas" value={String(c.bookings)}>
        <Delta current={c.bookings} previous={p.bookings} label={previousLabel} />
      </Kpi>
      <Kpi
        label="Ticket médio"
        value={c.averageTicketCents === null ? "—" : formatBRLShort(c.averageTicketCents)}
      >
        <Delta
          current={c.averageTicketCents}
          previous={p.averageTicketCents}
          label={previousLabel}
        />
      </Kpi>
      <Kpi label="Horas reservadas" value={formatHours(c.bookedMinutes)}>
        <Delta current={c.bookedMinutes} previous={p.bookedMinutes} label={previousLabel} />
      </Kpi>
      <Kpi label="Cancelamentos" value={String(c.cancelled)}>
        {c.cancellationRate !== null && c.cancelled > 0 && (
          <p className="text-xs text-muted">{percent(c.cancellationRate)} das reservas</p>
        )}
        <Delta
          current={c.cancellationRate}
          previous={p.cancellationRate}
          points
          inverted
          label={previousLabel}
          pointsLabel={pointsLabel}
        />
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

function Heatmap({ data }: { data: VenuePerformance }) {
  const { hours, rows } = data.heatmap;
  if (hours.length === 0) return null;
  const hasData = rows.some((r) => r.cells.some((c) => (c ?? 0) > 0));

  return (
    <Card title="Horários mais cheios">
      {!hasData ? (
        <p className="py-6 text-center text-sm text-muted">Sem reservas neste período.</p>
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

function FieldsCard({ data }: { data: VenuePerformance }) {
  if (data.byField.length === 0) return null;
  return (
    <Card title="Por campo">
      <ul className="space-y-3">
        {data.byField.map((f) => (
          <li key={f.id} className="space-y-1.5">
            <div className="flex flex-wrap items-baseline justify-between gap-x-3">
              <p className="text-sm font-semibold text-ink">{f.name}</p>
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
          </li>
        ))}
      </ul>
    </Card>
  );
}

function SourcesCard({ data }: { data: VenuePerformance }) {
  const total = data.current.bookings;
  const sources = [
    { label: "Link", value: data.bySource.link, color: "bg-turf" },
    { label: "Painel", value: data.bySource.panel, color: "bg-lime" },
    { label: "Mensalistas", value: data.bySource.mensalista, color: "bg-amber-300" },
  ];
  return (
    <Card title="Origem das reservas">
      {total === 0 ? (
        <p className="text-sm text-muted">Sem reservas neste período.</p>
      ) : (
        <>
          <div className="flex h-3 overflow-hidden rounded-full bg-line/60">
            {sources.map(
              (s) =>
                s.value > 0 && (
                  <div key={s.label} className={s.color} style={{ width: `${(s.value / total) * 100}%` }} />
                ),
            )}
          </div>
          <ul className="space-y-1.5">
            {sources.map((s) => (
              <li key={s.label} className="flex items-center justify-between gap-2 text-sm">
                <span className="flex items-center gap-2 text-ink">
                  <span className={`inline-block h-2.5 w-2.5 rounded-full ${s.color}`} />
                  {s.label}
                </span>
                <span className="tabular-nums text-muted">
                  <span className="font-semibold text-ink">{s.value}</span> ·{" "}
                  {Math.round((s.value / total) * 100)}%
                </span>
              </li>
            ))}
          </ul>
        </>
      )}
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

export function AdminPerformancePanel({ slug }: { slug: string }) {
  const [period, setPeriod] = useState<PerformancePeriod>("week");
  const [offset, setOffset] = useState(0);
  const [cache, setCache] = useState<Record<string, VenuePerformance>>({});
  const [shown, setShown] = useState<VenuePerformance | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const key = `${period}|${offset}`;

  useEffect(() => {
    let active = true;
    setError(null);
    setLoading(true);
    getVenuePerformanceAction(slug, period, offset)
      .then((result) => {
        if (!active) return;
        if (result.ok) {
          setCache((prev) => ({ ...prev, [`${period}|${offset}`]: result.data }));
          setShown(result.data);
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
  }, [slug, period, offset]);

  // Mostra o período já visto (ou o último carregado) enquanto busca o novo, sem piscar.
  const display = cache[key] ?? shown;
  const title = periodTitle(period, offset);
  const isCurrent = !!display && display.period === period && display.offset === offset;
  const stale = loading && !isCurrent;

  return (
    <div className="space-y-4 animate-fade-up" style={{ animationDelay: "60ms" }}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="font-display text-xl font-bold text-ink">Desempenho</h2>
        <Toggle
          options={PERIODS}
          value={period}
          onChange={(p) => {
            setPeriod(p);
            setOffset(0);
          }}
        />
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

      {!shown ? (
        !error && (
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            {[0, 1, 2, 3, 4, 5].map((i) => (
              <div key={i} className="h-24 animate-pulse rounded-2xl border border-line bg-white/50" />
            ))}
          </div>
        )
      ) : (
        <div className={`space-y-4 transition-opacity ${stale ? "opacity-50" : ""}`}>
          <KpiGrid data={shown} />
          <DailyChart data={shown} />
          <Heatmap data={shown} />
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <FieldsCard data={shown} />
            <div className="space-y-4">
              <SourcesCard data={shown} />
              <TopCustomersCard data={shown} />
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
      )}
    </div>
  );
}
