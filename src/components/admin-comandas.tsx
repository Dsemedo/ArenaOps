"use client";

import { useEffect, useMemo, useState, useTransition, type FormEvent } from "react";
import { Badge, Button, Input, Select } from "./ui";
import { Sheet } from "./admin-panels";
import {
  addComandaItemAction,
  closeComandaAction,
  createSaleItemAction,
  openComandaAction,
  reopenComandaAction,
  setComandaLineQuantityAction,
  updateSaleItemAction,
} from "@/lib/comanda-actions";
import {
  COMANDA_MAX_QUANTITY,
  COMANDA_PAYMENT_METHODS,
  SALE_CATEGORIES,
  SALE_CATEGORY_LABEL,
  SALE_ITEM_NAME_MAX,
  type ComandaDTO,
  type SaleItemDTO,
} from "@/lib/comandas";
import { centsToInput, formatBRL } from "@/lib/money";
import { paymentMethodLabel } from "@/lib/payment";
import { formatCompactDateLabel, minuteToTime } from "@/lib/time";

const FAILED = "Não foi possível falar com o servidor. Verifique a conexão e tente de novo.";

type ActionResult = { ok: true; comanda: ComandaDTO } | { ok: false; error: string };

function refLine(c: ComandaDTO) {
  if (!c.ref) return "Reserva removida";
  return `${formatCompactDateLabel(c.ref.date)} · ${minuteToTime(c.ref.startMinute)}–${minuteToTime(c.ref.endMinute)}${
    c.ref.fieldNames ? ` · ${c.ref.fieldNames}` : ""
  }`;
}

function StatusBadge({ c }: { c: ComandaDTO }) {
  return c.status === "open" ? (
    <Badge tone="warning">Aberta</Badge>
  ) : (
    <Badge tone="lime">Fechada · {paymentMethodLabel(c.paymentMethod)}</Badge>
  );
}

/* ───────── Comanda (aba e Agenda) ───────── */

