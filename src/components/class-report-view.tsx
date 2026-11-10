"use client";

import { useEffect, useMemo, useState } from "react";
import { format, parseISO } from "date-fns";
import { ptBR } from "date-fns/locale";
import { getClassReportAction } from "@/lib/actions";
import type { ClassReport, ClassReportClass } from "@/lib/class-report";
import type { PerformancePeriod } from "@/lib/performance";
import { formatBRL } from "@/lib/money";
import { toCsv } from "@/lib/csv";
import { StudentStatusBadge } from "./class-billing";

type GroupBy = "coach" | "class" | "modality";

const GROUP_OPTIONS: { id: GroupBy; label: string }[] = [
  { id: "coach", label: "Professor" },
  { id: "class", label: "Turma" },
  { id: "modality", label: "Modalidade" },
];

type Group = {
  key: string;
  label: string;
  classes: ClassReportClass[];
  receivedCents: number;
  payments: number;
  monthlyCents: number;
  students: number;
  lateCount: number;
  lateCents: number;
  hoursPerMonth: number;
};

function sumGroup(key: string, label: string, classes: ClassReportClass[]): Group {
  const sum = (pick: (c: ClassReportClass) => number) => classes.reduce((n, c) => n + pick(c), 0);
  return {
    key,
    label,
    classes,
    receivedCents: sum((c) => c.receivedCents),
    payments: sum((c) => c.payments),
    monthlyCents: sum((c) => c.monthlyCents),
    students: sum((c) => c.students),
    lateCount: sum((c) => c.lateCount),
    lateCents: sum((c) => c.lateCents),
    hoursPerMonth: sum((c) => c.hoursPerMonth),
  };
}

function groupClasses(classes: ClassReportClass[], by: GroupBy): Group[] {
  if (by === "class") return classes.map((c) => sumGroup(c.id, c.name, [c]));
  const map = new Map<string, { label: string; list: ClassReportClass[] }>();
  for (const c of classes) {
    const key = by === "coach" ? c.coachKey : c.modality;
    const label = by === "coach" ? c.coachName : c.modality;
    const entry = map.get(key) ?? { label, list: [] };
    entry.list.push(c);
    map.set(key, entry);
  }
  return [...map.entries()]
    .map(([key, g]) => sumGroup(key, g.label, g.list))
    .sort((a, b) => b.monthlyCents - a.monthlyCents || b.receivedCents - a.receivedCents);
}

/** Valor mensal por hora de aula, em reais inteiros (centavos aqui só poluem a leitura). */
function perHour(g: Group) {
  return g.hoursPerMonth > 0 ? Math.round(g.monthlyCents / g.hoursPerMonth / 100) * 100 : null;
}

