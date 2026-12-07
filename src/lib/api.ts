import { NextResponse, type NextRequest } from "next/server";
import { ZodError, type ZodTypeAny, type output } from "zod";
import { AppError } from "./errors";

type Ctx<P> = { params: Promise<P> };

/** Wraps a route handler: JSON errors, CSRF origin check for mutations, consistent shape. */
export function route<P = Record<string, string>>(fn: (req: NextRequest, ctx: { params: P }) => Promise<Response | unknown>) {
  return async (req: NextRequest, ctx: Ctx<P>) => {
    try {
      if (!["GET", "HEAD", "OPTIONS"].includes(req.method)) assertSameOrigin(req);
      const params = ctx?.params ? await ctx.params : ({} as P);
      const out = await fn(req, { params });
      if (out instanceof Response) return out;
      return NextResponse.json(out ?? { ok: true });
    } catch (e) {
      return errorResponse(e);
    }
  };
}

export function errorResponse(e: unknown) {
  if (e instanceof AppError) return NextResponse.json({ error: { code: e.code, message: e.message, details: e.details } }, { status: e.status });
  if (e instanceof ZodError)
    return NextResponse.json({ error: { code: "VALIDATION_ERROR", message: e.issues[0]?.message ?? "Invalid input", details: e.issues } }, { status: 422 });
  console.error("[api] unhandled error", e);
  return NextResponse.json({ error: { code: "INTERNAL", message: "Something went wrong. Please try again." } }, { status: 500 });
}

function assertSameOrigin(req: NextRequest) {
  // Webhooks are server-to-server and authenticated by HMAC instead.
  if (req.nextUrl.pathname.startsWith("/api/webhooks/")) return;
  const origin = req.headers.get("origin");
  if (!origin) return; // same-origin fetches from older browsers / curl; cookies are SameSite=Lax
  const host = req.headers.get("x-forwarded-host") ?? req.headers.get("host");
  try {
    if (new URL(origin).host !== host) throw new AppError("CSRF", "Cross-origin request blocked", 403);
  } catch (e) {
    if (e instanceof AppError) throw e;
    throw new AppError("CSRF", "Bad origin", 403);
  }
}

export async function body<S extends ZodTypeAny>(req: NextRequest, schema: S): Promise<output<S>> {
  let json: unknown;
  try {
    json = await req.json();
  } catch {
    throw new AppError("BAD_JSON", "Request body must be JSON", 400);
  }
  return schema.parse(json);
}

export function clientIp(req: NextRequest) {
  return req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? req.headers.get("x-real-ip") ?? null;
}
