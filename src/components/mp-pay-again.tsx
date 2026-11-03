"use client";

import { useState, useTransition } from "react";
import { recreatePublicCheckoutAction } from "@/lib/public-actions";

export function PayAgainButton({
  slug,
  statusToken,
  label = "Tentar pagar de novo",
}: {
  slug: string;
  statusToken: string;
  label?: string;
}) {
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  function pay() {
    setError(null);
    startTransition(async () => {
      const result = await recreatePublicCheckoutAction(slug, statusToken);
      if (!result.ok) {
        setError(result.error);
        return;
      }
      window.location.assign(result.checkoutUrl);
    });
  }

  return (
    <div className="space-y-2">
      <button
        type="button"
        onClick={pay}
        disabled={pending}
        className="flex w-full items-center justify-center rounded-xl bg-turf px-4 py-2.5 text-sm font-bold text-on-turf transition hover:brightness-110 disabled:opacity-60"
      >
        {pending ? "Abrindo…" : label}
      </button>
      {error && <p className="text-sm text-danger">{error}</p>}
    </div>
  );
}