function Pills<T extends string>({
  options,
  value,
  onChange,
  label,
}: {
  options: { id: T; label: string }[];
  value: T;
  onChange: (id: T) => void;
  label: string;
}) {
  return (
    <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label={label}>
      <span className="text-xs text-muted">{label}</span>
      {options.map((o) => (
        <button
          key={o.id}
          type="button"
          aria-pressed={value === o.id}
          onClick={() => onChange(o.id)}
          className={`rounded-full px-3 py-1 text-xs font-semibold transition ${
            value === o.id ? "bg-turf text-on-turf" : "border border-line bg-white text-muted hover:text-ink"
          }`}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

function download(filename: string, content: string) {
  const url = URL.createObjectURL(new Blob([content], { type: "text/csv;charset=utf-8" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

const reais = (cents: number) => Math.round(cents) / 100;

function GroupRow({
  g,
  max,
  by,
  insideCoach,
  onOpen,
}: {
  g: Group;
  max: number;
  by: GroupBy;
  /** Turmas de um professor: a linha mostra a modalidade em vez de repetir o nome dele */
  insideCoach: boolean;
  onOpen: () => void;
}) {
  const hour = perHour(g);
  const classLine = insideCoach ? g.classes[0]?.modality : g.classes[0]?.coachName;
  const detail = [
    by !== "class" ? `${g.classes.length} ${g.classes.length === 1 ? "turma" : "turmas"}` : classLine,
    `${g.students} ${g.students === 1 ? "aluno" : "alunos"}`,
    `recebido ${formatBRL(g.receivedCents)}`,
    hour !== null ? `${formatBRL(hour)} por hora de quadra` : null,
  ].filter(Boolean);
  return (
    <li>
      <button
        type="button"
        onClick={onOpen}
        className="block w-full space-y-1.5 rounded-xl px-2 py-2 text-left transition hover:bg-lime-soft/50"
      >
        <div className="flex items-baseline justify-between gap-3">
          <span className="truncate text-sm font-semibold text-ink">{g.label}</span>
          <span className="shrink-0 text-sm font-semibold tabular-nums text-ink">{formatBRL(g.monthlyCents)}/mês</span>
        </div>
        <div className="h-2 overflow-hidden rounded-full bg-line/60">
          <div className="h-full rounded-full bg-turf" style={{ width: `${max > 0 ? (g.monthlyCents / max) * 100 : 0}%` }} />
        </div>
        <p className="text-xs text-muted">
          {detail.join(" · ")}
          {g.lateCount > 0 && (
            <span className="font-semibold text-danger">
              {" "}
              · {g.lateCount} em atraso ({formatBRL(g.lateCents)})
            </span>
          )}
        </p>
      </button>
    </li>
  );
}

function periodLabel(r: ClassReport, period: PerformancePeriod) {
  if (period === "month") return format(parseISO(r.start), "MMMM 'de' yyyy", { locale: ptBR });
  return `${format(parseISO(r.start), "dd/MM")} a ${format(parseISO(r.end), "dd/MM")}`;
}

export function ClassReportView({
  slug,
  period,
  offset,
}: {
  slug: string;
  period: PerformancePeriod;
  offset: number;
}) {
  const [groupBy, setGroupBy] = useState<GroupBy>("coach");
  const [drill, setDrill] = useState<{ by: GroupBy; key: string } | null>(null);
  const [classId, setClassId] = useState<string | null>(null);
  const [report, setReport] = useState<ClassReport | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    getClassReportAction(slug, period, offset)
      .then((result) => {
        if (!active) return;
        if (result.ok) setReport(result.data);
        else setError(result.error);
      })
      .catch(() => active && setError("Não foi possível carregar as turmas."))
      .finally(() => active && setLoading(false));
    return () => {
      active = false;
    };
  }, [slug, period, offset]);

  const classes = useMemo(() => report?.classes ?? [], [report]);
  const total = useMemo(() => sumGroup("all", "Todas", classes), [classes]);
  const groups = useMemo(() => groupClasses(classes, groupBy), [classes, groupBy]);
  const drillGroup = drill ? groupClasses(classes, drill.by).find((g) => g.key === drill.key) ?? null : null;
  const openClass = classId ? classes.find((c) => c.id === classId) ?? null : null;
  const listed = drillGroup ? groupClasses(drillGroup.classes, "class") : groups;
  const listedBy: GroupBy = drillGroup ? "class" : groupBy;
  const max = Math.max(0, ...listed.map((g) => g.monthlyCents));

  function open(g: Group, by: GroupBy) {
    if (by === "class") setClassId(g.key);
    else setDrill({ by, key: g.key });
  }

  function exportCsv() {
    if (openClass) {
      download(
        `turma-${openClass.name.replace(/[^\p{L}\p{N}]+/gu, "-")}.csv`,
        toCsv([
          ["Aluno", "Plano", "Valor do plano (R$)", "Valor mensal (R$)", "Situação", "Recebido no período (R$)"],
          ...openClass.studentRows.map((s) => [
            s.name,
            s.plan,
            s.priceCents !== null ? reais(s.priceCents) : null,
            reais(s.monthlyCents),
            s.statusLabel,
            reais(s.receivedCents),
          ]),
        ]),
      );
      return;
    }
    const head = listedBy === "coach" ? "Professor" : listedBy === "modality" ? "Modalidade" : "Turma";
    download(
      `mensalidades-${report?.start ?? ""}-a-${report?.end ?? ""}.csv`,
      toCsv([
        [head, "Turmas", "Alunos", "Valor mensal (R$)", "Recebido no período (R$)", "Pagamentos", "Em atraso (alunos)", "Em atraso (R$)", "R$ por hora de quadra"],
        ...listed.map((g) => {
          const hour = perHour(g);
          return [
            g.label,
            g.classes.length,
            g.students,
            reais(g.monthlyCents),
            reais(g.receivedCents),
            g.payments,
            g.lateCount,
            reais(g.lateCents),
            hour !== null ? reais(hour) : null,
          ];
        }),
      ]),
    );
  }

  if (error) {
    return <p className="rounded-xl bg-danger/10 px-3 py-2 text-sm text-danger">{error}</p>;
  }
  if (!report) {
    return <div className="h-64 animate-pulse rounded-2xl border border-line bg-white/50" />;
  }

  return (
    <div className={`space-y-4 transition-opacity ${loading ? "opacity-50" : ""}`}>
      <section className="space-y-3 rounded-2xl border border-line bg-white/80 p-4 sm:p-5">
        <p className="text-xs font-semibold uppercase tracking-wide text-muted">
          Mensalidades · {periodLabel(report, period)}
        </p>
        <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
          <p className="font-display text-3xl font-bold tabular-nums text-ink sm:text-4xl">{formatBRL(total.receivedCents)}</p>
          <p className="text-sm text-muted">
            recebido · {total.payments} {total.payments === 1 ? "pagamento" : "pagamentos"}
          </p>
        </div>
        <div className="grid grid-cols-2 gap-3 border-t border-line pt-3">
          <div>
            <p className="text-lg font-bold tabular-nums text-ink">{formatBRL(total.monthlyCents)}/mês</p>
            <p className="text-xs text-muted">
              valor por mês das turmas (trimestral ÷ 3, anual ÷ 12) · {total.students} alunos
            </p>
          </div>
          <div>
            <p className={`text-lg font-bold tabular-nums ${total.lateCount > 0 ? "text-danger" : "text-ink"}`}>
              {formatBRL(total.lateCents)}
            </p>
            <p className="text-xs text-muted">
              em atraso hoje · {total.lateCount} {total.lateCount === 1 ? "aluno" : "alunos"}
            </p>
          </div>
        </div>
      </section>

      <section className="space-y-3 rounded-2xl border border-line bg-white/80 p-4">
        {openClass ? (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <button type="button" onClick={() => setClassId(null)} className="text-sm font-semibold text-turf underline">
                ← Voltar
              </button>
              <button type="button" onClick={exportCsv} className="text-xs font-semibold text-muted underline">
                Exportar CSV
              </button>
            </div>
            <div>
              <h3 className="font-display text-base font-bold text-ink">{openClass.name}</h3>
              <p className="text-xs text-muted">
                {openClass.coachName} · {openClass.modality} · {formatBRL(openClass.monthlyCents)}/mês · recebido{" "}
                {formatBRL(openClass.receivedCents)}
                {!openClass.active && " · turma encerrada"}
              </p>
            </div>
            {openClass.studentRows.length === 0 ? (
              <p className="text-sm text-muted">Nenhum aluno ativo.</p>
            ) : (
              <ul className="divide-y divide-line overflow-hidden rounded-xl border border-line bg-white/80">
                {openClass.studentRows.map((s) => (
                  <li key={s.id} className="flex flex-wrap items-center gap-2 px-3 py-2">
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-semibold text-ink">{s.name}</p>
                      <p className="text-xs text-muted">
                        {s.plan}
                        {s.priceCents !== null && s.plan !== "Cortesia" ? ` · ${formatBRL(s.priceCents)}` : ""} · recebido{" "}
                        {formatBRL(s.receivedCents)}
                      </p>
                    </div>
                    <StudentStatusBadge status={s.status} nextDueDate={s.nextDueDate} today={report.today} />
                  </li>
                ))}
              </ul>
            )}
            <p className="text-xs text-muted">Para cobrar ou registrar pagamento, use a aba Turmas.</p>
          </div>
        ) : (
          <div className="space-y-3">
            {drillGroup ? (
              <div className="flex flex-wrap items-center justify-between gap-2">
                <button type="button" onClick={() => setDrill(null)} className="text-sm font-semibold text-turf underline">
                  ← {GROUP_OPTIONS.find((o) => o.id === drill?.by)?.label ?? "Voltar"}
                </button>
                <span className="text-sm font-semibold text-ink">{drillGroup.label}</span>
              </div>
            ) : (
              <Pills
                label="Agrupar por"
                options={GROUP_OPTIONS}
                value={groupBy}
                onChange={(g) => {
                  setGroupBy(g);
                  setDrill(null);
                }}
              />
            )}
            {listed.length === 0 ? (
              <p className="text-sm text-muted">Nenhuma turma cobrada pela arena neste período.</p>
            ) : (
              <ul className="space-y-1">
                {listed.map((g) => (
                  <GroupRow
                    key={g.key}
                    g={g}
                    max={max}
                    by={listedBy}
                    insideCoach={drill?.by === "coach"}
                    onOpen={() => open(g, listedBy)}
                  />
                ))}
              </ul>
            )}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs text-muted">Toque numa linha para ver o detalhe.</p>
              <button type="button" onClick={exportCsv} className="text-xs font-semibold text-muted underline">
                Exportar CSV
              </button>
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
