"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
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

export function InstallAppButton({
  className = "",
  variant = "link",
}: {
  className?: string;
  variant?: "link" | "sidebar" | "compact";
}) {
  const env = useEnv();
  const [open, setOpen] = useState(false);

  if (!env || env.standalone) return null;

  return (
    <>
      {variant === "compact" ? (
        <button
          type="button"
          onClick={() => setOpen(true)}
          aria-label="Instalar app"
          className={`inline-flex items-center gap-1 rounded-xl border border-turf/25 bg-white/80 px-2.5 py-1.5 text-sm font-semibold text-turf transition hover:bg-lime-soft/60 ${className}`}
        >
          <PhoneIcon />
          App
        </button>
      ) : (
        <button
          type="button"
          onClick={() => setOpen(true)}
          className={
            variant === "sidebar"
              ? `w-full rounded-xl px-3 py-2 text-left text-sm font-semibold text-muted transition hover:bg-sand hover:text-ink ${className}`
              : `rounded-xl px-3 py-2 text-sm font-semibold text-muted transition hover:bg-white/70 hover:text-ink ${className}`
          }
        >
          Instalar app
        </button>
      )}
      {open && <InstallAppSheet env={env} onClose={() => setOpen(false)} />}
    </>
  );
}

function InstallAppSheet({ env, onClose }: { env: Env; onClose: () => void }) {
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") onClose();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  if (!mounted) return null;

  const title =
    env.platform === "ios"
      ? "Instalar no iPhone"
      : env.platform === "android"
        ? "Instalar no Android"
        : "Instalar o app";

  return createPortal(
    <div className="fixed inset-0 z-[100] flex items-end justify-center sm:items-center sm:p-4">
      <button
        type="button"
        className="absolute inset-0 bg-ink/40 animate-fade-in"
        aria-label="Fechar"
        onClick={onClose}
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className="relative z-10 max-h-[90dvh] w-full max-w-sm overflow-y-auto rounded-t-2xl border border-line bg-sand p-4 shadow-xl animate-sheet-up sm:rounded-2xl sm:animate-fade-up"
      >
        <div className="mb-1 flex items-center justify-between gap-2">
          <h3 className="font-display text-base font-bold text-ink">{title}</h3>
          <button
            type="button"
            onClick={onClose}
            className="flex h-8 w-8 items-center justify-center rounded-lg text-muted transition hover:bg-white hover:text-ink"
            aria-label="Fechar"
          >
            ×
          </button>
        </div>
        <p className="mb-4 text-sm text-muted">
          O ArenaOps fica com ícone na tela inicial e abre em tela cheia, como um app — sem
          baixar nada da loja.
        </p>

        {env.platform === "ios" ? (
          <IosSteps env={env} />
        ) : env.platform === "android" ? (
          <AndroidSteps />
        ) : (
          <DesktopSteps />
        )}

        <Button type="button" variant="secondary" className="mt-4 w-full" onClick={onClose}>
          Fechar
        </Button>
      </div>
    </div>,
    document.body,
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

function PhoneIcon() {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      className="h-4 w-4"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <rect x="6.5" y="2.5" width="11" height="19" rx="2.5" />
      <path d="M11 18.5h2" />
    </svg>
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
