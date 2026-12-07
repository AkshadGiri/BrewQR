import { route } from "@/lib/api";
import { requireUser } from "@/lib/auth";
import { razorpayService } from "@/lib/payments";

export const POST = route<{ id: string }>(async (_req, { params }) => {
  const user = await requireUser(["CUSTOMER"]);
  return razorpayService.retry(params.id, user);
});
