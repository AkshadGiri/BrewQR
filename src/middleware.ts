import { NextResponse, type NextRequest } from "next/server";

/**
 * The payment simulator (checkout page, API and webhook) exists for local
 * development and automated tests. In production builds those paths do not exist.
 */
export function middleware(_req: NextRequest) {
  if (process.env.NODE_ENV === "production") {
    return new NextResponse(null, { status: 404 });
  }
  return NextResponse.next();
}

export const config = {
  matcher: ["/pay/demo/:path*", "/api/demo-gateway/:path*", "/api/webhooks/mock"],
};
