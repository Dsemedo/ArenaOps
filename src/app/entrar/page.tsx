import { Suspense } from "react";
import { OwnerLoginForm } from "@/components/login-form";

export default function EntrarPage() {
  return (
    <Suspense
      fallback={
        <main className="field-atmosphere flex min-h-screen items-center justify-center px-4">
          <p className="text-sm text-muted">Carregando…</p>
        </main>
      }
    >
      <OwnerLoginForm />
    </Suspense>
  );
}
