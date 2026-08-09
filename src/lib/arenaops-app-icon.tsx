import { ImageResponse } from "next/og";

type IconOpts = {
  size: number;
  /** Mais padding — obrigatório para ícones maskable (Android adapta o shape). */
  maskable?: boolean;
};

/**
 * Marca do app: campo society simplificado (não letras “AO”, que ficam ruins na home).
 */
export function arenaOpsAppIcon({ size, maskable = false }: IconOpts) {
  const inset = maskable ? 20 : 10;
  const tileRadius = Math.round(size * (maskable ? 0.2 : 0.22));
  const pitchW = Math.round(size * (maskable ? 0.42 : 0.52));
  const pitchH = Math.round(size * (maskable ? 0.32 : 0.4));
  const stroke = Math.max(3, Math.round(size * 0.02));
  const center = Math.max(10, Math.round(size * 0.07));
  const goalW = Math.max(8, Math.round(size * 0.055));
  const goalH = Math.max(14, Math.round(size * 0.11));

  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          background: "#0f2e20",
        }}
      >
        <div
          style={{
            width: `${100 - inset * 2}%`,
            height: `${100 - inset * 2}%`,
            borderRadius: tileRadius,
            background: "#1b4d36",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
          }}
        >
          {/* Pitch */}
          <div
            style={{
              width: pitchW,
              height: pitchH,
              borderRadius: Math.round(size * 0.035),
              border: `${stroke}px solid #d4e8a0`,
              display: "flex",
              flexDirection: "row",
              alignItems: "center",
              position: "relative",
            }}
          >
            {/* Meio-campo esquerdo + gol */}
            <div
              style={{
                flex: 1,
                height: "100%",
                display: "flex",
                alignItems: "center",
                justifyContent: "flex-start",
                paddingLeft: Math.round(size * 0.02),
                borderRight: `${stroke}px solid #d4e8a0`,
              }}
            >
              <div
                style={{
                  width: goalW,
                  height: goalH,
                  borderRadius: Math.round(size * 0.015),
                  border: `${stroke}px solid #d4e8a0`,
                }}
              />
            </div>
            {/* Meio-campo direito + gol */}
            <div
              style={{
                flex: 1,
                height: "100%",
                display: "flex",
                alignItems: "center",
                justifyContent: "flex-end",
                paddingRight: Math.round(size * 0.02),
              }}
            >
              <div
                style={{
                  width: goalW,
                  height: goalH,
                  borderRadius: Math.round(size * 0.015),
                  border: `${stroke}px solid #d4e8a0`,
                }}
              />
            </div>
            {/* Círculo central */}
            <div
              style={{
                position: "absolute",
                left: "50%",
                top: "50%",
                transform: "translate(-50%, -50%)",
                width: center,
                height: center,
                borderRadius: 9999,
                border: `${stroke}px solid #d4e8a0`,
                background: "#1b4d36",
              }}
            />
          </div>
        </div>
      </div>
    ),
    { width: size, height: size },
  );
}
