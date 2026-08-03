"use client";

import { useSearchParams } from "next/navigation";
import { Brand, Button, Input, Notice } from "@/components/ui";
import Link from "next/link";

export function OwnerLoginForm() {
  const search = useSearchParams();
  const error = search.get("erro");

  return (
    <main className="field-atmosphere flex min-h-screen items-center justify-center px-4 py-12">
      <div className="w-full max-w-md">
        <Brand size="sm" />
        <h1 className="mt-6 font-[family-name:var(--font-syne)] text-3xl font-bold text-ink">
          Entrar na arena
        </h1>
        <p className="mt-2 text-sm text-muted">
          Acesso do dono. Depois do login você vê os horários do dia e marca novas peladas.
        </p>
        <form
          method="post"
          action="/api/auth/login"
          className="mt-6 space-y-4 rounded-2xl border border-line bg-white/80 p-5"
        >
          <input type="hidden" name="mode" value="owner" />
          <Input
            label="Nome ou código da arena"
            name="arena"
            placeholder="Ex.: Bora Bola ou bora-bola"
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
        </form>
        <p className="mt-4 text-sm text-muted">
          Ainda não tem agenda?{" "}
          <Link href="/criar" className="font-semibold text-turf hover:underline">
            Criar arena
          </Link>
        </p>
      </div>
    </main>
  );
}

export function ArenaLoginForm({ slug, venueName }: { slug: string; venueName: string }) {
  const search = useSearchParams();
  const error = search.get("erro");

  return (
    <main className="field-atmosphere flex min-h-screen items-center justify-center px-4 py-12">
      <div className="w-full max-w-md">
        <Brand size="sm" />
        <h1 className="mt-6 font-[family-name:var(--font-syne)] text-3xl font-bold text-ink">
          {venueName}
        </h1>
        <p className="mt-2 text-sm text-muted">
          Login do dono. Só quem tem a senha da arena consegue marcar e cancelar horários.
        </p>
        <form
          method="post"
          action="/api/auth/login"
          className="mt-6 space-y-4 rounded-2xl border border-line bg-white/80 p-5"
        >
          <input type="hidden" name="mode" value="arena" />
          <input type="hidden" name="slug" value={slug} />
          <Input label="Senha da arena" name="password" type="password" required autoFocus />
          {error ? <Notice tone="error">{error}</Notice> : null}
          <Button type="submit" className="w-full">
            Entrar
          </Button>
        </form>
        <Link href="/entrar" className="mt-4 inline-block text-sm font-semibold text-muted hover:text-ink">
          ← Outra arena
        </Link>
      </div>
    </main>
  );
}
