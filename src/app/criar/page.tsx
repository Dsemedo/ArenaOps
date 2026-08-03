import Link from "next/link";
import { CreateVenueForm } from "@/components/create-venue-form";

export default function CriarPage() {
  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col px-6 py-10">
      <Link href="/" className="font-display text-xl font-bold text-turf">
        Marcô
      </Link>
      <div className="mt-12 animate-fade-up">
        <h1 className="font-display text-3xl font-bold text-ink">Criar arena</h1>
        <p className="mt-2 text-sm text-muted">
          Configure campos, horários e senha do painel do dono.
        </p>
        <div className="mt-8 rounded-2xl border border-line bg-white/80 p-5 shadow-sm">
          <CreateVenueForm />
        </div>
        <p className="mt-6 text-center text-sm text-muted">
          Já tem arena?{" "}
          <Link href="/entrar" className="font-semibold text-turf hover:underline">
            Entrar
          </Link>
        </p>
      </div>
    </main>
  );
}
