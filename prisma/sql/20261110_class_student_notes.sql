-- Observação da matrícula do aluno (turma cobrada pela arena). Aditivo; vazio = como antes.
ALTER TABLE "ClassStudent" ADD COLUMN IF NOT EXISTS "notes" TEXT;
