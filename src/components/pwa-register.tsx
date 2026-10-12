"use client";

import { useEffect } from "react";

export type BeforeInstallPromptEvent = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
};

declare global {
  interface Window {
    __arenaopsInstallPrompt?: BeforeInstallPromptEvent | null;
  }
}

export const INSTALL_PROMPT_EVENT = "arenaops:installprompt";

/** Registra o service worker para o app ficar instalável na tela inicial. */
export function PwaRegister() {
  useEffect(() => {
    if (typeof window === "undefined") return;

    // Android/Chrome: guarda o pedido de instalação para o botão "Instalar app" usar depois.
    function onBeforeInstall(e: Event) {
      e.preventDefault();
      window.__arenaopsInstallPrompt = e as BeforeInstallPromptEvent;
      window.dispatchEvent(new Event(INSTALL_PROMPT_EVENT));
    }
    function onInstalled() {
      window.__arenaopsInstallPrompt = null;
      window.dispatchEvent(new Event(INSTALL_PROMPT_EVENT));
    }
    window.addEventListener("beforeinstallprompt", onBeforeInstall);
    window.addEventListener("appinstalled", onInstalled);

    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.register("/sw.js", { updateViaCache: "none" }).catch(() => {
        // Instalação PWA é opcional; falha silenciosa no dev/HTTP estranho.
      });
    }

    return () => {
      window.removeEventListener("beforeinstallprompt", onBeforeInstall);
      window.removeEventListener("appinstalled", onInstalled);
    };
  }, []);

  return null;
}
