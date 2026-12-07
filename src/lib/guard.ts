import { redirect } from "next/navigation";
import type { Role } from "@prisma/client";
import { currentUser, homeForRole } from "./auth";

/** Server-side page guard for staff consoles. */
export async function guard(roles: Role[], from: string) {
  const user = await currentUser();
  if (!user) redirect(`/login?next=${encodeURIComponent(from)}`);
  if (!roles.includes(user.role)) redirect(homeForRole(user.role));
  return user;
}
