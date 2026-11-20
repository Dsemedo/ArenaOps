"use client";

import { useEffect, useMemo, useState, useTransition, type FormEvent } from "react";
import { Badge, Button, Input, Select } from "./ui";
import { Sheet } from "./admin-panels";
import { CustomerFields } from "./customer-fields";
import {
  addComandaItemAction,
  adjustStockAction,
  cancelEmptyComandaAction,
  closeComandaAction,
  createSaleItemAction,
  openAvulsaComandaAction,
  openComandaAction,
  reopenComandaAction,
  setComandaLineQuantityAction,
  updateSaleItemAction,
} from "@/lib/comanda-actions";
import {
  COMANDA_LINE_MAX_QUANTITY,
  COMANDA_MAX_QUANTITY,
  COMANDA_NAME_MAX,
  COMANDA_PAYMENT_METHODS,
  SALE_CATEGORIES,
  SALE_CATEGORY_LABEL,
  SALE_ITEM_NAME_MAX,
  STOCK_ENTRY_MAX,
  STOCK_MAX,
  comandaTitle,
  stockLabel,
  type ComandaDTO,
  type SaleItemDTO,
} from "@/lib/comandas";
import { centsToInput, formatBRL } from "@/lib/money";
import { paymentMethodLabel } from "@/lib/payment";
import { formatCompactDateLabel, minuteToTime } from "@/lib/time";

const FAILED = "Não foi possível falar com o servidor. Verifique a conexão e tente de novo.";

type ActionResult =
  | { ok: true; comanda: ComandaDTO; negativeStock?: { name: string; stock: number }[] }
  | { ok: false; error: string };

