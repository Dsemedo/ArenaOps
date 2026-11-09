"use client";

import { useState } from "react";
import { FieldLabel } from "./ui";
import { BRAZIL_DDI, formatNationalBR, formatPhoneBR, parsePhone, phoneCountry } from "@/lib/phone";

/** Brasil (+55 fixo na frente) por padrão; começando com "+" e outro código, número de outro país. */
function maskPhone(raw: string): string {
  if (!raw.trim().startsWith("+")) return formatPhoneBR(raw);
  const p = parsePhone(raw);
  if (p.kind === "br") return formatNationalBR(p.national);
  const digits = p.digits.slice(0, 15);
  const country = phoneCountry(digits);
  // Espaço depois do código só para leitura; o servidor grava "+" e os dígitos.
  return country && digits.length > country.code.length
    ? `+${country.code} ${digits.slice(country.code.length)}`
    : `+${digits}`;
}

export function PhoneInput({
  label = "Telefone",
  name = "customerPhone",
  required,
  defaultValue,
  className = "",
  hint,
  onValueChange,
}: {
  label?: string;
  name?: string;
  required?: boolean;
  defaultValue?: string | null;
  className?: string;
  hint?: string;
  onValueChange?: (value: string) => void;
}) {
  const [value, setValue] = useState(() => maskPhone(defaultValue || ""));
  const international = value.startsWith("+");
  const country = international ? phoneCountry(value.replace(/\D/g, "")) : null;
  const tag = !international ? `Brasil +${BRAZIL_DDI}` : country ? country.name : value.length > 1 ? "Outro país" : null;

  return (
    <label className={`block space-y-1.5 ${className}`}>
      <FieldLabel label={label} required={required} />
      <span className="flex w-full items-stretch overflow-hidden rounded-xl border border-line bg-white transition focus-within:border-turf focus-within:ring-2 focus-within:ring-turf/20">
        {tag && (
          <span
            className="flex shrink-0 items-center whitespace-nowrap border-r border-line bg-sand/60 px-3 text-xs font-medium tabular-nums text-muted"
            title={international ? "Número de outro país" : "Brasil. Para outro país, comece com + e o código."}
          >
            {tag}
          </span>
        )}
        <input
          name={name}
          value={value}
          onChange={(e) => {
            const next = maskPhone(e.target.value);
            setValue(next);
            onValueChange?.(next);
          }}
          required={required}
          inputMode="tel"
          autoComplete="tel"
          placeholder="(62) 99999-0000"
          className="min-w-0 flex-1 bg-transparent px-3.5 py-2.5 text-sm tabular-nums text-ink outline-none"
        />
      </span>
      {hint && <span className="block text-xs text-muted">{hint}</span>}
    </label>
  );
}
