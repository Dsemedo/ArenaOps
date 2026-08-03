import Link from "next/link";
import { DateNav } from "./date-nav";
import {
  AdminConfigPanel,
  AdminDaySummary,
  AdminSchedule,
  type BookingDTO,
  type FieldDTO,
  type VenueDTO,
} from "./admin-panels";

const TABS = [
  { id: null as string | null, label: "Resumo", key: "resumo" },
  { id: "agenda", label: "Agenda", key: "agenda" },
  { id: "config", label: "Campos e config", key: "config" },
] as const;

export function AdminDayBoard({
  slug,
  date,
  tab,
  venue,
  fields,
  bookings,
}: {
  slug: string;
  date: string;
  tab: string | null;
  venue: VenueDTO;
  fields: FieldDTO[];
  bookings: BookingDTO[];
}) {
  const activeTab = tab === "agenda" || tab === "config" ? tab : null;

  function tabHref(t: string | null) {
    const params = new URLSearchParams();
    params.set("date", date);
    if (t) params.set("tab", t);
    return `/a/${slug}/admin?${params.toString()}`;
  }

  return (
    <div className="space-y-5">
      <nav className="flex flex-wrap gap-2" aria-label="Seções do painel">
        {TABS.map((t) => {
          const isActive = activeTab === t.id;
          return (
            <Link
              key={t.key}
              href={tabHref(t.id)}
              className={`rounded-full px-4 py-2 text-sm font-semibold transition ${
                isActive
                  ? "bg-turf text-on-turf"
                  : "border border-line bg-white/80 text-muted hover:bg-lime-soft/50"
              }`}
            >
              {t.label}
            </Link>
          );
        })}
      </nav>

      {activeTab !== "config" && <DateNav slug={slug} date={date} tab={activeTab} />}

      {activeTab === null && (
        <AdminDaySummary fields={fields} bookings={bookings} slug={slug} date={date} />
      )}
      {activeTab === "agenda" && (
        <AdminSchedule
          fields={fields}
          bookings={bookings}
          venue={venue}
          slug={slug}
          date={date}
        />
      )}
      {activeTab === "config" && (
        <AdminConfigPanel fields={fields} venue={venue} slug={slug} />
      )}
    </div>
  );
}
