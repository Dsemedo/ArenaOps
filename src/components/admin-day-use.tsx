"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { SAND_SPORTS, SAND_SPORT_LABEL } from "@/lib/ball-rental";
import {
  addDayUseCheckInAction,
  endDayUseSessionAction,
  markDayUseCheckInPaidAction,
  saveDayUseSessionAction,
  voidDayUseCheckInAction,
} from "@/lib/day-use-actions";
import type { DayUseBoard, DayUseCheckInDTO, DayUseSessionDTO } from "@/lib/day-use";
import { centsToInput, formatBRL } from "@/lib/money";
import { PAYMENT_METHODS, paymentMethodLabel } from "@/lib/payment";
import { formatDateLabel, formatShortDate, minuteToTime } from "@/lib/time";
import { WEEK_ORDER } from "@/lib/venue-hours";
import { whatsappHref } from "@/lib/whatsapp";
import type { FieldDTO } from "./admin-panels";
import { CustomerFields } from "./customer-fields";
import { DateField } from "./date-field";
import { Badge, Button, Input, Select } from "./ui";
import { WhatsAppIcon } from "./whatsapp-icon";

const WEEKDAY_LABEL = ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"];
const RECEIVED = PAYMENT_METHODS.filter((m) => m.value !== "unpaid" && m.value !== "mercadopago");

