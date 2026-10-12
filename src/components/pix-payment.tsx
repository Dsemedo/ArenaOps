"use client";

import { useMemo, useState } from "react";
import qrcode from "qrcode-generator";
import { formatPixKey, pixKeyTypeLabel } from "@/lib/pix";

function PixQrCode({ code }: { code: string }) {
  const { size, path } = useMemo(() => {
    const qr = qrcode(0, "M");
    qr.addData(code);
    qr.make();
    const count = qr.getModuleCount();
    let d = "";
    for (let r = 0; r < count; r++) {
      for (let c = 0; c < count; c++) {
        if (qr.isDark(r, c)) d += `M${c} ${r}h1v1h-1z`;
      }
    }
    return { size: count, path: d };
  }, [code]);

  const margin = 2;
  return (
    <svg
      viewBox={`${-margin} ${-margin} ${size + margin * 2} ${size + margin * 2}`}
      className="h-44 w-44 rounded-lg bg-white"
      role="img"
      aria-label="QR Code do Pix"
      shapeRendering="crispEdges"
    >
      <rect x={-margin} y={-margin} width={size + margin * 2} height={size + margin * 2} fill="#fff" />
      <path d={path} fill="#000" />
    </svg>
  );
}

function useCopy(value: string) {
  const [copied, setCopied] = useState(false);
  async function copy() {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  }
  return { copied, copy };
}

export function PixPayment({
  pix,
  hasAmount,
}: {
  pix: { keyType: string; key: string; receiverName: string; code: string };
  hasAmount: boolean;
}) {
  const [showQr, setShowQr] = useState(false);
  const code = useCopy(pix.code);
  const key = useCopy(pix.key);

  return (
    <div className="space-y-3 rounded-xl border border-line bg-white/80 p-3">
      <div>
        <p className="text-sm font-semibold text-ink">Pagar com Pix</p>
        <p className="text-xs text-muted">
          {hasAmount
            ? "Copie o código e cole no app do banco, em Pix copia e cola — o valor já vai preenchido."
            : "Copie o código e cole no app do banco, em Pix copia e cola. Combine o valor com a arena."}
        </p>
      </div>

      <button
        type="button"
        onClick={code.copy}
        className="flex w-full items-center justify-center rounded-xl bg-turf px-4 py-2.5 text-sm font-bold text-on-turf transition hover:brightness-110"
      >
        {code.copied ? "Código copiado" : "Copiar Pix copia e cola"}
      </button>

      <div className="rounded-lg bg-sand px-3 py-2">
        <p className="text-xs text-muted">
          Chave {pixKeyTypeLabel(pix.keyType)} · {pix.receiverName}
        </p>
        <div className="mt-0.5 flex items-center justify-between gap-2">
          <p className="min-w-0 break-all font-mono text-sm text-ink">{formatPixKey(pix.keyType, pix.key)}</p>
          <button
            type="button"
            onClick={key.copy}
            className="shrink-0 rounded-lg border border-line bg-white px-2.5 py-1 text-xs font-semibold text-ink transition hover:bg-lime-soft/60"
          >
            {key.copied ? "Copiada" : "Copiar chave"}
          </button>
        </div>
      </div>

      <button
        type="button"
        onClick={() => setShowQr((v) => !v)}
        className="text-xs font-semibold text-turf underline-offset-2 hover:underline"
        aria-expanded={showQr}
      >
        {showQr ? "Esconder QR Code" : "Mostrar QR Code (para pagar com outro celular)"}
      </button>
      {showQr && (
        <div className="flex justify-center">
          <PixQrCode code={pix.code} />
        </div>
      )}

      <p className="text-xs text-muted">
        Antes de confirmar, confira no app do banco se o nome do recebedor é o da arena.
      </p>
    </div>
  );
}