import { NextResponse } from "next/server";
import { BLUEPRINT_PRODUCTION_CAPABILITY_HEADER } from "../../../../../lib/operator/blueprintProductionContinuation.mjs";

export const runtime = "nodejs";

function enabled() {
  if (process.env.NODE_ENV !== "development") return false;
  if (process.env.STAFFORDOS_BLUEPRINT_PRODUCTION_OPERATOR_ENABLED !== "1") return false;
  if (process.env.STAFFORDOS_OPERATOR_FRONTEND_ORIGIN !== "http://127.0.0.1:3220") return false;
  if (process.env.STAFFORDOS_INTAKE_API_URL !== "https://cart-agent-api.onrender.com") return false;
  return Boolean(String(process.env.INTERNAL_API_KEY || "").trim());
}

export async function GET() {
  if (!enabled()) return NextResponse.json({ ok: false, error: "BLUEPRINT_PRODUCTION_CAPABILITY_DISABLED" }, { status: 404 });
  return new NextResponse(null, { status: 204, headers: { "x-staffordos-blueprint-production": BLUEPRINT_PRODUCTION_CAPABILITY_HEADER } });
}
