"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useState, useTransition } from "react";
import { BrandLogo } from "./brand-logo";
import { DateNav } from "./date-nav";
import { ChangePasswordButton } from "./change-password";
import { AppUsageTracker, InstallAppButton } from "./install-app";
import { AdminConfigPanel, confirmDiscardSettings } from "./admin-settings";
import {
  AdminMensalistasPanel,
  AdminSchedule,
  PendingPublicBookings,
  Sheet,
  type BookingDTO,
  type FieldDTO,
  type PendingPublicDTO,
  type VenueDTO,
  type WeeklySeriesDTO,
} from "./admin-panels";
import type { BlockedMensalista } from "@/lib/weekly";
import type { BlockedClass } from "@/lib/classes";
import type { VenueModuleId } from "@/lib/modules";
import { AdminPerformancePanel } from "./admin-performance";
import { AdminClassesPanel, type ClassGroupDTO, type CoachDTO } from "./admin-classes";
import type { ClosureDTO } from "./closure-sheet";
import { AdminEventsPanel, type EventDTO } from "./admin-events";
import { AdminDayUsePanel } from "./admin-day-use";
import type { DayUseBoard } from "@/lib/day-use";
import { AdminComandasPanel, BookingComanda } from "./admin-comandas";
import { AdminCustomersPanel } from "./admin-customers";
import type { ComandaDTO, ComandaSummary, SaleItemDTO } from "@/lib/comandas";

type TabId =
  | "dia"
  | "desempenho"
  | "mensalistas"
  | "turmas"
  | "eventos"
  | "dayuse"
  | "comandas"
  | "clientes"
  | "config";

/** Soft refresh while Agenda is open; manual reload / date change still updates immediately. */
const AGENDA_POLL_MS = 2 * 60 * 1000;

const TABS: { id: TabId; label: string; shortLabel: string; module?: VenueModuleId }[] = [
  { id: "dia", label: "Agenda", shortLabel: "Agenda" },
  { id: "desempenho", label: "Desempenho", shortLabel: "Desempenho", module: "desempenho" },
  { id: "mensalistas", label: "Mensalistas", shortLabel: "Mensalistas", module: "mensalistas" },
  { id: "turmas", label: "Turmas", shortLabel: "Turmas", module: "turmas" },
  { id: "eventos", label: "Eventos", shortLabel: "Eventos", module: "eventos" },
  { id: "dayuse", label: "Day use", shortLabel: "Day use", module: "dayuse" },
  { id: "comandas", label: "Comandas", shortLabel: "Comandas", module: "comandas" },
  { id: "clientes", label: "Clientes", shortLabel: "Clientes", module: "clientes" },
  { id: "config", label: "Configurações", shortLabel: "Ajustes" },
];

function normalizeTab(tab: string | null): TabId {
  if (
    tab === "desempenho" ||
    tab === "mensalistas" ||
    tab === "turmas" ||
    tab === "eventos" ||
    tab === "dayuse" ||
    tab === "comandas" ||
    tab === "clientes" ||
    tab === "config"
  ) {
    return tab;
  }
  return "dia";
}

/** Desempenho, Clientes e Configurações são só do dono. */
function ownerOnly(tab: TabId) {
  return tab === "desempenho" || tab === "clientes" || tab === "config";
}

function syncTabInUrl(tab: TabId, date: string) {
  if (typeof window === "undefined") return;
  const url = new URL(window.location.href);
  url.searchParams.set("date", date);
  if (tab === "dia") url.searchParams.delete("tab");
  else url.searchParams.set("tab", tab);
  window.history.replaceState(
    window.history.state,
    "",
    `${url.pathname}?${url.searchParams.toString()}`,
  );
}

function CountBadge({ count }: { count: number }) {
  if (count <= 0) return null;
  return (
    <>
      <span
        aria-hidden
        className="ml-1 inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-amber-400 px-1 align-middle text-[0.6rem] font-bold leading-none text-amber-950"
      >
        {count}
      </span>
      <span className="sr-only">
        {count === 1 ? " · 1 reserva para confirmar" : ` · ${count} reservas para confirmar`}
      </span>
    </>
  );
}

