import { prisma } from "./db";
import { rangesOverlap } from "./time";

export type CreateBookingInput = {
  fieldId: string;
  date: string;
  startMinute: number;
  endMinute: number;
  customerName?: string | null;
  responsibleName: string;
  customerPhone: string;
  notes?: string | null;
  recurrence?: "none" | "weekly";
  seriesId?: string | null;
  status?: string;
};

const MAX_RETRIES = 5;

async function lockFieldRow(fieldId: string) {
  // SQLite: SELECT ... forces a write lock when inside a deferred/immediate transaction
  await prisma.$queryRawUnsafe(`SELECT id FROM Field WHERE id = ?`, fieldId);
}

export async function createBookingAtomic(input: CreateBookingInput) {
  if (input.endMinute <= input.startMinute) {
    throw new Error("Horário inválido: fim deve ser depois do início");
  }

  let lastError: unknown;
  for (let attempt = 0; attempt < MAX_RETRIES; attempt++) {
    try {
      return await prisma.$transaction(async (tx) => {
        await tx.$queryRawUnsafe(`SELECT id FROM Field WHERE id = ?`, input.fieldId);

        const existing = await tx.booking.findMany({
          where: {
            fieldId: input.fieldId,
            date: input.date,
            status: "confirmed",
          },
        });

        const conflict = existing.find((b) =>
          rangesOverlap(input.startMinute, input.endMinute, b.startMinute, b.endMinute),
        );
        if (conflict) {
          throw new Error("CONFLICT");
        }

        if (input.seriesId) {
          const dup = await tx.booking.findFirst({
            where: { seriesId: input.seriesId, date: input.date },
          });
          if (dup) return dup;
        }

        return tx.booking.create({
          data: {
            fieldId: input.fieldId,
            date: input.date,
            startMinute: input.startMinute,
            endMinute: input.endMinute,
            customerName: input.customerName || null,
            responsibleName: input.responsibleName,
            customerPhone: input.customerPhone,
            notes: input.notes || null,
            recurrence: input.recurrence || "none",
            seriesId: input.seriesId || null,
            status: input.status || "confirmed",
          },
        });
      });
    } catch (err) {
      lastError = err;
      const msg = err instanceof Error ? err.message : String(err);
      if (msg === "CONFLICT") throw err;
      // retry on SQLITE_BUSY / lock contention
      if (attempt < MAX_RETRIES - 1) {
        await new Promise((r) => setTimeout(r, 30 * (attempt + 1)));
        continue;
      }
    }
  }
  throw lastError instanceof Error ? lastError : new Error("Falha ao criar reserva");
}

export { lockFieldRow };
