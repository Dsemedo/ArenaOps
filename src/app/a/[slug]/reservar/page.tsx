import type { Metadata } from "next";
import { prisma } from "@/lib/db";
import { nowInArenaTimeZone, formatDateLabel } from "@/lib/time";
import { hoursOnDate, venueWeekHours } from "@/lib/venue-hours";
import { venuePricing } from "@/lib/pricing";
import { isVenueModuleEnabled } from "@/lib/venue-modules";
import {
  getPublicAvailability,
  isPublicBookingDate,
  publicBookingLastDate,
} from "@/lib/public-booking";
import { venueShiftNotice } from "@/lib/notice-shifts";
import { publicDurationOptions, publicSlotRules } from "@/lib/public-slot-rules";
import { PublicBookingBoard } from "@/components/public-booking";
import { isFeatureEnabled } from "@/lib/features";
import { isPixKeyType } from "@/lib/pix";
import { publicChargeModeOf } from "@/lib/public-charge";
import { venueLogoUrl } from "@/lib/venue-logo";
import { fieldPhotoUrl } from "@/lib/field-photo";
import { brandThemeCss, normalizeBrandColor } from "@/lib/brand-color";
import { fieldCategoryOf } from "@/lib/field-category";
import { ballOfferFor } from "@/lib/ball-rental";

async function loadVenue(slug: string) {
  return prisma.venue.findUnique({
    where: { slug },
    include: {
      fields: {
        orderBy: { sortOrder: "asc" },
        include: { photo: { select: { updatedAt: true } } },
      },
      logo: { select: { updatedAt: true } },
    },
  });
}

function acceptsPublicBooking(slug: string, venue: { publicBookingEnabled: boolean } | null) {
  return !!venue && venue.publicBookingEnabled && isFeatureEnabled("publicBooking", slug);
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const venue = await prisma.venue.findUnique({
    where: { slug },
    select: { name: true, publicBookingEnabled: true, logo: { select: { updatedAt: true } } },
  });
  if (!venue || !acceptsPublicBooking(slug, venue)) return { title: "Reservas — ArenaOps" };
  const title = `Reservar horário — ${venue.name}`;
  const description = `Veja os horários livres e marque seu jogo na ${venue.name}.`;
  return {
    title,
    description,
    openGraph: {
      title,
      description,
      ...(venue.logo
        ? { images: [{ url: venueLogoUrl(slug, venue.logo.updatedAt, "jpg"), alt: venue.name }] }
        : {}),
    },
  };
}

export default async function PublicBookingPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ date?: string }>;
}) {
  const { slug } = await params;
  const sp = await searchParams;
  const venue = await loadVenue(slug);

  if (!venue || !acceptsPublicBooking(slug, venue)) {
    return (
      <main className="field-atmosphere flex min-h-dvh items-center justify-center px-6">
        <div className="max-w-sm space-y-2 text-center">
          <h1 className="font-display text-2xl font-bold text-ink">Reservas indisponíveis</h1>
          <p className="text-sm text-muted">
            Esta arena não está aceitando reservas pelo link no momento. Fale direto com a arena
            para marcar seu horário.
          </p>
        </div>
      </main>
    );
  }

  const now = nowInArenaTimeZone();
  const date = sp.date && isPublicBookingDate(sp.date, now.date) ? sp.date : now.date;
  const availability = await getPublicAvailability(venue, date, now);
  const fieldById = new Map(venue.fields.map((f) => [f.id, f]));
  const fields = availability.map((slots) => {
    const field = fieldById.get(slots.fieldId);
    const category = fieldCategoryOf(field?.category);
    return {
      ...slots,
      description: field?.description ?? null,
      category,
      balls: {
        futebol: ballOfferFor(venue, "futebol", null),
        volei: ballOfferFor(venue, "areia", "volei"),
        futevolei: ballOfferFor(venue, "areia", "futevolei"),
      },
      photoUrl: field?.photo ? fieldPhotoUrl(slug, field.id, field.photo.updatedAt) : null,
    };
  });

  const brandColor = normalizeBrandColor(venue.brandColor);
  const chargeMode = publicChargeModeOf(venue.publicChargeMode);
  // Pix estático e MP são exclusivos; só libera Pix se o modo for pix_static e a chave existir.
  const effectiveChargeMode =
    chargeMode === "pix_static" && !(venue.pixKey && isPixKeyType(venue.pixKeyType))
      ? "none"
      : chargeMode === "mercadopago" && !venue.mpAccessTokenEnc
        ? "none"
        : chargeMode;

  return (
    <>
      {brandColor && <style>{brandThemeCss(brandColor)}</style>}
      <PublicBookingBoard
        slug={slug}
        venue={{
          name: venue.name,
          address: venue.address,
          phone: venue.phone,
          logoUrl: venue.logo ? venueLogoUrl(slug, venue.logo.updatedAt) : null,
        }}
        chargeMode={effectiveChargeMode}
        durationOptions={publicDurationOptions(publicSlotRules(venue))}
        minNotice={venueShiftNotice(venue)}
        today={now.date}
        lastDate={publicBookingLastDate(now.date)}
        selectedDate={date}
        selectedDateLabel={formatDateLabel(date)}
        fields={fields}
        closedDay={!hoursOnDate(venueWeekHours(venue), date)}
        pricing={venuePricing(await isVenueModuleEnabled(venue.id, "precos"), venue.sandPrices)}
      />
    </>
  );
}
