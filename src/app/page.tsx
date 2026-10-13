import Link from "next/link";

const FOUNDER_WHATSAPP = (process.env.NEXT_PUBLIC_FOUNDER_WHATSAPP || "").replace(/\D/g, "");
const WHATSAPP_HREF = FOUNDER_WHATSAPP
  ? `https://wa.me/${FOUNDER_WHATSAPP}?text=${encodeURIComponent(
      "Olá, tenho interesse em saber mais como funciona o ArenaOps",
    )}`
  : null;

const BEFORE_AFTER = [
  {
    before: "Cliente pergunta no WhatsApp se tem horário livre — às 23h.",
    after: "O cliente vê os horários livres e reserva sozinho pelo link.",
  },
  {
    before: "Dois times marcados no mesmo horário.",
    after: "Horário ocupado não aparece para reservar.",
  },
  {
    before: "Pix combinado na conversa e esquecido.",
    after: "Código Pix com o valor certo, direto para a chave da arena.",
  },
  {
    before: "Mensalista anotado no caderno.",
    after: "Mensalistas entram na agenda toda semana, sem recadastrar.",
  },
  {
    before: "Fim do mês sem saber quanto entrou.",
    after: "Faturamento previsto e realizado no painel.",
  },
];

const STEPS = [
  {
    title: "Cadastre seus campos",
    text: "Informe os campos, o horário de funcionamento e o valor da hora.",
  },
  {
    title: "Compartilhe o link",
    text: "Coloque na bio do Instagram e no WhatsApp. A página leva o logo da sua arena.",
  },
  {
    title: "Receba e confirme",
    text: "O cliente reserva e paga no Pix. Você confere e confirma com um toque.",
  },
];

const FEATURES = [
  {
    title: "Agenda do dia",
    text: "Todos os campos numa tela, com quem vem jogar, telefone e valor.",
  },
  {
    title: "Reserva pelo link",
    text: "Página com a cara da sua arena. O cliente não baixa app nem cria conta.",
  },
  {
    title: "Pix na reserva",
    text: "Copia e cola com o valor já preenchido, direto para a sua chave.",
  },
  {
    title: "Mensalistas",
    text: "Horário fixo toda semana, sempre na agenda, com valor por jogo.",
  },
  {
    title: "Desempenho",
    text: "Faturamento previsto e realizado, horários mais cheios e quem mais joga.",
  },
  {
    title: "Equipe e celular",
    text: "Gerentes acompanham a agenda. Instale o painel no celular como um app.",
  },
];

const FAQ = [
  {
    q: "Meu cliente precisa baixar algum aplicativo?",
    a: "Não. Ele abre o link da arena no celular, escolhe o horário e reserva. Também não precisa criar conta.",
  },
  {
    q: "O dinheiro do Pix passa pelo ArenaOps?",
    a: "Não. O código Pix é gerado com a chave da sua arena, então o pagamento cai direto na sua conta.",
  },
  {
    q: "E se o cliente reservar e não pagar?",
    a: "Toda reserva pelo link chega como “A confirmar”. Você confere o Pix no banco e confirma; o cliente acompanha o status pela mesma página.",
  },
  {
    q: "Funciona com mais de um campo?",
    a: "Sim. Cada campo tem a sua agenda e o seu valor por hora.",
  },
  {
    q: "Minha equipe pode usar?",
    a: "Sim. Gerentes acompanham a agenda e os mensalistas; configurações e números da arena ficam só com o dono.",
  },
  {
    q: "Como eu começo?",
    a: "Chame a gente no WhatsApp pelo botão desta página e colocamos sua arena no ar.",
  },
];

function StartButton({ className = "" }: { className?: string }) {
  const base = `inline-flex items-center justify-center rounded-xl bg-lime px-5 py-3 text-sm font-bold text-turf-deep ${className}`;
  return WHATSAPP_HREF ? (
    <a href={WHATSAPP_HREF} target="_blank" rel="noopener noreferrer" className={`${base} hover:brightness-95`}>
      Quero para minha arena
    </a>
  ) : (
    <span className={`${base} cursor-default`} title="Configure NEXT_PUBLIC_FOUNDER_WHATSAPP">
      Quero para minha arena
    </span>
  );
}

