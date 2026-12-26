import { NextResponse } from "next/server";
import {
  browserBindingCookieOptions,
  createStaffordOsOperatorBrowserBinding,
  operatorAuthConfigFromEnv,
  STAFFORDOS_OPERATOR_BROWSER_BINDING_COOKIE,
  validateOperatorAuthConfig,
  validateStaffordOsOperatorReturnPath,
} from "../../../../../lib/operator/staffordosOperatorSession";
import { canonicalOperatorFrontendOrigin } from "../../../../../lib/operator/operatorFrontendOrigin.mjs";

export const runtime = "nodejs";

function safeReturnTo(value: string | null) {
  return validateStaffordOsOperatorReturnPath(value) || "";
}

export async function GET(request: Request) {
  try {
    const config = validateOperatorAuthConfig(operatorAuthConfigFromEnv(process.env));
    canonicalOperatorFrontendOrigin(process.env);
    const issuerLogin = new URL("/login", config.issuerBaseUrl);
    const returnTo = safeReturnTo(new URL(request.url).searchParams.get("returnTo"));
    const productionBlueprint = process.env.NODE_ENV === "development" &&
      process.env.STAFFORDOS_BLUEPRINT_PRODUCTION_OPERATOR_ENABLED === "1" &&
      process.env.STAFFORDOS_OPERATOR_FRONTEND_ORIGIN === "http://127.0.0.1:3220";
    if (productionBlueprint && returnTo !== "/operator/blueprints") {
      return NextResponse.json({ ok: false, error: "BLUEPRINT_PRODUCTION_RETURN_PATH_REJECTED" }, { status: 400 });
    }
    if (productionBlueprint) issuerLogin.searchParams.set("returnTo", "/operator/auth/blueprint-production-continuation");
    else if (returnTo) issuerLogin.searchParams.set("returnTo", returnTo);
    const binding = createStaffordOsOperatorBrowserBinding();
    issuerLogin.searchParams.set("browserChallenge", binding.challenge);
    const response = NextResponse.redirect(issuerLogin);
    response.cookies.set(STAFFORDOS_OPERATOR_BROWSER_BINDING_COOKIE, binding.verifier, browserBindingCookieOptions(config));
    return response;
  } catch {
    return NextResponse.json({ ok: false, error: "OPERATOR_AUTH_CONFIG_UNAVAILABLE" }, { status: 500 });
  }
}
