"use client";

import { useCallback, useState, useTransition } from "react";
import { DateNav } from "./date-nav";
import {
  AdminConfigPanel,
  AdminMensalistasPanel,
  AdminSchedule,
  type BookingDTO,
  type FieldDTO,
  type VenueDTO,
  type WeeklySeriesDTO,
} from "./admin-panels";
import type { BlockedMensalista } from "@/lib/weekly";

type TabId = "dia" | "mensalistas" | "config";

const TABS: { id: TabId; label: string }[] = [
  { id: "dia", label: "Dia" },
  { id: "mensalistas", label: "Mensalistas" },
  { id: "config", label: "Campos e config" },
];

function normalizeTab(tab: string | null): TabId {
  if (tab === "mensalistas" || tab === "config") return tab;
  // Legacy URLs: resumo / agenda → dia
  return "dia";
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

export function AdminDayBoard({
  slug,
  date,
  tab,
  venue,
  fields,
  bookings,
  weeklySeries,
  blockedMensalistas,
  canConfigure = true,
  canEditMensalistas = true,
}: {
  slug: string;
  date: string;
  tab: string | null;
  venue: VenueDTO;
  fields: FieldDTO[];
  bookings: BookingDTO[];
  weeklySeries: WeeklySeriesDTO[];
  blockedMensalistas: BlockedMensalista[];
  canConfigure?: boolean;
  canEditMensalistas?: boolean;
}) {
  const [activeTab, setActiveTab] = useState<TabId>(() => {
    const normalized = normalizeTab(tab);
    if (normalized === "config" && !canConfigure) return "dia";
    return normalized;
  });
  const [isDatePending, startDateTransition] = useTransition();

  const selectTab = useCallback(
    (next: TabId) => {
      if (next === "config" && !canConfigure) return;
      setActiveTab(next);
      syncTabInUrl(next, date);
    },
    [canConfigure, date],
  );

  const visibleTabs = TABS.filter((t) => t.id !== "config" || canConfigure);

  return (
    <div className={`space-y-5 transition-opacity ${isDatePending ? "opacity-70" : "opacity-100"}`}>
      <nav className="flex flex-wrap gap-2" aria-label="Seções do painel">
        {visibleTabs.map((t) => {
          const isActive = activeTab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => selectTab(t.id)}
              className={`rounded-full px-4 py-2 text-sm font-semibold transition ${
                isActive
                  ? "bg-turf text-on-turf"
                  : "border border-line bg-white/80 text-muted hover:bg-lime-soft/50"
              }`}
            >
              {t.label}
            </button>
          );
        })}
      </nav>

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
          canEditMensalistas={canEditMensalistas}
        />
      )}
      {activeTab === "mensalistas" && (
        <AdminMensalistasPanel
          series={weeklySeries}
          slug={slug}
          canEdit={canEditMensalistas}
        />
      )}
      {activeTab === "config" && canConfigure && (
        <AdminConfigPanel fields={fields} venue={venue} slug={slug} />
      )}
    </div>
  );
}
