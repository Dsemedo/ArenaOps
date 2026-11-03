"use client";

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  useTransition,
  type FormEvent,
  type ReactNode,
} from "react";
import { useSearchParams } from "next/navigation";
import { Badge, Button, Input, Select, Textarea } from "./ui";
import { ChangePasswordButton } from "./change-password";
import { InstallAppButton } from "./install-app";
import { Sheet, type FieldDTO, type VenueDTO } from "./admin-panels";
import { ClosureSheet, type ClosureDTO } from "./closure-sheet";
import { deleteClosureAction } from "@/lib/closure-actions";
import { closureTimeLabel } from "@/lib/closures";
import {
  addFieldAction,
  deleteFieldAction,
  removeFieldPhotoAction,
  removeVenueLogoAction,
  setPublicBookingEnabledAction,
  suggestBrandColorAction,
  toggleFieldActiveAction,
  updateBrandColorAction,
  updateFieldAction,
  updatePricesAction,
  updatePublicRulesAction,
  updateVenueHoursAction,
  updateVenueInfoAction,
  updateVenuePublicChargeAction,
  uploadFieldPhotoAction,
  uploadVenueLogoAction,
} from "@/lib/actions";
import { publicChargeModeLabel, type PublicChargeMode } from "@/lib/public-charge";
import { formatCompactDateLabel, formatNotice, formatShortDate } from "@/lib/time";
import { LOGO_MAX_UPLOAD_BYTES } from "@/lib/venue-logo";
import { WEEK_ORDER, weekHoursSummary } from "@/lib/venue-hours";
import { PRICE_BANDS_MAX, usesPriceTable, type PriceTable } from "@/lib/pricing";
import { SAND_SPORTS, SAND_SPORT_LABEL } from "@/lib/ball-rental";
import { brandTheme, DEFAULT_BRAND_COLOR, DEFAULT_THEME, pickBrandColor } from "@/lib/brand-color";
import { FIELD_CATEGORIES, FIELD_CATEGORY_LABEL } from "@/lib/field-category";
import {
  NOTICE_PREVIOUS_DAY,
  NOTICE_SHIFTS,
  PUBLIC_MIN_NOTICE_OPTIONS,
  shiftNoticeSummary,
  type NoticeShift,
} from "@/lib/notice-shifts";
import { publicSlotRulesSummary } from "@/lib/public-slot-rules";
import { FIELD_DESCRIPTION_MAX, FIELD_PHOTO_MAX_UPLOAD_BYTES } from "@/lib/field-photo";
import { centsToInput, formatBRL } from "@/lib/money";
import {
  PIX_CITY_MAX,
  PIX_KEY_TYPES,
  PIX_RECEIVER_NAME_MAX,
  formatPixKey,
  isPixKeyType,
  pixKeyTypeLabel,
  type PixKeyType,
} from "@/lib/pix";

type ActionResult = { ok: true; notice?: string } | { ok: false; error: string };

const SECTIONS = ["campos", "precos", "horario", "fechados", "regras", "pix", "aparencia", "dados"] as const;
type SectionId = (typeof SECTIONS)[number];

const DISCARD_MESSAGE = "Você tem alterações não salvas. Sair sem salvar?";
const SAVE_FAILED = "Não foi possível salvar. Verifique a conexão e tente de novo.";

/* Lido pela troca de abas do painel, que fica fora desta tela. */
let unsavedSettings = false;

export function confirmDiscardSettings() {
  if (!unsavedSettings) return true;
  const ok = window.confirm(DISCARD_MESSAGE);
  if (ok) unsavedSettings = false;
  return ok;
}

function parseSection(raw: string | null, linkAvailable: boolean): SectionId | null {
  if (!raw || !(SECTIONS as readonly string[]).includes(raw)) return null;
  if (!linkAvailable && (raw === "regras" || raw === "pix")) return null;
  return raw as SectionId;
}

function sectionUrl(section: SectionId | null) {
  const url = new URL(window.location.href);
  if (section) url.searchParams.set("secao", section);
  else url.searchParams.delete("secao");
  return `${url.pathname}?${url.searchParams.toString()}`;
}

function plural(count: number, one: string, many: string) {
  return `${count} ${count === 1 ? one : many}`;
}

function hourLabel(hour: number) {
  return `${String(hour).padStart(2, "0")}:00`;
}

/* ───────── Painel ───────── */

