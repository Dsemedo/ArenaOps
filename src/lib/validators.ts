import { z } from "zod";

export const slugSchema = z
  .string()
  .min(2)
  .max(48)
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, "Slug inválido");

export const emailSchema = z.string().email("E-mail inválido").max(120);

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
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  startMinute: z.coerce.number().int().min(0).max(24 * 60),
  endMinute: z.coerce.number().int().min(0).max(24 * 60),
  customerName: z.string().max(120).optional(),
  responsibleName: z.string().min(2, "Responsável obrigatório").max(120),
  customerPhone: z.string().min(8, "Telefone obrigatório").max(40),
  notes: z.string().max(500).optional(),
  paymentMethod: z.enum(["unpaid", "pix", "cash", "card", "transfer"]).default("unpaid"),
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
  customerPhone: z.string().min(8, "Telefone obrigatório").max(40),
  notes: z.string().max(500).optional(),
  paymentMethod: z.enum(["unpaid", "pix", "cash", "card", "transfer"]).default("unpaid"),
});

export const createWeeklySeriesSchema = updateWeeklySeriesSchema.omit({ seriesId: true });

export const venueSettingsSchema = z.object({
  name: z.string().min(2).max(80),
  phone: z.string().max(40).optional(),
  address: z.string().max(200).optional(),
  openHour: z.coerce.number().int().min(0).max(23),
  closeHour: z.coerce.number().int().min(1).max(24),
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
