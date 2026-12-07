import { redirect } from "next/navigation";

export default function OrdersIndex() {
  redirect("/profile?tab=orders");
}
