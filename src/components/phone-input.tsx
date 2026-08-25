"use client";

import { useState } from "react";
import { Input } from "./ui";
import { formatPhoneBR } from "@/lib/phone";

export function PhoneInput({
  label = "Telefone",
  name = "customerPhone",
  required,
  defaultValue,
  className,
  hint,
}: {
  label?: string;
  name?: string;
  required?: boolean;
  defaultValue?: string | null;
  className?: string;
  hint?: string;
}) {
  const [value, setValue] = useState(() => formatPhoneBR(defaultValue || ""));

  return (
    <Input
      label={label}
      name={name}
      value={value}
      onChange={(e) => setValue(formatPhoneBR(e.target.value))}
      required={required}
      inputMode="tel"
      autoComplete="tel"
      placeholder="(62) 99999-0000"
      maxLength={15}
      className={className}
      hint={hint}
    />
  );
}
