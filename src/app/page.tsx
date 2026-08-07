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
          <p className="font-display text-2xl font-bold tracking-tight text-turf">ArenaOps</p>
          <Link
            href="/entrar"
            className="rounded-xl bg-turf px-3.5 py-2 text-sm font-semibold text-on-turf hover:bg-turf-deep"
          >
            Entrar
          </Link>
        </header>

        <section className="mt-auto flex flex-1 flex-col justify-center py-16">
          <p
            className="font-display text-5xl font-bold leading-[1.05] tracking-tight text-turf sm:text-6xl animate-fade-up"
            style={{ animationDelay: "80ms" }}
          >
            ArenaOps
          </p>
          <h1
            className="mt-5 max-w-xl font-display text-2xl font-semibold leading-snug text-ink sm:text-3xl animate-fade-up"
            style={{ animationDelay: "160ms" }}
          >
            Operação da arena em um só painel.
          </h1>
          <p
            className="mt-4 max-w-lg text-base leading-relaxed text-muted animate-fade-up"
            style={{ animationDelay: "240ms" }}
          >
            Organize o dia, os campos e os mensalistas com dono e equipe — sem página pública de
            reserva, sem depender de planilha ou grupo no WhatsApp.
          </p>
          <div
            className="mt-8 flex flex-wrap gap-3 animate-fade-up"
            style={{ animationDelay: "320ms" }}
          >
            {/* TODO(futuro): abrir WhatsApp do fundador (onboarding assistido). Sem self-serve /criar. */}
            <span
              className="cursor-default rounded-xl bg-lime px-5 py-3 text-sm font-bold text-turf-deep"
              title="Em breve — fale conosso para ativar sua arena"
            >
              Começar com minha arena
            </span>
            <Link
              href="/entrar"
              className="rounded-xl border border-line bg-white/70 px-5 py-3 text-sm font-semibold text-ink hover:bg-white"
            >
              Acessar painel
            </Link>
          </div>
        </section>

        <footer className="text-xs text-muted animate-fade-in">
          Demo:{" "}
          <code className="text-turf">dono@borabola.com</code> /{" "}
          <code className="text-turf">admin123</code>
          {" · "}
          Admin: <code className="text-turf">admin@arenaops.app</code>
        </footer>
      </div>
    </main>
  );
}
