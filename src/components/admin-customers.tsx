"use client";

import { useCallback, useEffect, useMemo, useRef, useState, useTransition, type ReactNode } from "react";
import { format, parseISO } from "date-fns";
import { Badge, Button, Input } from "./ui";
import { WhatsAppIcon } from "./whatsapp-icon";
import {
  deleteCustomerAction,
  getCustomerAction,
  listCustomersAction,
  updateCustomerAction,
} from "@/lib/customer-actions";
import {
  CUSTOMER_HISTORY_PAGE,
  CUSTOMER_NAME_MAX,
  DELETE_CONFIRM_WORD,
  customerKeyOf,
  matchesCustomerSearch,
  normalizePhone,
  type CustomerBookingRow,
  type CustomerClassRow,
  type CustomerDetail,
  type CustomerListItem,
} from "@/lib/customers";
import { isCourtesy, planLabel, studentPaymentMethodLabel } from "@/lib/class-billing";
import { StudentStatusBadge } from "./class-billing";
import { formatBRL } from "@/lib/money";
import { paymentMethodLabel } from "@/lib/payment";
import { formatCompactDateLabel, formatShortDate, minuteToTime, weekdayName } from "@/lib/time";
import { whatsappHref } from "@/lib/whatsapp";
import { formatPhoneBR } from "@/lib/phone";
import { PhoneInput } from "./phone-input";

const FAILED = "Não foi possível falar com o servidor. Verifique a conexão e tente de novo.";
const LIST_PAGE = 50;
/** Marca no histórico do navegador que o perfil está aberto (o cliente não vai para a URL). */
const HISTORY_FLAG = "arenaopsCustomer";

function plural(n: number, one: string, many: string) {
  return `${n} ${n === 1 ? one : many}`;
}

function fullDate(dateISO: string) {
  return format(parseISO(dateISO), "dd/MM/yyyy");
}

function WhatsAppLink({ name, phone }: { name: string; phone: string }) {
  const href = whatsappHref(phone);
  if (!href) return null;
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      aria-label={`WhatsApp ${name}`}
      className="flex h-10 shrink-0 items-center justify-center gap-2 rounded-xl border border-turf/20 bg-lime-soft/50 px-4 text-sm font-semibold text-turf transition hover:border-turf/40 hover:bg-lime-soft"
    >
      <WhatsAppIcon className="h-5 w-5" />
      WhatsApp
    </a>
  );
}

function Kpi({ label, value, tone }: { label: string; value: string; tone?: "danger" }) {
  return (
    <div className="min-w-0 space-y-1 rounded-2xl border border-line bg-white/80 p-3 sm:p-4">
      <p className="text-xs font-semibold text-muted">{label}</p>
      <p
        className={`truncate font-display text-lg font-bold tabular-nums ${
          tone === "danger" ? "text-danger" : "text-ink"
        }`}
      >
        {value}
      </p>
    </div>
  );
}

function Situation({ r }: { r: CustomerBookingRow }) {
  if (r.status === "cancelled") {
    const by = r.cancelledBy === "customer" ? " pelo cliente" : r.cancelledBy === "arena" ? " pela arena" : "";
    return <Badge tone="muted">Cancelada{by}</Badge>;
  }
  if (r.status === "notRealized") return <Badge tone="danger">Não pagou / não veio</Badge>;
  if (r.status === "upcoming") return <span className="text-xs text-muted">{r.mensalista ? "Mensalista" : "Avulsa"}</span>;
  return <span className="text-sm text-ink">{paymentMethodLabel(r.paymentMethod)}</span>;
}

function price(r: CustomerBookingRow) {
  return r.priceCents === null ? "—" : `${r.estimated ? "~" : ""}${formatBRL(r.priceCents)}`;
}

