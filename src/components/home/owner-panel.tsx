"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  AnimatePresence,
  m,
  useInView,
  useReducedMotion,
  useScroll,
  useTransform,
} from "motion/react";
import { EASE_OUT } from "./motion";

type Slot = { id: string; name: string; pending: boolean } | null;
type Phase = 0 | 1 | 2;

const HOURS = ["18:00", "19:00", "20:00", "21:00"];

/** Duração de cada fase da demonstração, em ms. */
const PHASE_MS: Record<Phase, number> = { 0: 1800, 1: 3000, 2: 3400 };

function courtsFor(phase: Phase): { name: string; slots: Slot[] }[] {
  return [
    {
      name: "Society 1",
      slots: [
        { id: "lucas", name: "Mensalista · Time do Lucas", pending: false },
        { id: "firma", name: "Pelada da Firma", pending: false },
        phase >= 1 ? { id: "marcos", name: "Marcos · pelo link", pending: true } : null,
        { id: "rafael", name: "Rafael Souza", pending: phase < 2 },
      ],
    },
    {
      name: "Areia 1",
      slots: [
        { id: "turma", name: "Turma de futevôlei", pending: false },
        null,
        { id: "ana", name: "Ana · beach tennis", pending: false },
        { id: "duplas", name: "Mensalista · Duplas", pending: false },
      ],
    },
    {
      name: "Areia 2",
      slots: [
        null,
        { id: "bruno", name: "Bruno · vôlei", pending: false },
        { id: "carla", name: "Carla · beach tennis", pending: true },
        null,
      ],
    },
  ];
}

const NUMBERS: Record<
  Phase,
  { realized: string; forecast: string; pct: number; today: string; todayTotal: string }
> = {
  0: { realized: "18.420", forecast: "22.900", pct: 80, today: "11", todayTotal: "1.420" },
  1: { realized: "18.420", forecast: "23.050", pct: 80, today: "12", todayTotal: "1.570" },
  2: { realized: "18.570", forecast: "23.050", pct: 81, today: "12", todayTotal: "1.570" },
};

const TOAST: Record<Phase, { title: string; detail: string } | null> = {
  0: null,
  1: { title: "Nova reserva pelo link", detail: "Society 1 · 20:00 · R$ 150" },
  2: { title: "Pix confirmado", detail: "Rafael Souza · Society 1 · 21:00" },
};

const WEEK_OCCUPANCY = [40, 55, 48, 62, 70, 95, 88];

function RollingValue({ value }: { value: string }) {
  return (
    <span className="relative inline-flex overflow-hidden align-bottom">
      <AnimatePresence mode="popLayout" initial={false}>
        <m.span
          key={value}
          initial={{ y: "100%", opacity: 0 }}
          animate={{ y: 0, opacity: 1 }}
          exit={{ y: "-100%", opacity: 0 }}
          transition={{ duration: 0.4, ease: EASE_OUT }}
          className="tabular-nums"
        >
          {value}
        </m.span>
      </AnimatePresence>
    </span>
  );
}

function SlotCard({ slot }: { slot: NonNullable<Slot> }) {
  return (
    <m.div
      initial={{ opacity: 0, scale: 0.92 }}
      animate={{ opacity: 1, scale: 1 }}
      exit={{ opacity: 0, scale: 0.92 }}
      transition={{ duration: 0.45, ease: EASE_OUT }}
      className={`flex h-full flex-col justify-center rounded-lg px-2 transition-colors duration-500 ${
        slot.pending ? "border border-dashed border-pendente bg-transparent" : "border-l-[3px] border-grama bg-areia-soft"
      }`}
    >
      <span className="truncate text-[11px] font-semibold text-tinta">{slot.name}</span>
      <AnimatePresence initial={false}>
        {slot.pending ? (
          <m.span
            key="pending"
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: "auto" }}
            exit={{ opacity: 0, height: 0 }}
            className="text-[10px] text-pendente"
          >
            A confirmar · Pix
          </m.span>
        ) : null}
      </AnimatePresence>
    </m.div>
  );
}

function Stat({ label, children, className = "" }: { label: string; children: ReactNode; className?: string }) {
  return (
    <div className={`flex flex-col gap-1.5 rounded-[14px] border border-areia-line bg-areia-surface p-3.5 ${className}`}>
      <span className="text-[10.5px] font-bold uppercase tracking-wider text-tinta-muted">{label}</span>
      {children}
    </div>
  );
}

