import { NextResponse } from "next/server";
import {
  browserBindingCookieOptions,
  STAFFORDOS_OPERATOR_BROWSER_BINDING_COOKIE,
  STAFFORDOS_OPERATOR_SESSION_COOKIE,
  createStaffordOsOperatorSession,
  fetchStaffordOsOperatorPublicKey,
  operatorAuthConfigFromEnv,
  readStaffordOsOperatorBrowserBindingCookie,
  redeemStaffordOsIssuerHandoffCode,
  validateStaffordOsOperatorReturnPath,
  verifyStaffordOsOperatorAssertion,
} from "../../../../../lib/operator/staffordosOperatorSession";
import { canonicalOperatorFrontendOrigin, canonicalOperatorReturnLocation } from "../../../../../lib/operator/operatorFrontendOrigin.mjs";

export const runtime = "nodejs";

export async function GET(request: Request) {
  try {
    const url = new URL(request.url);
    const canonicalOrigin = canonicalOperatorFrontendOrigin(process.env);
    const code = url.searchParams.get("code") || "";
    if (!code) return NextResponse.json({ ok: false, error: "OPERATOR_HANDOFF_CODE_MISSING" }, { status: 400 });

    const config = operatorAuthConfigFromEnv(process.env);
    const browserVerifier = readStaffordOsOperatorBrowserBindingCookie(request.headers.get("cookie"));
    if (!browserVerifier) return NextResponse.json({ ok: false, error: "OPERATOR_BROWSER_BINDING_MISSING" }, { status: 401 });
    const handoff = await redeemStaffordOsIssuerHandoffCode(code, config, browserVerifier);
    const publicKeyPem = await fetchStaffordOsOperatorPublicKey(config);
    const verified = verifyStaffordOsOperatorAssertion(handoff.assertion, publicKeyPem, config);
    const { cookieValue, cookieOptions } = await createStaffordOsOperatorSession(verified, config);
    const returnTo = validateStaffordOsOperatorReturnPath(handoff.returnTo) || "/operator/cockpit";
    const target = canonicalOperatorReturnLocation(returnTo, canonicalOrigin);
    if (!target) throw new Error("OPERATOR_RETURN_PATH_INVALID");
    const response = NextResponse.redirect(target);
    response.cookies.set(STAFFORDOS_OPERATOR_SESSION_COOKIE, cookieValue, cookieOptions);
    response.cookies.set(STAFFORDOS_OPERATOR_BROWSER_BINDING_COOKIE, "", browserBindingCookieOptions(config, 0));
    return response;
  } catch {
    return NextResponse.json({ ok: false, error: "OPERATOR_ASSERTION_UNTRUSTED" }, { status: 401 });
  }
}