function CheckIcon({ className = "" }: { className?: string }) {
  return (
    <svg viewBox="0 0 20 20" fill="none" aria-hidden className={className}>
      <path d="M5 10.5l3.2 3L15 6.5" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

const MOCK_AGENDA = [
  { time: "18:00", name: "Time do Lucas", tag: "Mensalista", tone: "bg-lime-soft text-turf-deep" },
  { time: "19:00", name: "Rafael Souza", tag: "A confirmar", tone: "bg-amber-100 text-amber-900" },
  { time: "20:00", name: null, tag: null, tone: "" },
  { time: "21:00", name: "Pelada da Firma", tag: "Link", tone: "bg-sand text-ink" },
];

function HeroMockup() {
  return (
    <div
      className="relative mx-auto w-full max-w-sm pb-12 pt-14 lg:max-w-none"
      role="img"
      aria-label="Prévia do painel do ArenaOps"
    >
      <div aria-hidden className="rounded-3xl border border-line bg-white p-5 shadow-xl shadow-turf/10">
        <div className="flex items-center justify-between">
          <div>
            <p className="font-display text-base font-bold text-ink">Agenda</p>
            <p className="text-xs text-muted">Hoje · Campo 1</p>
          </div>
          <span className="rounded-lg bg-lime px-2.5 py-1 text-xs font-bold text-turf-deep">+ Marcar</span>
        </div>
        <ul className="mt-4 space-y-2">
          {MOCK_AGENDA.map((row) =>
            row.name ? (
              <li key={row.time} className="flex items-center gap-3 rounded-xl border border-turf/15 px-3 py-2.5">
                <span className="text-sm font-bold tabular-nums text-turf">{row.time}</span>
                <span className="min-w-0 flex-1 truncate text-sm font-medium text-ink">{row.name}</span>
                <span className={`rounded-md px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide ${row.tone}`}>
                  {row.tag}
                </span>
              </li>
            ) : (
              <li
                key={row.time}
                className="flex items-center gap-3 rounded-xl border border-dashed border-line bg-sand/70 px-3 py-2.5"
              >
                <span className="text-sm font-bold tabular-nums text-muted">{row.time}</span>
                <span className="text-sm text-muted">Livre</span>
              </li>
            ),
          )}
        </ul>
      </div>

      <div
        aria-hidden
        className="absolute right-0 top-0 w-56 rounded-2xl border border-line bg-white p-3 shadow-lg shadow-turf/10 animate-fade-up sm:-right-6"
        style={{ animationDelay: "600ms" }}
      >
        <p className="text-[11px] font-semibold uppercase tracking-wide text-turf">Nova reserva pelo link</p>
        <p className="mt-1 text-sm font-bold text-ink">Campo 2 · Hoje, 20:00</p>
        <p className="mt-0.5 flex items-center gap-1.5 text-xs text-muted">
          <span className="rounded bg-turf px-1.5 py-0.5 text-[10px] font-bold text-on-turf">PIX</span>
          R$ 150,00
        </p>
      </div>

      <div
        aria-hidden
        className="absolute bottom-0 left-0 rounded-2xl bg-turf-deep px-4 py-3 text-on-turf shadow-lg shadow-turf/20 animate-fade-up sm:-left-6"
        style={{ animationDelay: "750ms" }}
      >
        <p className="text-[11px] font-semibold uppercase tracking-wide text-lime">Faturamento da semana</p>
        <p className="mt-0.5 font-display text-xl font-bold tabular-nums">R$ 4.850</p>
      </div>
    </div>
  );
}

export default function HomePage() {
  return (
    <main className="relative overflow-hidden">
      <div className="pointer-events-none absolute inset-x-0 top-0 h-[44rem]">
        <div className="absolute -left-24 top-0 h-[28rem] w-[28rem] rounded-full bg-turf/10 blur-3xl" />
        <div className="absolute -right-16 top-40 h-[22rem] w-[22rem] rounded-full bg-lime/40 blur-3xl" />
      </div>

      <div className="relative mx-auto max-w-6xl px-6">
        <header className="flex items-center justify-between py-6 animate-fade-up">
          <p className="font-display text-2xl font-bold tracking-tight text-turf">ArenaOps</p>
          <nav className="flex items-center gap-6" aria-label="Principal">
            <a href="#como-funciona" className="hidden text-sm font-semibold text-muted hover:text-ink sm:inline">
              Como funciona
            </a>
            <a href="#recursos" className="hidden text-sm font-semibold text-muted hover:text-ink sm:inline">
              Recursos
            </a>
            <a href="#duvidas" className="hidden text-sm font-semibold text-muted hover:text-ink sm:inline">
              Dúvidas
            </a>
            <Link
              href="/entrar"
              className="rounded-xl bg-turf px-3.5 py-2 text-sm font-semibold text-on-turf hover:bg-turf-deep"
            >
              Entrar
            </Link>
          </nav>
        </header>

        {/* Hero */}
        <section className="grid items-center gap-8 pb-16 pt-10 lg:grid-cols-[1.1fr_1fr] lg:gap-12 lg:pt-16">
          <div>
            <p
              className="inline-flex rounded-full border border-turf/15 bg-white/70 px-3 py-1 text-xs font-semibold text-turf animate-fade-up"
              style={{ animationDelay: "60ms" }}
            >
              Para arenas de society, futevôlei, beach tennis e afins
            </p>
            <h1
              className="mt-5 font-display text-4xl font-bold leading-[1.08] tracking-tight text-ink sm:text-5xl lg:text-6xl animate-fade-up"
              style={{ animationDelay: "120ms" }}
            >
              Chega de marcar horário <span className="text-turf">no WhatsApp.</span>
            </h1>
            <p
              className="mt-5 max-w-xl text-lg leading-relaxed text-muted animate-fade-up"
              style={{ animationDelay: "200ms" }}
            >
              O cliente reserva sozinho pelo link da sua arena e paga no Pix. Você acompanha agenda,
              mensalistas e faturamento num painel só.
            </p>
            <div className="mt-8 flex flex-wrap gap-3 animate-fade-up" style={{ animationDelay: "280ms" }}>
              <StartButton />
              <Link
                href="/entrar"
                className="inline-flex items-center rounded-xl border border-line bg-white/70 px-5 py-3 text-sm font-semibold text-ink hover:bg-white"
              >
                Já tenho conta
              </Link>
            </div>
            <ul
              className="mt-8 flex flex-wrap gap-x-5 gap-y-2 text-sm text-muted animate-fade-up"
              style={{ animationDelay: "360ms" }}
            >
              {["Cliente não baixa app", "Pix direto na sua conta", "Funciona no celular"].map((t) => (
                <li key={t} className="flex items-center gap-1.5">
                  <CheckIcon className="h-4 w-4 text-turf" />
                  {t}
                </li>
              ))}
            </ul>
          </div>
          <div className="px-4 animate-fade-up sm:px-8" style={{ animationDelay: "300ms" }}>
            <HeroMockup />
          </div>
        </section>
      </div>

      {/* Antes e depois */}
      <section className="border-y border-line bg-white/60">
        <div className="mx-auto max-w-6xl px-6 py-20">
          <h2 className="max-w-2xl font-display text-3xl font-bold tracking-tight text-ink sm:text-4xl">
            Sua rotina muda no primeiro dia.
          </h2>
          <p className="mt-3 max-w-2xl text-muted">
            O que hoje depende de conversa, caderno e memória passa a ficar organizado sozinho.
          </p>
          <div className="mt-10 overflow-hidden rounded-2xl border border-line bg-white">
            <div className="hidden grid-cols-2 border-b border-line bg-sand/60 text-xs font-semibold uppercase tracking-wide text-muted sm:grid">
              <p className="px-5 py-3">Sem o ArenaOps</p>
              <p className="border-l border-line px-5 py-3 text-turf">Com o ArenaOps</p>
            </div>
            <ul className="divide-y divide-line">
              {BEFORE_AFTER.map((row) => (
                <li key={row.before} className="grid sm:grid-cols-2">
                  <p className="flex gap-2.5 px-5 pb-1 pt-4 text-sm text-muted sm:py-4">
                    <span aria-hidden className="mt-0.5 font-bold text-danger/70">✕</span>
                    <span>
                      <span className="sr-only">Sem o ArenaOps: </span>
                      {row.before}
                    </span>
                  </p>
                  <p className="flex gap-2.5 px-5 pb-4 pt-1 text-sm font-medium text-ink sm:border-l sm:border-line sm:py-4">
                    <CheckIcon className="mt-0.5 h-4 w-4 shrink-0 text-turf" />
                    <span>
                      <span className="sr-only">Com o ArenaOps: </span>
                      {row.after}
                    </span>
                  </p>
                </li>
              ))}
            </ul>
          </div>
        </div>
      </section>

      <div className="mx-auto max-w-6xl px-6">
        {/* Como funciona */}
        <section id="como-funciona" className="scroll-mt-8 py-20">
          <h2 className="font-display text-3xl font-bold tracking-tight text-ink sm:text-4xl">
            Do cadastro à primeira reserva.
          </h2>
          <ol className="mt-10 grid gap-4 md:grid-cols-3">
            {STEPS.map((s, i) => (
              <li key={s.title} className="rounded-2xl border border-line bg-white/80 p-6">
                <span className="flex h-9 w-9 items-center justify-center rounded-full bg-turf font-display text-sm font-bold text-on-turf">
                  {i + 1}
                </span>
                <h3 className="mt-4 text-lg font-bold text-ink">{s.title}</h3>
                <p className="mt-1.5 text-sm leading-relaxed text-muted">{s.text}</p>
              </li>
            ))}
          </ol>
        </section>

        {/* Recursos */}
        <section id="recursos" className="scroll-mt-8 pb-20">
          <h2 className="font-display text-3xl font-bold tracking-tight text-ink sm:text-4xl">
            Tudo o que a arena precisa no dia a dia.
          </h2>
          <ul className="mt-10 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {FEATURES.map((f) => (
              <li key={f.title} className="rounded-2xl border border-line bg-white/80 p-6">
                <span aria-hidden className="block h-1.5 w-8 rounded-full bg-lime" />
                <h3 className="mt-4 text-lg font-bold text-ink">{f.title}</h3>
                <p className="mt-1.5 text-sm leading-relaxed text-muted">{f.text}</p>
              </li>
            ))}
          </ul>
        </section>

        {/* Dúvidas */}
        <section id="duvidas" className="scroll-mt-8 pb-20">
          <h2 className="font-display text-3xl font-bold tracking-tight text-ink sm:text-4xl">
            Dúvidas frequentes
          </h2>
          <div className="mt-8 divide-y divide-line rounded-2xl border border-line bg-white/80">
            {FAQ.map((item) => (
              <details key={item.q} className="group px-5 py-4">
                <summary className="flex cursor-pointer list-none items-center justify-between gap-4 font-semibold text-ink [&::-webkit-details-marker]:hidden">
                  {item.q}
                  <span
                    aria-hidden
                    className="text-xl leading-none text-turf transition-transform group-open:rotate-45"
                  >
                    +
                  </span>
                </summary>
                <p className="mt-2 max-w-3xl text-sm leading-relaxed text-muted">{item.a}</p>
              </details>
            ))}
          </div>
        </section>

        {/* Chamado final */}
        <section className="pb-20">
          <div className="rounded-3xl bg-turf-deep px-6 py-12 text-center sm:px-12">
            <h2 className="font-display text-3xl font-bold tracking-tight text-on-turf sm:text-4xl">
              Bora organizar sua arena?
            </h2>
            <p className="mx-auto mt-3 max-w-xl text-on-turf/75">
              Fale com a gente no WhatsApp e coloque sua agenda para receber reservas pelo link.
            </p>
            <StartButton className="mt-8" />
          </div>
        </section>
      </div>

      <footer className="border-t border-line">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-6 py-6 text-sm text-muted">
          <p className="font-display font-bold text-turf">ArenaOps</p>
          <Link href="/entrar" className="font-semibold hover:text-ink">
            Entrar no painel
          </Link>
        </div>
      </footer>
    </main>
  );
}
