import { createHash } from "node:crypto";
import { route } from "@/lib/api";
import { requireUser } from "@/lib/auth";
import { AppError, Errors } from "@/lib/errors";
import { cloudinaryConfigured } from "@/lib/integrations";


/** Signed server-side upload to Cloudinary (the API secret never reaches the browser). */
export const POST = route(async (req) => {
  await requireUser(["OWNER"]);
  if (!cloudinaryConfigured()) throw new AppError("CLOUDINARY_NOT_CONFIGURED", "Cloudinary is not configured. Paste an image URL instead, or add CLOUDINARY_* keys to .env.", 501);
  const form = await req.formData();
  const file = form.get("file");
  if (!(file instanceof File)) throw Errors.invalid("No file uploaded");
  if (!/^image\/(png|jpe?g|webp|avif)$/.test(file.type)) throw Errors.invalid("Only PNG, JPG, WEBP or AVIF images");
  if (file.size > 5 * 1024 * 1024) throw Errors.invalid("Image must be under 5 MB");
  const timestamp = Math.floor(Date.now() / 1000);
  const folder = process.env.CLOUDINARY_FOLDER ?? "brewqr/menu";
  const signature = createHash("sha1").update(`folder=${folder}&timestamp=${timestamp}${process.env.CLOUDINARY_API_SECRET}`).digest("hex");
  const out = new FormData();
  out.append("file", file);
  out.append("api_key", process.env.CLOUDINARY_API_KEY!);
  out.append("timestamp", String(timestamp));
  out.append("folder", folder);
  out.append("signature", signature);
  const res = await fetch(`https://api.cloudinary.com/v1_1/${process.env.CLOUDINARY_CLOUD_NAME}/image/upload`, { method: "POST", body: out });
  const json = (await res.json()) as { secure_url?: string; error?: { message?: string } };
  if (!res.ok || !json.secure_url) throw new AppError("UPLOAD_FAILED", json.error?.message ?? "Upload failed", 502);
  return { url: json.secure_url.replace("/upload/", "/upload/f_auto,q_auto,w_800/") };
});
