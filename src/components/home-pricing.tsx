"use client";

import { useState } from "react";
import { AnimatePresence, m } from "motion/react";
import { EASE_OUT } from "@/components/home/motion";
import { formatBRL } from "@/lib/money";
import type { SubscriptionPlan } from "@/lib/subscription";

type PlanPrice = {
  id: SubscriptionPlan;
  label: string;
  months: number;
  /** Valor equivalente por mês, em centavos. `null` = ainda não divulgado. */
  monthlyCents: number | null;
};

const PLAN_PRICES: PlanPrice[] = [
  { id: "mensal", label: "Mensal", months: 1, monthlyCents: null },
  { id: "semestral", label: "Semestral", months: 6, monthlyCents: null },
  { id: "anual", label: "Anual", months: 12, monthlyCents: null },
];

const INCLUDED = [
  "Agenda de todas as quadras",
  "Mensalistas, turmas e desempenho",
  "Página de reserva com Pix direto na sua chave",
];

function billingNote(plan: PlanPrice) {
  if (plan.monthlyCents == null) return "";
  if (plan.months === 1) return "cobrado todo mês";
  const total = formatBRL(plan.monthlyCents * plan.months);
  return plan.months === 12 ? `${total} por ano` : `${total} a cada ${plan.months} meses`;
}

function priceDigits(cents: number) {
  return formatBRL(cents).replace(/^R\$\s?/, "").replace(/,00$/, "");
}

export function HomePricing({ ctaHref }: { ctaHref: string | null }) {
  const pricesReady = PLAN_PRICES.every((p) => p.monthlyCents != null);
  const [periodId, setPeriodId] = useState<SubscriptionPlan>("anual");
  const plan = PLAN_PRICES.find((p) => p.id === periodId) ?? PLAN_PRICES[0];

  const cta = ctaHref ? (
    <a
      href={ctaHref}
      target="_blank"
      rel="noopener noreferrer"
      className="inline-flex items-center justify-center rounded-full bg-limao px-5 py-3 text-sm font-bold text-grama-escura transition hover:-translate-y-0.5 hover:brightness-105 active:translate-y-0"
    >
      Começar teste de 30 dias
    </a>
  ) : null;

  return (
    <div className="grid gap-8 rounded-[22px] border border-areia-line bg-areia-surface p-6 sm:p-10 lg:grid-cols-2 lg:gap-12">
      <div>
        <h2 className="text-3xl font-semibold leading-tight text-tinta sm:text-4xl">Um plano, tudo incluso.</h2>
        <p className="mt-3 text-[15px] leading-relaxed text-tinta-muted">
          Todas as quadras, reservas ilimitadas e acesso para a equipe. Teste por 30 dias antes de pagar.
        </p>
        <ul className="mt-5 space-y-2">
          {INCLUDED.map((item) => (
            <li key={item} className="flex gap-2 text-sm text-tinta">
              <span aria-hidden className="text-grama">
                ✓
              </span>
              {item}
            </li>
          ))}
        </ul>
      </div>

      {pricesReady ? (
        <div className="flex flex-col gap-4">
          <div
            role="radiogroup"
            aria-label="Período de pagamento"
            className="flex flex-wrap gap-1 self-start rounded-full bg-areia-soft p-1"
          >
            {PLAN_PRICES.map((p) => {
              const active = p.id === periodId;
              return (
                <button
                  key={p.id}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  onClick={() => setPeriodId(p.id)}
                  className={`relative rounded-full px-3.5 py-1.5 text-xs font-semibold transition-colors ${
                    active ? "text-tinta" : "text-tinta-muted hover:text-tinta"
                  }`}
                >
                  {active ? (
                    <m.span
                      layoutId="period-pill"
                      transition={{ type: "spring", stiffness: 420, damping: 34 }}
                      className="absolute inset-0 rounded-full border border-areia-line bg-areia-surface"
                    />
                  ) : null}
                  <span className="relative">{p.label}</span>
                </button>
              );
            })}
          </div>
          <p className="flex items-baseline gap-1.5 text-tinta">
            <span className="text-base">R$</span>
            <span className="relative inline-flex overflow-hidden font-[family-name:var(--font-fraunces)] text-6xl font-semibold tabular-nums">
              <AnimatePresence mode="popLayout" initial={false}>
                <m.span
                  key={plan.id}
                  initial={{ y: "60%", opacity: 0 }}
                  animate={{ y: 0, opacity: 1 }}
                  exit={{ y: "-60%", opacity: 0 }}
                  transition={{ duration: 0.35, ease: EASE_OUT }}
                >
                  {priceDigits(plan.monthlyCents ?? 0)}
                </m.span>
              </AnimatePresence>
            </span>
            <span className="text-[15px] text-tinta-muted">/mês</span>
          </p>
          <p className="text-sm text-tinta-muted">{billingNote(plan)}</p>
          {cta ? <div>{cta}</div> : null}
        </div>
      ) : (
        <div className="flex flex-col justify-center gap-4 rounded-2xl bg-areia-soft p-6">
          <p className="text-[15px] leading-relaxed text-tinta">
            Mensal, semestral ou anual: quanto maior o período, menor o valor por mês. Chame no WhatsApp para receber
            os valores.
          </p>
          {cta ? <div>{cta}</div> : null}
        </div>
      )}
    </div>
  );
}
