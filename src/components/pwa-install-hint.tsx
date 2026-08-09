"use client";

import { useEffect, useState } from "react";

/**
 * Dica discreta de como adicionar à tela inicial (iOS / Android).
 * Some se já estiver em modo standalone (já “instalado”).
 */
export function PwaInstallHint() {
  const [hint, setHint] = useState<string | null>(null);

  useEffect(() => {
    if (typeof window === "undefined") return;

    const standalone =
      window.matchMedia("(display-mode: standalone)").matches ||
      // iOS Safari
      ("standalone" in navigator &&
        (navigator as Navigator & { standalone?: boolean }).standalone === true);

    if (standalone) return;

    const ua = navigator.userAgent;
    const isIOS = /iPad|iPhone|iPod/.test(ua);
    const isAndroid = /Android/i.test(ua);

    if (isIOS) {
      setHint("No Safari: Compartilhar → Adicionar à Tela de Início");
    } else if (isAndroid) {
      setHint("No Chrome: menu ⋮ → Instalar app / Adicionar à tela inicial");
    }
  }, []);

  if (!hint) return null;

  return (
    <p className="rounded-xl border border-line bg-white/60 px-3 py-2 text-xs leading-relaxed text-muted">
      {hint}
    </p>
  );
}
