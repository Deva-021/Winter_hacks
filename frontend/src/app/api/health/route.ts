/** Amplify health-check endpoint. */
import { NextResponse } from "next/server";

export const dynamic = 'force-static';
export async function GET() {
  return NextResponse.json({
    ok: true,
    service: "warmseat-frontend",
    mode: process.env.NEXT_PUBLIC_API_MODE || "local",
  });
}
