"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Button, Input, Select } from "./ui";
import { systemCreateVenueAction } from "@/lib/system-actions";

const HOURS = Array.from({ length: 25 }, (_, i) => i);

export function CreateVenueCard() {
  const router = useRouter();
  const [step, setStep] = useState(1);
  const [error, setError] = useState<string | null>(null);
  const [confirmExisting, setConfirmExisting] = useState(false);
  const [pending, startTransition] = useTransition();

  const [arena, setArena] = useState({
    name: "",
    slug: "",
    fieldsCount: "2",
    openHour: "8",
    closeHour: "23",
    phone: "",
    address: "",
  });
  const [owner, setOwner] = useState({
    ownerName: "",
    ownerEmail: "",
    ownerPassword: "",
  });

  function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    const fd = new FormData();
    for (const [k, v] of Object.entries(arena)) fd.set(k, v);
    for (const [k, v] of Object.entries(owner)) fd.set(k, v);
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
        <p className="text-sm text-tinta-muted">
          Onboarding do fundador · passo {step} de 2 — cria a arena, o dono e um trial de 30 dias.
        </p>
        <div className="mt-2 h-1.5 w-40 overflow-hidden rounded-full bg-white">
          <div className="h-full rounded-full bg-turf" style={{ width: `${(step / 2) * 100}%` }} />
        </div>
      </div>

      {step === 1 && (
        <div className="grid gap-3 sm:grid-cols-2">
          <Input
            label="Nome da arena"
            name="name"
            required
            className="sm:col-span-2"
            value={arena.name}
            onChange={(e) => setArena((a) => ({ ...a, name: e.target.value }))}
          />
          <Input
            label="Slug"
            name="slug"
            hint="Opcional — gera a partir do nome"
            className="sm:col-span-2"
            value={arena.slug}
            onChange={(e) => setArena((a) => ({ ...a, slug: e.target.value }))}
          />
          <Select
            label="Quantidade de campos"
            name="fieldsCount"
            value={arena.fieldsCount}
            onChange={(e) => setArena((a) => ({ ...a, fieldsCount: e.target.value }))}
          >
            {Array.from({ length: 12 }, (_, i) => i + 1).map((n) => (
              <option key={n} value={n}>
                {n}
              </option>
            ))}
          </Select>
          <div className="grid grid-cols-2 gap-3">
            <Select
              label="Abre"
              name="openHour"
              value={arena.openHour}
              onChange={(e) => setArena((a) => ({ ...a, openHour: e.target.value }))}
            >
              {HOURS.filter((h) => h < 24).map((h) => (
                <option key={h} value={h}>
                  {String(h).padStart(2, "0")}:00
                </option>
              ))}
            </Select>
            <Select
              label="Fecha"
              name="closeHour"
              value={arena.closeHour}
              onChange={(e) => setArena((a) => ({ ...a, closeHour: e.target.value }))}
            >
              {HOURS.filter((h) => h > 0).map((h) => (
                <option key={h} value={h}>
                  {String(h).padStart(2, "0")}:00
                </option>
              ))}
            </Select>
          </div>
          <Input
            label="Telefone da arena"
            name="phone"
            value={arena.phone}
            onChange={(e) => setArena((a) => ({ ...a, phone: e.target.value }))}
            placeholder="Opcional"
          />
          <Input
            label="Endereço"
            name="address"
            value={arena.address}
            onChange={(e) => setArena((a) => ({ ...a, address: e.target.value }))}
            placeholder="Opcional"
          />
        </div>
      )}

      {step === 2 && (
        <div className="grid gap-3 sm:grid-cols-2">
          <Input
            label="Dono — nome"
            name="ownerName"
            required
            value={owner.ownerName}
            onChange={(e) => setOwner((o) => ({ ...o, ownerName: e.target.value }))}
          />
          <Input
            label="Dono — e-mail"
            name="ownerEmail"
            type="email"
            required
            value={owner.ownerEmail}
            onChange={(e) => {
              setConfirmExisting(false);
              setError(null);
              setOwner((o) => ({ ...o, ownerEmail: e.target.value }));
            }}
          />
          <Input
            label="Dono — senha (obrigatória se e-mail novo)"
            name="ownerPassword"
            type="password"
            placeholder="Mínimo 6 caracteres"
            minLength={6}
            className="sm:col-span-2"
            value={owner.ownerPassword}
            onChange={(e) => setOwner((o) => ({ ...o, ownerPassword: e.target.value }))}
          />
          <p className="sm:col-span-2 text-xs text-muted">
            Depois de criar, o checklist da arena te guia a enviar o WhatsApp e conferir o painel.
          </p>
        </div>
      )}

      {error && (
        <p
          className={`rounded-lg px-3 py-2 text-sm ${confirmExisting ? "bg-amber-50 text-amber-950" : "text-danger"}`}
          role="alert"
        >
          {error}
        </p>
      )}

      <div className="flex flex-wrap gap-2">
        {step === 1 ? (
          <Button
            type="button"
            disabled={!arena.name.trim()}
            onClick={() => {
              setError(null);
              setStep(2);
            }}
          >
            Continuar — dados do dono
          </Button>
        ) : (
          <>
            <Button type="button" variant="secondary" disabled={pending} onClick={() => setStep(1)}>
              Voltar
            </Button>
            <Button type="submit" disabled={pending}>
              {pending ? "Criando…" : confirmExisting ? "Criar com a conta existente" : "Criar arena + dono"}
            </Button>
          </>
        )}
      </div>
    </form>
  );
}
