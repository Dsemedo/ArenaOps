import Link from "next/link";
import { LoginForm } from "@/components/login-form";

export default function EntrarPage() {
  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col px-6 py-10">
      <Link href="/" className="font-display text-xl font-bold text-turf">
        Marcô
      </Link>
      <div className="mt-12 animate-fade-up">
        <h1 className="font-display text-3xl font-bold text-ink">Entrar</h1>
        <p className="mt-2 text-sm text-muted">
          Acesse o painel da sua arena com nome/slug e senha.
        </p>
        <div className="mt-8 rounded-2xl border border-line bg-white/80 p-5 shadow-sm">
          <LoginForm mode="owner" />
        </div>
        <p className="mt-6 text-center text-sm text-muted">
          Ainda não tem arena?{" "}
          <Link href="/criar" className="font-semibold text-turf hover:underline">
            Criar agora
          </Link>
        </p>
      </div>
    </main>
  );
}