export function AdminDayUsePanel({
  slug,
  date,
  today,
  fields,
  board,
  canEdit,
  canCheckIn,
  onSelectDate,
}: {
  slug: string;
  date: string;
  today?: string;
  fields: FieldDTO[];
  board: DayUseBoard;
  canEdit: boolean;
  canCheckIn: boolean;
  onSelectDate?: (dateISO: string) => void;
}) {
  const router = useRouter();
  const effectiveToday = today ?? date;
  const sand = fields.filter((f) => f.active && f.category === "areia");
  const [editing, setEditing] = useState<DayUseSessionDTO | null>(null);
  const [creating, setCreating] = useState(false);

  function goToDate(targetDate: string) {
    if (onSelectDate) {
      onSelectDate(targetDate);
      return;
    }
    router.push(`/a/${slug}/admin?date=${targetDate}&tab=dayuse`, { scroll: false });
  }

  return (
    <div className="space-y-5">
      {board.upcomingDates.length > 0 && (
        <section className="space-y-2 rounded-2xl border border-line bg-white/80 p-3">
          <p className="text-xs font-semibold uppercase tracking-wide text-muted">
            Próximos dias com day use — escolha o dia para cadastrar quem vai
          </p>
          <div className="flex flex-wrap gap-1.5">
            {board.upcomingDates.map((d) => {
              const active = d.date === date;
              return (
                <button
                  key={d.date}
                  type="button"
                  onClick={() => goToDate(d.date)}
                  aria-pressed={active}
                  className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold transition ${
                    active
                      ? "border-turf bg-turf text-on-turf"
                      : "border-line bg-white text-ink hover:border-turf/40 hover:bg-lime-soft/50"
                  }`}
                >
                  <span>{d.label}</span>
                  {d.count > 0 && (
                    <span
                      className={`rounded-full px-1.5 py-0.5 text-[10px] font-bold leading-none ${
                        active ? "bg-white/25 text-on-turf" : "bg-lime-soft text-turf-deep"
                      }`}
                    >
                      {d.count}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </section>
      )}

      <section className="space-y-3">
        <div>
          <h2 className="font-display text-lg font-bold text-ink">
            Participantes em {formatDateLabel(date)}
          </h2>
          <p className="text-sm text-muted">
            Cadastre quem vai neste dia específico e o valor pago. Cada data tem sua própria lista de pessoas.
          </p>
        </div>
        {board.blocked.length > 0 && (
          <div className="rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-950">
            {board.blocked.map((b) => (
              <p key={`${b.sessionId}-${b.fieldName}`}>
                {b.fieldName} não entrou no day use: o horário está com {b.blockedByName}.
              </p>
            ))}
          </div>
        )}
        {board.today.length === 0 ? (
          <div className="space-y-2 rounded-xl border border-line bg-white/80 px-3 py-3 text-sm text-muted">
            <p>Neste dia não há day use programado.</p>
            {board.upcomingDates.length > 0 && (
              <p className="text-xs">
                Selecione uma data no calendário acima ou toque num dos próximos dias com day use para cadastrar os participantes daquela data.
              </p>
            )}
          </div>
        ) : (
          board.today.map((block) => (
            <DayUseSessionCheckIns
              key={`${block.session.id}-${date}`}
              slug={slug}
              date={date}
              session={block.session}
              checkIns={block.checkIns}
              totalCents={block.totalCents}
              pendingCents={block.pendingCents}
              canCheckIn={canCheckIn}
              showHeader
            />
          ))
        )}
      </section>

      <section className="space-y-3">
        <div className="flex items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-lg font-bold text-ink">Períodos configurados</h2>
            <p className="text-xs text-muted">
              Regras de dias e horários em que a quadra fica separada para day use.
            </p>
          </div>
          {canEdit && sand.length > 0 && !creating && !editing && (
            <Button type="button" onClick={() => setCreating(true)}>
              Novo período
            </Button>
          )}
        </div>
        {sand.length === 0 && (
          <p className="rounded-xl border border-line bg-white/80 px-3 py-3 text-sm text-muted">
            Cadastre uma quadra de areia para abrir day use.
          </p>
        )}
        {(creating || editing) && canEdit && (
          <SessionForm
            key={editing?.id ?? "new"}
            slug={slug}
            date={date}
            today={effectiveToday}
            fields={sand}
            session={editing}
            onClose={() => {
              setCreating(false);
              setEditing(null);
            }}
          />
        )}
        {board.active.length === 0 && !creating ? (
          <p className="text-sm text-muted">Nenhum período cadastrado.</p>
        ) : (
          <ul className="space-y-2">
            {board.active.map((session) => (
              <li key={session.id} className="space-y-2 rounded-2xl border border-line bg-white/80 p-3">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="font-semibold text-ink">
                      {session.weekdaysLabel} · {minuteToTime(session.startMinute)}–{minuteToTime(session.endMinute)}
                    </p>
                    <Badge tone={session.singleDate ? "warning" : "lime"}>
                      {session.singleDate ? "Avulso" : "Recorrente"}
                    </Badge>
                  </div>
                  <p className="text-sm text-muted">
                    {session.fieldNames.join(", ")} · {session.sportLabel}
                  </p>
                  <p className="mt-1 text-sm tabular-nums text-ink">
                    Visitante {formatBRL(session.visitorPriceCents)} · Aluno {formatBRL(session.studentPriceCents)}
                  </p>
                </div>

                {session.upcomingDates.length > 0 && (
                  <div className="space-y-1 border-t border-line/70 pt-2">
                    <span className="block text-xs font-medium text-muted">
                      Cadastrar / ver pessoas do dia:
                    </span>
                    <div className="flex flex-wrap gap-1.5">
                      {session.upcomingDates.slice(0, 4).map((d) => {
                        const active = d.date === date;
                        return (
                          <button
                            key={d.date}
                            type="button"
                            onClick={() => {
                              goToDate(d.date);
                              window.scrollTo({ top: 0, behavior: "smooth" });
                            }}
                            className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-xs font-semibold transition ${
                              active
                                ? "border-turf bg-turf text-on-turf"
                                : "border-line bg-sand/60 text-ink hover:border-turf/40 hover:bg-lime-soft/50"
                            }`}
                          >
                            <span>{d.label}</span>
                            {d.count > 0 && <span className="opacity-80">({d.count})</span>}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                {canEdit && !creating && !editing && (
                  <div className="flex gap-2 pt-1">
                    <Button type="button" variant="secondary" onClick={() => setEditing(session)}>
                      Editar regra
                    </Button>
                    <EndButton slug={slug} sessionId={session.id} isSingleDate={session.singleDate !== null} />
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

export function DayUseSessionCheckIns({
  slug,
  date,
  session,
  checkIns,
  totalCents,
  pendingCents,
  canCheckIn,
  showHeader = true,
}: {
  slug: string;
  date: string;
  session: DayUseSessionDTO;
  checkIns: DayUseCheckInDTO[];
  totalCents: number;
  pendingCents: number;
  canCheckIn: boolean;
  showHeader?: boolean;
}) {
  return (
    <article className="space-y-3 rounded-2xl border border-line bg-white/80 p-3">
      {showHeader ? (
        <div>
          <p className="font-semibold text-ink">
            {minuteToTime(session.startMinute)}–{minuteToTime(session.endMinute)} · {session.fieldNames.join(", ")}
          </p>
          <p className="text-sm text-muted">
            {session.sportLabel} · valor padrão: visitante {formatBRL(session.visitorPriceCents)} · aluno{" "}
            {formatBRL(session.studentPriceCents)}
          </p>
        </div>
      ) : (
        <div>
          <p className="text-sm font-semibold text-ink">
            Participantes de {formatShortDate(date)}
          </p>
          <p className="text-xs text-muted">
            Valor padrão: visitante {formatBRL(session.visitorPriceCents)} · aluno {formatBRL(session.studentPriceCents)}.
            Esta lista vale só para {formatShortDate(date)}.
          </p>
        </div>
      )}

      {checkIns.length === 0 ? (
        <p className="rounded-xl border border-dashed border-line bg-sand/40 px-3 py-2.5 text-sm text-muted">
          Nenhuma pessoa cadastrada em {formatShortDate(date)}.
        </p>
      ) : (
        <ul className="divide-y divide-line/70 overflow-hidden rounded-xl border border-line bg-white">
          {checkIns.map((c) => (
            <CheckInRow key={c.id} slug={slug} checkIn={c} canCheckIn={canCheckIn} />
          ))}
        </ul>
      )}

      <p className="text-sm font-semibold tabular-nums text-ink">
        {checkIns.length} {checkIns.length === 1 ? "pessoa" : "pessoas"} · {formatBRL(totalCents)} recebidos
        {pendingCents > 0 ? (
          <span className="font-normal text-amber-800"> · {formatBRL(pendingCents)} a receber</span>
        ) : null}
      </p>

      {canCheckIn && <CheckInForm slug={slug} date={date} session={session} />}
    </article>
  );
}

function CheckInRow({
  slug,
  checkIn,
  canCheckIn,
}: {
  slug: string;
  checkIn: DayUseCheckInDTO;
  canCheckIn: boolean;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [receiving, setReceiving] = useState(false);
  const [method, setMethod] = useState("pix");
  const [error, setError] = useState<string | null>(null);
  const wa = checkIn.phone ? whatsappHref(checkIn.phone) : null;

  return (
    <li className="space-y-2 px-3 py-2.5 text-sm">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="font-medium text-ink">{checkIn.name}</span>
            {checkIn.amountCents > 0 &&
              (checkIn.paid ? (
                <Badge tone="lime">
                  Pago{checkIn.paymentMethod ? ` · ${paymentMethodLabel(checkIn.paymentMethod)}` : ""}
                </Badge>
              ) : (
                <Badge tone="warning">A receber</Badge>
              ))}
          </div>
          <span className="block text-xs text-muted">
            {checkIn.kindLabel}
            {checkIn.phone ? ` · ${checkIn.phone}` : ""}
            {checkIn.amountCents > 0 ? ` · ${formatBRL(checkIn.amountCents)}` : ""}
          </span>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {wa && (
            <a
              href={wa}
              target="_blank"
              rel="noopener noreferrer"
              title="Abrir WhatsApp"
              aria-label={`WhatsApp ${checkIn.name}`}
              className="text-turf hover:opacity-80"
            >
              <WhatsAppIcon className="h-4 w-4" />
            </a>
          )}
          {canCheckIn && !checkIn.paid && !receiving && (
            <button
              type="button"
              onClick={() => setReceiving(true)}
              className="rounded-lg bg-turf px-2 py-1 text-xs font-semibold text-on-turf hover:bg-turf-deep"
            >
              Recebi
            </button>
          )}
          {canCheckIn && <VoidButton slug={slug} checkInId={checkIn.id} />}
        </div>
      </div>

      {receiving && canCheckIn && (
        <div className="flex flex-wrap items-center gap-2 rounded-xl bg-lime-soft/50 p-2">
          <select
            aria-label="Forma de pagamento"
            value={method}
            onChange={(e) => setMethod(e.target.value)}
            className="flex-1 rounded-lg border border-line bg-white px-2.5 py-1.5 text-xs text-ink"
          >
            {RECEIVED.map((m) => (
              <option key={m.value} value={m.value}>
                {m.label}
              </option>
            ))}
          </select>
          <Button
            type="button"
            disabled={pending}
            className="px-3 py-1.5 text-xs"
            onClick={() => {
              setError(null);
              startTransition(async () => {
                const res = await markDayUseCheckInPaidAction(slug, checkIn.id, method);
                if (!res.ok) {
                  setError(res.error);
                  return;
                }
                setReceiving(false);
                router.refresh();
              });
            }}
          >
            {pending ? "Salvando…" : "Confirmar"}
          </Button>
          <button
            type="button"
            disabled={pending}
            onClick={() => setReceiving(false)}
            className="px-2 py-1 text-xs font-semibold text-muted hover:text-ink"
          >
            Cancelar
          </button>
          {error && <p className="w-full text-xs text-danger">{error}</p>}
        </div>
      )}
    </li>
  );
}

function CheckInForm({ slug, date, session }: { slug: string; date: string; session: DayUseSessionDTO }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [formKey, setFormKey] = useState(0);
  const [kind, setKind] = useState("visitor");
  const [amount, setAmount] = useState(centsToInput(session.visitorPriceCents));
  const [paymentMethod, setPaymentMethod] = useState("pix");
  const receives = kind === "visitor" || kind === "student";

  return (
    <form
      className="space-y-3 border-t border-line pt-3"
      onSubmit={(e) => {
        e.preventDefault();
        const fd = new FormData(e.currentTarget);
        fd.set("sessionId", session.id);
        fd.set("date", date);
        fd.set("kind", kind);
        if (receives) {
          fd.set("amount", amount);
          fd.set("paymentMethod", paymentMethod);
        }
        setError(null);
        startTransition(async () => {
          const result = await addDayUseCheckInAction(slug, fd);
          if (!result.ok) {
            setError(result.error);
            return;
          }
          setFormKey((k) => k + 1);
          setKind("visitor");
          setAmount(centsToInput(session.visitorPriceCents));
          setPaymentMethod("pix");
          router.refresh();
        });
      }}
    >
      <p className="text-xs font-semibold uppercase tracking-wide text-muted">
        Adicionar pessoa em {formatShortDate(date)}
      </p>
      <CustomerFields
        key={formKey}
        slug={slug}
        nameField="name"
        nameLabel="Nome"
        nameRequired
        nameMaxLength={80}
        phoneField="phone"
        phoneLabel="Telefone / WhatsApp"
        phoneHint="Opcional"
        fieldsClassName="grid gap-3 sm:grid-cols-2"
      />
      <Select
        label="Tipo"
        name="kind"
        value={kind}
        onChange={(e) => {
          const next = e.target.value;
          setKind(next);
          if (next === "student") setAmount(centsToInput(session.studentPriceCents));
          if (next === "visitor") setAmount(centsToInput(session.visitorPriceCents));
        }}
      >
        <option value="visitor">Visitante</option>
        <option value="student">Aluno</option>
        <option value="courtesy">Cortesia</option>
        <option value="pass">Gympass / Wellhub / TotalPass</option>
      </Select>
      {receives && (
        <div className="grid gap-3 sm:grid-cols-2">
          <Input
            label="Valor (R$)"
            name="amount"
            inputMode="decimal"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            required
          />
          <Select
            label="Pagamento"
            name="paymentMethod"
            value={paymentMethod}
            onChange={(e) => setPaymentMethod(e.target.value)}
          >
            {RECEIVED.map((m) => (
              <option key={m.value} value={m.value}>
                Já pagou · {m.label}
              </option>
            ))}
            <option value="unpaid">A receber (vai pagar no dia)</option>
          </Select>
        </div>
      )}
      {error && <p className="rounded-xl bg-danger/10 px-3 py-2 text-sm text-danger">{error}</p>}
      <Button type="submit" className="w-full" disabled={pending}>
        {pending ? "Cadastrando…" : `Cadastrar em ${formatShortDate(date)}`}
      </Button>
    </form>
  );
}

function SessionForm({
  slug,
  date,
  today,
  fields,
  session,
  onClose,
}: {
  slug: string;
  date: string;
  today: string;
  fields: FieldDTO[];
  session: DayUseSessionDTO | null;
  onClose: () => void;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [mode, setMode] = useState<"recurring" | "single">(session?.singleDate ? "single" : "recurring");
  const [singleDate, setSingleDate] = useState<string>(
    session?.singleDate ?? (date >= today ? date : today),
  );
  const [days, setDays] = useState<number[]>(session?.weekdays ?? [6]);
  const [fieldIds, setFieldIds] = useState<string[]>(session?.fieldIds ?? []);

  return (
    <form
      className="space-y-3 rounded-2xl border border-turf/30 bg-lime-soft/40 p-3"
      onSubmit={(e) => {
        e.preventDefault();
        const fd = new FormData(e.currentTarget);
        if (session) fd.set("sessionId", session.id);
        fd.set("mode", mode);
        if (mode === "single") {
          fd.set("singleDate", singleDate);
        } else {
          fd.delete("singleDate");
          for (const day of days) fd.append("weekday", String(day));
        }
        for (const id of fieldIds) fd.append("fieldId", id);
        setError(null);
        startTransition(async () => {
          const result = await saveDayUseSessionAction(slug, fd);
          if (!result.ok) {
            setError(result.error);
            return;
          }
          onClose();
          router.refresh();
        });
      }}
    >
      <p className="font-semibold text-ink">{session ? "Editar período" : "Novo período"}</p>
      <div className="space-y-1.5">
        <span className="block text-sm font-medium text-ink">Frequência</span>
        <div className="grid grid-cols-2 gap-2">
          {[
            { value: "recurring" as const, label: "Recorrente" },
            { value: "single" as const, label: "Dia específico (avulso)" },
          ].map((option) => (
            <button
              key={option.value}
              type="button"
              aria-pressed={mode === option.value}
              onClick={() => setMode(option.value)}
              className={`rounded-xl border px-3 py-2 text-sm font-semibold transition ${
                mode === option.value
                  ? "border-turf bg-turf text-on-turf"
                  : "border-line bg-white text-ink hover:border-turf/40"
              }`}
            >
              {option.label}
            </button>
          ))}
        </div>
      </div>
      {mode === "recurring" ? (
        <fieldset className="space-y-2">
          <legend className="text-sm font-medium text-ink">Dias da semana</legend>
          <div className="flex flex-wrap gap-2">
            {WEEK_ORDER.map((day) => (
              <label
                key={day}
                className={`cursor-pointer rounded-xl border px-3 py-1.5 text-sm font-semibold ${
                  days.includes(day) ? "border-turf bg-turf text-on-turf" : "border-line bg-white text-ink"
                }`}
              >
                <input
                  type="checkbox"
                  className="sr-only"
                  checked={days.includes(day)}
                  onChange={() =>
                    setDays((current) =>
                      current.includes(day) ? current.filter((d) => d !== day) : [...current, day],
                    )
                  }
                />
                {WEEKDAY_LABEL[day]}
              </label>
            ))}
          </div>
        </fieldset>
      ) : (
        <DateField
          label="Data"
          name="singleDate"
          value={singleDate}
          today={today}
          minDate={today}
          onChange={setSingleDate}
        />
      )}
      <div className="grid grid-cols-2 gap-3">
        <Input
          label="Início"
          name="startTime"
          type="time"
          required
          defaultValue={session ? minuteToTime(session.startMinute) : "08:00"}
        />
        <Input
          label="Fim"
          name="endTime"
          type="time"
          required
          defaultValue={session ? minuteToTime(session.endMinute) : "12:00"}
        />
      </div>
      <fieldset className="space-y-2">
        <legend className="text-sm font-medium text-ink">Quadras</legend>
        {fields.map((f) => (
          <label key={f.id} className="flex items-center gap-2 text-sm text-ink">
            <input
              type="checkbox"
              checked={fieldIds.includes(f.id)}
              onChange={() =>
                setFieldIds((current) =>
                  current.includes(f.id) ? current.filter((id) => id !== f.id) : [...current, f.id],
                )
              }
            />
            {f.name}
          </label>
        ))}
      </fieldset>
      <Select label="Esporte" name="sandSport" defaultValue={session?.sandSport ?? ""}>
        <option value="">Areia livre</option>
        {SAND_SPORTS.map((sport) => (
          <option key={sport} value={sport}>
            {SAND_SPORT_LABEL[sport]}
          </option>
        ))}
      </Select>
      <div className="grid grid-cols-2 gap-3">
        <Input
          label="Visitante"
          name="visitorPrice"
          inputMode="decimal"
          required
          defaultValue={session ? centsToInput(session.visitorPriceCents) : "20"}
        />
        <Input
          label="Aluno"
          name="studentPrice"
          inputMode="decimal"
          required
          defaultValue={session ? centsToInput(session.studentPriceCents) : "0"}
        />
      </div>
      {error && (
        <p className="whitespace-pre-line rounded-xl bg-danger/10 px-3 py-2 text-sm text-danger">{error}</p>
      )}
      <div className="flex gap-2">
        <Button type="button" variant="secondary" className="flex-1" disabled={pending} onClick={onClose}>
          Cancelar
        </Button>
        <Button
          type="submit"
          className="flex-1"
          disabled={pending || (mode === "recurring" ? days.length === 0 : !singleDate) || fieldIds.length === 0}
        >
          {pending ? "Salvando…" : "Salvar"}
        </Button>
      </div>
    </form>
  );
}

function EndButton({
  slug,
  sessionId,
  isSingleDate,
}: {
  slug: string;
  sessionId: string;
  isSingleDate: boolean;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  return (
    <div>
      <Button
        type="button"
        variant="ghost"
        className="text-danger"
        disabled={pending}
        onClick={() => {
          const message = isSingleDate
            ? "Cancelar este day use avulso? As quadras ficam livres nessa data."
            : "Encerrar este day use? Ele sai da agenda a partir de amanhã.";
          if (!confirm(message)) return;
          setError(null);
          startTransition(async () => {
            const result = await endDayUseSessionAction(slug, sessionId);
            if (!result.ok) {
              setError(result.error);
              return;
            }
            router.refresh();
          });
        }}
      >
        {pending ? "Encerrando…" : "Encerrar"}
      </Button>
      {error && <p className="text-xs text-danger">{error}</p>}
    </div>
  );
}

function VoidButton({ slug, checkInId }: { slug: string; checkInId: string }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  return (
    <button
      type="button"
      disabled={pending}
      className="shrink-0 text-xs font-semibold text-danger disabled:opacity-50"
      onClick={() => {
        if (!confirm("Tirar esta pessoa da lista?")) return;
        startTransition(async () => {
          const result = await voidDayUseCheckInAction(slug, checkInId);
          if (result.ok) router.refresh();
        });
      }}
    >
      Tirar
    </button>
  );
}