/** Ilustração animada do painel do dono: agenda de todas as quadras + indicadores do mês. */
export function OwnerPanel() {
  const frameRef = useRef<HTMLDivElement>(null);
  const inView = useInView(frameRef, { margin: "-10% 0px" });
  const reduceMotion = useReducedMotion();
  const [phase, setPhase] = useState<Phase>(0);

  useEffect(() => {
    if (!inView || reduceMotion) return;
    const timer = window.setTimeout(() => setPhase((p) => ((p + 1) % 3) as Phase), PHASE_MS[phase]);
    return () => window.clearTimeout(timer);
  }, [phase, inView, reduceMotion]);

  const { scrollYProgress } = useScroll({ target: frameRef, offset: ["start end", "center center"] });
  const rotateX = useTransform(scrollYProgress, [0, 1], [12, 0]);
  const scale = useTransform(scrollYProgress, [0, 1], [0.95, 1]);

  const courts = courtsFor(phase);
  const n = NUMBERS[phase];
  const toast = TOAST[phase];

  return (
    <div className="[perspective:1400px]">
      <m.div
        ref={frameRef}
        style={{ rotateX, scale, transformOrigin: "50% 0%" }}
        className="relative motion-reduce:transform-none!"
      >
        <div
          role="img"
          aria-label="Prévia do painel do ArenaOps: agenda de quadras de society e de areia, faturamento do mês, ocupação da semana e reservas do dia"
          className="grid gap-3 rounded-[20px] border border-areia-line bg-areia-soft p-2.5 shadow-[0_30px_60px_-30px_rgba(31,77,58,0.35)] sm:p-3 lg:grid-cols-[minmax(0,1fr)_220px]"
        >
          <div aria-hidden className="order-2 overflow-hidden rounded-[14px] border border-areia-line bg-areia-surface lg:order-1">
            <div className="flex items-center justify-between border-b border-areia-line px-4 py-2.5">
              <span className="text-[13px] font-bold text-tinta">Agenda · sábado, 25</span>
              <span className="text-[11px] text-tinta-muted">Todas as quadras</span>
            </div>
            <div className="grid grid-cols-[50px_repeat(2,minmax(0,1fr))] sm:grid-cols-[56px_repeat(3,minmax(0,1fr))]">
              <div />
              {courts.map((court, i) => (
                <div
                  key={court.name}
                  className={`border-l border-areia-line px-2 py-2.5 text-[11px] font-semibold text-tinta-muted ${
                    i === 2 ? "hidden sm:block" : ""
                  }`}
                >
                  {court.name}
                </div>
              ))}
              {HOURS.flatMap((hour, row) => [
                <div
                  key={hour}
                  className="flex items-center border-t border-areia-line px-2 text-[11px] tabular-nums text-tinta-muted"
                >
                  {hour}
                </div>,
                ...courts.map((court, i) => {
                  const slot = court.slots[row];
                  return (
                    <div
                      key={`${hour}-${court.name}`}
                      className={`h-[50px] border-l border-t border-areia-line p-1.5 ${i === 2 ? "hidden sm:block" : ""}`}
                    >
                      <AnimatePresence>{slot ? <SlotCard key={slot.id} slot={slot} /> : null}</AnimatePresence>
                    </div>
                  );
                }),
              ])}
            </div>
          </div>

          <div aria-hidden className="order-1 grid grid-cols-2 content-start gap-3 lg:order-2 lg:grid-cols-1">
            <Stat label="Faturamento de outubro" className="col-span-2 lg:col-span-1">
              <span className="font-[family-name:var(--font-fraunces)] text-[26px] font-semibold leading-none text-tinta">
                R$ <RollingValue value={n.realized} />
              </span>
              <div className="h-1.5 overflow-hidden rounded-full bg-areia-soft">
                <m.div
                  className="h-full bg-grama"
                  initial={false}
                  animate={{ width: `${n.pct}%` }}
                  transition={{ duration: 0.8, ease: EASE_OUT }}
                />
              </div>
              <span className="text-[11px] text-tinta-muted">
                realizado · previsto R$ <RollingValue value={n.forecast} />
              </span>
            </Stat>
            <Stat label="Ocupação da semana">
              <span className="font-[family-name:var(--font-fraunces)] text-[22px] font-semibold leading-none text-tinta">
                74%
              </span>
              <div className="flex h-7 items-end gap-1">
                {WEEK_OCCUPANCY.map((v, i) => (
                  <span
                    key={i}
                    className={`flex-1 rounded-[3px] ${i >= 5 ? "bg-grama" : "bg-areia-line"}`}
                    style={{ height: `${v}%` }}
                  />
                ))}
              </div>
            </Stat>
            <Stat label="Reservas hoje">
              <span className="font-[family-name:var(--font-fraunces)] text-[22px] font-semibold leading-none text-tinta">
                <RollingValue value={n.today} />
              </span>
              <span className="text-[11px] text-tinta-muted">
                R$ <RollingValue value={n.todayTotal} /> no dia
              </span>
            </Stat>
          </div>
        </div>

        <div className="pointer-events-none absolute -bottom-7 right-3 z-10 sm:-right-5">
          <AnimatePresence mode="wait">
            {toast ? (
              <m.div
                key={toast.title}
                initial={{ opacity: 0, y: 10, scale: 0.96 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: -6, scale: 0.98 }}
                transition={{ duration: 0.4, ease: EASE_OUT }}
                aria-hidden
                className="rounded-xl bg-grama px-3.5 py-2.5 text-areia shadow-lg shadow-grama/20"
              >
                <p className="text-[10px] font-semibold uppercase tracking-wider text-ouro">{toast.title}</p>
                <p className="mt-0.5 text-xs font-semibold">{toast.detail}</p>
              </m.div>
            ) : null}
          </AnimatePresence>
        </div>
      </m.div>
    </div>
  );
}