function HistoryTable({ rows, withComandas }: { rows: CustomerBookingRow[]; withComandas: boolean }) {
  return (
    <>
      {/* Celular: uma linha por reserva */}
      <ul className="divide-y divide-line sm:hidden">
        {rows.map((r, i) => {
          const muted = r.status === "cancelled";
          return (
            <li key={`${r.date}-${r.startMinute}-${i}`} className="flex items-start justify-between gap-3 py-3">
              <span className="min-w-0 space-y-1">
                <span className={`block text-sm font-semibold ${muted ? "text-muted line-through" : "text-ink"}`}>
                  {formatCompactDateLabel(r.date)} · {minuteToTime(r.startMinute)}–{minuteToTime(r.endMinute)}
                </span>
                <span className="block text-xs text-muted">{r.fieldName}</span>
                <span className="flex flex-wrap items-center gap-1.5">
                  <Situation r={r} />
                  {r.mensalista && r.status !== "upcoming" && <Badge tone="lime">Mensalista</Badge>}
                  {r.comandaCents !== null && <Badge>Comanda {formatBRL(r.comandaCents)}</Badge>}
                </span>
              </span>
              <span className={`shrink-0 text-sm tabular-nums ${muted ? "text-muted" : "font-semibold text-ink"}`}>
                {price(r)}
              </span>
            </li>
          );
        })}
      </ul>

      {/* Tela maior: tabela */}
      <table className="hidden w-full text-left text-sm sm:table">
        <thead>
          <tr className="border-b border-line text-xs font-semibold text-muted">
            <th className="py-2 pr-3 font-semibold">Data</th>
            <th className="py-2 pr-3 font-semibold">Horário</th>
            <th className="py-2 pr-3 font-semibold">Espaço</th>
            <th className="py-2 pr-3 font-semibold">Situação</th>
            {withComandas && <th className="py-2 pr-3 text-right font-semibold">Comanda</th>}
            <th className="py-2 text-right font-semibold">Valor</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-line">
          {rows.map((r, i) => {
            const muted = r.status === "cancelled";
            return (
              <tr key={`${r.date}-${r.startMinute}-${i}`} className={muted ? "text-muted" : "text-ink"}>
                <td className={`py-2.5 pr-3 font-semibold ${muted ? "line-through" : ""}`}>
                  {formatCompactDateLabel(r.date)}
                </td>
                <td className="py-2.5 pr-3 tabular-nums">
                  {minuteToTime(r.startMinute)}–{minuteToTime(r.endMinute)}
                </td>
                <td className="py-2.5 pr-3">
                  <span className="flex flex-wrap items-center gap-1.5">
                    {r.fieldName}
                    {r.mensalista && r.status !== "upcoming" && <Badge tone="lime">Mensalista</Badge>}
                  </span>
                </td>
                <td className="py-2.5 pr-3">
                  <Situation r={r} />
                </td>
                {withComandas && (
                  <td className="py-2.5 pr-3 text-right tabular-nums">
                    {r.comandaCents === null ? "—" : formatBRL(r.comandaCents)}
                  </td>
                )}
                <td className={`py-2.5 text-right tabular-nums ${muted ? "" : "font-semibold"}`}>{price(r)}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </>
  );
}

function Section({ title, children, aside }: { title: string; children: ReactNode; aside?: ReactNode }) {
  return (
    <section className="space-y-2 rounded-2xl border border-line bg-white/80 p-4 sm:p-5">
      <div className="flex items-baseline justify-between gap-3">
        <h3 className="font-display text-base font-bold text-ink">{title}</h3>
        {aside}
      </div>
      {children}
    </section>
  );
}

const MONEY_COLS: Record<number, string> = { 1: "", 2: "sm:grid-cols-2", 3: "sm:grid-cols-3", 4: "sm:grid-cols-4" };

function CustomerKpis({
  stats,
  withComandas,
  withMensalidades,
}: {
  stats: CustomerDetail["stats"];
  withComandas: boolean;
  withMensalidades: boolean;
}) {
  const money = [
    <Kpi key="reservado" label="Total reservado" value={formatBRL(stats.reservedCents)} />,
    withMensalidades && <Kpi key="mensalidades" label="Mensalidades" value={formatBRL(stats.mensalidadesCents)} />,
    withComandas && <Kpi key="comandas" label="Em comandas" value={formatBRL(stats.consumoCents ?? 0)} />,
  ].filter(Boolean);
  if (money.length > 1) {
    const total = stats.reservedCents + stats.mensalidadesCents + (stats.consumoCents ?? 0);
    money.push(<Kpi key="total" label="Total na arena" value={formatBRL(total)} />);
  }
  const counts = [
    <Kpi key="reservas" label="Reservas" value={String(stats.realized)} />,
    <Kpi
      key="naopagou"
      label="Não pagou / não veio"
      value={String(stats.notRealized)}
      tone={stats.notRealized > 0 ? "danger" : undefined}
    />,
    <Kpi key="canceladas" label="Canceladas" value={String(stats.cancelled)} />,
  ];

  if (money.length === 1) {
    return (
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {counts[0]}
        {money[0]}
        {counts.slice(1)}
      </div>
    );
  }
  return (
    <div className="space-y-3">
      <div className={`grid grid-cols-2 gap-3 ${MONEY_COLS[money.length]}`}>{money}</div>
      <div className="grid grid-cols-3 gap-3">{counts}</div>
    </div>
  );
}

function ClassesSection({ classes, today }: { classes: CustomerClassRow[]; today: string }) {
  return (
    <Section title="Turmas">
      <ul className="space-y-3">
        {classes.map((k, i) => (
          <li key={i} className="space-y-2 rounded-xl border border-line bg-white px-3 py-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-sm font-semibold text-ink">{k.className}</span>
              {k.active ? (
                <StudentStatusBadge status={k.status} nextDueDate={k.nextDueDate} today={today} />
              ) : (
                <Badge tone="muted">Encerrada{k.endedOn ? ` em ${formatShortDate(k.endedOn)}` : ""}</Badge>
              )}
            </div>
            <p className="text-xs text-muted">
              {isCourtesy(k.paymentMethod) ? (
                "Cortesia · sem mensalidade"
              ) : (
                <>
                  {planLabel(k.planMonths)}
                  {k.priceCents !== null && ` · ${formatBRL(k.priceCents)}`}
                  {k.paymentMethod && ` · ${studentPaymentMethodLabel(k.paymentMethod)}`}
                  {k.active && k.nextDueDate && ` · vence ${formatShortDate(k.nextDueDate)}`}
                </>
              )}
            </p>
            {k.payments.length > 0 && (
              <ul className="space-y-1 border-t border-line pt-2 text-xs tabular-nums">
                {k.payments.map((p, j) => (
                  <li key={j} className={p.voided ? "text-muted line-through" : "text-ink"}>
                    {formatShortDate(p.paidOn)} · {formatBRL(p.amountCents)} · {studentPaymentMethodLabel(p.method)} ·{" "}
                    {p.discountCents > 0 &&
                      `desconto ${formatBRL(p.discountCents)}${p.discountReason ? ` (${p.discountReason})` : ""} · `}
                    {p.partial
                      ? "parcial (não avançou o vencimento)"
                      : `cobre ${formatShortDate(p.periodStart)} a ${formatShortDate(p.periodEnd)}`}
                    {p.voided && " · desfeito"}
                  </li>
                ))}
              </ul>
            )}
          </li>
        ))}
      </ul>
    </Section>
  );
}

function EditCustomerForm({
  slug,
  customerKey,
  name,
  phone,
  onSaved,
  onCancel,
}: {
  slug: string;
  customerKey: string;
  name: string;
  phone: string;
  onSaved: (key: string, name: string, phone: string) => void;
  onCancel: () => void;
}) {
  const [newName, setNewName] = useState(name);
  const [newPhone, setNewPhone] = useState(() => formatPhoneBR(normalizePhone(phone) ?? phone));
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const save = () => {
    setError(null);
    startTransition(async () => {
      try {
        const result = await updateCustomerAction(slug, customerKey, newName, newPhone);
        if (result.ok) onSaved(result.key, newName.trim().replace(/\s+/g, " "), newPhone);
        else setError(result.error);
      } catch {
        setError(FAILED);
      }
    });
  };

  return (
    <Section title="Editar cliente">
      <div className="grid gap-3 sm:grid-cols-2">
        <Input
          label="Nome"
          value={newName}
          maxLength={CUSTOMER_NAME_MAX}
          onChange={(e) => setNewName(e.target.value)}
          autoComplete="off"
        />
        <PhoneInput label="Telefone (WhatsApp)" name="phone" defaultValue={newPhone} onValueChange={setNewPhone} />
      </div>
      <p className="mt-2 text-xs text-muted">
        Vale para todas as reservas, o mensalista, a matrícula e as comandas desta pessoa.
      </p>
      {error && (
        <p className="mt-2 rounded-xl bg-danger/10 px-3 py-2 text-sm text-danger" role="alert">
          {error}
        </p>
      )}
      <div className="mt-3 flex flex-wrap gap-2">
        <Button onClick={save} disabled={pending}>
          {pending ? "Salvando…" : "Salvar"}
        </Button>
        <Button variant="secondary" onClick={onCancel} disabled={pending}>
          Cancelar
        </Button>
      </div>
    </Section>
  );
}

function DeleteCustomerPanel({
  slug,
  customerKey,
  name,
  historyCount,
  onDeleted,
  onCancel,
}: {
  slug: string;
  customerKey: string;
  name: string;
  historyCount: number;
  onDeleted: () => void;
  onCancel: () => void;
}) {
  const [word, setWord] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const confirmed = word.trim().toUpperCase() === DELETE_CONFIRM_WORD;

  const remove = () => {
    setError(null);
    startTransition(async () => {
      try {
        const result = await deleteCustomerAction(slug, customerKey, word);
        if (result.ok) onDeleted();
        else setError(result.error);
      } catch {
        setError(FAILED);
      }
    });
  };

  return (
    <section className="space-y-3 rounded-2xl border border-danger/40 bg-danger/5 p-4 sm:p-5">
      <h3 className="font-display text-lg font-bold text-danger">Excluir {name}?</h3>
      <ul className="list-disc space-y-1 pl-5 text-sm text-ink">
        <li>Some da lista de clientes.</li>
        <li>
          O nome, o telefone e as observações são apagados{" "}
          {historyCount === 0
            ? "dos registros desta pessoa."
            : historyCount === 1
              ? 'da reserva do histórico. Ela continua no faturamento como "Cliente excluído".'
              : `das ${historyCount} reservas do histórico. Elas continuam no faturamento como "Cliente excluído".`}
        </li>
        <li className="font-semibold">Não dá para desfazer.</li>
      </ul>
      <Input
        label={`Digite ${DELETE_CONFIRM_WORD} para confirmar`}
        value={word}
        onChange={(e) => setWord(e.target.value)}
        autoComplete="off"
      />
      {error && (
        <p className="rounded-xl bg-danger/10 px-3 py-2 text-sm text-danger" role="alert">
          {error}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <Button variant="danger" onClick={remove} disabled={!confirmed || pending}>
          {pending ? "Excluindo…" : "Excluir cliente"}
        </Button>
        <Button variant="secondary" onClick={onCancel} disabled={pending}>
          Cancelar
        </Button>
      </div>
    </section>
  );
}

function CustomerProfile({
  slug,
  item,
  onBack,
  onEdited,
  onDeleted,
}: {
  slug: string;
  item: CustomerListItem;
  onBack: () => void;
  onEdited: (item: CustomerListItem) => void;
  onDeleted: () => void;
}) {
  const [mode, setMode] = useState<"view" | "edit" | "delete">("view");
  const [customer, setCustomer] = useState<CustomerDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [historyShown, setHistoryShown] = useState(CUSTOMER_HISTORY_PAGE);

  useEffect(() => {
    let active = true;
    getCustomerAction(slug, item.key)
      .then((result) => {
        if (!active) return;
        if (result.ok) setCustomer(result.customer);
        else setError(result.error);
      })
      .catch(() => {
        if (active) setError(FAILED);
      });
    return () => {
      active = false;
    };
  }, [slug, item.key]);

  const c = customer;
  const name = c?.name ?? item.name;
  const phone = c?.phone ?? item.phone;
  const withComandas = c?.stats.consumoCents !== null && c?.stats.consumoCents !== undefined;

  return (
    <div className="space-y-4 animate-fade-up">
      <button
        type="button"
        onClick={onBack}
        className="-ml-2 rounded-xl px-2 py-1.5 text-sm font-semibold text-muted transition hover:bg-white/70 hover:text-ink"
      >
        ← Clientes
      </button>

      <section className="space-y-3 rounded-2xl border border-line bg-white/80 p-4 sm:p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0 space-y-0.5">
            <h2 className="font-display text-2xl font-bold leading-tight text-ink">{name}</h2>
            <p className="text-sm tabular-nums text-muted">{phone || "Sem telefone"}</p>
          </div>
          <WhatsAppLink name={name} phone={phone} />
        </div>
        {c && (c.mensalistas.length > 0 || c.firstDate || c.favoriteField) && (
          <div className="flex flex-wrap gap-2 text-sm">
            {c.mensalistas.map((m, i) => (
              <span key={i} className="rounded-xl bg-lime-soft/60 px-3 py-1.5 text-ink">
                <span className="font-semibold">Mensalista</span> · {m.fieldName},{" "}
                {weekdayName(m.weekday).toLowerCase()} {minuteToTime(m.startMinute)}–{minuteToTime(m.endMinute)}
              </span>
            ))}
            {c.firstDate && (
              <span className="rounded-xl bg-sand px-3 py-1.5 text-ink">
                Cliente desde <span className="font-semibold">{fullDate(c.firstDate)}</span>
              </span>
            )}
            {c.favoriteField && (
              <span className="rounded-xl bg-sand px-3 py-1.5 text-ink">
                Espaço mais usado <span className="font-semibold">{c.favoriteField}</span>
              </span>
            )}
          </div>
        )}
        {c && mode === "view" && (
          <div className="flex flex-wrap gap-2 border-t border-line pt-3">
            <Button variant="secondary" onClick={() => setMode("edit")}>
              Editar
            </Button>
            <Button variant="ghost" className="text-danger hover:text-danger" onClick={() => setMode("delete")}>
              Excluir
            </Button>
          </div>
        )}
      </section>

      {c && mode === "edit" && (
        <EditCustomerForm
          slug={slug}
          customerKey={c.key}
          name={name}
          phone={phone}
          onCancel={() => setMode("view")}
          onSaved={(key, newName, newPhone) => onEdited({ ...item, key, name: newName, phone: newPhone })}
        />
      )}

      {c && mode === "delete" && (
        <DeleteCustomerPanel
          slug={slug}
          customerKey={c.key}
          name={name}
          historyCount={c.history.length}
          onCancel={() => setMode("view")}
          onDeleted={onDeleted}
        />
      )}

      {error && (
        <p className="rounded-xl bg-danger/10 px-3 py-2 text-sm text-danger" role="alert">
          {error}
        </p>
      )}

      {!c && !error && (
        <div className="space-y-3">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
            {[0, 1, 2, 3, 4].map((i) => (
              <div key={i} className="h-20 animate-pulse rounded-2xl border border-line bg-white/50" />
            ))}
          </div>
          <div className="h-64 animate-pulse rounded-2xl border border-line bg-white/50" />
        </div>
      )}

      {c && (
        <>
          {c.classes.length > 0 && <ClassesSection classes={c.classes} today={c.today} />}

          <CustomerKpis stats={c.stats} withComandas={withComandas} withMensalidades={c.classes.length > 0} />

          <Section title="Próximas reservas">
            {c.upcoming.length === 0 ? (
              <p className="text-sm text-muted">Nenhuma reserva marcada.</p>
            ) : (
              <HistoryTable rows={c.upcoming} withComandas={false} />
            )}
          </Section>

          <Section
            title="Histórico"
            aside={
              c.history.length > 0 && (
                <span className="text-xs text-muted">{plural(c.history.length, "reserva", "reservas")}</span>
              )
            }
          >
            {c.history.length === 0 ? (
              <p className="text-sm text-muted">Nenhuma reserva anterior.</p>
            ) : (
              <>
                <HistoryTable rows={c.history.slice(0, historyShown)} withComandas={withComandas} />
                {historyShown < c.history.length && (
                  <button
                    type="button"
                    onClick={() => setHistoryShown((n) => n + CUSTOMER_HISTORY_PAGE)}
                    className="w-full rounded-xl border border-line bg-white px-3 py-2 text-sm font-semibold text-ink transition hover:bg-lime-soft/60"
                  >
                    Ver mais ({c.history.length - historyShown})
                  </button>
                )}
              </>
            )}
          </Section>

          <p className="text-xs text-muted">
            Reservas e total reservado contam só as que já aconteceram, sem as canceladas e as marcadas como
            &quot;não pagou / não veio&quot;. Os valores vêm do que foi marcado na Agenda; &quot;~&quot; é valor
            calculado pelo preço por hora do espaço.
            {c.classes.length > 0 &&
              " Mensalidades são os pagamentos registrados nas turmas (parciais pelo valor pago, sem os desfeitos)."}
          </p>
        </>
      )}
    </div>
  );
}

export function AdminCustomersPanel({
  slug,
  focus,
  onFocusHandled,
}: {
  slug: string;
  /** Abre direto o perfil (vindo do aviso na Agenda). */
  focus?: { phone: string; name: string } | null;
  onFocusHandled?: () => void;
}) {
  const [customers, setCustomers] = useState<CustomerListItem[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [shown, setShown] = useState(LIST_PAGE);
  const [selected, setSelected] = useState<CustomerListItem | null>(null);
  /** Muda depois de editar ou excluir: recarrega a lista e a ficha. */
  const [version, setVersion] = useState(0);
  const listScroll = useRef(0);

  useEffect(() => {
    let active = true;
    listCustomersAction(slug)
      .then((result) => {
        if (!active) return;
        if (result.ok) setCustomers(result.customers);
        else setError(result.error);
      })
      .catch(() => {
        if (active) setError(FAILED);
      });
    return () => {
      active = false;
    };
  }, [slug, version]);

  // Voltar do navegador / do celular fecha o perfil e volta para a lista.
  useEffect(() => {
    const onPop = (e: PopStateEvent) => {
      if (!e.state?.[HISTORY_FLAG]) setSelected(null);
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);

  useEffect(() => {
    if (selected) window.scrollTo({ top: 0 });
    else window.scrollTo({ top: listScroll.current });
  }, [selected]);

  const openProfile = useCallback((c: CustomerListItem) => {
    listScroll.current = window.scrollY;
    window.history.pushState({ ...window.history.state, [HISTORY_FLAG]: true }, "");
    setSelected(c);
  }, []);

  useEffect(() => {
    if (!focus) return;
    openProfile({
      key: customerKeyOf(focus.phone, focus.name),
      name: focus.name,
      phone: focus.phone,
      realized: 0,
      lastDate: null,
      nextDate: null,
      mensalista: false,
      aluno: false,
    });
    onFocusHandled?.();
  }, [focus, openProfile, onFocusHandled]);

  const closeProfile = useCallback(() => {
    if (window.history.state?.[HISTORY_FLAG]) window.history.back();
    else setSelected(null);
  }, []);

  const filtered = useMemo(
    () => (customers ?? []).filter((c) => matchesCustomerSearch(c, query)),
    [customers, query],
  );

  if (selected) {
    return (
      <CustomerProfile
        key={`${selected.key}#${version}`}
        slug={slug}
        item={selected}
        onBack={closeProfile}
        onEdited={(item) => {
          setSelected(item);
          setVersion((v) => v + 1);
        }}
        onDeleted={() => {
          setCustomers((list) => list?.filter((c) => c.key !== selected.key) ?? null);
          setVersion((v) => v + 1);
          closeProfile();
        }}
      />
    );
  }

  return (
    <div className="space-y-4 animate-fade-up" style={{ animationDelay: "60ms" }}>
      <div className="space-y-1">
        <h2 className="font-display text-xl font-bold text-ink">Clientes</h2>
        <p className="text-sm text-muted">
          Quem reservou na arena (avulsas e mensalistas) e os alunos das turmas cobradas pela arena. O
          telefone identifica a pessoa.
        </p>
      </div>

      <Input
        label="Buscar"
        placeholder="Nome ou telefone"
        value={query}
        onChange={(e) => {
          setQuery(e.target.value);
          setShown(LIST_PAGE);
        }}
        autoComplete="off"
      />

      {error && (
        <p className="rounded-xl bg-danger/10 px-3 py-2 text-sm text-danger" role="alert">
          {error}
        </p>
      )}

      {!customers && !error && (
        <div className="space-y-2">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="h-16 animate-pulse rounded-2xl border border-line bg-white/50" />
          ))}
        </div>
      )}

      {customers && (
        <>
          <p className="text-xs text-muted">
            {query.trim()
              ? plural(filtered.length, "cliente encontrado", "clientes encontrados")
              : plural(customers.length, "cliente", "clientes")}
          </p>
          {filtered.length === 0 ? (
            <p className="rounded-2xl border border-line bg-white/70 px-4 py-6 text-center text-sm text-muted">
              {customers.length === 0 ? "Nenhuma reserva com cliente ainda." : "Ninguém com esse nome ou telefone."}
            </p>
          ) : (
            <ul className="space-y-2">
              {filtered.slice(0, shown).map((c) => (
                <li key={c.key}>
                  <button
                    type="button"
                    onClick={() => openProfile(c)}
                    className="flex w-full items-center gap-3 rounded-2xl border border-line bg-white/70 px-4 py-3 text-left transition hover:border-turf/40"
                  >
                    <span className="min-w-0 flex-1">
                      <span className="flex flex-wrap items-center gap-1.5">
                        <span className="truncate text-sm font-semibold text-ink">{c.name}</span>
                        {c.mensalista && <Badge tone="lime">Mensalista</Badge>}
                        {c.aluno && <Badge>Aluno</Badge>}
                      </span>
                      <span className="block truncate text-xs tabular-nums text-muted">
                        {c.phone || "Sem telefone"} · {plural(c.realized, "reserva", "reservas")}
                        {c.lastDate && ` · última ${formatShortDate(c.lastDate)}`}
                        {c.nextDate && ` · próxima ${formatShortDate(c.nextDate)}`}
                      </span>
                    </span>
                    <span aria-hidden className="shrink-0 text-muted">
                      ›
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
          {shown < filtered.length && (
            <button
              type="button"
              onClick={() => setShown((n) => n + LIST_PAGE)}
              className="w-full rounded-xl border border-line bg-white px-3 py-2 text-sm font-semibold text-ink transition hover:bg-lime-soft/60"
            >
              Mostrar mais ({filtered.length - shown})
            </button>
          )}
        </>
      )}
    </div>
  );
}