function refLine(c: ComandaDTO) {
  if (c.avulsa) {
    return `Avulsa · ${formatCompactDateLabel(c.avulsa.date)}${c.avulsa.phone ? ` · ${c.avulsa.phone}` : ""}`;
  }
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
  const [negativeStock, setNegativeStock] = useState<{ name: string; stock: number }[]>([]);
  const [pending, startTransition] = useTransition();
  const open = comanda.status === "open";
  const available = saleItems.filter((i) => i.active);

  function run(action: () => Promise<ActionResult>, after?: () => void) {
    setError(null);
    setNegativeStock([]);
    startTransition(async () => {
      try {
        const result = await action();
        if (!result.ok) {
          setError(result.error);
          return;
        }
        setComanda(result.comanda);
        setNegativeStock(result.negativeStock ?? []);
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
            <p className="font-display text-base font-bold text-ink">{comandaTitle(comanda)}</p>
            {comanda.eventId && <Badge tone="lime">Evento</Badge>}
            {comanda.avulsa && <Badge tone="default">Avulsa</Badge>}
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
                      disabled={pending || line.quantity >= COMANDA_LINE_MAX_QUANTITY}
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
                        {i.stock !== null ? ` · ${stockLabel(i.stock)}` : ""}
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
        {negativeStock.length > 0 && (
          <p className="rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-950">
            Estoque ficou negativo:{" "}
            {negativeStock.map((i) => `${i.name} (${stockLabel(i.stock)})`).join(", ")}. Corrija em Itens à venda.
          </p>
        )}

        {open ? (
          <div className="space-y-2 border-t border-line pt-3">
            <div className="flex items-end gap-2">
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
            {comanda.items.length === 0 && (
              <Button
                type="button"
                variant="ghost"
                className="w-full text-danger hover:bg-danger/10"
                disabled={pending}
                onClick={() => {
                  setError(null);
                  startTransition(async () => {
                    try {
                      const res = await cancelEmptyComandaAction(slug, comanda.id);
                      if (!res.ok) {
                        setError(res.error);
                        return;
                      }
                      onClose();
                    } catch {
                      setError(FAILED);
                    }
                  });
                }}
              >
                Cancelar comanda vazia
              </Button>
            )}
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
        {!item && (
          <Input
            label="Estoque inicial (opcional)"
            name="stock"
            type="number"
            inputMode="numeric"
            min={0}
            max={STOCK_MAX}
            step={1}
            placeholder="Em branco = não controla"
            hint="Baixa sozinho quando a comanda é fechada."
          />
        )}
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

/** Estoque do item (dono e gerente): entrada, correção ou parar de controlar. */
function StockSheet({
  slug,
  item,
  canEditItem,
  onEditItem,
  onDone,
}: {
  slug: string;
  item: SaleItemDTO;
  canEditItem: boolean;
  onEditItem: () => void;
  onDone: () => void;
}) {
  const [stock, setStock] = useState(item.stock);
  const [mode, setMode] = useState<"entry" | "set">(item.stock === null ? "set" : "entry");
  const [value, setValue] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function run(nextMode: "entry" | "set" | "off", raw?: string) {
    setError(null);
    setSaved(null);
    startTransition(async () => {
      try {
        const result = await adjustStockAction(slug, item.id, nextMode, raw);
        if (!result.ok) {
          setError(result.error);
          return;
        }
        setStock(result.stock);
        setValue("");
        setSaved(nextMode === "off" ? "Estoque deixou de ser controlado." : "Estoque atualizado.");
        if (result.stock !== null) setMode("entry");
      } catch {
        setError(FAILED);
      }
    });
  }

  return (
    <Sheet title={item.name} onClose={() => !pending && onDone()}>
      <div className="space-y-3">
        <div className="rounded-xl border border-line bg-white/80 p-3">
          <p className="text-xs font-semibold text-muted">Estoque</p>
          <p
            className={`font-display text-2xl font-bold tabular-nums ${
              stock !== null && stock < 0 ? "text-danger" : "text-ink"
            }`}
          >
            {stock === null ? "Não controla" : stockLabel(stock)}
          </p>
          <p className="mt-1 text-xs text-muted">
            Baixa quando a comanda é fechada; comanda aberta ainda não conta. Reabrir devolve.
          </p>
        </div>

        {stock !== null && (
          <div role="tablist" className="flex rounded-xl border border-line bg-white/80 p-1">
            {(
              [
                ["entry", "Entrada"],
                ["set", "Corrigir"],
              ] as const
            ).map(([m, label]) => (
              <button
                key={m}
                type="button"
                role="tab"
                aria-selected={mode === m}
                onClick={() => {
                  setMode(m);
                  setValue("");
                  setError(null);
                }}
                className={`flex-1 rounded-lg px-3 py-1.5 text-sm font-semibold transition ${
                  mode === m ? "bg-turf text-on-turf" : "text-ink hover:bg-lime-soft/60"
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        )}

        <form
          onSubmit={(e) => {
            e.preventDefault();
            run(mode, value);
          }}
          className="flex items-end gap-2"
        >
          <Input
            label={mode === "entry" ? "Quantas unidades entraram" : stock === null ? "Estoque atual" : "Estoque correto agora"}
            type="number"
            inputMode="numeric"
            step={1}
            min={mode === "entry" ? 1 : -STOCK_MAX}
            max={mode === "entry" ? STOCK_ENTRY_MAX : STOCK_MAX}
            value={value}
            onChange={(e) => setValue(e.target.value)}
            className="min-w-0 flex-1"
            disabled={pending}
            required
          />
          <Button type="submit" disabled={pending || value.trim() === ""}>
            {mode === "entry" ? "Somar" : stock === null ? "Controlar" : "Salvar"}
          </Button>
        </form>

        {error && <p className="rounded-xl bg-danger/10 px-3 py-2 text-sm text-danger">{error}</p>}
        {saved && <p className="rounded-xl bg-turf/10 px-3 py-2 text-sm text-turf">{saved}</p>}

        <div className="flex flex-wrap gap-2 border-t border-line pt-3">
          {canEditItem && (
            <Button type="button" variant="secondary" className="flex-1" disabled={pending} onClick={onEditItem}>
              Editar item
            </Button>
          )}
          {stock !== null && (
            <Button type="button" variant="ghost" className="flex-1" disabled={pending} onClick={() => run("off")}>
              Parar de controlar
            </Button>
          )}
        </div>
      </div>
    </Sheet>
  );
}

/** Comanda sem reserva: nome obrigatório, telefone opcional. */
function AvulsaForm({
  slug,
  onOpened,
  onClose,
}: {
  slug: string;
  onOpened: (c: ComandaDTO) => void;
  onClose: () => void;
}) {
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    setError(null);
    startTransition(async () => {
      try {
        const result = await openAvulsaComandaAction(slug, fd);
        if (!result.ok) {
          setError(result.error);
          return;
        }
        onOpened(result.comanda);
      } catch {
        setError(FAILED);
      }
    });
  }

  return (
    <Sheet title="Comanda avulsa" onClose={() => !pending && onClose()}>
      <form onSubmit={onSubmit} className="space-y-3">
        <CustomerFields
          slug={slug}
          nameField="name"
          nameRequired
          nameMaxLength={COMANDA_NAME_MAX}
          namePlaceholder="Ex: João, Mesa 3, Balcão"
          phoneLabel="Telefone (opcional)"
          phoneField="phone"
          phoneHint="Com telefone, o consumo aparece no perfil do cliente."
          autoFocus
          className="space-y-3"
          fieldsClassName="space-y-3"
        />
        {error && <p className="rounded-xl bg-danger/10 px-3 py-2 text-sm text-danger">{error}</p>}
        <Button type="submit" className="w-full" disabled={pending}>
          {pending ? "Abrindo…" : "Abrir comanda"}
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
            <span className="truncate text-sm font-semibold text-ink">{comandaTitle(c)}</span>
            {c.eventId && <Badge tone="lime">Evento</Badge>}
            {c.avulsa && <Badge tone="default">Avulsa</Badge>}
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
  const [stockItemId, setStockItemId] = useState<string | null>(null);
  const [creatingAvulsa, setCreatingAvulsa] = useState(false);

  const open = comandas.filter((c) => c.status === "open");
  const closed = comandas.filter((c) => c.status === "closed");
  const negative = saleItems.filter((i) => i.stock !== null && i.stock < 0);
  const stockItem = saleItems.find((i) => i.id === stockItemId) ?? null;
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

      {negative.length > 0 && (
        <button
          type="button"
          onClick={() => setView("itens")}
          className="block w-full rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 text-left text-sm text-amber-950 transition hover:bg-amber-100"
        >
          <span className="font-semibold">Estoque negativo:</span> {negative.map((i) => i.name).join(", ")}. Toque
          para corrigir.
        </button>
      )}

      {view === "comandas" ? (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="min-w-0 flex-1 text-sm text-muted">
              Abra pela reserva na Agenda, ou crie uma avulsa. Aqui ficam as abertas e as fechadas dos últimos 30 dias.
            </p>
            <Button type="button" variant="lime" onClick={() => setCreatingAvulsa(true)}>
              + Comanda avulsa
            </Button>
          </div>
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
                            onClick={() => setStockItemId(i.id)}
                            className="flex w-full items-center gap-3 px-4 py-2.5 text-left transition hover:bg-lime-soft/40"
                          >
                            <span className="min-w-0 flex-1">
                              <span
                                className={`block truncate text-sm font-medium ${i.active ? "text-ink" : "text-muted line-through"}`}
                              >
                                {i.name}
                              </span>
                              <span
                                className={`block text-xs tabular-nums ${
                                  i.stock !== null && i.stock < 0 ? "font-semibold text-danger" : "text-muted"
                                }`}
                              >
                                {stockLabel(i.stock) ?? "Sem controle de estoque"}
                              </span>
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
      {stockItem && !editing && (
        <StockSheet
          key={stockItem.id}
          slug={slug}
          item={stockItem}
          canEditItem={canEditItems}
          onEditItem={() => {
            setEditing(stockItem);
            setStockItemId(null);
          }}
          onDone={() => setStockItemId(null)}
        />
      )}
      {creatingAvulsa && (
        <AvulsaForm
          slug={slug}
          onOpened={(c) => {
            setCreatingAvulsa(false);
            setOpened(c);
          }}
          onClose={() => setCreatingAvulsa(false)}
        />
      )}
    </div>
  );
}
