"use client";

import { useEffect } from "react";

/** Registra o service worker para o app ficar instalável na tela inicial. */
export function PwaRegister() {
  useEffect(() => {
    if (typeof window === "undefined" || !("serviceWorker" in navigator)) return;

    navigator.serviceWorker.register("/sw.js", { updateViaCache: "none" }).catch(() => {
      // Instalação PWA é opcional; falha silenciosa no dev/HTTP estranho.
    });
  }, []);

  return null;
}
