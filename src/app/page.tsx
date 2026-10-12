import Link from "next/link";

const FOUNDER_WHATSAPP = (process.env.NEXT_PUBLIC_FOUNDER_WHATSAPP || "").replace(/\D/g, "");
const WHATSAPP_HREF = FOUNDER_WHATSAPP
  ? `https://wa.me/${FOUNDER_WHATSAPP}?text=${encodeURIComponent(
      "Olá, tenho interesse em saber mais como funciona o ArenaOps",
    )}`
  : null;

const FEATURES = [
  { title: "Agenda do dia", text: "Todos os campos e horários numa tela só." },
  { title: "Reservas pelo link", text: "O cliente escolhe o horário e reserva sozinho." },
  { title: "Pix na reserva", text: "Código copia e cola com o valor já preenchido." },
  { title: "Mensalistas", text: "Horários fixos que se repetem toda semana." },
];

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
            Sua arena organizada, do horário ao pagamento.
          </h1>
          <p
            className="mt-4 max-w-lg text-base leading-relaxed text-muted animate-fade-up"
            style={{ animationDelay: "240ms" }}
          >
            Agenda dos campos, mensalistas e reservas pelo link com Pix — num painel só para você
            e sua equipe.
          </p>
          <div
            className="mt-8 flex flex-wrap gap-3 animate-fade-up"
            style={{ animationDelay: "320ms" }}
          >
            {WHATSAPP_HREF ? (
              <a
                href={WHATSAPP_HREF}
                target="_blank"
                rel="noopener noreferrer"
                className="rounded-xl bg-lime px-5 py-3 text-sm font-bold text-turf-deep hover:brightness-95"
              >
                Começar com minha arena
              </a>
            ) : (
              <span
                className="cursor-default rounded-xl bg-lime px-5 py-3 text-sm font-bold text-turf-deep"
                title="Configure NEXT_PUBLIC_FOUNDER_WHATSAPP"
              >
                Começar com minha arena
              </span>
            )}
            <Link
              href="/entrar"
              className="rounded-xl border border-line bg-white/70 px-5 py-3 text-sm font-semibold text-ink hover:bg-white"
            >
              Acessar painel
            </Link>
          </div>

          <ul
            className="mt-12 grid gap-3 sm:grid-cols-2 animate-fade-up"
            style={{ animationDelay: "400ms" }}
          >
            {FEATURES.map((f) => (
              <li key={f.title} className="rounded-2xl border border-line bg-white/70 p-4">
                <p className="font-display text-base font-bold text-ink">{f.title}</p>
                <p className="mt-1 text-sm text-muted">{f.text}</p>
              </li>
            ))}
          </ul>
        </section>
      </div>
    </main>
  );
}
