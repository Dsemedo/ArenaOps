import type { Metadata } from "next";
import { Manrope, Syne } from "next/font/google";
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
  title: "ArenaOps — Operação da arena em um só painel",
  description:
    "Painel para dono e equipe: horários, campos e mensalistas. Sem reserva pública.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="pt-BR">
      <body className={`${syne.variable} ${manrope.variable} field-atmosphere antialiased`}>
        {children}
      </body>
    </html>
  );
}
