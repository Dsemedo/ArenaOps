import { z } from "zod";
import { PIX_CITY_MAX, PIX_RECEIVER_NAME_MAX } from "./pix";
import { isISODate } from "./time";
import { isMinNoticeOption } from "./notice-shifts";
import { isPublicStartStep } from "./public-slot-rules";
import {
  CLASS_GRACE_DAYS_MAX,
  DISCOUNT_REASON_MAX,
  isCourtesy,
  isEnrollmentPaymentMethod,
  isPlanMonths,
  isStudentPaymentMethod,
} from "./class-billing";
import { canonicalPhone, phoneKey } from "./phone";

export const slugSchema = z
  .string()
  .min(2)
  .max(48)
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, "Slug inválido");

export const emailSchema = z.string().email("E-mail inválido").max(120);

/** Telefone do painel: obrigatório, gravado no formato padrão (aceita colado com +55). */
const panelPhone = z.string().min(8, "Telefone obrigatório").max(40).transform(canonicalPhone);
const optionalPhone = z.string().max(40).transform(canonicalPhone);
/** Telefone que precisa ser de verdade: Brasil com DDD, ou outro país com "+" e o código. */
export const requiredValidPhone = z
  .string()
  .max(40, "Telefone inválido")
  .transform(canonicalPhone)
  .refine((v) => phoneKey(v) !== null, "Telefone inválido — use DDD + número (de outro país, comece com + e o código)");

export const createVenueSchema = z.object({
  name: z.string().min(2, "Nome obrigatório").max(80),
  slug: slugSchema,
  fieldsCount: z.coerce.number().int().min(1).max(12),
  openHour: z.coerce.number().int().min(0).max(23),
  closeHour: z.coerce.number().int().min(1).max(24),
  phone: z.string().max(40).optional(),
  address: z.string().max(200).optional(),
  ownerName: z.string().min(2, "Nome do dono obrigatório").max(80),
  ownerEmail: emailSchema,
  ownerPassword: z.string().min(6, "Senha com pelo menos 6 caracteres"),
});

/** System admin may omit password when linking an existing owner email. */
export const systemCreateVenueSchema = createVenueSchema.extend({
  ownerPassword: z.preprocess(
    (v) => (typeof v === "string" && v.trim() === "" ? undefined : v),
    z.string().min(6, "Senha com pelo menos 6 caracteres").optional(),
  ),
});

export const loginSchema = z.object({
  email: emailSchema,
  password: z.string().min(1, "Informe a senha"),
});

export const changePasswordSchema = z
  .object({
    currentPassword: z.string().min(1, "Informe a senha atual"),
    newPassword: z.string().min(6, "Nova senha com pelo menos 6 caracteres"),
    confirmPassword: z.string().min(1, "Confirme a nova senha"),
  })
  .refine((d) => d.newPassword === d.confirmPassword, {
    message: "A confirmação não confere com a nova senha",
    path: ["confirmPassword"],
  });

export const forgotPasswordSchema = z.object({
  email: emailSchema,
});

export const resetPasswordSchema = z
  .object({
    token: z.string().min(20, "Link inválido").max(200),
    newPassword: z.string().min(6, "Nova senha com pelo menos 6 caracteres"),
    confirmPassword: z.string().min(1, "Confirme a nova senha"),
  })
  .refine((d) => d.newPassword === d.confirmPassword, {
    message: "A confirmação não confere com a nova senha",
    path: ["confirmPassword"],
  });

export const bookingSchema = z.object({
  fieldId: z.string().min(1).max(64),
  date: z.string().refine(isISODate, "Data inválida"),
  startMinute: z.coerce.number().int().min(0).max(24 * 60),
  endMinute: z.coerce.number().int().min(0).max(24 * 60),
  customerName: z.string().max(120).optional(),
  responsibleName: z.string().min(2, "Responsável obrigatório").max(120),
  customerPhone: panelPhone,
  notes: z.string().max(500).optional(),
  paymentMethod: z.enum(["unpaid", "pix", "cash", "card", "transfer", "mercadopago"]).default("unpaid"),
  mensalista: z.coerce.boolean().optional().default(false),
});

export const updateBookingSchema = bookingSchema
  .omit({ mensalista: true, date: true })
  .extend({
    bookingId: z.string().min(1).max(64),
    scope: z.enum(["this", "future"]).default("this"),
  });

export const updateWeeklySeriesSchema = z.object({
  seriesId: z.string().min(1).max(64),
  fieldId: z.string().min(1).max(64),
  weekday: z.coerce.number().int().min(0).max(6),
  startMinute: z.coerce.number().int().min(0).max(24 * 60),
  endMinute: z.coerce.number().int().min(0).max(24 * 60),
  responsibleName: z.string().min(2, "Responsável obrigatório").max(120),
  customerPhone: panelPhone,
  notes: z.string().max(500).optional(),
  paymentMethod: z.enum(["unpaid", "pix", "cash", "card", "transfer", "mercadopago"]).default("unpaid"),
});