function NavButton({
  label,
  active,
  onClick,
  count = 0,
}: {
  label: string;
  active: boolean;
  onClick: () => void;
  count?: number;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`w-full rounded-xl px-3 py-2.5 text-left transition ${
        active
          ? "bg-turf text-on-turf"
          : "text-ink hover:bg-lime-soft/50"
      }`}
    >
      <span className="flex items-center justify-between text-sm font-semibold">
        {label}
        <CountBadge count={count} />
      </span>
    </button>
  );
}

export function AdminDayBoard({
  slug,
  date,
  tab,
  venue,
  fields,
  bookings,
  pendingPublic,
  weeklySeries,
  classGroups = [],
  coaches = [],
  blockedMensalistas,
  blockedClasses = [],
  dayClosures = [],
  upcomingClosures = [],
  today,
  nowMinute,
  modules,
  canConfigure = false,
  canCreateBookings = false,
  canConfirmBookings = false,
  canManageBookings = false,
  canEditMensalistas = false,
  canEditClasses = false,
  events = [],
  canEditEvents = false,
  dayUse = null,
  saleItems = [],
  comandas = [],
  comandaSummaries = {},
  isSystemAdmin = false,
  venueName,
  roleLine,
  logoutAction,
}: {
  slug: string;
  date: string;
  tab: string | null;
  venue: VenueDTO;
  fields: FieldDTO[];
  bookings: BookingDTO[];
  pendingPublic: PendingPublicDTO[];
  weeklySeries: WeeklySeriesDTO[];
  classGroups?: ClassGroupDTO[];
  coaches?: CoachDTO[];
  blockedMensalistas: BlockedMensalista[];
  blockedClasses?: BlockedClass[];
  dayClosures?: ClosureDTO[];
  upcomingClosures?: ClosureDTO[];
  /** Hoje no fuso da arena */
  today: string;
  /** Minuto do dia agora, no fuso da arena (quem já começou e não pagou fica "a receber") */
  nowMinute: number;
  modules: Record<VenueModuleId, boolean>;
  canConfigure?: boolean;
  canCreateBookings?: boolean;
  canConfirmBookings?: boolean;
  canManageBookings?: boolean;
  canEditMensalistas?: boolean;
  canEditClasses?: boolean;
  events?: EventDTO[];
  canEditEvents?: boolean;
  dayUse?: DayUseBoard | null;
  saleItems?: SaleItemDTO[];
  comandas?: ComandaDTO[];
  comandaSummaries?: Record<string, ComandaSummary>;
  isSystemAdmin?: boolean;
  venueName: string;
  roleLine: string;
  logoutAction: () => Promise<void>;
}) {
  const router = useRouter();
  const homeHref = isSystemAdmin ? "/sistema" : "/minhas-arenas";

  const tabAllowed = useCallback(
    (id: TabId) => {
      if (ownerOnly(id) && !canConfigure) return false;
      const def = TABS.find((t) => t.id === id);
      if (def?.module && !modules[def.module]) return false;
      return true;
    },
    [canConfigure, modules],
  );

  const [activeTab, setActiveTab] = useState<TabId>(() => {
    const normalized = normalizeTab(tab);
    return tabAllowed(normalized) ? normalized : "dia";
  });
  const [isDatePending, startDateTransition] = useTransition();
  const [focusEventId, setFocusEventId] = useState<string | null>(null);
  const [comandaBookingId, setComandaBookingId] = useState<string | null>(null);
  const [focusCustomer, setFocusCustomer] = useState<{ phone: string; name: string } | null>(null);
  // Agenda em grade usa quase toda a largura no computador; a lista e as outras abas seguem estreitas.
  const [agendaGrid, setAgendaGrid] = useState(false);
  const wideMain = activeTab === "dia" && agendaGrid;
  // Dono e gerente lançam; cadastrar itens e reabrir comanda fechada é só do dono.
  const comandasOn = modules.comandas && canCreateBookings;

  useEffect(() => {
    if (!tabAllowed(activeTab)) setActiveTab("dia");
  }, [activeTab, tabAllowed]);

  const selectTab = useCallback(
    (next: TabId) => {
      if (!tabAllowed(next)) return;
      if (activeTab === "config" && next !== "config" && !confirmDiscardSettings()) return;
      setActiveTab(next);
      syncTabInUrl(next, date);
    },
    [activeTab, date, tabAllowed],
  );

  useEffect(() => {
    if (activeTab !== "dia") return;

    const id = window.setInterval(() => {
      if (document.visibilityState !== "visible") return;
      router.refresh();
    }, AGENDA_POLL_MS);

    return () => window.clearInterval(id);
  }, [activeTab, router]);

  const visibleTabs = TABS.filter((t) => tabAllowed(t.id));
  // Tela interna de Ajustes tem Voltar e Salvar no rodapé; a barra de seções sai da frente.
  const searchParams = useSearchParams();
  const showBottomNav = !(activeTab === "config" && searchParams.get("secao"));

  function openDay(d: string) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) return;
    startDateTransition(() => {
      router.push(`/a/${slug}/admin?date=${d}`, { scroll: false });
    });
  }

  const content = (
    <div className={`space-y-3 transition-opacity sm:space-y-5 ${isDatePending ? "opacity-70" : "opacity-100"}`}>
      {activeTab === "dia" && (
        <PendingPublicBookings
          items={pendingPublic}
          slug={slug}
          currentDate={date}
          canConfirm={canConfirmBookings}
          onOpenDay={openDay}
        />
      )}

      {(activeTab === "dia" || activeTab === "dayuse") && (
        <DateNav
          slug={slug}
          date={date}
          today={today}
          tab={activeTab === "dia" ? null : activeTab}
          startDateTransition={startDateTransition}
        />
      )}

      {activeTab === "dia" && (
        <AdminSchedule
          fields={fields}
          bookings={bookings}
          venue={venue}
          slug={slug}
          date={date}
          blockedMensalistas={blockedMensalistas}
          blockedClasses={blockedClasses}
          closures={dayClosures}
          onOpenEvent={
            modules.eventos
              ? (eventId) => {
                  setFocusEventId(eventId);
                  selectTab("eventos");
                }
              : undefined
          }
          comandaSummaries={comandasOn ? comandaSummaries : undefined}
          onOpenComanda={comandasOn ? setComandaBookingId : undefined}
          onOpenCustomer={
            modules.clientes && canConfigure
              ? (b) => {
                  setFocusCustomer({ phone: b.customerPhone, name: b.responsibleName });
                  selectTab("clientes");
                }
              : undefined
          }
          canCreateBookings={canCreateBookings}
          canConfirmBookings={canConfirmBookings}
          canManageBookings={canManageBookings}
          canEditMensalistas={canEditMensalistas}
          classGroups={modules.turmas ? classGroups : undefined}
          dayUse={modules.dayuse ? dayUse : null}
          onOpenDayUse={modules.dayuse ? () => selectTab("dayuse") : undefined}
          today={today}
          nowMinute={nowMinute}
          onGridChange={setAgendaGrid}
        />
      )}
      {comandasOn && comandaBookingId && (
        <BookingComanda
          key={comandaBookingId}
          slug={slug}
          bookingId={comandaBookingId}
          saleItems={saleItems}
          canReopen={canConfigure}
          onClose={() => setComandaBookingId(null)}
        />
      )}
      {activeTab === "desempenho" && canConfigure && modules.desempenho && (
        <AdminPerformancePanel slug={slug} />
      )}
      {activeTab === "mensalistas" && modules.mensalistas && (
        <AdminMensalistasPanel
          series={weeklySeries}
          slug={slug}
          fields={fields}
          venue={venue}
          canEdit={canEditMensalistas}
        />
      )}
      {activeTab === "turmas" && modules.turmas && (
        <AdminClassesPanel
          classes={classGroups}
          coaches={coaches}
          slug={slug}
          fields={fields}
          venue={venue}
          today={today}
          canEdit={canEditClasses}
          canRegisterPayments={canCreateBookings}
        />
      )}
      {activeTab === "eventos" && modules.eventos && (
        <AdminEventsPanel
          events={events}
          slug={slug}
          fields={fields}
          venue={venue}
          today={today}
          canEdit={canEditEvents}
          focusEventId={focusEventId}
        />
      )}
      {activeTab === "dayuse" && modules.dayuse && dayUse && (
        <AdminDayUsePanel
          slug={slug}
          date={date}
          today={today}
          fields={fields}
          board={dayUse}
          canEdit={canConfigure}
          canCheckIn={canCreateBookings}
          onSelectDate={(d) => {
            if (!/^\d{4}-\d{2}-\d{2}$/.test(d) || d === date) return;
            startDateTransition(() => {
              router.push(`/a/${slug}/admin?date=${d}&tab=dayuse`, { scroll: false });
            });
          }}
        />
      )}
      {activeTab === "comandas" && comandasOn && (
        <AdminComandasPanel
          slug={slug}
          comandas={comandas}
          saleItems={saleItems}
          canEditItems={canConfigure}
          canReopen={canConfigure}
        />
      )}
      {activeTab === "clientes" && canConfigure && modules.clientes && (
        <AdminCustomersPanel
          slug={slug}
          focus={focusCustomer}
          onFocusHandled={() => setFocusCustomer(null)}
        />
      )}
      {activeTab === "config" && canConfigure && (
        <AdminConfigPanel
          fields={fields}
          venue={venue}
          slug={slug}
          closures={upcomingClosures}
          today={today}
          logoutAction={logoutAction}
        />
      )}
    </div>
  );

  return (
    <div className="min-h-dvh lg:flex">
      <AppUsageTracker />
      {/* Desktop sidebar */}
      <aside className="sticky top-0 hidden h-dvh w-60 shrink-0 flex-col border-r border-line bg-white/70 px-3 py-5 lg:flex xl:w-64">
        <div className="px-2">
          <Link href={homeHref} aria-label="ArenaOps" className="inline-flex text-ink">
            <BrandLogo markClassName="h-4 w-4" textClassName="text-sm" />
          </Link>
          <h1 className="mt-2 font-display text-lg font-bold leading-snug text-ink">{venueName}</h1>
          <p className="mt-0.5 text-xs text-muted">{roleLine}</p>
        </div>

        <nav className="mt-6 flex flex-1 flex-col gap-1" aria-label="Seções do painel">
          <p className="mb-1 px-2 text-[0.65rem] font-semibold uppercase tracking-wide text-muted">
            Operação
          </p>
          {visibleTabs.map((t) => (
            <NavButton
              key={t.id}
              label={t.label}
              active={activeTab === t.id}
              onClick={() => selectTab(t.id)}
              count={t.id === "dia" ? pendingPublic.length : 0}
            />
          ))}
        </nav>

        <div className="mt-auto space-y-1 px-1 pt-4">
          {isSystemAdmin ? (
            <Link
              href="/sistema"
              className="block w-full rounded-xl px-3 py-2 text-left text-sm font-semibold text-muted transition hover:bg-sand hover:text-ink"
            >
              Admin do sistema
            </Link>
          ) : (
            <Link
              href="/minhas-arenas"
              className="block w-full rounded-xl px-3 py-2 text-left text-sm font-semibold text-muted transition hover:bg-sand hover:text-ink"
            >
              Minhas arenas
            </Link>
          )}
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
      </aside>

      {/* Main column */}
      <div className="min-w-0 flex-1">
        <div
          className={`mx-auto w-full max-w-3xl px-4 pt-4 sm:px-6 sm:pt-6 lg:pb-10 lg:pt-8 ${
            wideMain ? "lg:max-w-[max(95%,56rem)]" : "lg:max-w-4xl"
          } ${
            showBottomNav ? "pb-[calc(6rem+env(safe-area-inset-bottom))]" : "pb-20"
          }`}
        >
          {/* Mobile header */}
          <header className="mb-3 animate-fade-up lg:hidden">
            <div className="flex items-center justify-between gap-2">
              <Link href={homeHref} aria-label="ArenaOps" className="inline-flex text-ink">
                <BrandLogo markClassName="h-3.5 w-3.5" textClassName="text-xs" />
              </Link>
              {/* O dono acha estas opções em Ajustes › Conta. */}
              {!canConfigure && (
                <div className="-mr-3 flex shrink-0 items-center">
                  <ChangePasswordButton />
                  <InstallAppButton />
                  <form action={logoutAction}>
                    <button
                      type="submit"
                      className="rounded-xl px-3 py-2 text-sm font-semibold text-muted hover:bg-white/70 hover:text-ink"
                    >
                      Sair
                    </button>
                  </form>
                </div>
              )}
            </div>
            <h1 className="truncate font-display text-xl font-bold text-ink">{venueName}</h1>
            {isSystemAdmin ? (
              <Link
                href="/sistema"
                className="mt-0.5 inline-block text-xs font-semibold text-muted hover:text-turf"
              >
                Admin do sistema
              </Link>
            ) : null}
          </header>

          {content}
        </div>
      </div>

      {showBottomNav && (
        <BottomNav
          tabs={visibleTabs}
          activeTab={activeTab}
          pendingCount={pendingPublic.length}
          onSelect={selectTab}
        />
      )}
    </div>
  );
}

