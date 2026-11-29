"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { SAND_SPORTS, SAND_SPORT_LABEL } from "@/lib/ball-rental";
import {
  addDayUseCheckInAction,
  endDayUseSessionAction,
  saveDayUseSessionAction,
  voidDayUseCheckInAction,
} from "@/lib/day-use-actions";
import type { DayUseBoard, DayUseSessionDTO } from "@/lib/day-use";
import { centsToInput, formatBRL } from "@/lib/money";
import { PAYMENT_METHODS } from "@/lib/payment";
import { formatDateLabel, minuteToTime } from "@/lib/time";
import { WEEK_ORDER } from "@/lib/venue-hours";
import type { FieldDTO } from "./admin-panels";
import { DateField } from "./date-field";
import { Badge, Button, Input, Select } from "./ui";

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
}: {
  slug: string;
  date: string;
  today?: string;
  fields: FieldDTO[];
  board: DayUseBoard;
  canEdit: boolean;
  canCheckIn: boolean;
}) {
  const effectiveToday = today ?? date;
  const sand = fields.filter((f) => f.active && f.category === "areia");
  const [editing, setEditing] = useState<DayUseSessionDTO | null>(null);
  const [creating, setCreating] = useState(false);

  return (
    <div className="space-y-4">
      <section className="space-y-3">
        <div>
          <h2 className="font-display text-lg font-bold text-ink">Day use de {formatDateLabel(date)}</h2>
          <p className="text-sm text-muted">
            Quem chegou e pagou neste dia. A quadra desse período não entra na locação por hora.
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
          <p className="rounded-xl border border-line bg-white/80 px-3 py-3 text-sm text-muted">
            Neste dia não há day use.
          </p>
        ) : (
          board.today.map((block) => (
            <DayCheckIns
              key={block.session.id}
              slug={slug}
              date={date}
              session={block.session}
              checkIns={block.checkIns}
              totalCents={block.totalCents}
              canCheckIn={canCheckIn}
            />
          ))
        )}
      </section>

      <section className="space-y-3">
        <div className="flex items-center justify-between gap-3">
          <h2 className="font-display text-lg font-bold text-ink">Períodos</h2>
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
              <li key={session.id} className="rounded-2xl border border-line bg-white/80 p-3">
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
                {canEdit && !creating && !editing && (
                  <div className="mt-2 flex gap-2">
                    <Button type="button" variant="secondary" onClick={() => setEditing(session)}>
                      Editar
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

function DayCheckIns({
  slug,
  date,
  session,
  checkIns,
  totalCents,
  canCheckIn,
}: {
  slug: string;
  date: string;
  session: DayUseSessionDTO;
  checkIns: DayUseBoard["today"][number]["checkIns"];
  totalCents: number;
  canCheckIn: boolean;
}) {
  return (
    <article className="space-y-3 rounded-2xl border border-line bg-white/80 p-3">
      <div>
        <p className="font-semibold text-ink">
          {minuteToTime(session.startMinute)}–{minuteToTime(session.endMinute)} · {session.fieldNames.join(", ")}
        </p>
        <p className="text-sm text-muted">
          {session.sportLabel} · visitante {formatBRL(session.visitorPriceCents)} · aluno{" "}
          {formatBRL(session.studentPriceCents)}
        </p>
      </div>
      {checkIns.length === 0 ? (
        <p className="text-sm text-muted">Ninguém lançado ainda.</p>
      ) : (
        <ul className="space-y-1.5">
          {checkIns.map((c) => (
            <li key={c.id} className="flex items-start justify-between gap-2 text-sm">
              <span className="min-w-0">
                <span className="font-medium text-ink">{c.name}</span>
                <span className="block text-xs text-muted">
                  {c.kindLabel}
                  {c.phone ? ` · ${c.phone}` : ""}
                  {c.amountCents > 0 ? ` · ${formatBRL(c.amountCents)}` : ""}
                </span>
              </span>
              {canCheckIn && <VoidButton slug={slug} checkInId={c.id} />}
            </li>
          ))}
        </ul>
      )}
      <p className="text-sm font-semibold tabular-nums text-ink">
        {checkIns.length} {checkIns.length === 1 ? "pessoa" : "pessoas"} · {formatBRL(totalCents)}
      </p>
      {canCheckIn && <CheckInForm slug={slug} date={date} session={session} />}
    </article>
  );
}

function CheckInForm({ slug, date, session }: { slug: string; date: string; session: DayUseSessionDTO }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [kind, setKind] = useState("visitor");
  const [amount, setAmount] = useState(centsToInput(session.visitorPriceCents));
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
        if (receives) fd.set("amount", amount);
        setError(null);
        startTransition(async () => {
          const result = await addDayUseCheckInAction(slug, fd);
          if (!result.ok) {
            setError(result.error);
            return;
          }
          (e.target as HTMLFormElement).reset();
          setKind("visitor");
          setAmount(centsToInput(session.visitorPriceCents));
          router.refresh();
        });
      }}
    >
      <Input label="Nome" name="name" required minLength={2} maxLength={80} autoComplete="name" />
      <Input label="Telefone" name="phone" autoComplete="tel" hint="Opcional" />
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
        <>
          <Input
            label="Valor recebido"
            name="amount"
            inputMode="decimal"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            required
          />
          <Select label="Como pagou" name="paymentMethod" defaultValue="pix">
            {RECEIVED.map((m) => (
              <option key={m.value} value={m.value}>
                {m.label}
              </option>
            ))}
          </Select>
        </>
      )}
      {error && <p className="rounded-xl bg-danger/10 px-3 py-2 text-sm text-danger">{error}</p>}
      <Button type="submit" className="w-full" disabled={pending}>
        {pending ? "Lançando…" : "Lançar"}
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
