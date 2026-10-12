"use client";

import { useEffect, useState } from "react";
import { Button } from "./ui";
import { INSTALL_PROMPT_EVENT } from "./pwa-register";
import { recordAppUsageAction } from "@/lib/usage-actions";

type Platform = "ios" | "android" | "desktop";

type Env = {
  standalone: boolean;
  platform: Platform;
  /** Chrome/Firefox/Edge no iPhone: o botão Compartilhar fica no topo, não embaixo. */
  iosOtherBrowser: boolean;
  /** Navegador interno do WhatsApp/Instagram/Facebook: não deixa instalar. */
  inAppBrowser: boolean;
};

function detectEnv(): Env {
  const ua = navigator.userAgent;
  const standalone =
    window.matchMedia("(display-mode: standalone)").matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true;
  const isIOS =
    /iPad|iPhone|iPod/.test(ua) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  const platform: Platform = isIOS ? "ios" : /Android/i.test(ua) ? "android" : "desktop";
  return {
    standalone,
    platform,
    iosOtherBrowser: isIOS && /CriOS|FxiOS|EdgiOS/.test(ua),
    inAppBrowser: /FBAN|FBAV|Instagram|WhatsApp|Line\//i.test(ua),
  };
}

function useEnv(): Env | null {
  const [env, setEnv] = useState<Env | null>(null);
  useEffect(() => setEnv(detectEnv()), []);
  return env;
}

function useInstallPrompt() {
  const [available, setAvailable] = useState(false);
  useEffect(() => {
    const sync = () => setAvailable(!!window.__arenaopsInstallPrompt);
    sync();
    window.addEventListener(INSTALL_PROMPT_EVENT, sync);
    return () => window.removeEventListener(INSTALL_PROMPT_EVENT, sync);
  }, []);

  async function install(): Promise<boolean> {
    const prompt = window.__arenaopsInstallPrompt;
    if (!prompt) return false;
    await prompt.prompt();
    const { outcome } = await prompt.userChoice;
    window.__arenaopsInstallPrompt = null;
    setAvailable(false);
    return outcome === "accepted";
  }

  return { available, install };
}

