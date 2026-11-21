"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { ChangePasswordButton } from "../change-password";
import { OnboardingCard, OnboardingNav, OnboardingShell } from "./onboarding-shell";
import { completeMemberOnboardingAction } from "@/lib/onboarding-actions";

const TOTAL = 5;

export function OwnerOnboarding({
  slug,
  venueName,
  userName,
  setup,
}: {
  slug: string;
  venueName: string;
  userName: string;
  setup: {
    hasPricedFields: boolean;
    hasPhone: boolean;
    fieldsCount: number;
  };
}) {
  const router = useRouter();
  const [step, setStep] = useState(1);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const firstName = userName.trim().split(/\s+/)[0] || "olá";

  function finish() {
    setError(null);
    startTransition(async () => {
      const result = await completeMemberOnboardingAction(slug);
      if (!result.ok) {
        setError(result.error);
        return;
      }
      router.refresh();
    });
  }

  function goSettings(section?: string) {
    const url = section
      ? `/a/${slug}/admin?tab=config&secao=${section}`
      : `/a/${slug}/admin?tab=config`;
    // Conclui o onboarding e manda para Ajustes — o checklist de lá reforça o que falta.
    setError(null);
    startTransition(async () => {
      const result = await completeMemberOnboardingAction(slug);
      if (!result.ok) {
        setError(result.error);
        return;
      }
      router.push(url);
      router.refresh();
    });
  }

  const titles: Record<number, { title: string; subtitle: string }> = {
    1: {
      title: `Bem-vindo, ${firstName}`,
      subtitle: `${venueName} já está no ArenaOps. Em poucos passos você deixa a operação no ritmo.`,
    },
    2: {
      title: "Proteja sua conta",
      subtitle: "Troque a senha temporária por uma sua. Dá pra fazer agora ou depois em Ajustes.",
    },
    3: {
      title: "Configure a arena",
      subtitle: "Preços, horário e telefone são o mínimo pra operar sem atrito.",
    },
    4: {
      title: "Agenda do dia",
      subtitle: "É aqui que você e o gerente marcam reservas e veem o movimento.",
    },
    5: {
      title: "Pronto pra usar",
      subtitle: "Você pode voltar em Ajustes a qualquer momento. Vamos abrir a Agenda.",
    },
  };

  const current = titles[step];

  return (
    <OnboardingShell
      title={current.title}
      subtitle={current.subtitle}
      step={step}
      total={TOTAL}
      footer={
        step < TOTAL ? (
          <OnboardingNav
            showBack={step > 1}
            onBack={() => setStep((s) => s - 1)}
            onNext={() => setStep((s) => s + 1)}
            nextLabel={step === 2 ? "Continuar" : "Continuar"}
          />
        ) : (
          <OnboardingNav
            showBack
            onBack={() => setStep(4)}
            onNext={finish}
            nextLabel="Abrir a Agenda"
            pending={pending}
          />
        )
      }
    >
      {step === 1 && (
        <OnboardingCard title="O que você vai controlar">
          <p>Horários dos campos, reservas do dia, mensalistas e (se ligarmos) turmas, comandas e mais.</p>
          <p>Só o dono vê Ajustes, Desempenho e Clientes. O gerente trabalha na Agenda.</p>
        </OnboardingCard>
      )}

      {step === 2 && (
        <OnboardingCard title="Senha de acesso">
          <p>Se ainda está com a senha que o ArenaOps te passou, troque agora.</p>
          <div className="pt-2">
            <ChangePasswordButton variant="sidebar" className="!bg-sand !text-ink hover:!bg-lime-soft/70" />
          </div>
        </OnboardingCard>
      )}

      {step === 3 && (
        <>
          <OnboardingCard title="Situação atual">
            <ul className="space-y-2">
              <li className="flex items-center gap-2">
                <StatusDot ok={setup.fieldsCount > 0} />
                {setup.fieldsCount > 0
                  ? `${setup.fieldsCount} espaço(s) cadastrado(s)`
                  : "Nenhum espaço ainda — cadastre em Ajustes"}
              </li>
              <li className="flex items-center gap-2">
                <StatusDot ok={setup.hasPricedFields} />
                {setup.hasPricedFields ? "Preços preenchidos" : "Falta definir valor por hora"}
              </li>
              <li className="flex items-center gap-2">
                <StatusDot ok={setup.hasPhone} />
                {setup.hasPhone ? "Telefone da arena ok" : "Falta telefone da arena"}
              </li>
            </ul>
          </OnboardingCard>
          <OnboardingCard>
            <p>Pode configurar agora ou terminar o tour e ir em Ajustes depois.</p>
            <button
              type="button"
              onClick={() => goSettings(setup.hasPricedFields ? "dados" : "precos")}
              disabled={pending}
              className="mt-2 text-sm font-semibold text-grama underline-offset-2 hover:underline"
            >
              {pending ? "Abrindo…" : "Ir para Ajustes agora"}
            </button>
          </OnboardingCard>
        </>
      )}

      {step === 4 && (
        <OnboardingCard title="Como usar a Agenda">
          <ol className="list-decimal space-y-2 pl-5 text-ink">
            <li>Escolha o dia no topo.</li>
            <li>Toque num horário livre pra criar a reserva.</li>
            <li>Confirme pedidos que chegarem pelo link público (se estiver ligado).</li>
          </ol>
          <p className="pt-2">Mensalistas e configurações avançadas ficam nas outras abas.</p>
        </OnboardingCard>
      )}

      {step === 5 && (
        <OnboardingCard title="Dica rápida">
          <p>Instale o ArenaOps na tela inicial do celular (em Ajustes → Instalar app) pra abrir igual um app.</p>
          <p>Se criar um gerente, ele também vê um tour curto na primeira vez.</p>
        </OnboardingCard>
      )}

      {error && (
        <p className="rounded-lg bg-danger/10 px-3 py-2 text-sm text-danger" role="alert">
          {error}
        </p>
      )}
    </OnboardingShell>
  );
}

function StatusDot({ ok }: { ok: boolean }) {
  return (
    <span
      aria-hidden
      className={`h-2.5 w-2.5 shrink-0 rounded-full ${ok ? "bg-turf" : "bg-amber-400"}`}
    />
  );
}
