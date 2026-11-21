import { PRODUCTION_APP_URL } from "./site";

/** URL pública para links de acesso enviados no WhatsApp. */
export function appPublicUrl() {
  const raw = process.env.APP_URL?.trim();
  if (raw) return raw.replace(/\/$/, "");
  return PRODUCTION_APP_URL;
}

export function ownerAccessMessage(input: {
  ownerName: string;
  venueName: string;
  email: string;
}) {
  const loginUrl = `${appPublicUrl()}/entrar`;
  const firstName = input.ownerName.trim().split(/\s+/)[0] || "olá";
  return (
    `Oi ${firstName}! Sua arena *${input.venueName}* já está no ArenaOps.\n\n` +
    `Acesse: ${loginUrl}\n` +
    `E-mail: ${input.email}\n` +
    `Senha: a que combinamos\n\n` +
    `No primeiro acesso aparece um passo a passo pra configurar preços, horário e telefone.\n` +
    `Qualquer dúvida, me chama aqui.`
  );
}

export function managerAccessMessage(input: {
  managerName: string;
  venueName: string;
  email: string;
}) {
  const loginUrl = `${appPublicUrl()}/entrar`;
  const firstName = input.managerName.trim().split(/\s+/)[0] || "olá";
  return (
    `Oi ${firstName}! Você foi liberado como gerente da arena *${input.venueName}* no ArenaOps.\n\n` +
    `Acesse: ${loginUrl}\n` +
    `E-mail: ${input.email}\n` +
    `Senha: a que combinamos\n\n` +
    `No primeiro acesso tem um tour rápido da Agenda.\n` +
    `Qualquer dúvida, me chama.`
  );
}

export type FounderChecklistStepId =
  | "arena"
  | "owner"
  | "fields"
  | "send_access"
  | "validate_panel"
  | "done";

export type FounderChecklistStep = {
  id: FounderChecklistStepId;
  label: string;
  done: boolean;
  hint?: string;
};

export function founderChecklist(input: {
  hasOwner: boolean;
  fieldsCount: number;
  accessSent: boolean;
  panelChecked: boolean;
  completed: boolean;
}): FounderChecklistStep[] {
  return [
    { id: "arena", label: "Arena criada no sistema", done: true },
    {
      id: "owner",
      label: "Dono vinculado com e-mail de acesso",
      done: input.hasOwner,
      hint: input.hasOwner ? undefined : "Vincule o dono em Usuários vinculados.",
    },
    {
      id: "fields",
      label: "Campos criados",
      done: input.fieldsCount > 0,
      hint: input.fieldsCount > 0 ? `${input.fieldsCount} campo(s)` : "Crie ao menos 1 campo.",
    },
    {
      id: "send_access",
      label: "Acesso enviado ao dono (WhatsApp)",
      done: input.accessSent || input.completed,
      hint: "Mande o link de entrar + e-mail. A senha, só por fora se preferir.",
    },
    {
      id: "validate_panel",
      label: "Painel aberto e conferido",
      done: input.panelChecked || input.completed,
      hint: "Abra o painel como admin e confira se a agenda carrega.",
    },
    {
      id: "done",
      label: "Onboarding do fundador concluído",
      done: input.completed,
    },
  ];
}
