import { Suspense } from "react";
import { redirect } from "next/navigation";
import { UserLoginForm } from "@/components/login-form";
import { getCurrentUser, homePathForUser } from "@/lib/auth";
import { safeRedirectPath } from "@/lib/redirect";

export default async function EntrarPage({
  searchParams,
}: {
  searchParams: Promise<{ redirectTo?: string }>;
}) {
  const sp = await searchParams;
  const redirectTo = safeRedirectPath(sp.redirectTo) ?? undefined;

  // O app instalado abre aqui: quem já tem sessão vai direto para o painel.
  // Ignora redirectTo de propósito — uma página sem acesso devolveria para cá em loop.
  const user = await getCurrentUser();
  if (user) redirect(await homePathForUser(user));

  return (
    <Suspense
      fallback={
        <main className="field-atmosphere flex min-h-screen items-center justify-center px-4">
          <p className="text-sm text-muted">Carregando…</p>
        </main>
      }
    >
      <UserLoginForm redirectTo={redirectTo} />
    </Suspense>
  );
}
