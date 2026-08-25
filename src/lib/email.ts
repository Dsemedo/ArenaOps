import { PRODUCTION_APP_URL } from "./site";

type SendEmailInput = {
  to: string;
  subject: string;
  html: string;
  text: string;
};

export function appBaseUrl(): string {
  const raw = process.env.APP_URL?.trim();
  if (raw) return raw.replace(/\/+$/, "");
  if (process.env.NODE_ENV === "production") return PRODUCTION_APP_URL;
  return "http://localhost:3000";
}

export async function sendEmail(input: SendEmailInput): Promise<{ ok: true } | { ok: false; error: string }> {
  const apiKey = process.env.RESEND_API_KEY?.trim();
  const from = process.env.EMAIL_FROM?.trim();

  if (!apiKey || !from) {
    return { ok: false, error: "E-mail não configurado (RESEND_API_KEY / EMAIL_FROM)" };
  }

  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      from,
      to: [input.to],
      subject: input.subject,
      html: input.html,
      text: input.text,
    }),
  });

  if (!res.ok) {
    const body = await res.text().catch(() => "");
    console.error("Resend error:", res.status, body);
    return { ok: false, error: "Falha ao enviar e-mail" };
  }

  return { ok: true };
}

export function passwordResetEmail(name: string, resetUrl: string) {
  const subject = "Redefinir senha — ArenaOps";
  const text = [
    `Olá${name ? `, ${name}` : ""},`,
    "",
    "Recebemos um pedido para redefinir a senha da sua conta no ArenaOps.",
    "",
    `Abra este link (válido por 1 hora):`,
    resetUrl,
    "",
    "Se você não pediu isso, ignore este e-mail.",
  ].join("\n");

  const html = `
    <p>Olá${name ? `, <strong>${escapeHtml(name)}</strong>` : ""},</p>
    <p>Recebemos um pedido para redefinir a senha da sua conta no ArenaOps.</p>
    <p><a href="${escapeHtml(resetUrl)}">Redefinir senha</a></p>
    <p style="color:#666;font-size:14px">O link vale por 1 hora. Se você não pediu isso, ignore este e-mail.</p>
  `.trim();

  return { subject, html, text };
}

function escapeHtml(value: string) {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}