/** Conta uma vez por dia se o painel foi aberto pelo app instalado ou pelo navegador. */
export function AppUsageTracker() {
  useEffect(() => {
    const { standalone } = detectEnv();
    const mode = standalone ? "app" : "browser";
    const d = new Date();
    const day = `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
    const key = `arenaops:usage:${day}:${mode}`;
    try {
      if (localStorage.getItem(key)) return;
      localStorage.setItem(key, "1");
    } catch {
      // Sem localStorage (modo privado antigo): o servidor já ignora repetidos no dia.
    }
    recordAppUsageAction(mode).catch(() => {});
  }, []);
  return null;
}

/**
 * `null` até detectar o aparelho (no servidor e no 1º render);
 * `false` quando o painel já está aberto pelo app instalado.
 */
export function useCanInstallApp(): boolean | null {
  const env = useEnv();
  return env ? !env.standalone : null;
}

export function InstallAppPanel() {
  const env = useEnv();
  if (!env || env.standalone) return null;

  const title =
    env.platform === "ios"
      ? "Instalar no iPhone"
      : env.platform === "android"
        ? "Instalar no Android"
        : "Instalar o app";

  return (
    <div className="space-y-4 animate-fade-up" style={{ animationDelay: "60ms" }}>
      <div>
        <h2 className="font-display text-xl font-bold text-ink">{title}</h2>
        <p className="text-sm text-muted">
          O ArenaOps fica com ícone na tela inicial e abre em tela cheia, como um app — sem
          baixar nada da loja.
        </p>
      </div>
      <div className="max-w-lg">
        {env.platform === "ios" ? (
          <IosSteps env={env} />
        ) : env.platform === "android" ? (
          <AndroidSteps />
        ) : (
          <DesktopSteps />
        )}
      </div>
    </div>
  );
}

function IosSteps({ env }: { env: Env }) {
  return (
    <div className="space-y-3">
      {env.inAppBrowser && (
        <p className="rounded-xl border border-turf/30 bg-lime-soft/60 px-3 py-2.5 text-sm text-ink">
          Você abriu por dentro de outro app. Toque em <strong>⋯</strong> e escolha{" "}
          <strong>Abrir no Safari</strong> primeiro — por aqui o iPhone não deixa instalar.
        </p>
      )}
      <ol className="space-y-2.5">
        <Step n={1} icon={<ShareIcon />}>
          Toque em <strong>Compartilhar</strong>{" "}
          {env.iosOtherBrowser ? "no topo, ao lado do endereço." : "na barra de baixo do Safari."}
        </Step>
        <Step n={2} icon={<AddSquareIcon />}>
          Role a lista e toque em <strong>Adicionar à Tela de Início</strong>.
        </Step>
        <Step n={3}>
          Toque em <strong>Adicionar</strong>, no canto de cima.
        </Step>
      </ol>
      <p className="text-xs text-muted">
        Depois, abra pelo ícone <strong>ArenaOps</strong>. Na primeira vez o iPhone pede seu
        e-mail e senha de novo — é normal.
      </p>
    </div>
  );
}

function AndroidSteps() {
  const { available, install } = useInstallPrompt();
  const [installed, setInstalled] = useState(false);

  if (installed) {
    return (
      <p className="rounded-xl bg-lime-soft px-3 py-2.5 text-sm text-turf" role="status">
        Pronto! Procure o ícone <strong>ArenaOps</strong> na tela inicial.
      </p>
    );
  }

  return (
    <div className="space-y-3">
      {available && (
        <Button type="button" className="w-full" onClick={async () => setInstalled(await install())}>
          Instalar agora
        </Button>
      )}
      <p className="text-xs font-semibold uppercase tracking-wide text-muted">
        {available ? "Ou pelo menu do Chrome" : "Pelo menu do Chrome"}
      </p>
      <ol className="space-y-2.5">
        <Step n={1}>
          Toque no menu <strong>⋮</strong>, no canto de cima.
        </Step>
        <Step n={2}>
          Toque em <strong>Instalar app</strong> (ou <strong>Adicionar à tela inicial</strong>).
        </Step>
        <Step n={3}>
          Confirme em <strong>Instalar</strong>.
        </Step>
      </ol>
    </div>
  );
}

function DesktopSteps() {
  const { available, install } = useInstallPrompt();
  const [installed, setInstalled] = useState(false);
  const [copied, setCopied] = useState(false);
  const url = typeof window !== "undefined" ? `${window.location.origin}/entrar` : "";

  async function copy() {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    } catch {
      // Sem permissão de área de transferência: o endereço continua visível para copiar à mão.
    }
  }

  return (
    <div className="space-y-3">
      <p className="text-sm text-ink">
        O app foi pensado para o celular. Abra este endereço no celular, entre e toque em{" "}
        <strong>Instalar app</strong> no painel:
      </p>
      <div className="flex gap-2">
        <p className="min-w-0 flex-1 break-all rounded-lg bg-white px-3 py-2 font-mono text-xs text-ink">
          {url}
        </p>
        <Button type="button" variant="secondary" onClick={copy}>
          {copied ? "Copiado" : "Copiar"}
        </Button>
      </div>
      {installed ? (
        <p className="rounded-xl bg-lime-soft px-3 py-2.5 text-sm text-turf" role="status">
          Instalado neste computador.
        </p>
      ) : available ? (
        <Button
          type="button"
          variant="secondary"
          className="w-full"
          onClick={async () => setInstalled(await install())}
        >
          Instalar neste computador
        </Button>
      ) : (
        <p className="text-xs text-muted">
          No computador, Chrome e Edge também instalam pelo ícone de instalar na barra de endereço.
        </p>
      )}
    </div>
  );
}

function Step({
  n,
  icon,
  children,
}: {
  n: number;
  icon?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <li className="flex items-start gap-3 rounded-xl border border-line bg-white/80 px-3 py-2.5">
      <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-turf text-xs font-bold text-on-turf">
        {n}
      </span>
      <span className="min-w-0 flex-1 pt-0.5 text-sm text-ink">{children}</span>
      {icon && <span className="shrink-0 pt-0.5 text-turf">{icon}</span>}
    </li>
  );
}

function ShareIcon() {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      className="h-5 w-5"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M12 3v12M8 7l4-4 4 4" />
      <path d="M8 10H6.5A1.5 1.5 0 0 0 5 11.5v8A1.5 1.5 0 0 0 6.5 21h11a1.5 1.5 0 0 0 1.5-1.5v-8a1.5 1.5 0 0 0-1.5-1.5H16" />
    </svg>
  );
}

function AddSquareIcon() {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      className="h-5 w-5"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <rect x="4" y="4" width="16" height="16" rx="3.5" />
      <path d="M12 8.5v7M8.5 12h7" />
    </svg>
  );
}
