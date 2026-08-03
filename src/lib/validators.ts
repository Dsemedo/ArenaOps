import { z } from "zod";

export const slugSchema = z
  .string()
  .min(2)
  .max(48)
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, "Slug inválido");

export const createVenueSchema = z.object({
  name: z.string().min(2, "Nome obrigatório").max(80),
  slug: slugSchema,
  fieldsCount: z.coerce.number().int().min(1).max(12),
  openHour: z.coerce.number().int().min(0).max(23),
  closeHour: z.coerce.number().int().min(1).max(24),
  password: z.string().min(6, "Senha com pelo menos 6 caracteres"),
  phone: z.string().optional(),
  address: z.string().optional(),
});

export const loginSchema = z.object({
  mode: z.enum(["owner", "arena"]).default("owner"),
  nameOrSlug: z.string().min(1, "Informe o nome ou slug"),
  slug: z.string().optional(),
  password: z.string().min(1, "Informe a senha"),
});

export const bookingSchema = z.object({
  fieldId: z.string().min(1),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  startMinute: z.coerce.number().int().min(0).max(24 * 60),
  endMinute: z.coerce.number().int().min(0).max(24 * 60),
  customerName: z.string().optional(),
  responsibleName: z.string().min(2, "Responsável obrigatório"),
  customerPhone: z.string().min(8, "Telefone obrigatório"),
  notes: z.string().optional(),
  mensalista: z.coerce.boolean().optional().default(false),
});

export const venueSettingsSchema = z.object({
  name: z.string().min(2).max(80),
  phone: z.string().optional(),
  address: z.string().optional(),
  openHour: z.coerce.number().int().min(0).max(23),
  closeHour: z.coerce.number().int().min(1).max(24),
  slotMinutes: z.coerce.number().int().min(15).max(180),
});

export const fieldSchema = z.object({
  name: z.string().min(1).max(60),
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
