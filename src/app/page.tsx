import { getImageProps } from "next/image";
import Link from "next/link";
import { Fraunces } from "next/font/google";
import { BrandLogo } from "@/components/brand-logo";
import { HomePricing } from "@/components/home-pricing";
import { HomeFaq } from "@/components/home/home-faq";
import { HomeHeader } from "@/components/home/home-header";
import { OwnerPanel } from "@/components/home/owner-panel";
import { HeroHeadline, HomeMotion, Reveal, StaggerItem, StaggerList } from "@/components/home/motion";

const fraunces = Fraunces({
  subsets: ["latin"],
  weight: ["600"],
  variable: "--font-fraunces",
  display: "swap",
});

const FOUNDER_WHATSAPP = (process.env.NEXT_PUBLIC_FOUNDER_WHATSAPP || "").replace(/\D/g, "");
const WHATSAPP_HREF = FOUNDER_WHATSAPP
  ? `https://wa.me/${FOUNDER_WHATSAPP}?text=${encodeURIComponent(
      "Olá, tenho interesse em saber mais como funciona o ArenaOps",
    )}`
  : null;

const PILLARS = [
  {
    title: "Agenda e quadras",
    text: "Society e areia na mesma tela, com horários fixos, avulsos e bloqueios de feriado ou manutenção.",
  },
  {
    title: "Mensalistas e turmas",
    text: "Horários fixos entram na agenda toda semana. Turmas com alunos e horário reservado.",
  },
  {
    title: "Clientes",
    text: "Histórico de quem joga, quem mais frequenta e quem parou de vir.",
  },
  {
    title: "Números",
    text: "Faturamento previsto e realizado e horários mais cheios, por quadra e por modalidade.",
  },
];

const ROLES = [
  {
    role: "Dono",
    items: [
      "Configura quadras, preços e horários",
      "Vê faturamento e desempenho",
      "Cuida de mensalistas, turmas e eventos",
      "Lista de clientes com histórico",
    ],
  },
  {
    role: "Gerente",
    items: [
      "Opera a agenda do dia",
      "Marca horários avulsos",
      "Confirma reservas do link e o Pix",
      "Marca quem não pagou ou não veio",
    ],
  },
];

const STEPS = [
  { title: "A gente configura com você", text: "Quadras, horários, preços e os mensalistas que você já tem." },
  { title: "Sua equipe começa a usar", text: "Cada gerente com o próprio acesso, no celular ou no computador." },
  { title: "Você acompanha os números", text: "Faturamento, ocupação e clientes atualizados todo dia." },
];

const FAQ = [
  {
    q: "Preciso instalar alguma coisa?",
    a: "Não. Funciona no navegador do celular e do computador, e dá para instalar como app.",
  },
  {
    q: "Minha equipe pode usar?",
    a: "Sim. Cada gerente tem o próprio acesso, e números e configurações ficam só com o dono.",
  },
  {
    q: "Serve para society e areia juntas?",
    a: "Sim. Cada quadra ou campo tem a própria agenda e o próprio valor por hora.",
  },
  {
    q: "O Pix passa pelo ArenaOps?",
    a: "Não. O código usa a chave da sua arena e o dinheiro cai direto na sua conta.",
  },
  {
    q: "Como eu começo?",
    a: "Chame no WhatsApp. A gente configura a sua arena com você.",
  },
];

const BOOKING_SLOTS: { hour: string; state: "busy" | "free" | "picked" }[] = [
  { hour: "17:00", state: "busy" },
  { hour: "18:00", state: "free" },
  { hour: "19:00", state: "busy" },
  { hour: "20:00", state: "picked" },
  { hour: "21:00", state: "free" },
  { hour: "22:00", state: "free" },
];

function WhatsAppButton({ label = "Falar no WhatsApp", className = "" }: { label?: string; className?: string }) {
  const base = `inline-flex items-center justify-center rounded-full bg-limao px-5 py-3 text-sm font-bold text-grama-escura ${className}`;
  return WHATSAPP_HREF ? (
    <a
      href={WHATSAPP_HREF}
      target="_blank"
      rel="noopener noreferrer"
      className={`${base} transition hover:-translate-y-0.5 hover:brightness-105 active:translate-y-0`}
    >
      {label}
    </a>
  ) : (
    <span className={`${base} cursor-default`} title="Configure NEXT_PUBLIC_FOUNDER_WHATSAPP">
      {label}
    </span>
  );
}

