import Link from "next/link";

export default function HomePage() {
  return (
    <main className="relative min-h-dvh overflow-hidden">
      <div className="pointer-events-none absolute inset-0">
        <div className="absolute -left-24 top-0 h-[28rem] w-[28rem] rounded-full bg-turf/10 blur-3xl" />
        <div className="absolute -right-16 bottom-10 h-[22rem] w-[22rem] rounded-full bg-turf-deep/10 blur-3xl" />
      </div>

      <div className="relative mx-auto flex min-h-dvh max-w-3xl flex-col px-6 pb-16 pt-8">
        <header className="flex items-center justify-between animate-fade-up">
          <p className="font-display text-2xl font-bold tracking-tight text-turf">Marcô</p>
          <div className="flex gap-2">
            <Link
              href="/entrar"
              className="rounded-xl px-3 py-2 text-sm font-semibold text-turf hover:bg-white/60"
            >
              Entrar
            </Link>
            <Link
              href="/criar"
              className="rounded-xl bg-turf px-3.5 py-2 text-sm font-semibold text-on-turf hover:bg-turf-deep"
            >
              Criar arena
            </Link>
          </div>
        </header>

        <section className="mt-auto flex flex-1 flex-col justify-center py-16">
          <p
            className="font-display text-5xl font-bold leading-[1.05] tracking-tight text-turf sm:text-6xl animate-fade-up"
            style={{ animationDelay: "80ms" }}
          >
            Marcô
          </p>
          <h1
            className="mt-5 max-w-xl font-display text-2xl font-semibold leading-snug text-ink sm:text-3xl animate-fade-up"
            style={{ animationDelay: "160ms" }}
          >
            A agenda da sua society, só para quem manda no campo.
          </h1>
          <p
            className="mt-4 max-w-md text-base leading-relaxed text-muted animate-fade-up"
            style={{ animationDelay: "240ms" }}
          >
            Marque horários, mensalistas e campos em um painel limpo — sem página pública de
            reserva.
          </p>
          <div
            className="mt-8 flex flex-wrap gap-3 animate-fade-up"
            style={{ animationDelay: "320ms" }}
          >
            <Link
              href="/criar"
              className="rounded-xl bg-lime px-5 py-3 text-sm font-bold text-turf-deep hover:bg-lime-soft"
            >
              Criar minha arena
            </Link>
            <Link
              href="/entrar"
              className="rounded-xl border border-line bg-white/70 px-5 py-3 text-sm font-semibold text-ink hover:bg-white"
            >
              Já tenho arena
            </Link>
          </div>
        </section>

        <footer className="text-xs text-muted animate-fade-in">
          Demo: Bora Bola · slug <code className="text-turf">bora-bola</code> · senha{" "}
          <code className="text-turf">admin123</code>
        </footer>
      </div>
    </main>
  );
}