/* ───────── Navegação do celular ───────── */

const MAX_BOTTOM_ITEMS = 5;

/** Até 5 seções, todas no rodapé; acima disso, 4 fixas + "Mais" (Ajustes vai primeiro para lá). */
function BottomNav({
  tabs,
  activeTab,
  pendingCount,
  onSelect,
}: {
  tabs: typeof TABS;
  activeTab: TabId;
  pendingCount: number;
  onSelect: (id: TabId) => void;
}) {
  const [moreOpen, setMoreOpen] = useState(false);
  const ordered = [...tabs.filter((t) => t.id !== "config"), ...tabs.filter((t) => t.id === "config")];
  const overflow = ordered.length > MAX_BOTTOM_ITEMS;
  const primary = overflow ? ordered.slice(0, MAX_BOTTOM_ITEMS - 1) : ordered;
  const more = overflow ? ordered.slice(MAX_BOTTOM_ITEMS - 1) : [];
  const moreActive = more.some((t) => t.id === activeTab);
  const columns = primary.length + (overflow ? 1 : 0);

  return (
    <>
      <nav
        aria-label="Seções do painel"
        className="fixed inset-x-0 bottom-0 z-40 border-t border-line bg-white/95 pb-[env(safe-area-inset-bottom)] backdrop-blur lg:hidden"
      >
        <div
          className="mx-auto grid max-w-3xl px-1"
          style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }}
        >
          {primary.map((t) => (
            <BottomNavItem
              key={t.id}
              label={t.shortLabel}
              icon={t.id}
              active={activeTab === t.id}
              count={t.id === "dia" ? pendingCount : 0}
              onClick={() => onSelect(t.id)}
            />
          ))}
          {overflow && (
            <BottomNavItem
              label="Mais"
              icon="mais"
              active={moreActive}
              onClick={() => setMoreOpen(true)}
            />
          )}
        </div>
      </nav>

      {moreOpen && (
        <Sheet title="Mais seções" onClose={() => setMoreOpen(false)}>
          <div className="space-y-1">
            {more.map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => {
                  setMoreOpen(false);
                  onSelect(t.id);
                }}
                className={`flex w-full items-center gap-3 rounded-xl px-3 py-3 text-left text-sm font-semibold transition ${
                  activeTab === t.id ? "bg-turf text-on-turf" : "bg-white text-ink hover:bg-lime-soft/50"
                }`}
              >
                <NavIcon id={t.id} className="h-5 w-5" />
                {t.label}
              </button>
            ))}
          </div>
        </Sheet>
      )}
    </>
  );
}