/**
 * Foto do topo com versão vertical para celular e tablet: a horizontal, esticada para cobrir um topo alto,
 * ficava ampliada demais e borrada.
 */
function HeroPhoto() {
  const common = { alt: "", sizes: "100vw", loading: "eager" as const, fetchPriority: "high" as const };
  const {
    props: { srcSet: wideSrcSet },
  } = getImageProps({ ...common, src: "/home/arena-areia-society.webp", width: 1280, height: 720 });
  const {
    props: { srcSet: tallSrcSet, ...imgProps },
  } = getImageProps({ ...common, src: "/home/arena-areia-society-retrato.webp", width: 720, height: 1090 });

  return (
    <picture>
      <source media="(min-width: 1024px)" srcSet={wideSrcSet} />
      <source media="(max-width: 1023px)" srcSet={tallSrcSet} />
      {/* eslint-disable-next-line @next/next/no-img-element, jsx-a11y/alt-text */}
      <img {...imgProps} className="absolute inset-0 h-full w-full object-cover object-bottom" />
    </picture>
  );
}

/** Ilustração estática da página de reserva pública. */
function BookingPhone() {
  return (
    <div
      role="img"
      aria-label="Prévia da página de reserva da arena no celular"
      className="w-[230px] rounded-[30px] bg-tinta p-[7px]"
    >
      <div aria-hidden className="overflow-hidden rounded-3xl bg-areia-surface">
        <div className="bg-grama px-3.5 pb-3 pt-4">
          <p className="text-[13px] font-bold text-areia">Arena Beira-Mar</p>
          <p className="text-[10px] text-areia-soft">Reserve seu horário</p>
        </div>
        <div className="grid grid-cols-3 gap-1.5 p-3">
          {BOOKING_SLOTS.map((s) => (
            <span
              key={s.hour}
              className={`rounded-lg border py-2 text-center text-[11px] font-bold tabular-nums ${
                s.state === "picked"
                  ? "border-grama bg-grama text-areia"
                  : s.state === "busy"
                    ? "border-transparent bg-areia-soft text-tinta-muted/60 line-through"
                    : "border-areia-line text-tinta"
              }`}
            >
              {s.hour}
            </span>
          ))}
        </div>
        <p className="mx-3 mb-3.5 rounded-[10px] bg-grama py-2.5 text-center text-[11px] font-bold text-areia">
          Reservar 20:00 · Pix R$ 150
        </p>
      </div>
    </div>
  );
}

