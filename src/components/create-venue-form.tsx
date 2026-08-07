"use client";

import { useMemo, useState, useTransition } from "react";
import { Button, Input, Select } from "./ui";
import { createVenueAction } from "@/lib/actions";
import { slugify } from "@/lib/validators";

export function CreateVenueForm() {
  const [name, setName] = useState("");
  const [slug, setSlug] = useState("");
  const [slugTouched, setSlugTouched] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const computedSlug = useMemo(() => (slugTouched ? slug : slugify(name)), [name, slug, slugTouched]);

  function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    const fd = new FormData(e.currentTarget);
    fd.set("slug", computedSlug);

    startTransition(async () => {
      const result = await createVenueAction(fd);
      if (!result.ok) {
        setError(result.error);
        return;
      }
      window.location.assign(`/a/${result.slug}/admin`);
    });
  }

  return (
    <form onSubmit={onSubmit} className="space-y-4">
      <Input
        label="Nome da arena"
        name="name"
        placeholder="Ex: Bora Bola"
        required
        value={name}
        onChange={(e) => setName(e.target.value)}
      />

      <Input
        label="Slug (URL)"
        name="slug"
        value={computedSlug}
        onChange={(e) => {
          setSlugTouched(true);
          setSlug(e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, ""));
        }}
        hint={`Sua arena ficará em /a/${computedSlug || "…"}/admin`}
        required
      />

      <Select label="Quantidade de campos" name="fieldsCount" defaultValue="2">
        {Array.from({ length: 8 }, (_, i) => (
          <option key={i + 1} value={i + 1}>
            {i + 1} {i === 0 ? "campo" : "campos"}
          </option>
        ))}
      </Select>

      <div className="grid grid-cols-2 gap-3">
        <Select label="Abre às" name="openHour" defaultValue="8">
          {Array.from({ length: 24 }, (_, h) => (
            <option key={h} value={h}>
              {String(h).padStart(2, "0")}:00
            </option>
          ))}
        </Select>
        <Select label="Fecha às" name="closeHour" defaultValue="23">
          {Array.from({ length: 24 }, (_, h) => (
            <option key={h + 1} value={h + 1}>
              {String(h + 1).padStart(2, "0")}:00
            </option>
          ))}
        </Select>
      </div>

      <Input label="Telefone (opcional)" name="phone" placeholder="(11) 99999-0000" />
      <Input label="Endereço (opcional)" name="address" placeholder="Rua, bairro" />

      <div className="border-t border-line pt-4">
        <p className="mb-3 text-sm font-semibold text-ink">Conta do dono do campo</p>
        <div className="space-y-4">
          <Input label="Seu nome" name="ownerName" placeholder="Ex: João" required />
          <Input
            label="E-mail"
            name="ownerEmail"
            type="email"
            placeholder="dono@arena.com"
            required
            autoCapitalize="none"
          />
          <Input
            label="Senha"
            name="ownerPassword"
            type="password"
            placeholder="Mínimo 6 caracteres"
            required
            minLength={6}
          />
        </div>
      </div>

      {error && (
        <p className="rounded-xl bg-danger/10 px-3 py-2 text-sm text-danger" role="alert">
          {error}
        </p>
      )}

      <Button type="submit" className="w-full" disabled={pending}>
        {pending ? "Criando…" : "Criar arena"}
      </Button>
    </form>
  );
}
