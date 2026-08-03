import Link from "next/link";
import { LoginForm } from "@/components/login-form";
import { prisma } from "@/lib/db";
import { notFound } from "next/navigation";

export default async function AdminLoginPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const venue = await prisma.venue.findUnique({ where: { slug } });
  if (!venue) notFound();

  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col px-6 py-10">
      <Link href="/" className="font-display text-xl font-bold text-turf">
        Marcô
      </Link>
      <div className="mt-12 animate-fade-up">
        <p className="text-sm font-semibold uppercase tracking-wide text-muted">Painel</p>
        <h1 className="mt-1 font-display text-3xl font-bold text-ink">{venue.name}</h1>
        <p className="mt-2 text-sm text-muted">Entre com a senha da arena para gerenciar a agenda.</p>
        <div className="mt-8 rounded-2xl border border-line bg-white/80 p-5 shadow-sm">
          <LoginForm
            mode="arena"
            defaultSlug={slug}
            redirectTo={`/a/${slug}/admin`}
          />
        </div>
      </div>
    </main>
  );
}
