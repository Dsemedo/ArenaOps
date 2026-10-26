import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "ArenaOps",
    short_name: "ArenaOps",
    description: "Operação da arena em um só painel — agenda, mensalistas e reservas pelo link.",
    start_url: "/entrar",
    scope: "/",
    display: "standalone",
    orientation: "portrait-primary",
    background_color: "#f6f5f2",
    theme_color: "#1b4d36",
    lang: "pt-BR",
    categories: ["business", "productivity"],
    icons: [
      {
        src: "/icons/icon-192?v=3",
        sizes: "192x192",
        type: "image/png",
        purpose: "any",
      },
      {
        src: "/icons/icon-512?v=3",
        sizes: "512x512",
        type: "image/png",
        purpose: "any",
      },
      {
        src: "/icons/icon-maskable?v=3",
        sizes: "512x512",
        type: "image/png",
        purpose: "maskable",
      },
    ],
  };
}
