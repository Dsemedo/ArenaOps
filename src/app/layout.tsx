import type { Metadata, Viewport } from "next";
import { Manrope, Syne } from "next/font/google";
import { PwaRegister } from "@/components/pwa-register";
import { PRODUCTION_APP_URL } from "@/lib/site";
import "./globals.css";

const syne = Syne({
  subsets: ["latin"],
  variable: "--font-syne",
  display: "swap",
});

const manrope = Manrope({
  subsets: ["latin"],
  variable: "--font-manrope",
  display: "swap",
});

export const metadata: Metadata = {
  metadataBase: new URL(process.env.APP_URL?.trim() || PRODUCTION_APP_URL),
  title: "ArenaOps — Operação da arena em um só painel",
  description:
    "Painel para dono e equipe: agenda dos campos, mensalistas e reservas pelo link com Pix.",
  applicationName: "ArenaOps",
  appleWebApp: {
    capable: true,
    statusBarStyle: "default",
    title: "ArenaOps",
  },
  formatDetection: {
    telephone: false,
  },
};

export const viewport: Viewport = {
  themeColor: "#1b4d36",
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="pt-BR">
      <body className={`${syne.variable} ${manrope.variable} field-atmosphere antialiased`}>
        <PwaRegister />
        {children}
      </body>
    </html>
  );
}