export function ComandaSheet({
  slug,
  initial,
  saleItems,
  canReopen,
  onClose,
}: {
  slug: string;
  initial: ComandaDTO;
  saleItems: SaleItemDTO[];
  canReopen: boolean;
  onClose: () => void;
}) {
  const [comanda, setComanda] = useState(initial);
  const [itemId, setItemId] = useState("");
  const [quantity, setQuantity] = useState(1);
  const [payment, setPayment] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const open = comanda.status === "open";
  const available = saleItems.filter((i) => i.active);

  function run(action: () => Promise<ActionResult>, after?: () => void) {
    setError(null);
    startTransition(async () => {
      try {
        const result = await action();
        if (!result.ok) {
          setError(result.error);
          return;
        }
        setComanda(result.comanda);
        after?.();
      } catch {
        setError(FAILED);
      }
    });
  }

  function addItem(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!itemId) return;
    run(
      () => addComandaItemAction(slug, comanda.id, itemId, quantity),
      () => {
        setItemId("");
        setQuantity(1);
      },
    );
  }

  return (
    <Sheet title="Comanda" onClose={() => !pending && onClose()}>
      <div className="space-y-3">
        <div className="rounded-xl border border-line bg-white/80 p-3">
          <div className="flex flex-wrap items-center gap-1.5">
            <p className="font-display text-base font-bold text-ink">{comanda.ref?.title ?? "Comanda"}</p>
            {comanda.eventId && <Badge tone="lime">Evento</Badge>}
            <StatusBadge c={comanda} />
          </div>
          <p className="mt-0.5 text-xs tabular-nums text-muted">{refLine(comanda)}</p>
        </div>

        {comanda.items.length === 0 ? (
          <p className="rounded-xl border border-dashed border-line bg-white/50 p-4 text-center text-sm text-muted">
            Nenhum item lançado ainda.
          </p>
        ) : (
          <ul className="divide-y divide-line overflow-hidden rounded-xl border border-line bg-white">
            {comanda.items.map((line) => (
              <li key={line.id} className="flex items-center gap-2 px-3 py-2">
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium text-ink">{line.name}</span>
                  <span className="block text-xs tabular-nums text-muted">{formatBRL(line.unitPriceCents)} cada</span>
                </span>
                {open ? (
                  <span className="flex items-center gap-1">
                    <button
                      type="button"
                      aria-label={`Tirar um ${line.name}`}
                      disabled={pending}
                      onClick={() => run(() => setComandaLineQuantityAction(slug, line.id, line.quantity - 1))}
                      className="h-8 w-8 rounded-lg border border-line text-base font-bold text-ink hover:bg-sand disabled:opacity-40"
                    >
                      −
                    </button>
                    <span className="w-6 text-center text-sm font-semibold tabular-nums text-ink">{line.quantity}</span>
                    <button
                      type="button"
                      aria-label={`Mais um ${line.name}`}
                      disabled={pending || line.quantity >= COMANDA_MAX_QUANTITY}
                      onClick={() => run(() => setComandaLineQuantityAction(slug, line.id, line.quantity + 1))}
                      className="h-8 w-8 rounded-lg border border-line text-base font-bold text-ink hover:bg-sand disabled:opacity-40"
                    >
                      +
                    </button>
                  </span>
                ) : (
                  <span className="text-sm tabular-nums text-muted">{line.quantity}×</span>
                )}
                <span className="w-20 text-right text-sm font-semibold tabular-nums text-ink">
                  {formatBRL(line.unitPriceCents * line.quantity)}
                </span>
              </li>
            ))}
          </ul>
        )}

        <div className="flex items-baseline justify-between px-1">
          <span className="text-sm font-semibold text-ink">Total</span>
          <span className="font-display text-xl font-bold tabular-nums text-ink">{formatBRL(comanda.totalCents)}</span>
        </div>

        {open && (
          <form onSubmit={addItem} className="flex items-end gap-2 rounded-xl border border-line bg-white/70 p-2.5">
            <Select
              label="Item"
              value={itemId}
              onChange={(e) => setItemId(e.target.value)}
              className="min-w-0 flex-1"
              disabled={pending || available.length === 0}
            >
              <option value="">{available.length === 0 ? "Cadastre itens na aba Comandas" : "Escolha"}</option>
              {SALE_CATEGORIES.map((cat) => {
                const items = available.filter((i) => i.category === cat);
                if (items.length === 0) return null;
                return (
                  <optgroup key={cat} label={SALE_CATEGORY_LABEL[cat]}>
                    {items.map((i) => (
                      <option key={i.id} value={i.id}>
                        {i.name} · {formatBRL(i.priceCents)}
                      </option>
                    ))}
                  </optgroup>
                );
              })}
            </Select>
            <Input
              label="Qtd."
              type="number"
              min={1}
              max={COMANDA_MAX_QUANTITY}
              value={quantity}
              onChange={(e) => setQuantity(Math.max(1, Math.min(COMANDA_MAX_QUANTITY, Number(e.target.value) || 1)))}
              className="w-16"
              disabled={pending}
            />
            <Button type="submit" variant="secondary" disabled={pending || !itemId}>
              Lançar
            </Button>
          </form>
        )}

        {error && <p className="rounded-xl bg-danger/10 px-3 py-2 text-sm text-danger">{error}</p>}

        {open ? (
          <div className="flex items-end gap-2 border-t border-line pt-3">
            <Select
              label="Como foi pago"
              value={payment}
              onChange={(e) => setPayment(e.target.value)}
              className="min-w-0 flex-1"
              disabled={pending}
            >
              <option value="">Escolha</option>
              {COMANDA_PAYMENT_METHODS.map((m) => (
                <option key={m.value} value={m.value}>
                  {m.label}
                </option>
              ))}
            </Select>
            <Button
              type="button"
              disabled={pending || !payment || comanda.items.length === 0}
              onClick={() => run(() => closeComandaAction(slug, comanda.id, payment))}
            >
              Fechar comanda
            </Button>
          </div>
        ) : (
          canReopen && (
            <Button
              type="button"
              variant="secondary"
              className="w-full"
              disabled={pending}
              onClick={() => run(() => reopenComandaAction(slug, comanda.id))}
            >
              Reabrir comanda
            </Button>
          )
        )}
      </div>
    </Sheet>
  );
}

