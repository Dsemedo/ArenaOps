"use client";

import { useEffect, useState, useTransition, type FormEvent } from "react";
import { createPortal } from "react-dom";
import { Button, Input } from "./ui";
import { changePasswordAction } from "@/lib/actions";

export function ChangePasswordButton({
  className = "",
  variant = "link",
}: {
  className?: string;
  variant?: "link" | "sidebar";
}) {
  const [open, setOpen] = useState(false);

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className={
          variant === "sidebar"
            ? `w-full rounded-xl px-3 py-2 text-left text-sm font-semibold text-muted transition hover:bg-sand hover:text-ink ${className}`
            : `rounded-xl px-3 py-2 text-sm font-semibold text-muted transition hover:bg-white/70 hover:text-ink ${className}`
        }
      >
        Trocar senha
      </button>
      {open && <ChangePasswordSheet onClose={() => setOpen(false)} />}
    </>
  );
}

function ChangePasswordSheet({ onClose }: { onClose: () => void }) {
  const [mounted, setMounted] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [ok, setOk] = useState(false);
  const [pending, startTransition] = useTransition();

  useEffect(() => setMounted(true), []);

  function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    setError(null);
    setOk(false);
    startTransition(async () => {
      const result = await changePasswordAction(fd);
      if (!result.ok) {
        setError(result.error);
        return;
      }
      setOk(true);
      (e.target as HTMLFormElement).reset();
      window.setTimeout(onClose, 900);
    });
  }

  if (!mounted) return null;

  return createPortal(
    <div className="fixed inset-0 z-[100] flex items-center justify-center p-4">
      <button
        type="button"
        className="absolute inset-0 bg-ink/40 animate-fade-in"
        aria-label="Fechar"
        onClick={() => !pending && onClose()}
      />
      <div className="relative z-10 w-full max-w-sm rounded-2xl border border-line bg-sand p-4 shadow-xl animate-fade-up">
        <div className="mb-3 flex items-center justify-between gap-2">
          <h3 className="font-display text-base font-bold text-ink">Trocar senha</h3>
          <button
            type="button"
            onClick={() => !pending && onClose()}
            className="flex h-8 w-8 items-center justify-center rounded-lg text-muted transition hover:bg-white hover:text-ink"
            aria-label="Fechar"
          >
            ×
          </button>
        </div>

        <form onSubmit={onSubmit} className="space-y-3">
          <Input
            label="Senha atual"
            name="currentPassword"
            type="password"
            required
            autoFocus
            autoComplete="current-password"
          />
          <Input
            label="Nova senha"
            name="newPassword"
            type="password"
            required
            minLength={6}
            autoComplete="new-password"
          />
          <Input
            label="Confirmar nova senha"
            name="confirmPassword"
            type="password"
            required
            minLength={6}
            autoComplete="new-password"
          />

          {error && (
            <p className="rounded-xl bg-danger/10 px-3 py-2 text-sm text-danger" role="alert">
              {error}
            </p>
          )}
          {ok && (
            <p className="rounded-xl bg-lime-soft px-3 py-2 text-sm text-turf" role="status">
              Senha atualizada.
            </p>
          )}

          <div className="flex gap-2 pt-1">
            <Button
              type="button"
              variant="secondary"
              className="flex-1"
              disabled={pending}
              onClick={onClose}
            >
              Cancelar
            </Button>
            <Button type="submit" className="flex-1" disabled={pending}>
              {pending ? "Salvando…" : "Salvar"}
            </Button>
          </div>
        </form>
      </div>
    </div>,
    document.body,
  );
}
