"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Button, Input } from "./ui";
import { systemCreateVenueAction } from "@/lib/system-actions";

export function CreateVenueCard() {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [confirmExisting, setConfirmExisting] = useState(false);
  const [pending, startTransition] = useTransition();

  function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    const fd = new FormData(e.currentTarget);
    if (confirmExisting) fd.set("confirmExisting", "true");
    startTransition(async () => {
      const result = await systemCreateVenueAction(fd);
      if (!result.ok) {
        setError(result.error);
        setConfirmExisting("needsConfirm" in result && result.needsConfirm === true);
      } else router.push(`/sistema/arenas/${result.id}`);
    });
  }

  return (
    <form
      onSubmit={onSubmit}
      className="animate-fade-up space-y-3 rounded-[18px] border border-areia-line bg-areia-surface p-4 sm:p-5"
    >
      <div>
        <p className="font-display text-base font-bold text-tinta">Nova arena</p>
        <p className="text-sm text-tinta-muted">Cria a arena, o vínculo do dono e um trial de 30 dias.</p>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <Input label="Nome" name="name" required className="sm:col-span-2" />
        <Input label="Slug" name="slug" hint="Opcional — gera a partir do nome" className="sm:col-span-2" />
        <Input label="Dono — nome" name="ownerName" required />
        <Input
          label="Dono — e-mail"
          name="ownerEmail"
          type="email"
          required
          onChange={() => {
            setConfirmExisting(false);
            setError(null);
          }}
        />
        <Input
          label="Dono — senha (obrigatória se e-mail novo)"
          name="ownerPassword"
          type="password"
          placeholder="Mínimo 6 caracteres"
          minLength={6}
          className="sm:col-span-2"
        />
      </div>
      {error && (
        <p
          className={`rounded-lg px-3 py-2 text-sm ${confirmExisting ? "bg-amber-50 text-amber-950" : "text-danger"}`}
          role="alert"
        >
          {error}
        </p>
      )}
      <Button type="submit" disabled={pending}>
        {pending ? "Criando…" : confirmExisting ? "Criar com a conta existente" : "Criar arena + dono"}
      </Button>
    </form>
  );
}
