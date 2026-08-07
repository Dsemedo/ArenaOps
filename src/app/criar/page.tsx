import { redirect } from "next/navigation";

/** Self-serve creation disabled — arenas are created by system admin (/sistema). */
export default function CriarPage() {
  redirect("/");
}
