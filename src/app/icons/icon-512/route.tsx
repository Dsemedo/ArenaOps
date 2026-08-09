import { ImageResponse } from "next/og";

export const runtime = "edge";

export async function GET() {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          background: "#1b4d36",
          color: "#d4e8a0",
          fontSize: 200,
          fontWeight: 700,
          letterSpacing: "-0.04em",
        }}
      >
        AO
      </div>
    ),
    { width: 512, height: 512 },
  );
}
