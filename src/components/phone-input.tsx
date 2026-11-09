"use client";

import { useLayoutEffect, useReducer, useRef, useState } from "react";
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

function lastDigitBefore(text: string, pos: number): number {
  for (let i = pos - 1; i >= 0; i--) if (/\d/.test(text[i])) return i;
  return -1;
}

function firstDigitFrom(text: string, pos: number): number {
  for (let i = pos; i < text.length; i++) if (/\d/.test(text[i])) return i;
  return -1;
}

/** Posição logo depois do n-ésimo dígito (no começo, depois do "+" de número de outro país). */
function caretAfterDigits(text: string, digits: number): number {
  if (digits === 0) return text.startsWith("+") ? 1 : 0;
  let seen = 0;
  for (let i = 0; i < text.length; i++) {
    if (/\d/.test(text[i]) && ++seen === digits) return i + 1;
  }
  return text.length;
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
  const inputRef = useRef<HTMLInputElement>(null);
  /** Onde o cursor deve ficar depois que a máscara reescrever o campo (null = onde o navegador deixar). */
  const pendingCaret = useRef<number | null>(null);
  const [, rerender] = useReducer((n: number) => n + 1, 0);
  useLayoutEffect(() => {
    const el = inputRef.current;
    const pos = pendingCaret.current;
    pendingCaret.current = null;
    if (el && pos !== null && document.activeElement === el) el.setSelectionRange(pos, pos);
  });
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
          ref={inputRef}
          name={name}
          value={value}
          onChange={(e) => {
            const el = e.target;
            let raw = el.value;
            let caret = el.selectionStart ?? raw.length;
            const atEnd = caret >= raw.length;
            const native = e.nativeEvent as InputEvent;
            const inputType = native.inputType;
            // Número brasileiro já completo: o dígito a mais é ignorado em vez de empurrar o último para fora.
            const parsed = parsePhone(raw);
            if (
              parsed.kind === "br" &&
              parsed.national.length > 11 &&
              inputType === "insertText" &&
              !raw.trim().startsWith("+")
            ) {
              pendingCaret.current = Math.max(0, caret - (native.data?.length ?? 1));
              rerender();
              return;
            }
            // Apagar "(", ")", "-" ou espaço não muda os dígitos: apaga o dígito ao lado.
            if (raw.replace(/\D/g, "") === value.replace(/\D/g, "")) {
              if (inputType === "deleteContentBackward") {
                const i = lastDigitBefore(raw, caret);
                if (i >= 0) {
                  raw = raw.slice(0, i) + raw.slice(i + 1);
                  caret = i;
                }
              } else if (inputType === "deleteContentForward") {
                const i = firstDigitFrom(raw, caret);
                if (i >= 0) raw = raw.slice(0, i) + raw.slice(i + 1);
              }
            }
            const digitsBefore = raw.slice(0, caret).replace(/\D/g, "").length;
            const next = maskPhone(raw);
            // A máscara reescreve o campo e o navegador leva o cursor ao fim: volta para o mesmo dígito.
            pendingCaret.current = atEnd ? null : caretAfterDigits(next, digitsBefore);
            setValue(next);
            rerender();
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