/** Abre (ou cria) a comanda da reserva e mostra. Usado a partir da Agenda. */
export function BookingComanda({
  slug,
  bookingId,
  saleItems,
  canReopen,
  onClose,
}: {
  slug: string;
  bookingId: string;
  saleItems: SaleItemDTO[];
  canReopen: boolean;
  onClose: () => void;
}) {
  const [comanda, setComanda] = useState<ComandaDTO | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    openComandaAction(slug, bookingId)
      .then((result) => {
        if (!active) return;
        if (result.ok) setComanda(result.comanda);
        else setError(result.error);
      })
      .catch(() => active && setError(FAILED));
    return () => {
      active = false;
    };
  }, [slug, bookingId]);

  if (comanda) {
    return <ComandaSheet slug={slug} initial={comanda} saleItems={saleItems} canReopen={canReopen} onClose={onClose} />;
  }
  return (
    <Sheet title="Comanda" onClose={onClose}>
      {error ? (
        <p className="rounded-xl bg-danger/10 px-3 py-2 text-sm text-danger">{error}</p>
      ) : (
        <p className="py-4 text-center text-sm text-muted">Abrindo comanda…</p>
      )}
    </Sheet>
  );
}

/* ───────── Itens à venda ───────── */

function SaleItemForm({
  slug,
  item,
  onDone,
}: {
  slug: string;
  item: SaleItemDTO | null;
  onDone: () => void;
}) {
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    setError(null);
    startTransition(async () => {
      try {
        const result = item ? await updateSaleItemAction(slug, item.id, fd) : await createSaleItemAction(slug, fd);
        if (!result.ok) {
          setError(result.error);
          return;
        }
        onDone();
      } catch {
        setError(FAILED);
      }
    });
  }

  return (
    <Sheet title={item ? "Editar item" : "Novo item"} onClose={() => !pending && onDone()}>
      <form onSubmit={onSubmit} className="space-y-3">
        <Input
          label="Nome"
          name="name"
          required
          maxLength={SALE_ITEM_NAME_MAX}
          placeholder="Ex: Água 500 ml"
          defaultValue={item?.name}
        />
        <div className="grid grid-cols-2 gap-3">
          <Input
            label="Preço (R$)"
            name="price"
            required
            inputMode="decimal"
            placeholder="Ex: 6 ou 12,50"
            defaultValue={item ? centsToInput(item.priceCents) : undefined}
          />
          <Select label="Categoria" name="category" defaultValue={item?.category ?? "bebida"}>
            {SALE_CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {SALE_CATEGORY_LABEL[c]}
              </option>
            ))}
          </Select>
        </div>
        {item && (
          <label className="flex items-center gap-2.5 text-sm text-ink">
            <input type="checkbox" name="active" defaultChecked={item.active} className="h-4 w-4 accent-turf" />
            Disponível para lançar
          </label>
        )}
        {error && <p className="rounded-xl bg-danger/10 px-3 py-2 text-sm text-danger">{error}</p>}
        <Button type="submit" className="w-full" disabled={pending}>
          {pending ? "Salvando…" : item ? "Salvar item" : "Cadastrar item"}
        </Button>
      </form>
    </Sheet>
  );
}

/* ───────── Aba Comandas ───────── */

function ComandaRow({ c, onOpen }: { c: ComandaDTO; onOpen: (c: ComandaDTO) => void }) {
  return (
    <li>
      <button
        type="button"
        onClick={() => onOpen(c)}
        className="flex w-full items-center gap-3 rounded-2xl border border-line bg-white/70 px-4 py-3 text-left transition hover:border-turf/40"
      >
        <span className="min-w-0 flex-1">
          <span className="flex flex-wrap items-center gap-1.5">
            <span className="truncate text-sm font-semibold text-ink">{c.ref?.title ?? "Comanda"}</span>
            {c.eventId && <Badge tone="lime">Evento</Badge>}
            <StatusBadge c={c} />
          </span>
          <span className="block truncate text-xs tabular-nums text-muted">
            {refLine(c)} · {c.items.reduce((n, l) => n + l.quantity, 0)} itens
          </span>
        </span>
        <span className="shrink-0 text-sm font-bold tabular-nums text-ink">{formatBRL(c.totalCents)}</span>
      </button>
    </li>
  );
}

