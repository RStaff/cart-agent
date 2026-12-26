export const BLUEPRINT_PRODUCTION_CONTINUATION_PATH = "/operator/auth/blueprint-production-continuation";
export const BLUEPRINT_PRODUCTION_TARGET = "http://127.0.0.1:3220/operator/blueprints";
export const BLUEPRINT_PRODUCTION_CAPABILITY_URL = "http://127.0.0.1:3220/api/operator/auth/blueprint-production-capability";
export const BLUEPRINT_PRODUCTION_CAPABILITY_HEADER = "staffordos-blueprint-production-v1";

function continuationRuntimeEnabled(env) {
  return env.NODE_ENV === "development" &&
    String(env.STAFFORDOS_BLUEPRINT_PRODUCTION_AUTH_CONTINUATION_ENABLED || "") === "1" &&
    String(env.STAFFORDOS_OPERATOR_FRONTEND_ORIGIN || "") === "http://127.0.0.1:3000";
}

export async function resolveBlueprintProductionContinuation({ requestUrl, env = process.env, authorize, fetchCapability }) {
  if (!continuationRuntimeEnabled(env)) return { ok: false, status: 404, error: "BLUEPRINT_PRODUCTION_CONTINUATION_DISABLED" };
  let url;
  try { url = new URL(requestUrl); } catch { return { ok: false, status: 400, error: "BLUEPRINT_PRODUCTION_CONTINUATION_INVALID" }; }
  if (!["http://127.0.0.1:3000", "http://localhost:3000"].includes(url.origin) || url.pathname !== BLUEPRINT_PRODUCTION_CONTINUATION_PATH || url.search || url.hash) {
    return { ok: false, status: 400, error: "BLUEPRINT_PRODUCTION_CONTINUATION_DESTINATION_INVALID" };
  }
  if (typeof authorize !== "function" || typeof fetchCapability !== "function") throw new Error("BLUEPRINT_PRODUCTION_CONTINUATION_DEPENDENCIES_REQUIRED");
  const authorization = await authorize();
  if (!authorization.ok) return authorization;
  let capability;
  try { capability = await fetchCapability(); } catch { return { ok: false, status: 503, error: "BLUEPRINT_PRODUCTION_CONTINUATION_UNAVAILABLE" }; }
  if (capability.status !== 204 || capability.header !== BLUEPRINT_PRODUCTION_CAPABILITY_HEADER) {
    return { ok: false, status: 503, error: "BLUEPRINT_PRODUCTION_CONTINUATION_UNAVAILABLE" };
  }
  return { ok: true, status: 307, location: BLUEPRINT_PRODUCTION_TARGET };
}
