"use client";

import Link from "next/link";
import { useState, useTransition, type FormEvent } from "react";
import { Brand, Button, Input, Notice } from "@/components/ui";
import { requestPasswordResetAction } from "@/lib/password-reset";

export function ForgotPasswordForm() {
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    setError(null);
    setMessage(null);
    startTransition(async () => {
      const result = await requestPasswordResetAction(fd);
      if (!result.ok) {
        setError(result.error);
        return;
      }
      setMessage(result.message);
    });
  }

  return (
    <main className="field-atmosphere flex min-h-screen items-center justify-center px-4 py-12">
      <div className="w-full max-w-md">
        <Brand size="sm" />
        <h1 className="mt-6 font-[family-name:var(--font-syne)] text-3xl font-bold text-ink">
          Esqueci a senha
        </h1>
        <p className="mt-2 text-sm text-muted">
          Informe o e-mail da sua conta. Se existir, enviaremos um link para redefinir a senha.
        </p>

        {message ? (
          <div className="mt-6 space-y-4 rounded-2xl border border-line bg-white/80 p-5">
            <Notice tone="success">{message}</Notice>
            <p className="text-sm text-muted">
              Confira a caixa de entrada e o spam. O link vale por 1 hora.
            </p>
            <Link
              href="/entrar"
              className="inline-block text-sm font-semibold text-turf hover:underline"
            >
              Voltar para entrar
            </Link>
          </div>
        ) : (
          <form
            onSubmit={onSubmit}
            className="mt-6 space-y-4 rounded-2xl border border-line bg-white/80 p-5"
          >
            <Input
              label="E-mail"
              name="email"
              type="email"
              placeholder="voce@arena.com"
              required
              autoFocus
              autoCapitalize="none"
              autoCorrect="off"
              autoComplete="email"
            />
            {error ? <Notice tone="error">{error}</Notice> : null}
            <Button type="submit" className="w-full" disabled={pending}>
              {pending ? "Enviando…" : "Enviar link"}
            </Button>
          </form>
        )}

        {!message ? (
          <p className="mt-4 text-sm text-muted">
            <Link href="/entrar" className="font-semibold text-turf hover:underline">
              Voltar para entrar
            </Link>
          </p>
        ) : null}
      </div>
    </main>
  );
}
