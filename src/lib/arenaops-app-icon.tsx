import { ImageResponse } from "next/og";

type IconOpts = {
  size: number;
  /** Mais padding — obrigatório para ícones maskable (Android adapta o shape). */
  maskable?: boolean;
};

/** Marca do app: monograma “A” com ponto (mesmo desenho de `MonogramMark`). */
export function arenaOpsAppIcon({ size, maskable = false }: IconOpts) {
  const mark = Math.round(size * (maskable ? 0.5 : 0.64));

  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          background: "#1f4d3a",
        }}
      >
        <svg width={mark} height={mark} viewBox="0 0 32 32">
          <path
            d="M5 28 L16 4 L27 28"
            fill="none"
            stroke="#f5f0e8"
            strokeWidth="3.4"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <circle cx="16" cy="20.5" r="3" fill="#c08a3e" />
        </svg>
      </div>
    ),
    { width: size, height: size },
  );
}
