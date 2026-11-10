"use client";

import { useEffect, useRef, useState } from "react";
import { searchCustomersAction } from "@/lib/customer-actions";
import type { CustomerSuggestion } from "@/lib/customer-search";
import { Input } from "./ui";
import { PhoneInput } from "./phone-input";

const SEARCH_DELAY_MS = 250;

const digitsOf = (v: string) => v.replace(/\D/g, "");

/**
 * Nome e telefone livres, com sugestão dos clientes já cadastrados na arena enquanto se digita
 * qualquer um dos dois. Escolher a sugestão preenche os dois campos.
 */
export function CustomerFields({
  slug,
  nameLabel = "Nome",
  nameField = "responsibleName",
  nameRequired = false,
  namePlaceholder,
  nameMaxLength,
  defaultName,
  phoneLabel = "Telefone",
  phoneField = "customerPhone",
  phoneRequired = false,
  phoneHint,
  defaultPhone,
  autoFocus,
  className = "space-y-2.5",
  fieldsClassName = "space-y-2.5",
}: {
  slug: string;
  nameLabel?: string;
  nameField?: string;
  nameRequired?: boolean;
  namePlaceholder?: string;
  nameMaxLength?: number;
  defaultName?: string | null;
  phoneLabel?: string;
  phoneField?: string;
  phoneRequired?: boolean;
  phoneHint?: string;
  defaultPhone?: string | null;
  autoFocus?: boolean;
  className?: string;
  /** Classe do bloco dos dois campos (ex.: lado a lado em telas largas) */
  fieldsClassName?: string;
}) {
  const [name, setName] = useState(defaultName ?? "");
  const [phone, setPhone] = useState(defaultPhone ?? "");
  /** Remonta o campo de telefone quando uma sugestão o preenche (ele guarda a máscara por dentro). */
  const [phoneVersion, setPhoneVersion] = useState(0);
  const [query, setQuery] = useState("");
  const [suggestions, setSuggestions] = useState<CustomerSuggestion[]>([]);
  const requestId = useRef(0);

  useEffect(() => {
    const q = query.trim();
    if (q.length < 2) {
      setSuggestions([]);
      return;
    }
    const id = ++requestId.current;
    const timer = setTimeout(() => {
      searchCustomersAction(slug, q)
        .then((result) => {
          if (id === requestId.current) setSuggestions(result.ok ? result.customers : []);
        })
        .catch(() => {
          if (id === requestId.current) setSuggestions([]);
        });
    }, SEARCH_DELAY_MS);
    return () => clearTimeout(timer);
  }, [slug, query]);

  function pick(s: CustomerSuggestion) {
    requestId.current++;
    setName(s.name);
    setPhone(s.phone);
    setPhoneVersion((v) => v + 1);
    setQuery("");
    setSuggestions([]);
  }

  // Já é exatamente quem está escrito: não sugere de novo.
  const shown = suggestions.filter((s) => !(s.name === name.trim() && digitsOf(s.phone) === digitsOf(phone)));

  return (
    <div className={className}>
      <div className={fieldsClassName}>
        <Input
          label={nameLabel}
          name={nameField}
          required={nameRequired}
          placeholder={namePlaceholder}
          maxLength={nameMaxLength}
          autoFocus={autoFocus}
          autoComplete="off"
          value={name}
          onChange={(e) => {
            setName(e.target.value);
            setQuery(e.target.value);
          }}
          onKeyDown={(e) => {
            if (e.key === "Escape" && shown.length > 0) {
              e.stopPropagation();
              setSuggestions([]);
            }
          }}
        />
        <PhoneInput
          key={phoneVersion}
          label={phoneLabel}
          name={phoneField}
          required={phoneRequired}
          hint={phoneHint}
          defaultValue={phone}
          onValueChange={(v) => {
            setPhone(v);
            setQuery(v);
          }}
        />
      </div>
      {shown.length > 0 && (
        <div className="overflow-hidden rounded-xl border border-turf/30 bg-lime-soft/30" role="listbox" aria-label="Clientes cadastrados">
          <p className="px-3 pt-2 text-xs font-semibold text-turf-deep">Cliente cadastrado? Toque para preencher</p>
          <ul className="divide-y divide-line/70">
            {shown.map((s) => (
              <li key={`${s.name}|${s.phone}`}>
                <button
                  type="button"
                  role="option"
                  aria-selected={false}
                  onClick={() => pick(s)}
                  className="flex w-full items-center justify-between gap-3 px-3 py-2 text-left text-sm transition hover:bg-lime-soft/60"
                >
                  <span className="truncate font-medium text-ink">{s.name}</span>
                  <span className="shrink-0 tabular-nums text-muted">{s.phone}</span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
