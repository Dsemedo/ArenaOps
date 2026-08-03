import { redirect } from "next/navigation";
import { prisma } from "@/lib/db";

export default async function ArenaPublicPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const venue = await prisma.venue.findUnique({ where: { slug } });
  if (!venue) {
    redirect("/");
  }
  // Owner-only product — public arena page just points to admin login
  redirect(`/a/${slug}/admin`);
}