export function AdminConfigPanel({
  fields,
  venue,
  slug,
  closures,
  today,
  logoutAction,
}: {
  fields: FieldDTO[];
  venue: VenueDTO;
  slug: string;
  /** Fechamentos de hoje em diante */
  closures: ClosureDTO[];
  today: string;
  logoutAction: () => Promise<void>;
}) {
  const linkAvailable = venue.publicBookingAvailable;
  const searchParams = useSearchParams();
  const urlSection = parseSection(searchParams.get("secao"), linkAvailable);
  const [section, setSection] = useState<SectionId | null>(urlSection);
  const [dirty, setDirtyState] = useState(false);
  const dirtyRef = useRef(false);
  const pushedRef = useRef(false);

  const setDirty = useCallback((value: boolean) => {
    dirtyRef.current = value;
    unsavedSettings = value;
    setDirtyState(value);
  }, []);

  useEffect(() => () => void (unsavedSettings = false), []);

  // Voltar do celular muda só a URL; aqui a tela acompanha (ou desfaz, se o dono desistir).
  useEffect(() => {
    if (urlSection === section) return;
    if (dirtyRef.current && !window.confirm(DISCARD_MESSAGE)) {
      window.history.pushState(null, "", sectionUrl(section));
      pushedRef.current = true;
      return;
    }
    if (urlSection === null) pushedRef.current = false;
    setDirty(false);
    setSection(urlSection);
    window.scrollTo(0, 0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [urlSection]);

  useEffect(() => {
    if (!dirty) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [dirty]);

  function open(next: SectionId) {
    setSection(next);
    window.history.pushState(null, "", sectionUrl(next));
    pushedRef.current = true;
    window.scrollTo(0, 0);
  }

  function back() {
    if (dirtyRef.current && !window.confirm(DISCARD_MESSAGE)) return;
    setDirty(false);
    setSection(null);
    if (pushedRef.current) {
      pushedRef.current = false;
      window.history.back();
    } else {
      window.history.replaceState(null, "", sectionUrl(null));
    }
    window.scrollTo(0, 0);
  }

  const [linkEnabled, setLinkEnabled] = useState(venue.publicBookingEnabled);
  const [linkError, setLinkError] = useState<string | null>(null);
  // Estado próprio (não useTransition) para soltar o interruptor assim que o servidor grava,
  // sem esperar a página recarregar os dados.
  const [linkPending, setLinkPending] = useState(false);
  const linkPendingRef = useRef(false);
  useEffect(() => setLinkEnabled(venue.publicBookingEnabled), [venue.publicBookingEnabled]);

  async function changeLink(next: boolean) {
    if (linkPendingRef.current) return;
    if (
      !next &&
      !window.confirm(
        "Desligar a reserva pelo link? Quem abrir o link não vai conseguir marcar horário até você ligar de novo.",
      )
    ) {
      return;
    }
    setLinkError(null);
    setLinkEnabled(next);
    linkPendingRef.current = true;
    setLinkPending(true);
    try {
      const result = await setPublicBookingEnabledAction(slug, next);
      if (!result.ok) {
        setLinkEnabled(!next);
        setLinkError(result.error);
      }
    } catch {
      setLinkEnabled(!next);
      setLinkError(SAVE_FAILED);
    } finally {
      linkPendingRef.current = false;
      setLinkPending(false);
    }
  }

  const screen = { onBack: back, dirty, onDirty: setDirty, slug, venue };

  if (section) {
    return (
      <div key={section} className="animate-fade-up">
        {section === "campos" && <FieldsScreen {...screen} fields={fields} />}
        {section === "precos" && <PricesScreen {...screen} fields={fields} />}
        {section === "horario" && <HoursScreen {...screen} />}
        {section === "fechados" && (
          <ClosuresScreen {...screen} closures={closures} fields={fields} today={today} />
        )}
        {section === "regras" && <RulesScreen {...screen} />}
        {section === "pix" && <PixScreen {...screen} />}
        {section === "aparencia" && <AppearanceScreen {...screen} />}
        {section === "dados" && <VenueInfoScreen {...screen} />}
      </div>
    );
  }

  const activeFields = fields.filter((f) => f.active);
  const unpriced = activeFields.filter((f) => !hasPrice(f, venue)).length;
  const chargeReady =
    venue.publicChargeMode === "pix_static"
      ? Boolean(venue.pix?.key)
      : venue.publicChargeMode === "mercadopago"
        ? venue.mpConfigured
        : false;

  return (
    <div className="space-y-6 animate-fade-up" style={{ animationDelay: "60ms" }}>
      <SetupChecklist
        slug={slug}
        steps={[
          {
            id: "precos",
            label: venue.pricing.detailed ? "Tabela de preços dos espaços" : "Valor por hora dos espaços",
            done: activeFields.length > 0 && unpriced === 0,
            onClick: () => open("precos"),
          },
          {
            id: "telefone",
            label: "Telefone da arena",
            done: Boolean(venue.phone),
            onClick: () => open("dados"),
          },
          ...(linkAvailable
            ? [
                {
                  id: "pix",
                  label: "Como o cliente paga no link",
                  done: chargeReady,
                  onClick: () => open("pix"),
                },
                {
                  id: "link",
                  label: "Ligar a reserva pelo link",
                  done: linkEnabled,
                  onClick: () => changeLink(true),
                },
              ]
            : []),
        ]}
      />

      <SettingsGroup title="Sua arena">
        <SettingsRow title="Espaços para reserva" summary={fieldsSummary(fields)} onClick={() => open("campos")} />
        <SettingsRow
          title="Preços"
          summary={pricesSummary(fields, venue, linkAvailable)}
          warning={
            unpriced > 0
              ? `${plural(unpriced, "espaço sem valor", "espaços sem valor")}: o cliente vê “a combinar”${
                  venue.publicChargeMode === "pix_static"
                    ? " e o Pix vai sem valor"
                    : venue.publicChargeMode === "mercadopago"
                      ? " e o Mercado Pago não funciona sem valor"
                      : ""
                }`
              : undefined
          }
          onClick={() => open("precos")}
        />
        <SettingsRow
          title="Horário de funcionamento"
          summary={weekHoursSummary(venue.weekHours)}
          onClick={() => open("horario")}
        />
        <SettingsRow
          title="Dias e horários fechados"
          summary={
            closures.length === 0
              ? "Nenhum fechamento marcado"
              : `${plural(closures.length, "fechamento", "fechamentos")} · próximo em ${formatShortDate(closures[0].startDate)}`
          }
          onClick={() => open("fechados")}
        />
      </SettingsGroup>

      {linkAvailable && (
        <SettingsGroup title="Reserva pelo link">
          <PublicLinkRow
            slug={slug}
            enabled={linkEnabled}
            pending={linkPending}
            error={linkError}
            onChange={changeLink}
          />
          <SettingsRow
            title="Regras"
            summary={`Antecedência mínima: ${shiftNoticeSummary(venue.publicMinNotice)} · ${publicSlotRulesSummary(venue.publicSlotRules)}`}
            onClick={() => open("regras")}
          />
          <SettingsRow
            title="Pagamento no link"
            summary={chargeSummary(venue)}
            warning={
              linkEnabled && venue.publicChargeMode === "none"
                ? "Sem cobrança online: o cliente paga direto na arena"
                : linkEnabled && venue.publicChargeMode === "pix_static" && !venue.pix?.key
                  ? "Pix estático ligado, mas sem chave cadastrada"
                  : linkEnabled && venue.publicChargeMode === "mercadopago" && !venue.mpConfigured
                    ? "Mercado Pago ligado, mas sem Access Token"
                    : undefined
            }
            onClick={() => open("pix")}
          />
          <SettingsRow title="Aparência" summary={appearanceSummary(venue, true)} onClick={() => open("aparencia")} />
        </SettingsGroup>
      )}

      <SettingsGroup title="Dados da arena">
        <SettingsRow
          title="Nome e contato"
          summary={[venue.name, venue.phone].filter(Boolean).join(" · ")}
          warning={
            !venue.phone
              ? venue.publicChargeMode === "pix_static"
                ? "Sem telefone: o cliente não consegue mandar o comprovante"
                : "Sem telefone cadastrado"
              : undefined
          }
          onClick={() => open("dados")}
        />
        {!linkAvailable && (
          <SettingsRow title="Logo" summary={appearanceSummary(venue, false)} onClick={() => open("aparencia")} />
        )}
      </SettingsGroup>

      <SettingsGroup title="Conta">
        <div className="space-y-0.5 p-1.5">
          <ChangePasswordButton variant="sidebar" />
          <InstallAppButton variant="sidebar" />
          <form action={logoutAction}>
            <button
              type="submit"
              className="w-full rounded-xl px-3 py-2 text-left text-sm font-semibold text-muted transition hover:bg-sand hover:text-ink"
            >
              Sair
            </button>
          </form>
        </div>
      </SettingsGroup>
    </div>
  );
}

/* ───────── Lista ───────── */

function SettingsGroup({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="space-y-2">
      <h2 className="px-1 text-xs font-semibold uppercase tracking-wide text-muted">{title}</h2>
      <div className="divide-y divide-line overflow-hidden rounded-2xl border border-line bg-white/70">
        {children}
      </div>
    </section>
  );
}

function Chevron() {
  return (
    <svg
      aria-hidden
      viewBox="0 0 24 24"
      className="h-5 w-5 shrink-0 text-muted"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M9 6l6 6-6 6" />
    </svg>
  );
}

function SettingsRow({
  title,
  summary,
  warning,
  onClick,
}: {
  title: string;
  summary: string;
  warning?: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex w-full items-center gap-3 px-4 py-3.5 text-left transition hover:bg-lime-soft/30"
    >
      <span className="min-w-0 flex-1">
        <span className="block font-semibold text-ink">{title}</span>
        <span className="mt-0.5 block truncate text-sm text-muted">{summary}</span>
        {warning && (
          <span className="mt-1 flex items-start gap-1.5 text-xs font-medium text-amber-800">
            <span aria-hidden className="mt-1 h-1.5 w-1.5 shrink-0 rounded-full bg-amber-500" />
            {warning}
          </span>
        )}
      </span>
      <Chevron />
    </button>
  );
}

function PublicLinkRow({
  slug,
  enabled,
  pending,
  error,
  onChange,
}: {
  slug: string;
  enabled: boolean;
  pending: boolean;
  error: string | null;
  onChange: (next: boolean) => void;
}) {
  const [origin, setOrigin] = useState("");
  const [copied, setCopied] = useState(false);
  const publicPath = `/a/${slug}/reservar`;
  const shownUrl = `${origin.replace(/^https?:\/\//, "")}${publicPath}`;

  useEffect(() => setOrigin(window.location.origin), []);

  async function copyLink() {
    try {
      await navigator.clipboard.writeText(`${window.location.origin}${publicPath}`);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  }

  return (
    <div className="space-y-2.5 px-4 py-3.5">
      <div className="flex items-center gap-3">
        <span className="min-w-0 flex-1 font-semibold text-ink">Aceitar reservas pelo link</span>
        <button
          type="button"
          role="switch"
          aria-checked={enabled}
          aria-label="Aceitar reservas pelo link"
          disabled={pending}
          onClick={() => onChange(!enabled)}
          className={`relative h-7 w-12 shrink-0 rounded-full transition-colors disabled:opacity-60 ${
            enabled ? "bg-turf" : "bg-line"
          }`}
        >
          <span
            aria-hidden
            className={`absolute top-0.5 h-6 w-6 rounded-full bg-white shadow transition-all ${
              enabled ? "left-[1.375rem]" : "left-0.5"
            }`}
          />
        </button>
      </div>
      {enabled && (
        <div className="flex items-center gap-2 rounded-xl bg-sand px-3 py-2">
          <span className="min-w-0 flex-1 truncate font-mono text-xs text-ink">{shownUrl}</span>
          <button
            type="button"
            onClick={copyLink}
            className="shrink-0 rounded-lg bg-turf px-2.5 py-1 text-xs font-bold text-on-turf transition hover:bg-turf-deep"
          >
            {copied ? "Copiado" : "Copiar"}
          </button>
          <a
            href={publicPath}
            target="_blank"
            rel="noopener noreferrer"
            className="shrink-0 rounded-lg border border-line bg-white px-2.5 py-1 text-xs font-semibold text-ink transition hover:bg-lime-soft/60"
          >
            Abrir
          </a>
        </div>
      )}
      {error && <p className="text-xs text-danger">{error}</p>}
    </div>
  );
}

type ChecklistStep = { id: string; label: string; done: boolean; onClick: () => void };

function SetupChecklist({ slug, steps }: { slug: string; steps: ChecklistStep[] }) {
  const storageKey = `ajustes-checklist-oculto:${slug}`;
  // null até ler o navegador, para não piscar o card para quem já ocultou.
  const [hidden, setHidden] = useState<boolean | null>(null);

  useEffect(() => {
    try {
      setHidden(window.localStorage.getItem(storageKey) === "1");
    } catch {
      setHidden(false);
    }
  }, [storageKey]);

  const done = steps.filter((s) => s.done).length;
  if (hidden !== false || done === steps.length) return null;

  function hide() {
    setHidden(true);
    try {
      window.localStorage.setItem(storageKey, "1");
    } catch {
      /* sem armazenamento: some só nesta visita */
    }
  }

  return (
    <section className="space-y-3 rounded-2xl border border-turf/25 bg-lime-soft/40 p-4">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 className="font-display text-base font-bold text-ink">
            Configure sua arena: {done} de {steps.length}
          </h2>
          <div className="mt-2 h-1.5 w-40 overflow-hidden rounded-full bg-white">
            <div className="h-full rounded-full bg-turf" style={{ width: `${(done / steps.length) * 100}%` }} />
          </div>
        </div>
        <button
          type="button"
          onClick={hide}
          className="shrink-0 rounded-lg px-2 py-1 text-xs font-semibold text-muted transition hover:bg-white/70 hover:text-ink"
        >
          Ocultar
        </button>
      </div>
      <ul className="space-y-1">
        {steps.map((step) => (
          <li key={step.id}>
            {step.done ? (
              <span className="flex items-center gap-2.5 px-1 py-1.5 text-sm text-muted line-through">
                <span aria-hidden className="flex h-5 w-5 items-center justify-center rounded-full bg-turf text-[11px] text-on-turf">
                  ✓
                </span>
                {step.label}
              </span>
            ) : (
              <button
                type="button"
                onClick={step.onClick}
                className="flex w-full items-center gap-2.5 rounded-lg px-1 py-1.5 text-left text-sm font-semibold text-ink transition hover:bg-white/60"
              >
                <span aria-hidden className="h-5 w-5 shrink-0 rounded-full border-2 border-turf/40 bg-white" />
                <span className="flex-1">{step.label}</span>
                <Chevron />
              </button>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}

function fieldsSummary(fields: FieldDTO[]) {
  if (fields.length === 0) return "Nenhum cadastrado";
  const futebol = fields.filter((f) => f.category === "futebol").length;
  const areia = fields.filter((f) => f.category === "areia").length;
  const evento = fields.filter((f) => f.category === "evento").length;
  const inactive = fields.filter((f) => !f.active).length;
  const parts = [
    futebol > 0 && plural(futebol, "campo de futebol", "campos de futebol"),
    areia > 0 && plural(areia, "quadra de areia", "quadras de areia"),
    evento > 0 && plural(evento, "espaço de evento", "espaços de evento"),
    inactive > 0 && plural(inactive, "desativado", "desativados"),
  ];
  return parts.filter(Boolean).join(" · ");
}

/** O espaço tem como cobrar: preço por hora ou, com "Preços detalhados", a tabela que vale para ele. */
function hasPrice(f: FieldDTO, venue: VenueDTO): boolean {
  if (!usesPriceTable(venue.pricing, f.category)) return f.hourlyPriceCents !== null;
  if (f.category === "areia") return Object.keys(venue.pricing.sandPrices).length > 0;
  return f.priceTable !== null;
}

function pricesSummary(fields: FieldDTO[], venue: VenueDTO, linkAvailable: boolean) {
  const prices = fields
    .filter((f) => f.active && f.hourlyPriceCents !== null)
    .map((f) => f.hourlyPriceCents as number);
  const parts: string[] = [];
  if (venue.pricing.detailed) parts.push("Preços detalhados por campo, esporte, dia e horário");
  else if (prices.length === 0) parts.push("Nenhum valor definido");
  else {
    const min = Math.min(...prices);
    const max = Math.max(...prices);
    parts.push(min === max ? `${formatBRL(min)} por hora` : `De ${formatBRL(min)} a ${formatBRL(max)} por hora`);
  }
  if (linkAvailable) {
    const balls = [
      venue.ballRental.futebolCents !== null && `futebol ${formatBRL(venue.ballRental.futebolCents)}`,
      venue.ballRental.voleiCents !== null && `vôlei ${formatBRL(venue.ballRental.voleiCents)}`,
      venue.ballRental.futevoleiCents !== null && `futevôlei ${formatBRL(venue.ballRental.futevoleiCents)}`,
    ].filter(Boolean);
    if (balls.length > 0) parts.push(`bola ${balls.join(" · ")}`);
  }
  return parts.join(" · ");
}

function chargeSummary(venue: VenueDTO) {
  if (venue.publicChargeMode === "mercadopago") {
    return venue.mpConfigured
      ? `Mercado Pago · token ${venue.mpTokenHint || "salvo"}`
      : "Mercado Pago · falta Access Token";
  }
  if (venue.publicChargeMode === "pix_static") {
    const pix = venue.pix;
    if (!pix?.key || !pix.keyType) return "Pix estático · falta chave";
    return `Pix estático · ${pixKeyTypeLabel(pix.keyType)} · ${formatPixKey(pix.keyType, pix.key)}`;
  }
  return "Sem cobrança online";
}

function appearanceSummary(venue: VenueDTO, withColor: boolean) {
  const logo = venue.logoUrl ? "Com logo" : "Sem logo";
  if (!withColor) return logo;
  return `${logo} · ${venue.brandColor ? "cor própria" : "cores padrão"}`;
}

/* ───────── Telas ───────── */

type ScreenProps = {
  onBack: () => void;
  dirty: boolean;
  onDirty: (dirty: boolean) => void;
  slug: string;
  venue: VenueDTO;
};

function ScreenHeader({
  title,
  description,
  onBack,
}: {
  title: string;
  description?: string;
  onBack: () => void;
}) {
  return (
    <div className="mb-4">
      <button
        type="button"
        onClick={onBack}
        className="-ml-2 inline-flex items-center gap-1 rounded-lg px-2 py-1.5 text-sm font-semibold text-turf transition hover:bg-white/70"
      >
        <svg
          aria-hidden
          viewBox="0 0 24 24"
          className="h-4 w-4"
          fill="none"
          stroke="currentColor"
          strokeWidth={2.5}
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <path d="M15 6l-6 6 6 6" />
        </svg>
        Ajustes
      </button>
      <h2 className="mt-1 font-display text-xl font-bold text-ink">{title}</h2>
      {description && <p className="mt-0.5 text-sm text-muted">{description}</p>}
    </div>
  );
}

/** Formulário da tela com um único Salvar, preso no rodapé. */
function ScreenForm({
  dirty,
  onDirty,
  onSave,
  children,
}: {
  dirty: boolean;
  onDirty: (dirty: boolean) => void;
  onSave: (fd: FormData) => Promise<ActionResult>;
  children: ReactNode;
}) {
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    setSaved(false);
    setNotice(null);
    const fd = new FormData(e.currentTarget);
    startTransition(async () => {
      try {
        const result = await onSave(fd);
        if (!result.ok) setError(result.error);
        else {
          onDirty(false);
          setSaved(true);
          setNotice(result.notice ?? null);
        }
      } catch {
        setError(SAVE_FAILED);
      }
    });
  }

  function onChange() {
    onDirty(true);
    setSaved(false);
  }

  return (
    <form onSubmit={onSubmit} onChange={onChange} className="space-y-4">
      <div className="space-y-4 rounded-2xl border border-line bg-white/70 p-4 sm:p-5">{children}</div>
      <div className="sticky bottom-0 z-10 -mx-4 space-y-2 border-t border-line bg-sand/95 px-4 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-3 backdrop-blur sm:-mx-6 sm:px-6">
        {error && <p className="rounded-xl bg-danger/10 px-3 py-2 text-sm text-danger">{error}</p>}
        {!error && saved && !dirty && (
          <p
            className={`rounded-xl px-3 py-2 text-sm ${
              notice ? "border border-amber-300 bg-amber-50 text-amber-950" : "bg-lime-soft text-turf"
            }`}
          >
            {notice ?? "Salvo."}
          </p>
        )}
        <Button type="submit" className="w-full" disabled={pending || !dirty}>
          {pending ? "Salvando…" : dirty ? "Salvar alterações" : "Salvar"}
        </Button>
      </div>
    </form>
  );
}

function FieldsScreen({ onBack, onDirty, slug, fields }: ScreenProps & { fields: FieldDTO[] }) {
  const [error, setError] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const sorted = [...fields].sort((a, b) => a.sortOrder - b.sortOrder);
  const editing = editingId ? sorted.find((f) => f.id === editingId) ?? null : null;

  function addField(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    const form = e.currentTarget;
    const fd = new FormData(form);
    startTransition(async () => {
      try {
        const result = await addFieldAction(slug, fd);
        if (!result.ok) setError(result.error);
        else form.reset();
      } catch {
        setError(SAVE_FAILED);
      }
    });
  }

  return (
    <>
      <ScreenHeader title="Espaços para reserva" onBack={onBack} />
      <div className="space-y-4">
        <ul className="divide-y divide-line overflow-hidden rounded-2xl border border-line bg-white">
          {sorted.map((f) => (
            <li key={f.id}>
              <button
                type="button"
                onClick={() => setEditingId(f.id)}
                className="flex w-full items-center gap-3 px-3 py-2.5 text-left transition hover:bg-lime-soft/40"
              >
                <span className="flex h-11 w-16 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-line bg-sand">
                  {f.photoUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={f.photoUrl} alt="" className="h-full w-full object-cover" />
                  ) : (
                    <span className="text-[10px] font-medium text-muted">Sem foto</span>
                  )}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-semibold text-ink">{f.name}</span>
                  <span className="block truncate text-xs tabular-nums text-muted">
                    {FIELD_CATEGORY_LABEL[f.category]} ·{" "}
                    {f.hourlyPriceCents !== null ? `${formatBRL(f.hourlyPriceCents)} por hora` : "Valor a combinar"}
                  </span>
                </span>
                {!f.active && <Badge tone="muted">Inativo</Badge>}
                <Chevron />
              </button>
            </li>
          ))}
        </ul>

        <form
          onSubmit={addField}
          className="flex flex-wrap items-end gap-3 rounded-2xl border border-line bg-white/70 p-4"
        >
          <Input
            label="Novo espaço"
            name="name"
            placeholder="Ex: Campo 4, Churrasqueira"
            className="min-w-[12rem] flex-1"
            required
          />
          <Select label="Tipo" name="category" defaultValue="futebol" className="min-w-[10rem]">
            {FIELD_CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {FIELD_CATEGORY_LABEL[c]}
              </option>
            ))}
          </Select>
          <Button type="submit" variant="secondary" disabled={pending}>
            Adicionar
          </Button>
          {error && (
            <p className="w-full rounded-xl bg-danger/10 px-3 py-2 text-sm text-danger">{error}</p>
          )}
        </form>
      </div>

      {editing && (
        <FieldEditSheet
          key={editing.id}
          slug={slug}
          field={editing}
          canDelete={sorted.length > 1}
          onDirty={onDirty}
          onClose={() => {
            onDirty(false);
            setEditingId(null);
          }}
        />
      )}
    </>
  );
}

type StagedImage =
  | { kind: "saved" }
  | { kind: "new"; blob: Blob; preview: string }
  | { kind: "removed" };

/** Foto/logo escolhido fica só na tela até o Salvar. */
function useStagedImage() {
  const [staged, setStaged] = useState<StagedImage>({ kind: "saved" });
  const previewRef = useRef<string | null>(null);

  const replace = useCallback((next: StagedImage) => {
    if (previewRef.current) URL.revokeObjectURL(previewRef.current);
    previewRef.current = next.kind === "new" ? next.preview : null;
    setStaged(next);
  }, []);

  useEffect(
    () => () => {
      if (previewRef.current) URL.revokeObjectURL(previewRef.current);
    },
    [],
  );

  return [staged, replace] as const;
}

function FieldEditSheet({
  slug,
  field,
  canDelete,
  onDirty,
  onClose,
}: {
  slug: string;
  field: FieldDTO;
  canDelete: boolean;
  onDirty: (dirty: boolean) => void;
  onClose: () => void;
}) {
  const [savedPhotoUrl, setSavedPhotoUrl] = useState(field.photoUrl);
  const [photo, setPhoto] = useStagedImage();
  const [dirty, setDirty] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const [preparing, startPreparing] = useTransition();
  const inputRef = useRef<HTMLInputElement>(null);

  const shownPhoto = photo.kind === "new" ? photo.preview : photo.kind === "removed" ? null : savedPhotoUrl;

  function markDirty() {
    setDirty(true);
    onDirty(true);
  }

  function close() {
    if (dirty && !window.confirm(DISCARD_MESSAGE)) return;
    onClose();
  }

  function onPick(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setError(null);
    startPreparing(async () => {
      const prepared = await shrinkFieldPhoto(file);
      if (!prepared) {
        setError("Não deu para ler essa foto. Use JPG, PNG ou WebP.");
        return;
      }
      setPhoto({ kind: "new", blob: prepared, preview: URL.createObjectURL(prepared) });
      markDirty();
    });
  }

  function onRemovePhoto() {
    setPhoto(savedPhotoUrl ? { kind: "removed" } : { kind: "saved" });
    markDirty();
  }

  function onSave(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    const fd = new FormData(e.currentTarget);
    startTransition(async () => {
      try {
        if (photo.kind === "new") {
          const upload = new FormData();
          upload.append("photo", photo.blob, "foto");
          const result = await uploadFieldPhotoAction(slug, field.id, upload);
          if (!result.ok) {
            setError(result.error);
            return;
          }
          setSavedPhotoUrl(result.photoUrl);
          setPhoto({ kind: "saved" });
        } else if (photo.kind === "removed") {
          const result = await removeFieldPhotoAction(slug, field.id);
          if (!result.ok) {
            setError(result.error);
            return;
          }
          setSavedPhotoUrl(null);
          setPhoto({ kind: "saved" });
        }
        const result = await updateFieldAction(slug, field.id, fd);
        if (!result.ok) setError(result.error);
        else onClose();
      } catch {
        setError(SAVE_FAILED);
      }
    });
  }

  function toggleActive() {
    setError(null);
    startTransition(async () => {
      try {
        const result = await toggleFieldActiveAction(slug, field.id, !field.active);
        if (!result.ok) setError(result.error);
      } catch {
        setError(SAVE_FAILED);
      }
    });
  }

  function remove() {
    if (!window.confirm(`Excluir permanentemente o espaço "${field.name}"? Esta ação não pode ser desfeita.`)) {
      return;
    }
    setError(null);
    startTransition(async () => {
      try {
        const result = await deleteFieldAction(slug, field.id);
        if (!result.ok) setError(result.error);
        else onClose();
      } catch {
        setError(SAVE_FAILED);
      }
    });
  }

  return (
    <Sheet title={field.name} onClose={close}>
      <form onSubmit={onSave} onChange={markDirty} className="space-y-4">
        <div className="space-y-2">
          <p className="text-sm font-semibold text-ink">Foto do espaço</p>
          <div className="flex flex-wrap items-center gap-3">
            <div className="flex aspect-[16/9] w-36 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-line bg-white">
              {shownPhoto ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={shownPhoto} alt={`Foto do ${field.name}`} className="h-full w-full object-cover" />
              ) : (
                <span className="text-xs text-muted">Sem foto</span>
              )}
            </div>
            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                variant="secondary"
                disabled={preparing || pending}
                onClick={() => inputRef.current?.click()}
              >
                {preparing ? "Preparando…" : shownPhoto ? "Trocar foto" : "Escolher foto"}
              </Button>
              {shownPhoto && (
                <Button type="button" variant="ghost" disabled={preparing || pending} onClick={onRemovePhoto}>
                  Remover
                </Button>
              )}
            </div>
          </div>
          <input
            ref={inputRef}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            className="hidden"
            onChange={onPick}
          />
        </div>

        <div className="space-y-3 border-t border-line pt-4">
          <Select label="Tipo" name="category" defaultValue={field.category}>
            {FIELD_CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {FIELD_CATEGORY_LABEL[c]}
              </option>
            ))}
          </Select>
          <Input label="Nome" name="name" defaultValue={field.name} maxLength={60} required />
          <Input
            label="Valor por hora (R$)"
            name="hourlyPrice"
            inputMode="decimal"
            placeholder="Ex: 100 ou 120,50"
            defaultValue={centsToInput(field.hourlyPriceCents)}
            hint="Deixe vazio para mostrar “a combinar”."
          />
          <Textarea
            label="Descrição para o cliente"
            name="description"
            defaultValue={field.description ?? ""}
            maxLength={FIELD_DESCRIPTION_MAX}
            rows={3}
            placeholder="Ex: Society 7x7, coberto e iluminado. Ou: churrasqueira com mesas para 30 pessoas."
          />
          {error && <p className="rounded-xl bg-danger/10 px-3 py-2 text-sm text-danger">{error}</p>}
          <Button type="submit" className="w-full" disabled={pending || preparing}>
            {pending ? "Salvando…" : "Salvar"}
          </Button>
        </div>
      </form>

      <div className="mt-4 space-y-2 border-t border-line pt-4">
        <p className="text-xs text-muted">
          {field.active ? "Espaço inativo não aparece para marcar horários." : "Este espaço está inativo."}
        </p>
        <div className="flex flex-wrap gap-2">
          <Button type="button" variant="ghost" disabled={pending} onClick={toggleActive}>
            {field.active ? "Desativar espaço" : "Reativar espaço"}
          </Button>
          {!field.active && (
            <Button type="button" variant="danger" disabled={pending || !canDelete} onClick={remove}>
              Excluir
            </Button>
          )}
        </div>
      </div>
    </Sheet>
  );
}

type PriceRow = { from: number; weekday: string; weekend: string; mensalista: string };

function rowsFrom(table: PriceTable | null, hourlyCents: number | null): PriceRow[] {
  const bands = table ?? [{ from: 0, weekday: hourlyCents, weekend: null, mensalista: null }];
  return bands.map((b) => ({
    from: b.from,
    weekday: centsToInput(b.weekday),
    weekend: centsToInput(b.weekend),
    mensalista: centsToInput(b.mensalista),
  }));
}

/** Preço por hora: segunda a sexta, fim de semana/feriado e mensalista; "Variar por horário" divide o dia em faixas. */
function PriceTableEditor({
  title,
  subtitle,
  name,
  initial,
  onDirty,
}: {
  title: string;
  subtitle?: string;
  name: string;
  initial: PriceRow[];
  onDirty: (dirty: boolean) => void;
}) {
  const [rows, setRows] = useState(initial);
  const banded = rows.length > 1;

  function update(i: number, patch: Partial<PriceRow>) {
    setRows((prev) => prev.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  }
  function addBand() {
    const last = rows[rows.length - 1];
    const from = Math.min(23, Math.max(last.from + 1, rows.length === 1 ? 18 : last.from + 1));
    setRows((prev) => [...prev, { from, weekday: "", weekend: "", mensalista: "" }]);
    onDirty(true);
  }
  function removeBand(i: number) {
    setRows((prev) => prev.filter((_, j) => j !== i));
    onDirty(true);
  }

  return (
    <div className="space-y-2 rounded-xl border border-line bg-white/80 p-3">
      <div>
        <p className="text-sm font-semibold text-ink">{title}</p>
        {subtitle && <p className="text-xs text-muted">{subtitle}</p>}
      </div>
      <input type="hidden" name={name} value={JSON.stringify(rows)} />
      {rows.map((r, i) => (
        <div key={i} className={`space-y-2 ${i > 0 ? "border-t border-line pt-2" : ""}`}>
          {banded && (
            <div className="flex items-center gap-2">
              {i === 0 ? (
                <span className="text-xs font-semibold text-muted">Desde a abertura</span>
              ) : (
                <>
                  <span className="text-xs font-semibold text-muted">A partir das</span>
                  <select
                    aria-label={`${title}: início da faixa ${i + 1}`}
                    value={r.from}
                    onChange={(e) => update(i, { from: Number(e.target.value) })}
                    className="rounded-lg border border-line bg-white px-2 py-1 text-xs text-ink"
                  >
                    {Array.from({ length: 23 }, (_, h) => h + 1).map((h) => (
                      <option key={h} value={h}>
                        {hourLabel(h)}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    onClick={() => removeBand(i)}
                    className="ml-auto text-xs font-semibold text-muted hover:text-danger"
                  >
                    Remover faixa
                  </button>
                </>
              )}
            </div>
          )}
          <div className="grid grid-cols-3 gap-2">
            <Input
              label="Seg a sex"
              inputMode="decimal"
              placeholder="A combinar"
              value={r.weekday}
              onChange={(e) => update(i, { weekday: e.target.value })}
            />
            <Input
              label="Sáb, dom e feriado"
              inputMode="decimal"
              placeholder="Igual"
              value={r.weekend}
              onChange={(e) => update(i, { weekend: e.target.value })}
            />
            <Input
              label="Mensalista"
              inputMode="decimal"
              placeholder="Igual"
              value={r.mensalista}
              onChange={(e) => update(i, { mensalista: e.target.value })}
            />
          </div>
        </div>
      ))}
      {rows.length < PRICE_BANDS_MAX && (
        <button
          type="button"
          onClick={addBand}
          className="text-xs font-semibold text-turf underline-offset-2 hover:underline"
        >
          {banded ? "+ Outra faixa de horário" : "Variar por horário"}
        </button>
      )}
    </div>
  );
}

function PricesScreen({ onBack, dirty, onDirty, slug, venue, fields }: ScreenProps & { fields: FieldDTO[] }) {
  // Inativos ficam de fora; o preço deles continua guardado (o que não vem no formulário não é alterado).
  const sorted = fields.filter((f) => f.active).sort((a, b) => a.sortOrder - b.sortOrder);
  const showBall = venue.publicBookingAvailable;
  const hasFutebol = sorted.some((f) => f.category === "futebol");
  const hasAreia = sorted.some((f) => f.category === "areia");
  // Com "Preços detalhados", futebol e areia usam as tabelas e o preço por hora fica só para espaço de evento.
  const detailed = venue.pricing.detailed;
  const futebol = detailed ? sorted.filter((f) => f.category === "futebol") : [];
  const hourlyFields = detailed ? sorted.filter((f) => f.category === "evento") : sorted;
  const label = (f: FieldDTO) => f.name;

  return (
    <>
      <ScreenHeader
        title="Preços"
        description={
          detailed
            ? "Valores por hora. Sábado, domingo e feriado nacional usam o preço de fim de semana; vazio = igual ao de segunda a sexta. A reserva paga a faixa em que começa. Sem valor, fica a combinar."
            : "Valor por hora de cada espaço. Deixe vazio para mostrar “a combinar”."
        }
        onBack={onBack}
      />
      <ScreenForm dirty={dirty} onDirty={onDirty} onSave={(fd) => updatePricesAction(slug, fd)}>
        {futebol.length > 0 && (
          <div className="space-y-2">
            <p className="text-sm font-semibold text-ink">Campos de futebol</p>
            {futebol.map((f) => (
              <PriceTableEditor
                key={f.id}
                title={label(f)}
                name={`table_field_${f.id}`}
                initial={rowsFrom(f.priceTable, null)}
                onDirty={onDirty}
              />
            ))}
          </div>
        )}

        {detailed && hasAreia && (
          <div className={`space-y-2 ${futebol.length > 0 ? "border-t border-line pt-4" : ""}`}>
            <p className="text-sm font-semibold text-ink">Quadras de areia, por esporte</p>
            <p className="text-xs text-muted">Vale para todas as quadras de areia.</p>
            {SAND_SPORTS.map((sport) => (
              <PriceTableEditor
                key={sport}
                title={SAND_SPORT_LABEL[sport]}
                name={`table_sport_${sport}`}
                initial={rowsFrom(venue.pricing.sandPrices[sport] ?? null, null)}
                onDirty={onDirty}
              />
            ))}
          </div>
        )}

        {hourlyFields.length > 0 && (
          <div className={`space-y-3 ${detailed ? "border-t border-line pt-4" : ""}`}>
            {detailed && <p className="text-sm font-semibold text-ink">Espaços de evento: preço por hora</p>}
            {hourlyFields.map((f) => (
              <Input
                key={f.id}
                label={label(f)}
                name={`price_${f.id}`}
                inputMode="decimal"
                placeholder="A combinar"
                defaultValue={centsToInput(f.hourlyPriceCents)}
                hint={f.active && f.hourlyPriceCents === null ? "Sem valor: o cliente vê “a combinar”." : undefined}
              />
            ))}
          </div>
        )}

        {showBall && (hasFutebol || hasAreia) && (
          <div className="space-y-3 border-t border-line pt-4">
            <p className="text-sm font-semibold text-ink">Aluguel de bola</p>
            {hasFutebol && (
              <Input
                label="Bola de futebol (R$)"
                name="ballFutebol"
                inputMode="decimal"
                placeholder="Não oferece"
                defaultValue={centsToInput(venue.ballRental.futebolCents)}
              />
            )}
            {hasAreia && (
              <>
                <Input
                  label="Bola de vôlei (R$)"
                  name="ballVolei"
                  inputMode="decimal"
                  placeholder="Não oferece"
                  defaultValue={centsToInput(venue.ballRental.voleiCents)}
                />
                <Input
                  label="Bola de futevôlei (R$)"
                  name="ballFutevolei"
                  inputMode="decimal"
                  placeholder="Não oferece"
                  defaultValue={centsToInput(venue.ballRental.futevoleiCents)}
                />
              </>
            )}
          </div>
        )}
      </ScreenForm>
    </>
  );
}

const WEEKDAY_LABEL = ["Domingo", "Segunda", "Terça", "Quarta", "Quinta", "Sexta", "Sábado"];

function HoursScreen({ onBack, dirty, onDirty, slug, venue }: ScreenProps) {
  const [open, setOpen] = useState(() => venue.weekHours.map((d) => d !== null));
  const [hours, setHours] = useState(() =>
    venue.weekHours.map((d) => d ?? { open: venue.openHour, close: venue.closeHour }),
  );

  /** Repete o horário de segunda nos outros dias úteis. */
  function copyMondayToWeekdays() {
    setOpen((prev) => prev.map((v, wd) => (wd >= 1 && wd <= 5 ? prev[1] : v)));
    setHours((prev) => prev.map((h, wd) => (wd >= 1 && wd <= 5 ? { ...prev[1] } : h)));
    onDirty(true);
  }

  return (
    <>
      <ScreenHeader
        title="Horário de funcionamento"
        description="Pode ser diferente em cada dia. Vale para a Agenda e para a reserva pelo link."
        onBack={onBack}
      />
      <ScreenForm dirty={dirty} onDirty={onDirty} onSave={(fd) => updateVenueHoursAction(slug, fd)}>
        <ul className="divide-y divide-line">
          {WEEK_ORDER.map((wd) => (
            <li key={wd} className="flex flex-wrap items-center gap-x-3 gap-y-2 py-2.5 first:pt-0 last:pb-0">
              <label className="flex w-28 shrink-0 items-center gap-2 text-sm font-semibold text-ink">
                <input
                  type="checkbox"
                  name={`open_${wd}`}
                  checked={open[wd]}
                  onChange={(e) => setOpen((prev) => prev.map((v, i) => (i === wd ? e.target.checked : v)))}
                  className="h-4 w-4 accent-turf"
                />
                {WEEKDAY_LABEL[wd]}
              </label>
              {open[wd] ? (
                <span className="flex min-w-0 flex-1 items-center gap-2">
                  <Select
                    aria-label={`${WEEKDAY_LABEL[wd]}: abre`}
                    name={`openHour_${wd}`}
                    value={String(hours[wd].open)}
                    onChange={(e) =>
                      setHours((prev) => prev.map((h, i) => (i === wd ? { ...h, open: Number(e.target.value) } : h)))
                    }
                    className="min-w-0 flex-1"
                  >
                    {Array.from({ length: 24 }, (_, h) => (
                      <option key={h} value={h}>
                        {hourLabel(h)}
                      </option>
                    ))}
                  </Select>
                  <span className="text-sm text-muted">às</span>
                  <Select
                    aria-label={`${WEEKDAY_LABEL[wd]}: fecha`}
                    name={`closeHour_${wd}`}
                    value={String(hours[wd].close)}
                    onChange={(e) =>
                      setHours((prev) => prev.map((h, i) => (i === wd ? { ...h, close: Number(e.target.value) } : h)))
                    }
                    className="min-w-0 flex-1"
                  >
                    {Array.from({ length: 24 }, (_, h) => (
                      <option key={h + 1} value={h + 1}>
                        {hourLabel(h + 1)}
                      </option>
                    ))}
                  </Select>
                </span>
              ) : (
                <span className="text-sm text-muted">Fechado</span>
              )}
            </li>
          ))}
        </ul>
        <button
          type="button"
          onClick={copyMondayToWeekdays}
          className="text-sm font-semibold text-turf underline-offset-2 hover:underline"
        >
          Repetir o horário de segunda até sexta
        </button>
        <p className="text-xs text-muted">
          Mudar o horário não cancela nada: reservas já marcadas fora dele continuam na Agenda.
        </p>
      </ScreenForm>
    </>
  );
}

function ClosuresScreen({
  onBack,
  slug,
  venue,
  closures,
  fields,
  today,
}: ScreenProps & { closures: ClosureDTO[]; fields: FieldDTO[]; today: string }) {
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const fieldName = new Map(fields.map((f) => [f.id, f.name]));

  function reopen(c: ClosureDTO) {
    if (!window.confirm("Reabrir esses horários? Reservas canceladas no fechamento não voltam.")) return;
    setError(null);
    startTransition(async () => {
      try {
        const result = await deleteClosureAction(slug, c.id);
        if (!result.ok) setError(result.error);
      } catch {
        setError(SAVE_FAILED);
      }
    });
  }

  return (
    <>
      <ScreenHeader
        title="Dias e horários fechados"
        description="Horários fechados somem da reserva pelo link e não recebem marcações, mensalistas nem turmas."
        onBack={onBack}
      />
      <div className="space-y-3">
        <Button type="button" className="w-full" onClick={() => setCreating(true)}>
          Fechar dia ou horário
        </Button>
        {error && <p className="rounded-xl bg-danger/10 px-3 py-2 text-sm text-danger">{error}</p>}
        {closures.length === 0 ? (
          <p className="rounded-2xl border border-dashed border-line bg-white/50 p-5 text-center text-sm text-muted">
            Nenhum fechamento marcado.
          </p>
        ) : (
          <ul className="divide-y divide-line overflow-hidden rounded-2xl border border-line bg-white">
            {closures.map((c) => (
              <li key={c.id} className="flex items-start gap-3 px-4 py-3">
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-semibold text-ink">
                    {c.startDate === c.endDate
                      ? formatCompactDateLabel(c.startDate)
                      : `${formatShortDate(c.startDate)} a ${formatShortDate(c.endDate)}`}
                    <span className="font-normal text-muted"> · {closureTimeLabel(c)}</span>
                  </span>
                  <span className="block truncate text-xs text-muted">
                    {c.fieldIds.length === 0
                      ? "Todos os espaços"
                      : c.fieldIds.map((id) => fieldName.get(id) ?? "Espaço removido").join(", ")}
                    {c.reason ? ` · ${c.reason}` : ""}
                  </span>
                </span>
                <Button type="button" variant="ghost" disabled={pending} onClick={() => reopen(c)}>
                  Reabrir
                </Button>
              </li>
            ))}
          </ul>
        )}
      </div>
      {creating && (
        <ClosureSheet
          slug={slug}
          venueName={venue.name}
          today={today}
          defaultDate={today}
          openHour={venue.openHour}
          closeHour={venue.closeHour}
          fields={fields}
          onClose={() => setCreating(false)}
        />
      )}
    </>
  );
}

const NOTICE_FIELD: Record<NoticeShift, string> = {
  morning: "publicMinNoticeMorningMinutes",
  afternoon: "publicMinNoticeAfternoonMinutes",
  evening: "publicMinNoticeEveningMinutes",
};

function RulesScreen({ onBack, dirty, onDirty, slug, venue }: ScreenProps) {
  return (
    <>
      <ScreenHeader title="Regras da reserva pelo link" onBack={onBack} />
      <ScreenForm dirty={dirty} onDirty={onDirty} onSave={(fd) => updatePublicRulesAction(slug, fd)}>
        <div className="space-y-3">
          <div>
            <p className="text-sm font-semibold text-ink">Antecedência mínima para reservar</p>
            <p className="text-xs text-muted">Vale o turno do horário de início da reserva.</p>
          </div>
          {NOTICE_SHIFTS.map((shift) => (
            <Select
              key={shift.id}
              label={`${shift.label} (${shift.range})`}
              name={NOTICE_FIELD[shift.id]}
              defaultValue={String(venue.publicMinNotice[shift.id])}
            >
              {PUBLIC_MIN_NOTICE_OPTIONS.map((minutes) => (
                <option key={minutes} value={minutes}>
                  {minutes === NOTICE_PREVIOUS_DAY ? "Até o dia anterior" : formatNotice(minutes)}
                </option>
              ))}
            </Select>
          ))}
        </div>
        <div className="space-y-3">
          <div>
            <p className="text-sm font-semibold text-ink">Horário quebrado</p>
            <p className="text-xs text-muted">Só no link. No painel, vocês continuam marcando qualquer horário.</p>
          </div>
          <Select
            label="Horário de início"
            name="publicStartStepMinutes"
            defaultValue={String(venue.publicSlotRules.startStepMinutes)}
          >
            <option value="30">De 30 em 30 min (17h, 17h30, 18h…)</option>
            <option value="60">Só hora cheia (17h, 18h, 19h…)</option>
          </Select>
          <Select
            label="Duração"
            name="publicHalfHourDurations"
            defaultValue={String(venue.publicSlotRules.halfHourDurations)}
          >
            <option value="true">1h, 1h30 ou 2h</option>
            <option value="false">1h ou 2h</option>
          </Select>
        </div>
      </ScreenForm>
    </>
  );
}

const PIX_KEY_PLACEHOLDER: Record<PixKeyType, string> = {
  cpf: "000.000.000-00",
  cnpj: "00.000.000/0000-00",
  phone: "(62) 99999-0000",
  email: "financeiro@arena.com",
  random: "123e4567-e89b-12d3-a456-426614174000",
};

function PixScreen({ onBack, dirty, onDirty, slug, venue }: ScreenProps) {
  const pix = venue.pix;
  const [mode, setMode] = useState<PublicChargeMode>(venue.publicChargeMode);
  const [keyType, setKeyType] = useState<string>(pix?.keyType ?? "");

  return (
    <>
      <ScreenHeader
        title="Pagamento no link"
        description="Escolha um modo: Pix estático ou Mercado Pago. Os dois não ficam ativos juntos."
        onBack={onBack}
      />
      <ScreenForm dirty={dirty} onDirty={onDirty} onSave={(fd) => updateVenuePublicChargeAction(slug, fd)}>
        <fieldset className="space-y-2">
          <legend className="text-sm font-semibold text-ink">Como o cliente paga</legend>
          {(
            [
              ["none", "Sem cobrança online", "Cliente paga direto na arena; você confirma na mão."],
              ["pix_static", "Pix estático", "Mostra QR/copia e cola da sua chave. Confirmação manual."],
              [
                "mercadopago",
                "Mercado Pago",
                "Cliente paga com Pix ou cartão na página do MP. Confirma sozinho quando aprovado.",
              ],
            ] as const
          ).map(([value, label, hint]) => (
            <label
              key={value}
              className={`flex cursor-pointer gap-3 rounded-xl border px-3 py-2.5 ${
                mode === value ? "border-turf/40 bg-lime-soft/50" : "border-line bg-white/80"
              }`}
            >
              <input
                type="radio"
                name="publicChargeMode"
                value={value}
                checked={mode === value}
                onChange={() => {
                  setMode(value);
                  onDirty(true);
                }}
                className="mt-1"
              />
              <span>
                <span className="block text-sm font-semibold text-ink">{label}</span>
                <span className="block text-xs text-muted">{hint}</span>
              </span>
            </label>
          ))}
        </fieldset>

        {mode === "pix_static" && (
          <div className="space-y-3 rounded-xl border border-line bg-white/80 p-3">
            <p className="text-sm font-semibold text-ink">Chave Pix da arena</p>
            <div className="grid gap-3 sm:grid-cols-[10rem_1fr]">
              <Select
                label="Tipo da chave"
                name="pixKeyType"
                value={keyType}
                onChange={(e) => setKeyType(e.target.value)}
              >
                <option value="">Selecione</option>
                {PIX_KEY_TYPES.map((t) => (
                  <option key={t.value} value={t.value}>
                    {t.label}
                  </option>
                ))}
              </Select>
              <Input
                label="Chave Pix"
                name="pixKey"
                defaultValue={pix?.key && pix.keyType ? formatPixKey(pix.keyType, pix.key) : ""}
                placeholder={isPixKeyType(keyType) ? PIX_KEY_PLACEHOLDER[keyType] : "Escolha o tipo ao lado"}
                maxLength={100}
                autoComplete="off"
              />
            </div>
            <div className="grid gap-3 sm:grid-cols-[1fr_10rem]">
              <Input
                label="Nome do titular"
                name="pixReceiverName"
                defaultValue={pix?.receiverName ?? ""}
                maxLength={PIX_RECEIVER_NAME_MAX}
                hint={`Como está no banco (até ${PIX_RECEIVER_NAME_MAX} letras).`}
              />
              <Input label="Cidade" name="pixCity" defaultValue={pix?.city ?? ""} maxLength={PIX_CITY_MAX} />
            </div>
            {!venue.phone && (
              <p className="rounded-lg bg-sand px-3 py-2 text-xs text-ink">
                Preencha o <strong>Telefone</strong> em Dados da arena para o cliente mandar o comprovante no
                WhatsApp.
              </p>
            )}
          </div>
        )}

        {mode === "mercadopago" && (
          <div className="space-y-3 rounded-xl border border-line bg-white/80 p-3">
            <p className="text-sm font-semibold text-ink">Conta Mercado Pago da arena</p>
            <p className="text-xs text-muted">
              No painel de desenvolvedores do Mercado Pago, copie o <strong>Access Token</strong> da conta que
              vai receber o dinheiro. O token fica criptografado no ArenaOps e nunca aparece de novo completo.
            </p>
            {venue.mpConfigured && (
              <p className="rounded-lg bg-sand px-3 py-2 text-xs text-ink">
                Token salvo: <span className="font-mono">{venue.mpTokenHint || "••••"}</span>. Cole um novo abaixo
                só se quiser trocar.
              </p>
            )}
            <Input
              label={venue.mpConfigured ? "Novo Access Token (opcional)" : "Access Token"}
              name="mpAccessToken"
              type="password"
              autoComplete="off"
              placeholder="APP_USR-… ou TEST-…"
              maxLength={256}
            />
            {venue.mpConfigured && (
              <label className="flex items-center gap-2 text-sm text-ink">
                <input type="checkbox" name="clearMpToken" value="1" onChange={() => onDirty(true)} />
                Remover token salvo (desliga o Mercado Pago)
              </label>
            )}
            <p className="text-xs text-muted">
              Modo atual desta tela: <strong>{publicChargeModeLabel(mode)}</strong>. Com Mercado Pago ligado, o
              Pix estático deixa de aparecer para o cliente.
            </p>
          </div>
        )}
      </ScreenForm>
    </>
  );
}

function VenueInfoScreen({ onBack, dirty, onDirty, slug, venue }: ScreenProps) {
  return (
    <>
      <ScreenHeader title="Nome e contato" onBack={onBack} />
      <ScreenForm dirty={dirty} onDirty={onDirty} onSave={(fd) => updateVenueInfoAction(slug, fd)}>
        <Input label="Nome" name="name" defaultValue={venue.name} required />
        <Input label="Telefone" name="phone" defaultValue={venue.phone || ""} />
        <Input label="Endereço" name="address" defaultValue={venue.address || ""} />
      </ScreenForm>
    </>
  );
}

function AppearanceScreen({ onBack, dirty, onDirty, slug, venue }: ScreenProps) {
  const withColor = venue.publicBookingAvailable;
  const [savedLogoUrl, setSavedLogoUrl] = useState(venue.logoUrl);
  const [logo, setLogo] = useStagedImage();
  // null = cores padrão do sistema.
  const [savedColor, setSavedColor] = useState<string | null>(venue.brandColor);
  const [color, setColor] = useState<string | null>(venue.brandColor);
  const [pickError, setPickError] = useState<string | null>(null);
  const [preparing, startPreparing] = useTransition();
  const inputRef = useRef<HTMLInputElement>(null);

  const shownLogo = logo.kind === "new" ? logo.preview : logo.kind === "removed" ? null : savedLogoUrl;
  const theme = color ? brandTheme(color) : DEFAULT_THEME;

  function pickColor(next: string | null) {
    setColor(next);
    setPickError(null);
    onDirty(true);
  }

  function onPick(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setPickError(null);
    startPreparing(async () => {
      const prepared = await shrinkLogo(file);
      if (!prepared) {
        setPickError("Não deu para ler essa imagem. Use JPG, PNG ou WebP.");
        return;
      }
      setLogo({ kind: "new", blob: prepared, preview: URL.createObjectURL(prepared) });
      onDirty(true);
    });
  }

  function onRemoveLogo() {
    setLogo(savedLogoUrl ? { kind: "removed" } : { kind: "saved" });
    onDirty(true);
  }

  function suggest() {
    setPickError(null);
    startPreparing(async () => {
      if (logo.kind === "new") {
        const picked = await colorFromImage(logo.blob);
        if (picked) pickColor(picked);
        else setPickError("Não deu para tirar uma cor desse logo. Escolha manualmente.");
        return;
      }
      try {
        const result = await suggestBrandColorAction(slug);
        if (!result.ok) setPickError(result.error);
        else pickColor(result.color);
      } catch {
        setPickError(SAVE_FAILED);
      }
    });
  }

  async function save(): Promise<ActionResult> {
    if (logo.kind === "new") {
      const upload = new FormData();
      upload.append("logo", logo.blob, "logo");
      const result = await uploadVenueLogoAction(slug, upload);
      if (!result.ok) return result;
      setSavedLogoUrl(result.logoUrl);
      setLogo({ kind: "saved" });
    } else if (logo.kind === "removed") {
      const result = await removeVenueLogoAction(slug);
      if (!result.ok) return { ok: false, error: "Não foi possível remover o logo." };
      setSavedLogoUrl(null);
      setLogo({ kind: "saved" });
    }
    if (withColor && color !== savedColor) {
      const result = await updateBrandColorAction(slug, color);
      if (!result.ok) return result;
      setSavedColor(color);
    }
    return { ok: true };
  }

  return (
    <>
      <ScreenHeader
        title={withColor ? "Aparência" : "Logo"}
        description={withColor ? "Logo e cor da página de reserva." : undefined}
        onBack={onBack}
      />
      <ScreenForm dirty={dirty} onDirty={onDirty} onSave={save}>
        <div className="space-y-2">
          <p className="text-sm font-semibold text-ink">Logo da arena</p>
          <div className="flex items-center gap-3">
            <div className="flex h-16 w-16 shrink-0 items-center justify-center overflow-hidden rounded-2xl border border-line bg-white">
              {shownLogo ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={shownLogo} alt="Logo" className="h-full w-full object-contain" />
              ) : (
                <span className="text-xs text-muted">Sem logo</span>
              )}
            </div>
            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                variant="secondary"
                disabled={preparing}
                onClick={() => inputRef.current?.click()}
              >
                {shownLogo ? "Trocar" : "Escolher imagem"}
              </Button>
              {shownLogo && (
                <Button type="button" variant="ghost" disabled={preparing} onClick={onRemoveLogo}>
                  Remover
                </Button>
              )}
            </div>
          </div>
          <input
            ref={inputRef}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            className="hidden"
            onChange={onPick}
          />
        </div>

        {withColor && (
          <div className="space-y-3 border-t border-line pt-4">
            <p className="text-sm font-semibold text-ink">Cor da página de reserva</p>
            <div className="flex flex-wrap items-center gap-2">
              <label className="inline-flex cursor-pointer items-center gap-2 rounded-xl border border-line bg-white px-3 py-2 text-sm font-semibold text-ink">
                <input
                  type="color"
                  value={color ?? DEFAULT_BRAND_COLOR}
                  onChange={(e) => pickColor(e.target.value)}
                  className="h-6 w-8 cursor-pointer rounded border-0 bg-transparent p-0"
                />
                {color ? color.toUpperCase() : "Padrão"}
              </label>
              {shownLogo && (
                <button
                  type="button"
                  onClick={suggest}
                  disabled={preparing}
                  className="rounded-xl border border-line bg-white px-3 py-2 text-sm font-semibold text-ink transition hover:bg-lime-soft/60 disabled:opacity-60"
                >
                  {preparing ? "Lendo o logo…" : "Usar cor do logo"}
                </button>
              )}
              {color && (
                <button
                  type="button"
                  onClick={() => pickColor(null)}
                  className="rounded-xl px-3 py-2 text-sm font-semibold text-muted transition hover:text-ink"
                >
                  Voltar ao padrão
                </button>
              )}
            </div>

            <BrandPreview theme={theme} logoUrl={shownLogo} venueName={venue.name} />
          </div>
        )}
        {pickError && <p className="text-xs text-danger">{pickError}</p>}
      </ScreenForm>
    </>
  );
}

function BrandPreview({
  theme,
  logoUrl,
  venueName,
}: {
  theme: typeof DEFAULT_THEME;
  logoUrl: string | null;
  venueName: string;
}) {
  return (
    <div
      aria-hidden
      className="space-y-3 rounded-2xl border border-line p-4"
      style={{
        backgroundColor: "#f6f5f2",
        backgroundImage: `radial-gradient(ellipse 80% 60% at 10% -10%, color-mix(in srgb, ${theme.turf} 14%, transparent), transparent 60%)`,
      }}
    >
      <div className="flex items-center gap-3">
        {logoUrl && (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={logoUrl} alt="" className="h-10 w-10 shrink-0 rounded-xl border border-line bg-white object-contain" />
        )}
        <div className="min-w-0">
          <p className="text-[10px] font-semibold uppercase tracking-wide" style={{ color: theme.turf }}>
            Reservar horário
          </p>
          <p className="truncate font-display text-base font-bold text-ink">{venueName}</p>
        </div>
      </div>
      <div className="grid grid-cols-4 gap-1.5">
        {["18:00", "19:00", "20:00", "21:00"].map((t, i) => (
          <span
            key={t}
            className="rounded-lg border px-1 py-1.5 text-center text-xs font-semibold tabular-nums"
            style={
              i === 1
                ? { backgroundColor: theme.turf, borderColor: theme.turf, color: "#f5f7f4" }
                : {
                    backgroundColor: "#ffffff",
                    borderColor: `color-mix(in srgb, ${theme.turf} 25%, transparent)`,
                    color: theme.turf,
                  }
            }
          >
            {t}
          </span>
        ))}
      </div>
      <div
        className="rounded-xl border p-2.5"
        style={{
          backgroundColor: `color-mix(in srgb, ${theme.limeSoft} 60%, transparent)`,
          borderColor: `color-mix(in srgb, ${theme.turf} 30%, transparent)`,
        }}
      >
        <p className="text-sm font-bold" style={{ color: theme.turfDeep }}>
          Campo 1 · 19:00 – 20:00
        </p>
        <span
          className="mt-2 inline-flex rounded-lg px-2.5 py-1 text-xs font-bold"
          style={{ backgroundColor: theme.lime, color: theme.turfDeep }}
        >
          Pagar com Pix
        </span>
      </div>
    </div>
  );
}

/* ───────── Imagens ───────── */

const LOGO_SHRINK_MAX_SIDE = 1024;

async function resizeToJpeg(file: Blob, maxSide: number, quality: number): Promise<Blob | null> {
  try {
    const bitmap = await createImageBitmap(file);
    const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    const ctx = canvas.getContext("2d");
    if (!ctx) return null;
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close();
    return await new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", quality));
  } catch {
    return null;
  }
}

/** Fotos grandes do celular passam do limite do envio; reduz no aparelho antes de mandar. */
async function shrinkLogo(file: File): Promise<Blob | null> {
  if (file.size <= LOGO_MAX_UPLOAD_BYTES) {
    // Confere que é imagem legível antes de mostrar a prévia.
    try {
      (await createImageBitmap(file)).close();
      return file;
    } catch {
      return null;
    }
  }
  return resizeToJpeg(file, LOGO_SHRINK_MAX_SIDE, 0.9);
}

async function shrinkFieldPhoto(file: File): Promise<Blob | null> {
  const first = await resizeToJpeg(file, 1600, 0.85);
  if (!first || first.size <= FIELD_PHOTO_MAX_UPLOAD_BYTES) return first;
  return resizeToJpeg(file, 1280, 0.72);
}

/** Mesmo cálculo do servidor (64 px), para sugerir cor de um logo ainda não salvo. */
async function colorFromImage(blob: Blob): Promise<string | null> {
  try {
    const bitmap = await createImageBitmap(blob);
    const scale = Math.min(1, 64 / Math.max(bitmap.width, bitmap.height));
    const width = Math.max(1, Math.round(bitmap.width * scale));
    const height = Math.max(1, Math.round(bitmap.height * scale));
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    if (!ctx) return null;
    ctx.drawImage(bitmap, 0, 0, width, height);
    bitmap.close();
    const { data } = ctx.getImageData(0, 0, width, height);
    return pickBrandColor(new Uint8Array(data.buffer), 4);
  } catch {
    return null;
  }
}
