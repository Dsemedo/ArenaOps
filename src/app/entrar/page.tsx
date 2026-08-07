import { Suspense } from "react";
import { UserLoginForm } from "@/components/login-form";

export default async function EntrarPage({
  searchParams,
}: {
  searchParams: Promise<{ redirectTo?: string }>;
}) {
  const sp = await searchParams;
  const redirectTo = sp.redirectTo?.startsWith("/") ? sp.redirectTo : undefined;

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
