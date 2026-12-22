import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import {
  STAFFORDOS_OPERATOR_SESSION_COOKIE,
  authorizeStaffordOsOperatorRead,
  operatorAuthConfigFromEnv,
  operatorAuthorizationFailureBody,
} from "../../../../lib/operator/staffordosOperatorSession";
import {
  BLUEPRINT_PRODUCTION_CAPABILITY_HEADER,
  BLUEPRINT_PRODUCTION_CAPABILITY_URL,
  resolveBlueprintProductionContinuation,
} from "../../../../lib/operator/blueprintProductionContinuation.mjs";

export const runtime = "nodejs";
const REVENUE_PERMISSION = "staffordos.revenue_operations.write";

export async function GET(request: Request) {
  const jar = await cookies();
  const result = await resolveBlueprintProductionContinuation({
    requestUrl: request.url,
    env: process.env,
    authorize: () => authorizeStaffordOsOperatorRead(
      jar.get(STAFFORDOS_OPERATOR_SESSION_COOKIE)?.value || "",
      REVENUE_PERMISSION,
      operatorAuthConfigFromEnv(process.env),
    ),
    fetchCapability: async () => {
      const response = await fetch(BLUEPRINT_PRODUCTION_CAPABILITY_URL, { cache: "no-store" });
      return { status: response.status, header: response.headers.get("x-staffordos-blueprint-production") || "" };
    },
  });
  if (result.ok) return NextResponse.redirect(result.location, result.status);
  const body = "error" in result && result.error.startsWith("OPERATOR_")
    ? operatorAuthorizationFailureBody(result as any)
    : { ok: false, error: result.error };
  return NextResponse.json(body, { status: result.status });
}
