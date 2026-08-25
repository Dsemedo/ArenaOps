"use client";

import { useSearchParams } from "next/navigation";
import { Brand, Button, Input, Notice } from "@/components/ui";
import { PwaInstallHint } from "@/components/pwa-install-hint";

const LOGIN_ERRORS: Record<string, string> = {
  missing: "Informe e-mail e senha.",
  invalid: "E-mail ou senha incorretos.",
};

export function UserLoginForm({ redirectTo }: { redirectTo?: string }) {
  const search = useSearchParams();
  const errorCode = search.get("erro");
  const error = errorCode ? LOGIN_ERRORS[errorCode] ?? null : null;

  return (
    <main className="field-atmosphere flex min-h-screen items-center justify-center px-4 py-12">
      <div className="w-full max-w-md">
        <Brand size="sm" />
        <h1 className="mt-6 font-[family-name:var(--font-syne)] text-3xl font-bold text-ink">
          Entrar
        </h1>
        <p className="mt-2 text-sm text-muted">
          Acesse com o e-mail da sua conta — dono, gerente ou admin do sistema.
        </p>
        <form
          method="post"
          action="/api/auth/login"
          className="mt-6 space-y-4 rounded-2xl border border-line bg-white/80 p-5"
        >
          {redirectTo ? <input type="hidden" name="redirectTo" value={redirectTo} /> : null}
          <Input
            label="E-mail"
            name="email"
            type="email"
            placeholder="voce@arena.com"
            required
            autoFocus
            autoCapitalize="none"
            autoCorrect="off"
          />
          <Input label="Senha" name="password" type="password" required />
          {error ? <Notice tone="error">{error}</Notice> : null}
          <Button type="submit" className="w-full">
            Entrar
          </Button>
          <p className="text-center text-sm">
            <a href="/esqueci-senha" className="font-semibold text-turf hover:underline">
              Esqueci a senha
            </a>
          </p>
        </form>
        <p className="mt-4 text-sm text-muted">
          Ainda não tem acesso? Fale com quem administra o ArenaOps para vincular sua conta.
        </p>
        <div className="mt-3">
          <PwaInstallHint />
        </div>
      </div>
    </main>
  );
}

export function OwnerLoginForm() {
  return <UserLoginForm />;
}

export function ArenaLoginForm({ slug }: { slug: string; venueName?: string }) {
  return <UserLoginForm redirectTo={`/a/${slug}/admin`} />;
}