function BottomNavItem({
  label,
  icon,
  active,
  count = 0,
  onClick,
}: {
  label: string;
  icon: TabId | "mais";
  active: boolean;
  count?: number;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-current={active ? "page" : undefined}
      className={`flex min-w-0 flex-col items-center gap-0.5 pb-1.5 pt-2 transition ${
        active ? "text-turf-deep" : "text-muted hover:text-ink"
      }`}
    >
      <span
        className={`relative flex h-7 w-12 items-center justify-center rounded-full transition ${
          active ? "bg-lime" : ""
        }`}
      >
        <NavIcon id={icon} className="h-5 w-5" />
        {count > 0 && (
          <span
            aria-hidden
            className="absolute -top-1 right-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-amber-400 px-1 text-[0.6rem] font-bold leading-none text-amber-950"
          >
            {count}
          </span>
        )}
      </span>
      <span className={`max-w-full truncate text-[0.68rem] ${active ? "font-bold" : "font-semibold"}`}>
        {label}
      </span>
      {count > 0 && (
        <span className="sr-only">
          {count === 1 ? "1 reserva para confirmar" : `${count} reservas para confirmar`}
        </span>
      )}
    </button>
  );
}

function NavIcon({ id, className }: { id: TabId | "mais"; className?: string }) {
  const common = {
    viewBox: "0 0 24 24",
    fill: "none",
    stroke: "currentColor",
    strokeWidth: 2,
    strokeLinecap: "round" as const,
    strokeLinejoin: "round" as const,
    "aria-hidden": true,
    className,
  };
  switch (id) {
    case "dia":
      return (
        <svg {...common}>
          <rect x="3" y="5" width="18" height="16" rx="2" />
          <path d="M3 10h18M8 3v4M16 3v4" />
        </svg>
      );
    case "desempenho":
      return (
        <svg {...common}>
          <path d="M4 20h16M7 16v-5M12 16V6M17 16v-8" />
        </svg>
      );
    case "mensalistas":
      return (
        <svg {...common}>
          <path d="M17 2l4 4-4 4" />
          <path d="M3 11V9a3 3 0 0 1 3-3h15" />
          <path d="M7 22l-4-4 4-4" />
          <path d="M21 13v2a3 3 0 0 1-3 3H3" />
        </svg>
      );
    case "turmas":
      return (
        <svg {...common}>
          <circle cx="9" cy="8" r="3.5" />
          <path d="M2.5 20a6.5 6.5 0 0 1 13 0" />
          <path d="M16 4.6a3.5 3.5 0 0 1 0 6.8" />
          <path d="M18 14.3a6.5 6.5 0 0 1 3.5 5.7" />
        </svg>
      );
    case "clientes":
      return (
        <svg {...common}>
          <circle cx="12" cy="8" r="4" />
          <path d="M4 21a8 8 0 0 1 16 0" />
        </svg>
      );
    case "config":
      return (
        <svg {...common}>
          <path d="M4 6h9M17 6h3M4 12h3M11 12h9M4 18h11M19 18h1" />
          <circle cx="15" cy="6" r="2" />
          <circle cx="9" cy="12" r="2" />
          <circle cx="17" cy="18" r="2" />
        </svg>
      );
    default:
      return (
        <svg {...common}>
          <circle cx="5" cy="12" r="1.2" fill="currentColor" />
          <circle cx="12" cy="12" r="1.2" fill="currentColor" />
          <circle cx="19" cy="12" r="1.2" fill="currentColor" />
        </svg>
      );
  }
}
