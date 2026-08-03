"use client";

import Link from "next/link";
import { addDaysISO, formatDateLabel, formatShortDate } from "@/lib/time";

export function DateNav({
  slug,
  date,
  tab,
}: {
  slug: string;
  date: string;
  tab?: string | null;
}) {
  const prev = addDaysISO(date, -1);
  const next = addDaysISO(date, 1);

  function href(d: string) {
    const params = new URLSearchParams();
    params.set("date", d);
    if (tab) params.set("tab", tab);
    return `/a/${slug}/admin?${params.toString()}`;
  }

  return (
    <div className="flex items-center justify-between gap-3 rounded-2xl border border-line bg-white/70 px-3 py-2.5 animate-fade-up">
      <Link
        href={href(prev)}
        className="rounded-xl px-3 py-2 text-sm font-semibold text-turf hover:bg-lime-soft/70"
        aria-label="Dia anterior"
      >
        ← {formatShortDate(prev)}
      </Link>
      <div className="text-center">
        <p className="font-display text-base font-bold capitalize text-ink sm:text-lg">
          {formatDateLabel(date)}
        </p>
      </div>
      <Link
        href={href(next)}
        className="rounded-xl px-3 py-2 text-sm font-semibold text-turf hover:bg-lime-soft/70"
        aria-label="Próximo dia"
      >
        {formatShortDate(next)} →
      </Link>
    </div>
  );
}
