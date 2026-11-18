/** Situação de pagamento de uma marcação na Agenda. Sem banco: usado no servidor e na tela. */

export type BookingPayState =
  /** Pago: "Recebi o pagamento" no painel ou Mercado Pago aprovado */
  | "paid"
  /** Já começou (ou passou) e ninguém confirmou o pagamento */
  | "due"
  /** Marcado "não pagou / não veio" */
  | "missed"
  /** Reserva pelo link esperando o Mercado Pago */
  | "awaiting_online"
  /** Futura, antes do controle começar, ou não se cobra por marcação (evento, aula de turma da arena) */
  | "none";

export function bookingPayState(
  b: {
    date: string;
    startMinute: number;
    paymentStatus: string;
    notRealized: boolean;
    /** Evento ou aula de turma cobrada pela arena: o pagamento é de outro lugar */
    chargedElsewhere: boolean;
  },
  now: { date: string; minute: number },
  trackingSince: string,
): BookingPayState {
  if (b.paymentStatus === "paid") return "paid";
  if (b.notRealized) return "missed";
  if (b.paymentStatus === "awaiting_payment") {
    const ended = b.date < now.date || (b.date === now.date && b.startMinute <= now.minute);
    return ended ? "due" : "awaiting_online";
  }
  if (b.chargedElsewhere || b.date < trackingSince) return "none";
  const started = b.date < now.date || (b.date === now.date && b.startMinute <= now.minute);
  return started ? "due" : "none";
}

export const PAY_STATE_LABEL: Record<Exclude<BookingPayState, "none">, string> = {
  paid: "Pago",
  due: "A receber",
  missed: "Não pagou",
  awaiting_online: "Aguardando pagamento",
};
