import { route } from "@/lib/api";
import { currentUser } from "@/lib/auth";

export const GET = route(async () => ({ user: await currentUser() }));