export function AdminComandasPanel({
  slug,
  comandas,
  saleItems,
  canEditItems,
  canReopen,
}: {
  slug: string;
  comandas: ComandaDTO[];
  saleItems: SaleItemDTO[];
  canEditItems: boolean;
  canReopen: boolean;
}) {
  const [view, setView] = useState<"comandas" | "itens">("comandas");
  const [opened, setOpened] = useState<ComandaDTO | null>(null);
  const [editing, setEditing] = useState<SaleItemDTO | "new" | null>(null);

  const open = comandas.filter((c) => c.status === "open");
  const closed = comandas.filter((c) => c.status === "closed");
  const itemsByCategory = useMemo(
    () => SALE_CATEGORIES.map((cat) => ({ cat, items: saleItems.filter((i) => i.category === cat) })),
    [saleItems],
  );

  return (
    <div className="space-y-4 animate-fade-up" style={{ animationDelay: "60ms" }}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-display text-xl font-bold text-ink">Comandas</h2>
        <div role="tablist" className="flex rounded-xl border border-line bg-white/80 p-1">
          {(["comandas", "itens"] as const).map((v) => (
            <button
              key={v}
              type="button"
              role="tab"
              aria-selected={view === v}
              onClick={() => setView(v)}
              className={`rounded-lg px-3 py-1.5 text-sm font-semibold transition ${
                view === v ? "bg-turf text-on-turf" : "text-ink hover:bg-lime-soft/60"
              }`}
            >
              {v === "comandas" ? "Comandas" : "Itens à venda"}
            </button>
          ))}
        </div>
      </div>

      {view === "comandas" ? (
        <div className="space-y-4">
          <p className="text-sm text-muted">
            Abra a comanda pela reserva na Agenda. Aqui ficam as abertas e as fechadas dos últimos 30 dias.
          </p>
          {comandas.length === 0 ? (
            <p className="rounded-2xl border border-dashed border-line bg-white/50 p-6 text-center text-sm text-muted">
              Nenhuma comanda ainda.
            </p>
          ) : (
            <>
              {open.length > 0 && (
                <section className="space-y-2">
                  <h3 className="text-xs font-semibold uppercase tracking-wide text-muted">Abertas</h3>
                  <ul className="space-y-2">
                    {open.map((c) => (
                      <ComandaRow key={c.id} c={c} onOpen={setOpened} />
                    ))}
                  </ul>
                </section>
              )}
              {closed.length > 0 && (
                <section className="space-y-2">
                  <h3 className="text-xs font-semibold uppercase tracking-wide text-muted">Fechadas</h3>
                  <ul className="space-y-2">
                    {closed.map((c) => (
                      <ComandaRow key={c.id} c={c} onOpen={setOpened} />
                    ))}
                  </ul>
                </section>
              )}
            </>
          )}
        </div>
      ) : (
        <div className="space-y-4">
          {canEditItems && (
            <Button type="button" variant="lime" onClick={() => setEditing("new")}>
              + Item
            </Button>
          )}
          {saleItems.length === 0 ? (
            <p className="rounded-2xl border border-dashed border-line bg-white/50 p-6 text-center text-sm text-muted">
              {canEditItems ? "Cadastre o que você vende: bebidas, comidas e outros." : "Nenhum item cadastrado."}
            </p>
          ) : (
            itemsByCategory.map(
              ({ cat, items }) =>
                items.length > 0 && (
                  <section key={cat} className="space-y-2">
                    <h3 className="text-xs font-semibold uppercase tracking-wide text-muted">{SALE_CATEGORY_LABEL[cat]}</h3>
                    <ul className="divide-y divide-line overflow-hidden rounded-2xl border border-line bg-white">
                      {items.map((i) => (
                        <li key={i.id}>
                          <button
                            type="button"
                            disabled={!canEditItems}
                            onClick={() => setEditing(i)}
                            className="flex w-full items-center gap-3 px-4 py-2.5 text-left transition enabled:hover:bg-lime-soft/40"
                          >
                            <span className={`min-w-0 flex-1 truncate text-sm font-medium ${i.active ? "text-ink" : "text-muted line-through"}`}>
                              {i.name}
                            </span>
                            {!i.active && <Badge tone="muted">Indisponível</Badge>}
                            <span className="shrink-0 text-sm font-semibold tabular-nums text-ink">{formatBRL(i.priceCents)}</span>
                          </button>
                        </li>
                      ))}
                    </ul>
                  </section>
                ),
            )
          )}
        </div>
      )}

      {opened && (
        <ComandaSheet
          key={opened.id}
          slug={slug}
          initial={opened}
          saleItems={saleItems}
          canReopen={canReopen}
          onClose={() => setOpened(null)}
        />
      )}
      {canEditItems && editing && (
        <SaleItemForm slug={slug} item={editing === "new" ? null : editing} onDone={() => setEditing(null)} />
      )}
    </div>
  );
}