export const createWeeklySeriesSchema = updateWeeklySeriesSchema.omit({ seriesId: true });

const classWeekdaysSchema = z
  .array(z.coerce.number().int().min(0).max(6))
  .min(1, "Escolha ao menos um dia")
  .max(7)
  .refine((days) => new Set(days).size === days.length, "Dia repetido");

export const createClassGroupSchema = z.object({
  fieldId: z.string().min(1).max(64),
  name: z.string().min(2, "Nome da turma obrigatório").max(80),
  modality: z.enum(["futebol", "futevolei", "beach_tenis", "volei", "outro"]),
  capacity: z.coerce.number().int().min(1).max(200).optional().nullable(),
  filledSpots: z.coerce.number().int().min(0).max(200).optional().default(0),
  weekdays: classWeekdaysSchema,
  startMinute: z.coerce.number().int().min(0).max(24 * 60),
  endMinute: z.coerce.number().int().min(0).max(24 * 60),
  notes: z.string().max(500).optional(),
});

export const updateClassGroupSchema = createClassGroupSchema.extend({
  classId: z.string().min(1).max(64),
});

/** Professor da arena: nome com espaços normalizados e telefone opcional. */
export const coachSchema = z.object({
  name: z
    .string()
    .transform((v) => v.trim().replace(/\s+/g, " "))
    .pipe(z.string().min(2, "Nome do professor: pelo menos 2 letras").max(80, "Nome do professor: até 80 caracteres")),
  phone: optionalPhone.optional().default(""),
});

export const classStudentSchema = z.object({
  classId: z.string().min(1).max(64),
  name: z.string().max(120).optional().default(""),
  phone: optionalPhone.optional().default(""),
});

const isoDateSchema = (message: string) => z.string().refine(isISODate, message);

/** Matrícula de turma cobrada pela arena (o valor chega já em centavos). Cortesia dispensa plano e vencimento. */
export const classEnrollmentSchema = z
  .object({
    name: z.string().trim().min(2, "Nome do aluno obrigatório").max(120),
    phone: optionalPhone.optional().default(""),
    planMonths: z.coerce.number().int().refine(isPlanMonths, "Escolha o plano").optional(),
    paymentMethod: z.string().refine(isEnrollmentPaymentMethod, "Escolha a forma de pagamento"),
    nextDueDate: isoDateSchema("Data de vencimento inválida").optional(),
    /// 1 = à vista; igual a planMonths = parcelado no cartão (ex.: 3 no trimestral).
    installmentCount: z.coerce.number().int().min(1).max(12).optional().default(1),
    notes: z.string().trim().max(200, "Observação: até 200 caracteres").optional().default(""),
  })
  .superRefine((d, ctx) => {
    if (isCourtesy(d.paymentMethod)) return;
    if (d.planMonths === undefined) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["planMonths"], message: "Escolha o plano" });
    if (d.nextDueDate === undefined) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["nextDueDate"], message: "Data de vencimento inválida" });
    }
    if (d.planMonths !== undefined && d.installmentCount !== 1 && d.installmentCount !== d.planMonths) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["installmentCount"],
        message: "Parcelamento: à vista ou em tantas vezes quanto os meses do plano",
      });
    }
  });

export const classPaymentSchema = z.object({
  studentId: z.string().min(1).max(64),
  paidOn: isoDateSchema("Data do pagamento inválida"),
  paymentMethod: z.string().refine(isStudentPaymentMethod, "Escolha a forma de pagamento"),
  confirmPartial: z.enum(["true", "false"]).optional(),
  discountReason: z
    .string()
    .trim()
    .max(DISCOUNT_REASON_MAX, `Motivo do desconto: até ${DISCOUNT_REASON_MAX} caracteres`)
    .optional()
    .default(""),
});

export const classGraceDaysSchema = z.coerce
  .number({ invalid_type_error: "Tolerância inválida" })
  .int("Tolerância inválida")
  .min(0, "Tolerância inválida")
  .max(CLASS_GRACE_DAYS_MAX, `Tolerância: até ${CLASS_GRACE_DAYS_MAX} dias`);

