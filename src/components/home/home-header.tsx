"use client";

import { useState, type ReactNode } from "react";
import { useMotionValueEvent, useScroll } from "motion/react";

/**
 * Topo fixo sobre a foto do hero: transparente com texto claro no início e fundo areia depois que a página rola.
 * Os filhos usam `group-data-[scrolled=true]:` para trocar de cor.
 */
export function HomeHeader({ children }: { children: ReactNode }) {
  const { scrollY } = useScroll();
  const [scrolled, setScrolled] = useState(false);
  useMotionValueEvent(scrollY, "change", (y) => setScrolled(y > 8));

  return (
    <header
      data-scrolled={scrolled}
      className={`group sticky top-0 z-40 h-16 border-b transition-[background-color,border-color] duration-300 ${
        scrolled ? "border-areia-line bg-areia/90 backdrop-blur-md" : "border-transparent bg-transparent"
      }`}
    >
      <div className="mx-auto flex h-full max-w-6xl items-center justify-between px-6">{children}</div>
    </header>
  );
}
