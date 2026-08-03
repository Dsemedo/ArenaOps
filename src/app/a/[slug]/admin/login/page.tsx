import { Suspense } from "react";
import { notFound } from "next/navigation";
import { ArenaLoginForm } from "@/components/login-form";
import { prisma } from "@/lib/db";

export default async function AdminLoginPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const venue = await prisma.venue.findUnique({ where: { slug } });
  if (!venue) notFound();

  return (
    <Suspense
      fallback={
        <main className="field-atmosphere flex min-h-screen items-center justify-center px-4">
          <p className="text-sm text-muted">Carregando…</p>
        </main>
      }
    >
      <ArenaLoginForm slug={slug} venueName={venue.name} />
    </Suspense>
  );
}
