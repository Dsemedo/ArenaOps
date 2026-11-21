"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { ChangePasswordButton } from "../change-password";
import { OnboardingCard, OnboardingNav, OnboardingShell } from "./onboarding-shell";
import { completeMemberOnboardingAction } from "@/lib/onboarding-actions";

const TOTAL = 4;

export function ManagerOnboarding({
  slug,
  venueName,
  userName,
}: {
  slug: string;
  venueName: string;
  userName: string;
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

  const titles: Record<number, { title: string; subtitle: string }> = {
    1: {
      title: `Oi, ${firstName}`,
      subtitle: `Você é gerente de ${venueName}. Este tour rápido mostra o que você pode fazer.`,
    },
    2: {
      title: "Sua senha",
      subtitle: "Se ainda está com a senha temporária, troque agora.",
    },
    3: {
      title: "Na Agenda você",
      subtitle: "É o lugar do dia a dia da operação.",
    },
    4: {
      title: "O que fica com o dono",
      subtitle: "Pra não perder tempo procurando telas que você não acessa.",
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
          />
        ) : (
          <OnboardingNav
            showBack
            onBack={() => setStep(3)}
            onNext={finish}
            nextLabel="Começar a usar"
            pending={pending}
          />
        )
      }
    >
      {step === 1 && (
        <OnboardingCard title="Seu papel">
          <p>Você opera a Agenda: cria reservas avulsas, confirma pedidos do link e marca se o cliente pagou ou não veio.</p>
          <p>Preços, horários da arena e cadastro de mensalistas ficam com o dono.</p>
        </OnboardingCard>
      )}

      {step === 2 && (
        <OnboardingCard title="Conta">
          <p>Use o mesmo e-mail que te passaram. Trocar a senha é opcional, mas recomendado.</p>
          <div className="pt-2">
            <ChangePasswordButton variant="sidebar" className="!bg-sand !text-ink hover:!bg-lime-soft/70" />
          </div>
        </OnboardingCard>
      )}

      {step === 3 && (
        <OnboardingCard title="Fluxo do dia">
          <ol className="list-decimal space-y-2 pl-5 text-ink">
            <li>Veja o dia atual (ou mude a data no topo).</li>
            <li>Toque num horário livre pra marcar uma reserva.</li>
            <li>Se aparecer pedido pelo link, confirme ou recuse.</li>
          </ol>
        </OnboardingCard>
      )}

      {step === 4 && (
        <OnboardingCard title="Sem acesso a">
          <ul className="list-disc space-y-1 pl-5 text-ink">
            <li>Ajustes da arena (preços, Pix, horários)</li>
            <li>Desempenho e lista completa de clientes</li>
            <li>Criar ou editar mensalistas</li>
          </ul>
          <p className="pt-2">Se precisar disso, fale com o dono da arena.</p>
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
