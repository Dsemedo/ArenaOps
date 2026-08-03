"use client";

import { useState } from "react";
import { Button, Input } from "./ui";

export function LoginForm({
  mode = "owner",
  defaultSlug = "",
  redirectTo,
}: {
  mode?: "owner" | "arena";
  defaultSlug?: string;
  redirectTo?: string;
}) {
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    setPending(true);
    const form = e.currentTarget;
    const fd = new FormData(form);

    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        body: fd,
        redirect: "manual",
      });

      if (res.status === 303 || res.status === 302) {
        const loc = res.headers.get("Location") || redirectTo || "/";
        // Always use relative path — never follow absolute localhost from tunnels
        const path = loc.startsWith("http") ? new URL(loc).pathname + new URL(loc).search : loc;
        window.location.assign(path);
        return;
      }

      if (res.ok) {
        const data = (await res.json().catch(() => null)) as { redirect?: string } | null;
        window.location.assign(data?.redirect || redirectTo || "/");
        return;
      }

      const data = (await res.json().catch(() => null)) as { error?: string } | null;
      setError(data?.error || "Falha no login");
    } catch {
      setError("Erro de conexão. Tente novamente.");
    } finally {
      setPending(false);
    }
  }

  return (
    <form onSubmit={onSubmit} className="space-y-4">
      <input type="hidden" name="mode" value={mode} />
      {redirectTo && <input type="hidden" name="redirectTo" value={redirectTo} />}

      {mode === "owner" ? (
        <Input
          label="Nome ou slug da arena"
          name="nameOrSlug"
          placeholder="Bora Bola ou bora-bola"
          required
          autoComplete="username"
          defaultValue={defaultSlug}
        />
      ) : (
        <>
          <input type="hidden" name="slug" value={defaultSlug} />
          <Input
            label="Arena"
            name="nameOrSlug"
            defaultValue={defaultSlug}
            readOnly
            className="opacity-80"
          />
        </>
      )}

      <Input
        label="Senha"
        name="password"
        type="password"
        placeholder="••••••••"
        required
        autoComplete="current-password"
      />

      {error && (
        <p className="rounded-xl bg-danger/10 px-3 py-2 text-sm text-danger" role="alert">
          {error}
        </p>
      )}

      <Button type="submit" className="w-full" disabled={pending}>
        {pending ? "Entrando…" : "Entrar"}
      </Button>
    </form>
  );
}