export default function HomePage() {
  return (
    <main className={`${fraunces.variable} home-serif min-h-screen bg-areia text-tinta`}>
      <HomeMotion>
        <HomeHeader>
          <Link
            href="/"
            aria-label="ArenaOps, início"
            className="text-white transition-colors group-data-[scrolled=true]:text-tinta"
          >
            <BrandLogo />
          </Link>
          <nav className="flex items-center gap-6 text-sm" aria-label="Principal">
            <a
              href="#recursos"
              className="hidden text-white/75 transition-colors hover:text-white group-data-[scrolled=true]:text-tinta-muted group-data-[scrolled=true]:hover:text-tinta sm:inline"
            >
              Recursos
            </a>
            <a
              href="#precos"
              className="hidden text-white/75 transition-colors hover:text-white group-data-[scrolled=true]:text-tinta-muted group-data-[scrolled=true]:hover:text-tinta sm:inline"
            >
              Preços
            </a>
            <Link
              href="/entrar"
              className="font-semibold text-white transition-colors group-data-[scrolled=true]:text-tinta group-data-[scrolled=true]:hover:text-grama"
            >
              Entrar
            </Link>
          </nav>
        </HomeHeader>

        {/* Hero sobre a foto; -mt-16 coloca a foto atrás do topo fixo (h-16). */}
        <section className="relative -mt-16 overflow-hidden bg-grama-escura">
          <HeroPhoto />
          <div aria-hidden className="absolute inset-0 bg-gradient-to-b from-black/60 via-black/55 to-black/25" />
          <div className="relative mx-auto max-w-6xl px-6 pb-44 pt-32 sm:pb-56 sm:pt-40">
            <div className="flex flex-col items-start gap-5 [text-shadow:0_1px_14px_rgba(0,0,0,0.55)] sm:mx-auto sm:max-w-3xl sm:items-center sm:text-center">
              <Reveal>
                <p className="inline-flex items-center gap-2 text-sm text-white/80">
                  <span aria-hidden className="h-2 w-2 rounded-full bg-limao" />
                  Sistema de gestão para arenas de society e quadras de areia
                </p>
              </Reveal>
              <HeroHeadline
                text="A gestão da sua arena, em um só lugar."
                className="text-4xl font-semibold leading-[1.08] text-white sm:text-6xl"
              />
              <Reveal delay={0.45}>
                <p className="max-w-2xl text-base leading-relaxed text-white/85 sm:text-lg">
                  Agenda de todas as quadras, mensalistas, turmas e faturamento. O dono acompanha os números e a equipe
                  cuida do dia a dia.
                </p>
              </Reveal>
              <Reveal delay={0.55} className="flex flex-wrap gap-2.5">
                <WhatsAppButton />
                <a
                  href="#recursos"
                  className="inline-flex items-center rounded-full border border-white/35 bg-white/10 px-5 py-3 text-sm font-semibold text-white transition hover:-translate-y-0.5 hover:bg-white/20 active:translate-y-0"
                >
                  Ver recursos
                </a>
              </Reveal>
            </div>
          </div>
        </section>

        {/* Painel do dono */}
        <section className="mx-auto max-w-6xl px-6 pt-16 sm:pt-24">
          <Reveal className="mx-auto max-w-2xl text-center">
            <h2 className="text-3xl font-semibold leading-tight text-tinta sm:text-4xl">Sua arena inteira numa tela.</h2>
            <p className="mt-3 text-[15px] leading-relaxed text-tinta-muted">
              Agenda de todas as quadras e os números do mês, atualizados a cada reserva.
            </p>
          </Reveal>
          <Reveal delay={0.1} className="mx-auto mt-10 max-w-5xl sm:mt-12">
            <OwnerPanel />
          </Reveal>
        </section>

        {/* Pilares */}
        <section id="recursos" className="mx-auto max-w-6xl scroll-mt-20 px-6 pt-24 sm:pt-32">
          <Reveal>
            <h2 className="max-w-xl text-3xl font-semibold leading-tight text-tinta sm:text-4xl">
              Tudo que acontece na arena, organizado.
            </h2>
          </Reveal>
          <StaggerList className="mt-8 grid gap-8 sm:grid-cols-2 lg:grid-cols-4 lg:gap-7">
            {PILLARS.map((item) => (
              <StaggerItem key={item.title} className="border-t border-areia-line pt-5">
                <h3 className="text-xl font-semibold text-tinta">{item.title}</h3>
                <p className="mt-2 text-sm leading-relaxed text-tinta-muted">{item.text}</p>
              </StaggerItem>
            ))}
          </StaggerList>
        </section>

        {/* Dono e equipe */}
        <section className="mx-auto max-w-6xl px-6 pt-20 sm:pt-28">
          <Reveal className="grid gap-8 rounded-[22px] border border-areia-line bg-areia-surface p-6 sm:p-10 lg:grid-cols-[0.9fr_1fr_1fr] lg:gap-10">
            <div>
              <h2 className="text-3xl font-semibold leading-tight text-tinta">Cada um vê o que precisa.</h2>
              <p className="mt-3 text-sm leading-relaxed text-tinta-muted">
                A equipe opera o dia sem ter acesso ao financeiro. Você decide quem entra.
              </p>
            </div>
            {ROLES.map((group) => (
              <div key={group.role}>
                <span
                  className={`inline-flex rounded-full px-2.5 py-1 text-[11px] font-extrabold uppercase tracking-wider ${
                    group.role === "Dono" ? "bg-grama text-areia" : "bg-areia-soft text-grama"
                  }`}
                >
                  {group.role}
                </span>
                <ul className="mt-3 space-y-2">
                  {group.items.map((item) => (
                    <li key={item} className="flex gap-2 text-sm text-tinta">
                      <span aria-hidden className="text-grama">
                        ✓
                      </span>
                      {item}
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </Reveal>
        </section>

        {/* Reserva pelo link como diferencial */}
        <section className="mx-auto max-w-6xl px-6 pt-20 sm:pt-28">
          <div className="grid items-center gap-8 md:grid-cols-2 md:gap-14">
            <Reveal>
              <p className="text-xs font-extrabold uppercase tracking-widest text-ouro">E tem mais</p>
              <h2 className="mt-3 text-3xl font-semibold leading-tight text-tinta sm:text-4xl">
                Se quiser, seu cliente reserva sozinho.
              </h2>
              <p className="mt-3 text-[15px] leading-relaxed text-tinta-muted">
                Uma página com o logo da arena para divulgar no Instagram e no WhatsApp. O cliente escolhe o horário,
                paga no Pix direto na sua chave e a reserva cai na agenda como “A confirmar”.
              </p>
            </Reveal>
            <Reveal delay={0.15} className="flex md:justify-center">
              <BookingPhone />
            </Reveal>
          </div>
        </section>

        {/* Como funciona */}
        <section id="como-funciona" className="mx-auto max-w-6xl scroll-mt-20 px-6 pt-20 sm:pt-28">
          <div className="grid items-start gap-6 md:grid-cols-[0.9fr_1.1fr] md:gap-14">
            <Reveal>
              <h2 className="text-3xl font-semibold leading-tight text-tinta sm:text-4xl">Começar é simples.</h2>
            </Reveal>
            <StaggerList as="ol">
              {STEPS.map((step, i) => (
                <StaggerItem key={step.title} className="flex gap-4 border-b border-areia-line py-4">
                  <span className="w-5 text-sm font-semibold tabular-nums text-tinta-muted">{i + 1}</span>
                  <div>
                    <p className="text-[15px] font-semibold text-tinta">{step.title}</p>
                    <p className="mt-0.5 text-sm leading-relaxed text-tinta-muted">{step.text}</p>
                  </div>
                </StaggerItem>
              ))}
            </StaggerList>
          </div>
        </section>

        {/* Preço */}
        <section id="precos" className="mx-auto max-w-6xl scroll-mt-20 px-6 pt-20 sm:pt-28">
          <Reveal>
            <HomePricing ctaHref={WHATSAPP_HREF} />
          </Reveal>
        </section>

        {/* Dúvidas */}
        <section id="duvidas" className="mx-auto max-w-2xl scroll-mt-20 px-6 pt-20 sm:pt-28">
          <Reveal>
            <h2 className="mb-4 text-3xl font-semibold text-tinta sm:text-4xl">Dúvidas</h2>
            <HomeFaq items={FAQ} />
          </Reveal>
        </section>

        {/* Chamado final */}
        <section className="mx-auto max-w-6xl px-6 pt-20 sm:pt-28">
          <Reveal className="flex flex-col items-start justify-between gap-6 rounded-[24px] bg-grama-escura px-6 py-10 sm:px-12 sm:py-14 md:flex-row md:items-center">
            <div>
              <h2 className="text-3xl font-semibold text-white sm:text-4xl">Sua arena organizada, do campo ao caixa.</h2>
              <p className="mt-3 text-[15px] text-white/75">Teste por 30 dias. A gente configura com você.</p>
            </div>
            <WhatsAppButton className="shrink-0" />
          </Reveal>
        </section>

        <footer className="mt-20 border-t border-areia-line sm:mt-28">
          <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 px-6 py-6 text-sm text-tinta-muted">
            <BrandLogo markClassName="h-4 w-4" textClassName="text-base" className="text-tinta" />
            <nav className="flex flex-wrap gap-5" aria-label="Rodapé">
              {WHATSAPP_HREF ? (
                <a href={WHATSAPP_HREF} target="_blank" rel="noopener noreferrer" className="hover:text-tinta">
                  Contato
                </a>
              ) : null}
              <Link href="/entrar" className="hover:text-tinta">
                Entrar no painel
              </Link>
            </nav>
            <p>© {new Date().getFullYear()} ArenaOps</p>
          </div>
        </footer>
      </HomeMotion>
    </main>
  );
}
