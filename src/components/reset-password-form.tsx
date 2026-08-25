"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition, type FormEvent } from "react";
import { Brand, Button, Input, Notice } from "@/components/ui";
import { resetPasswordAction } from "@/lib/password-reset";

export function ResetPasswordForm({ token }: { token: string }) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [ok, setOk] = useState(false);
  const [pending, startTransition] = useTransition();

  function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    setError(null);
    startTransition(async () => {
      const result = await resetPasswordAction(fd);
      if (!result.ok) {
        setError(result.error);
        return;
      }
      setOk(true);
      window.setTimeout(() => router.push("/entrar"), 1200);
    });
  }

  if (!token) {
    return (
      <main className="field-atmosphere flex min-h-screen items-center justify-center px-4 py-12">
        <div className="w-full max-w-md">
          <Brand size="sm" />
          <h1 className="mt-6 font-[family-name:var(--font-syne)] text-3xl font-bold text-ink">
            Link inválido
          </h1>
          <p className="mt-2 text-sm text-muted">
            Este link está incompleto. Peça um novo em{" "}
            <Link href="/esqueci-senha" className="font-semibold text-turf hover:underline">
              Esqueci a senha
            </Link>
            .
          </p>
        </div>
      </main>
    );
  }

  return (
    <main className="field-atmosphere flex min-h-screen items-center justify-center px-4 py-12">
      <div className="w-full max-w-md">
        <Brand size="sm" />
        <h1 className="mt-6 font-[family-name:var(--font-syne)] text-3xl font-bold text-ink">
          Nova senha
        </h1>
        <p className="mt-2 text-sm text-muted">Escolha uma senha nova para a sua conta.</p>

        <form
          onSubmit={onSubmit}
          className="mt-6 space-y-4 rounded-2xl border border-line bg-white/80 p-5"
        >
          <input type="hidden" name="token" value={token} />
          <Input
            label="Nova senha"
            name="newPassword"
            type="password"
            required
            minLength={6}
            autoFocus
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
          {error ? <Notice tone="error">{error}</Notice> : null}
          {ok ? <Notice tone="success">Senha atualizada. Redirecionando…</Notice> : null}
          <Button type="submit" className="w-full" disabled={pending || ok}>
            {pending ? "Salvando…" : "Salvar nova senha"}
          </Button>
        </form>

        <p className="mt-4 text-sm text-muted">
          <Link href="/entrar" className="font-semibold text-turf hover:underline">
            Voltar para entrar
          </Link>
        </p>
      </div>
    </main>
  );
}
