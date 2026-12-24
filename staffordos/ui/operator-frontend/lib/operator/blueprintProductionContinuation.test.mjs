import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import {
  BLUEPRINT_PRODUCTION_CAPABILITY_HEADER,
  BLUEPRINT_PRODUCTION_TARGET,
  resolveBlueprintProductionContinuation,
} from "./blueprintProductionContinuation.mjs";

const env = {
  NODE_ENV: "development",
  STAFFORDOS_BLUEPRINT_PRODUCTION_AUTH_CONTINUATION_ENABLED: "1",
  STAFFORDOS_OPERATOR_FRONTEND_ORIGIN: "http://127.0.0.1:3000",
};
const capability = async () => ({ status: 204, header: BLUEPRINT_PRODUCTION_CAPABILITY_HEADER });

test("production continuation requires revenue authorization and an exact capability", async () => {
  const accepted = await resolveBlueprintProductionContinuation({ requestUrl: "http://127.0.0.1:3000/operator/auth/blueprint-production-continuation", env, authorize: async () => ({ ok: true, status: 200 }), fetchCapability: capability });
  assert.deepEqual(accepted, { ok: true, status: 307, location: BLUEPRINT_PRODUCTION_TARGET });
  const forbidden = await resolveBlueprintProductionContinuation({ requestUrl: "http://127.0.0.1:3000/operator/auth/blueprint-production-continuation", env, authorize: async () => ({ ok: false, status: 403, error: "OPERATOR_PERMISSION_MISSING" }), fetchCapability: capability });
  assert.equal(forbidden.status, 403);
  const unavailable = await resolveBlueprintProductionContinuation({ requestUrl: "http://127.0.0.1:3000/operator/auth/blueprint-production-continuation", env, authorize: async () => ({ ok: true, status: 200 }), fetchCapability: async () => ({ status: 204, header: "wrong" }) });
  assert.equal(unavailable.status, 503);
});

test("production continuation rejects unsafe destinations and disabled runtimes", async () => {
  for (const requestUrl of ["http://127.0.0.1:3000/operator/auth/blueprint-production-continuation?next=http://evil.test", "http://evil.test/operator/auth/blueprint-production-continuation", "http://127.0.0.1:3000/operator/blueprints"]) {
    const result = await resolveBlueprintProductionContinuation({ requestUrl, env, authorize: async () => ({ ok: true }), fetchCapability: capability });
    assert.equal(result.status, 400);
  }
  const disabled = await resolveBlueprintProductionContinuation({ requestUrl: "http://127.0.0.1:3000/operator/auth/blueprint-production-continuation", env: { ...env, NODE_ENV: "production" }, authorize: async () => ({ ok: true }), fetchCapability: capability });
  assert.equal(disabled.status, 404);
});

test("production login, environment label, and launcher remain Blueprint-only", () => {
  const login = fs.readFileSync(new URL("../../app/api/operator/auth/login/route.ts", import.meta.url), "utf8");
  const layout = fs.readFileSync(new URL("../../app/operator/layout.tsx", import.meta.url), "utf8");
  const shell = fs.readFileSync(new URL("../../components/operator/OperatorShell.tsx", import.meta.url), "utf8");
  const launcher = fs.readFileSync(new URL("../../scripts/start-blueprint-production-operator-cycle.zsh", import.meta.url), "utf8");
  const server = fs.readFileSync(new URL("../../server.mjs", import.meta.url), "utf8");
  assert.match(login, /returnTo !== "\/operator\/blueprints"/);
  assert.match(login, /\/operator\/auth\/blueprint-production-continuation/);
  assert.doesNotMatch(login, /searchParams\.get\("destination"\)/);
  assert.match(layout, /PRODUCTION BLUEPRINT DATA/);
  assert.match(shell, /operatorProductionEnvironment/);
  assert.match(launcher, /STAFFORDOS_LOCAL_OPERATOR_BUNDLER=webpack/);
  assert.match(launcher, /exec "\$node_bin" server\.mjs/);
  assert.match(launcher, /BLUEPRINT_PRODUCTION_SHARED_DEPENDENCIES_UNAVAILABLE/);
  assert.match(server, /runWithLocalTransportProof/);
  assert.match(server, /bundler === "webpack" \? \{ webpack: true \}/);
  assert.doesNotMatch(launcher, /MY_JOB|my-job|professional_my_job/);
});