export const venueSettingsSchema = z.object({
  name: z
    .string({ invalid_type_error: "Informe o nome da arena" })
    .min(2, "Nome da arena: pelo menos 2 letras")
    .max(80, "Nome da arena: até 80 caracteres"),
  phone: z.string().max(40, "Telefone muito longo").optional(),
  address: z.string().max(200, "Endereço: até 200 caracteres").optional(),
  openHour: z.coerce
    .number({ invalid_type_error: "Horário de abertura inválido" })
    .int("Horário de abertura inválido")
    .min(0, "Horário de abertura inválido")
    .max(23, "Horário de abertura inválido"),
  closeHour: z.coerce
    .number({ invalid_type_error: "Horário de fechamento inválido" })
    .int("Horário de fechamento inválido")
    .min(1, "Horário de fechamento inválido")
    .max(24, "Horário de fechamento inválido"),
  publicMinNoticeMinutes: z.coerce
    .number()
    .int()
    .refine((v) => [30, 60, 120, 180, 300, 720, 1440, 2880].includes(v), "Antecedência inválida")
    .optional(),
  publicBookingEnabled: z.preprocess((v) => v === "on" || v === "true", z.boolean()),
});

export const venueInfoSchema = venueSettingsSchema.pick({
  name: true,
  phone: true,
  address: true,
});

export const venueHoursSchema = venueSettingsSchema.pick({
  openHour: true,
  closeHour: true,
});

const minNoticeSchema = z.coerce.number().int().refine(isMinNoticeOption, "Antecedência inválida");

export const venuePublicRulesSchema = z.object({
  publicMinNoticeMorningMinutes: minNoticeSchema,
  publicMinNoticeAfternoonMinutes: minNoticeSchema,
  publicMinNoticeEveningMinutes: minNoticeSchema,
  publicStartStepMinutes: z.coerce.number().int().refine(isPublicStartStep, "Horário de início inválido"),
  publicHalfHourDurations: z
    .enum(["true", "false"], { errorMap: () => ({ message: "Duração inválida" }) })
    .transform((v) => v === "true"),
});

export const venuePixSchema = z.object({
  pixKeyType: z.string().max(20).optional(),
  pixKey: z.string().trim().max(100, "Chave Pix muito longa").optional(),
  pixReceiverName: z
    .string()
    .trim()
    .max(PIX_RECEIVER_NAME_MAX, `Nome do titular: até ${PIX_RECEIVER_NAME_MAX} caracteres`)
    .optional(),
  pixCity: z.string().trim().max(PIX_CITY_MAX, `Cidade: até ${PIX_CITY_MAX} caracteres`).optional(),
});

export const venuePublicChargeSchema = z.object({
  publicChargeMode: z.enum(["none", "pix_static", "mercadopago"], {
    errorMap: () => ({ message: "Modo de pagamento inválido" }),
  }),
  /** Vazio = manter o token já salvo (quando modo = mercadopago). */
  mpAccessToken: z.string().trim().max(256, "Access Token muito longo").optional(),
  clearMpToken: z.preprocess((v) => v === "on" || v === "true" || v === "1", z.boolean()).optional(),
});

export const publicBookingSchema = z.object({
  fieldId: z.string().min(1).max(64),
  date: z.string().refine(isISODate, "Data inválida"),
  startMinute: z.coerce.number().int().min(0).max(24 * 60),
  // A duração aceita depende do tipo do espaço; quem confere é `isValidPublicRange`.
  durationMinutes: z.coerce
    .number()
    .int()
    .min(60, "Duração inválida")
    .max(24 * 60, "Duração inválida"),
  responsibleName: z.string().trim().min(2, "Informe seu nome").max(80, "Nome muito longo"),
  customerPhone: requiredValidPhone,
  notes: z.string().trim().max(300, "Observação muito longa").optional(),
});

export const fieldSchema = z.object({
  name: z.string().min(1).max(60),
});

export const venueRoleSchema = z.enum(["owner", "manager"]);

export const createUserSchema = z.object({
  name: z.string().min(2).max(80),
  email: emailSchema,
  password: z.string().min(6, "Senha com pelo menos 6 caracteres"),
  isSystemAdmin: z.coerce.boolean().optional().default(false),
});

export const linkMemberSchema = z.object({
  venueId: z.string().min(1),
  email: emailSchema,
  name: z.string().min(2).max(80).optional(),
  password: z.string().min(6).optional(),
  role: venueRoleSchema,
  /** E-mail já tem conta: o admin confirmou vincular com o nome e a senha atuais */
  confirmExisting: z.enum(["true"]).optional(),
});

/** Admin do sistema corrige o nome e, se quiser, define uma senha nova. */
export const systemUpdateUserSchema = z.object({
  userId: z.string().min(1).max(64),
  name: z.string().trim().min(2, "Nome: pelo menos 2 letras").max(80, "Nome: até 80 caracteres"),
  password: z.string().min(6, "Senha com pelo menos 6 caracteres").max(200, "Senha muito longa").optional(),
});

export function slugify(input: string): string {
  return input
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48);
}
