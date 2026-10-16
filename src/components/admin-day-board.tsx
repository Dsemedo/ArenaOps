"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState, useTransition } from "react";
import { DateNav } from "./date-nav";
import { ChangePasswordButton } from "./change-password";
import { AppUsageTracker, InstallAppButton } from "./install-app";
import { AdminConfigPanel, confirmDiscardSettings } from "./admin-settings";
import {
  AdminMensalistasPanel,
  AdminSchedule,
  PendingPublicBookings,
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
import { AdminClassesPanel, type ClassGroupDTO } from "./admin-classes";

type TabId = "dia" | "desempenho" | "mensalistas" | "turmas" | "config";

/** Soft refresh while Agenda is open; manual reload / date change still updates immediately. */
const AGENDA_POLL_MS = 2 * 60 * 1000;

const TABS: { id: TabId; label: string; shortLabel: string; module?: VenueModuleId }[] = [
  { id: "dia", label: "Agenda", shortLabel: "Agenda" },
  { id: "desempenho", label: "Desempenho", shortLabel: "Desempenho", module: "desempenho" },
  { id: "mensalistas", label: "Mensalistas", shortLabel: "Mensalistas", module: "mensalistas" },
  { id: "turmas", label: "Turmas", shortLabel: "Turmas", module: "turmas" },
  { id: "config", label: "Configurações", shortLabel: "Ajustes" },
];

function normalizeTab(tab: string | null): TabId {
  if (
    tab === "desempenho" ||
    tab === "mensalistas" ||
    tab === "turmas" ||
    tab === "config"
  ) {
    return tab;
  }
  return "dia";
}

/** Desempenho e Configurações são só do dono. */
function ownerOnly(tab: TabId) {
  return tab === "desempenho" || tab === "config";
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

function NavButton({
  label,
  shortLabel,
  active,
  onClick,
  variant,
}: {
  label: string;
  shortLabel?: string;
  active: boolean;
  onClick: () => void;
  variant: "pill" | "sidebar";
}) {
  if (variant === "pill") {
    return (
      <button
        type="button"
        onClick={onClick}
        className={`min-w-0 truncate rounded-full px-0.5 py-2 text-[0.7rem] font-semibold transition sm:px-4 sm:text-sm ${
          active
            ? "bg-turf text-on-turf"
            : "border border-line bg-white/80 text-muted hover:bg-lime-soft/50"
        }`}
      >
        <span className="sm:hidden">{shortLabel || label}</span>
        <span className="hidden sm:inline">{label}</span>
      </button>
    );
  }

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
      <span className="block text-sm font-semibold">{label}</span>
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
  blockedMensalistas,
  blockedClasses = [],
  modules,
  canConfigure = false,
  canManageBookings = false,
  canEditMensalistas = false,
  canEditClasses = false,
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
  blockedMensalistas: BlockedMensalista[];
  blockedClasses?: BlockedClass[];
  modules: Record<VenueModuleId, boolean>;
  canConfigure?: boolean;
  canManageBookings?: boolean;
  canEditMensalistas?: boolean;
  canEditClasses?: boolean;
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
          canConfirm={canManageBookings}
          onOpenDay={openDay}
        />
      )}

      {activeTab === "dia" && (
        <DateNav
          slug={slug}
          date={date}
          tab={null}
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
          canManageBookings={canManageBookings}
          canEditMensalistas={canEditMensalistas}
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
          slug={slug}
          fields={fields}
          venue={venue}
          canEdit={canEditClasses}
        />
      )}
      {activeTab === "config" && canConfigure && (
        <AdminConfigPanel fields={fields} venue={venue} slug={slug} logoutAction={logoutAction} />
      )}
    </div>
  );

  return (
    <div className="min-h-dvh lg:flex">
      <AppUsageTracker />
      {/* Desktop sidebar */}
      <aside className="sticky top-0 hidden h-dvh w-60 shrink-0 flex-col border-r border-line bg-white/70 px-3 py-5 lg:flex xl:w-64">
        <div className="px-2">
          <Link href={homeHref} className="font-display text-sm font-bold text-turf">
            ArenaOps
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
              variant="sidebar"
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
        <div className="mx-auto w-full max-w-3xl px-4 pb-20 pt-4 sm:px-6 sm:pt-6 lg:max-w-4xl lg:pb-10 lg:pt-8">
          {/* Mobile header */}
          <header className="mb-3 animate-fade-up lg:hidden">
            <div className="flex items-center justify-between gap-2">
              <Link href={homeHref} className="font-display text-xs font-bold text-turf">
                ArenaOps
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

          {/* Mobile pills */}
          <nav
            className="mb-3 grid gap-1 sm:gap-2 lg:hidden"
            style={{ gridTemplateColumns: `repeat(${visibleTabs.length}, minmax(0, 1fr))` }}
            aria-label="Seções do painel"
          >
            {visibleTabs.map((t) => (
              <NavButton
                key={t.id}
                label={t.label}
                shortLabel={t.shortLabel}
                active={activeTab === t.id}
                onClick={() => selectTab(t.id)}
                variant="pill"
              />
            ))}
          </nav>

          {content}
        </div>
      </div>
    </div>
  );
}
