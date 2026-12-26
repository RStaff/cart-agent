import assert from "node:assert/strict";
import crypto from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import Module from "node:module";
import path from "node:path";
import test from "node:test";

const root = process.cwd();
const frontendRoot = path.join(root, "staffordos/ui/operator-frontend");
const modulePath = path.join(frontendRoot, "lib/operator/staffordosOperatorSession.ts");
const proofRoutePath = path.join(frontendRoot, "app/api/operator/careeros/beta-operations/proof/route.ts");
const requireFromFrontend = createRequire(path.join(frontendRoot, "package.json"));
const ts = requireFromFrontend("typescript");

function compileModule(source, filename) {
  const compiled = ts.transpileModule(source, {
    compilerOptions: {
      esModuleInterop: true,
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2020,
    },
  });
  const mod = new Module(filename);
  mod.filename = filename;
  mod.paths = Module._nodeModulePaths(path.dirname(filename));
  mod._compile(compiled.outputText, filename);
  return mod.exports;
}

Module._extensions[".ts"] = (module, filename) => {
  const source = readFileSync(filename, "utf8");
  const compiled = ts.transpileModule(source, {
    compilerOptions: {
      esModuleInterop: true,
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2020,
    },
  });
  module._compile(compiled.outputText, filename);
};

const auth = compileModule(readFileSync(modulePath, "utf8"), modulePath);

const {
  CAREEROS_BETA_OPERATIONS_READ_PERMISSION,
  STAFFORDOS_OPERATOR_BROWSER_BINDING_COOKIE,
  STAFFORDOS_OPERATOR_SESSION_COOKIE,
  authorizeStaffordOsOperatorRead,
  careerOsBetaOperationsProtectedProof,
  createStaffordOsOperatorBrowserBinding,
  createStaffordOsOperatorSession,
  destroyStaffordOsOperatorSession,
  operatorAuthorizationFailureBody,
  operatorAuthConfigFromEnv,
  readStaffordOsOperatorBrowserBindingCookie,
  redeemStaffordOsIssuerHandoffCode,
  resolveStaffordOsOperatorSession,
  sessionCookieOptions,
  validateStaffordOsOperatorReturnPath,
  verifyStaffordOsOperatorAssertion,
} = auth;

const keyPair = crypto.generateKeyPairSync("ed25519");
const publicKeyPem = keyPair.publicKey.export({ type: "spki", format: "pem" });
const operatorSubject = "synthetic-operator-subject";
const handoffSharedSecret = crypto.randomBytes(32).toString("base64url");
const now = new Date("2026-08-29T12:00:00.000Z");
const nowSeconds = Math.floor(now.getTime() / 1000);

function stableStringify(value) {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map((item) => stableStringify(item)).join(",")}]`;
  return `{${Object.keys(value)
    .sort()
    .filter((key) => value[key] !== undefined)
    .map((key) => `${JSON.stringify(key)}:${stableStringify(value[key])}`)
    .join(",")}}`;
}

function base64Url(input) {
  const buffer = Buffer.isBuffer(input) ? input : Buffer.from(String(input), "utf8");
  return buffer.toString("base64").replace(/=/g, "").replace(/\+/g, "-").replace(/\//g, "_");
}

function testConfig(overrides = {}) {
  return {
    issuer: "https://staffordos-operator.staffordmedia.ai",
    audience: "staffordos.operator.frontend.v1",
    allowedSubjects: [operatorSubject],
    issuerBaseUrl: "http://127.0.0.1:8787",
    handoffSharedSecret,
    publicKeyUrl: "http://127.0.0.1:8787/public-key",
    publicKeyPem,
    sessionSecret: "synthetic-session-secret-with-enough-entropy",
    sessionTtlSeconds: 300,
    cookieSecure: false,
    sessionRepository: fakeSessionRepository(),
    ...overrides,
  };
}

test("browser-bound handoff sends both credentials without following redirects", async () => {
  const binding = createStaffordOsOperatorBrowserBinding();
  const calls = [];
  const result = await redeemStaffordOsIssuerHandoffCode("synthetic-code", testConfig(), binding.verifier, async (url, init) => {
    calls.push({ url, init });
    return { ok: true, async json() { return { assertion: "synthetic.assertion.value", return_to: "/operator/blueprints" }; } };
  });
  assert.equal(result.returnTo, "/operator/blueprints");
  assert.equal(calls[0].init.redirect, "error");
  assert.equal(calls[0].init.headers["X-StaffordOS-Handoff-Secret"], handoffSharedSecret);
  assert.equal(calls[0].init.headers["X-StaffordOS-Browser-Verifier"], binding.verifier);
  assert.equal(readStaffordOsOperatorBrowserBindingCookie(`${STAFFORDOS_OPERATOR_BROWSER_BINDING_COOKIE}=${binding.verifier}`), binding.verifier);
  assert.equal(readStaffordOsOperatorBrowserBindingCookie(`${STAFFORDOS_OPERATOR_BROWSER_BINDING_COOKIE}=invalid`), "");
});

test("operator authentication return paths accept operator routes only", () => {
  assert.equal(validateStaffordOsOperatorReturnPath("/operator/blueprints"), "/operator/blueprints");
  assert.equal(validateStaffordOsOperatorReturnPath("/operator/blueprints?view=paid"), "/operator/blueprints?view=paid");
  for (const value of ["/os/blueprints", "//evil.example/operator", "https://evil.example/operator", "/career/login", "/operator/path#fragment"]) {
    assert.equal(validateStaffordOsOperatorReturnPath(value), null);
  }
});

function fakeSessionRepository() {
  const sessions = new Map();
  return {
    async createSession({ session }) {
      sessions.set(session.id, { ...session, revokedAt: null });
    },
    async resolveSession({ sessionId, config, now }) {
      const session = sessions.get(sessionId);
      if (!session || session.revokedAt || session.expiresAt <= Math.floor(now.getTime() / 1000)) return null;
      if (session.issuer !== config.issuer || session.audience !== config.audience || !config.allowedSubjects.includes(session.subject)) return null;
      return { ...session };
    },
    async revokeSession({ sessionId }) {
      const session = sessions.get(sessionId);
      if (session) session.revokedAt = new Date().toISOString();
    },
  };
}

function signAssertion(payloadOverrides = {}) {
  const header = { alg: "EdDSA", typ: "JWT", kid: "local-test-key:1" };
  const payload = {
    iss: "https://staffordos-operator.staffordmedia.ai",
    aud: "staffordos.operator.frontend.v1",
    sub: operatorSubject,
    iat: nowSeconds,
    exp: nowSeconds + 300,
    jti: crypto.randomUUID(),
    email: "synthetic-operator@example.invalid",
    name: "Synthetic Operator",
    roles: ["careeros_beta_operations_viewer"],
    permissions: [CAREEROS_BETA_OPERATIONS_READ_PERMISSION],
    ...payloadOverrides,
  };
  const signingInput = `${base64Url(stableStringify(header))}.${base64Url(stableStringify(payload))}`;
  const signature = crypto.sign(null, Buffer.from(signingInput), keyPair.privateKey);
  return `${signingInput}.${base64Url(signature)}`;
}

async function verifiedSession(overrides = {}, configOverrides = {}) {
  const config = testConfig(configOverrides);
  const assertion = signAssertion(overrides);
  const verified = verifyStaffordOsOperatorAssertion(assertion, publicKeyPem, config, now);
  return { config, verified, ...(await createStaffordOsOperatorSession(verified, config, now)) };
}

test("assertion validation accepts exact canonical issuer, audience, subject, and permission", () => {
  const verified = verifyStaffordOsOperatorAssertion(signAssertion(), publicKeyPem, testConfig(), now);

  assert.equal(verified.issuer, "https://staffordos-operator.staffordmedia.ai");
  assert.equal(verified.audience, "staffordos.operator.frontend.v1");
  assert.equal(verified.subject, operatorSubject);
  assert.deepEqual(verified.roles, ["careeros_beta_operations_viewer"]);
  assert.deepEqual(verified.permissions, [CAREEROS_BETA_OPERATIONS_READ_PERMISSION]);
});

test("assertion validation rejects wrong issuer, wrong audience, expiration, and unauthorized subject", () => {
  assert.throws(
    () => verifyStaffordOsOperatorAssertion(signAssertion({ iss: "https://issuer.example.invalid" }), publicKeyPem, testConfig(), now),
    /STAFFORDOS_ASSERTION_ISSUER_INVALID/,
  );
  assert.throws(
    () => verifyStaffordOsOperatorAssertion(signAssertion({ aud: "staffordos.other.audience" }), publicKeyPem, testConfig(), now),
    /STAFFORDOS_ASSERTION_AUDIENCE_INVALID/,
  );
  assert.throws(
    () => verifyStaffordOsOperatorAssertion(signAssertion({ exp: nowSeconds - 1 }), publicKeyPem, testConfig(), now),
    /STAFFORDOS_ASSERTION_EXPIRED/,
  );
  assert.throws(
    () => verifyStaffordOsOperatorAssertion(signAssertion({ sub: "unauthorized-subject" }), publicKeyPem, testConfig(), now),
    /STAFFORDOS_ASSERTION_SUBJECT_UNAUTHORIZED/,
  );
});

test("assertion validation rejects tampering and non-EdDSA algorithm claims", () => {
  const parts = signAssertion().split(".");
  const tamperedPayload = {
    iss: "https://staffordos-operator.staffordmedia.ai",
    aud: "staffordos.operator.frontend.v1",
    sub: "tampered-subject",
    iat: nowSeconds,
    exp: nowSeconds + 300,
    jti: crypto.randomUUID(),
    roles: ["careeros_beta_operations_viewer"],
    permissions: [CAREEROS_BETA_OPERATIONS_READ_PERMISSION],
  };
  assert.throws(
    () =>
      verifyStaffordOsOperatorAssertion(
        `${parts[0]}.${base64Url(stableStringify(tamperedPayload))}.${parts[2]}`,
        publicKeyPem,
        testConfig(),
        now,
      ),
    /STAFFORDOS_ASSERTION_SIGNATURE_INVALID/,
  );

  const wrongHeader = { alg: "HS256", typ: "JWT", kid: "local-test-key:1" };
  const payload = {
    iss: "https://staffordos-operator.staffordmedia.ai",
    aud: "staffordos.operator.frontend.v1",
    sub: operatorSubject,
    iat: nowSeconds,
    exp: nowSeconds + 300,
    jti: crypto.randomUUID(),
  };
  const signingInput = `${base64Url(stableStringify(wrongHeader))}.${base64Url(stableStringify(payload))}`;
  const signature = crypto.sign(null, Buffer.from(signingInput), keyPair.privateKey);
  assert.throws(
    () => verifyStaffordOsOperatorAssertion(`${signingInput}.${base64Url(signature)}`, publicKeyPem, testConfig(), now),
    /STAFFORDOS_ASSERTION_ALGORITHM_REJECTED/,
  );
});

test("session cookie is HttpOnly, bounded, and never stores assertion material", async () => {
  const { cookieValue, cookieOptions, session } = await verifiedSession();

  assert.equal(STAFFORDOS_OPERATOR_SESSION_COOKIE, "staffordos_operator_session");
  assert.equal(cookieOptions.httpOnly, true);
  assert.equal(cookieOptions.sameSite, "lax");
  assert.equal(cookieOptions.secure, false);
  assert.equal(cookieOptions.maxAge, 300);
  assert.equal(cookieValue.includes("StaffordOS-Operator-Assertion"), false);
  assert.equal(cookieValue.includes("."), true);
  assert.equal(session.expiresAt, nowSeconds + 300);
});

test("session TTL configuration fails safe and never exceeds eight hours", () => {
  const base = {
    STAFFORDOS_OPERATOR_JWT_ISSUER: "https://staffordos-operator.staffordmedia.ai",
    STAFFORDOS_OPERATOR_JWT_AUDIENCE: "staffordos.operator.frontend.v1",
    STAFFORDOS_OPERATOR_ALLOWED_SUBJECTS: operatorSubject,
    STAFFORDOS_OPERATOR_FRONTEND_SESSION_SECRET: "synthetic-session-secret-with-enough-entropy",
  };
  assert.equal(operatorAuthConfigFromEnv(base).sessionTtlSeconds, 300);
  assert.equal(operatorAuthConfigFromEnv({ ...base, STAFFORDOS_OPERATOR_FRONTEND_SESSION_TTL_SECONDS: "not-a-number" }).sessionTtlSeconds, 300);
  assert.equal(operatorAuthConfigFromEnv({ ...base, STAFFORDOS_OPERATOR_FRONTEND_SESSION_TTL_SECONDS: "-10" }).sessionTtlSeconds, 60);
  assert.equal(operatorAuthConfigFromEnv({ ...base, STAFFORDOS_OPERATOR_FRONTEND_SESSION_TTL_SECONDS: "999999" }).sessionTtlSeconds, 28800);
});

test("durable session uses the bounded eight-hour TTL after a short assertion", async () => {
  const config = testConfig({ sessionTtlSeconds: 8 * 60 * 60 });
  const assertion = signAssertion({ exp: nowSeconds + 300 });
  const verified = verifyStaffordOsOperatorAssertion(assertion, publicKeyPem, config, now);
  const created = await createStaffordOsOperatorSession(verified, config, now);
  assert.equal(created.session.expiresAt, nowSeconds + 8 * 60 * 60);
  assert.equal(created.cookieOptions.maxAge, 8 * 60 * 60);
  const afterAssertionExpiry = await authorizeStaffordOsOperatorRead(
    created.cookieValue,
    CAREEROS_BETA_OPERATIONS_READ_PERMISSION,
    config,
    new Date(now.getTime() + 301 * 1000),
  );
  assert.equal(afterAssertionExpiry.ok, true);
  const afterSessionExpiry = await authorizeStaffordOsOperatorRead(
    created.cookieValue,
    CAREEROS_BETA_OPERATIONS_READ_PERMISSION,
    config,
    new Date(now.getTime() + (8 * 60 * 60 + 1) * 1000),
  );
  assert.equal(afterSessionExpiry.status, 401);
});

test("same durable session survives a frontend restart with unchanged secret and repository", async () => {
  const repository = fakeSessionRepository();
  const firstConfig = testConfig({ sessionTtlSeconds: 8 * 60 * 60, sessionRepository: repository });
  const assertion = signAssertion({ exp: nowSeconds + 300 });
  const verified = verifyStaffordOsOperatorAssertion(assertion, publicKeyPem, firstConfig, now);
  const created = await createStaffordOsOperatorSession(verified, firstConfig, now);
  const restartedConfig = testConfig({ sessionTtlSeconds: 8 * 60 * 60, sessionRepository: repository });
  const restored = await authorizeStaffordOsOperatorRead(created.cookieValue, CAREEROS_BETA_OPERATIONS_READ_PERMISSION, restartedConfig, new Date(now.getTime() + 301 * 1000));
  assert.equal(restored.ok, true);
});

test("durable permission removal and operator disablement deny an existing session", async () => {
  const repository = fakeSessionRepository();
  let permissionActive = true;
  let operatorActive = true;
  const resolvingRepository = {
    ...repository,
    async resolveSession(args) {
      const session = await repository.resolveSession(args);
      if (!session || !operatorActive) return null;
      return permissionActive ? session : { ...session, permissions: [] };
    },
  };
  const config = testConfig({ sessionTtlSeconds: 8 * 60 * 60, sessionRepository: resolvingRepository });
  const verified = verifyStaffordOsOperatorAssertion(signAssertion({ exp: nowSeconds + 300 }), publicKeyPem, config, now);
  const created = await createStaffordOsOperatorSession(verified, config, now);
  permissionActive = false;
  assert.equal((await authorizeStaffordOsOperatorRead(created.cookieValue, CAREEROS_BETA_OPERATIONS_READ_PERMISSION, config, now)).status, 403);
  permissionActive = true;
  operatorActive = false;
  assert.equal((await authorizeStaffordOsOperatorRead(created.cookieValue, CAREEROS_BETA_OPERATIONS_READ_PERMISSION, config, now)).status, 401);
});

test("guard distinguishes missing, invalid, missing permission, and authorized sessions", async () => {
  const config = testConfig();

  const missing = await authorizeStaffordOsOperatorRead("", CAREEROS_BETA_OPERATIONS_READ_PERMISSION, config, now);
  assert.equal(missing.ok, false);
  assert.equal(missing.status, 401);
  assert.equal(missing.error, "OPERATOR_SESSION_MISSING");

  const invalid = await authorizeStaffordOsOperatorRead("career_p0_session_fake", CAREEROS_BETA_OPERATIONS_READ_PERMISSION, config, now);
  assert.equal(invalid.ok, false);
  assert.equal(invalid.status, 401);
  assert.equal(invalid.error, "OPERATOR_SESSION_INVALID");

  const noPermission = await verifiedSession({ permissions: [] });
  const forbidden = await authorizeStaffordOsOperatorRead(
    noPermission.cookieValue,
    CAREEROS_BETA_OPERATIONS_READ_PERMISSION,
    noPermission.config,
    now,
  );
  assert.equal(forbidden.ok, false);
  assert.equal(forbidden.status, 403);
  assert.equal(forbidden.error, "OPERATOR_PERMISSION_MISSING");

  const authorized = await verifiedSession();
  const allowed = await authorizeStaffordOsOperatorRead(
    authorized.cookieValue,
    CAREEROS_BETA_OPERATIONS_READ_PERMISSION,
    authorized.config,
    now,
  );
  assert.equal(allowed.ok, true);
  assert.equal(allowed.status, 200);
});

test("logout invalidates only the StaffordOS operator session", async () => {
  const { config, cookieValue } = await verifiedSession();

  assert.equal((await authorizeStaffordOsOperatorRead(cookieValue, CAREEROS_BETA_OPERATIONS_READ_PERMISSION, config, now)).ok, true);
  const destroyed = await destroyStaffordOsOperatorSession(cookieValue, config);
  assert.equal(destroyed.cookieOptions.maxAge, 0);
  assert.equal((await authorizeStaffordOsOperatorRead(cookieValue, CAREEROS_BETA_OPERATIONS_READ_PERMISSION, config, now)).status, 401);
});

test("durable-session contract rejects expiry and an audience/configuration mismatch", async () => {
  const created = await verifiedSession();
  const expired = await resolveStaffordOsOperatorSession(created.cookieValue, created.config, new Date("2026-08-29T12:06:00.000Z"));
  assert.equal(expired.status, 401);

  const wrongAudience = await resolveStaffordOsOperatorSession(
    created.cookieValue,
    testConfig({ sessionRepository: created.config.sessionRepository, audience: "staffordos.other.audience" }),
    now,
  );
  assert.equal(wrongAudience.status, 401);
});

test("customer CareerOS cookie alone cannot authorize StaffordOS operator reads", async () => {
  const result = await authorizeStaffordOsOperatorRead("career_p0_session_customer_only", CAREEROS_BETA_OPERATIONS_READ_PERMISSION, testConfig(), now);

  assert.equal(result.ok, false);
  assert.equal(result.status, 401);
  assert.equal(result.error, "OPERATOR_SESSION_INVALID");
});

test("protected proof returns synthetic authorization status without private CareerOS evidence", async () => {
  const { config, cookieValue } = await verifiedSession();
  const authorization = await authorizeStaffordOsOperatorRead(cookieValue, CAREEROS_BETA_OPERATIONS_READ_PERMISSION, config, now);
  assert.equal(authorization.ok, true);
  if (!authorization.ok) throw new Error("unexpected authorization failure");

  const proof = careerOsBetaOperationsProtectedProof(authorization.session);
  const body = JSON.stringify(proof);
  assert.equal(proof.ok, true);
  assert.equal(proof.authority, CAREEROS_BETA_OPERATIONS_READ_PERMISSION);
  assert.equal(proof.customerDataRead, false);
  assert.equal(proof.customerDataMutated, false);
  assert.equal(proof.privateCareerDataReturned, false);
  assert.equal(body.includes("Career Story testimony body"), false);
  assert.equal(body.includes("resume contents"), false);
  assert.equal(body.includes("invite-code"), false);
  assert.equal(body.includes("source excerpt"), false);
});

test("failure response body exposes no roles, permissions, cookies, assertions, or subject", () => {
  const body = operatorAuthorizationFailureBody({
    ok: false,
    status: 403,
    error: "OPERATOR_PERMISSION_MISSING",
  });

  assert.deepEqual(body, { ok: false, error: "OPERATOR_PERMISSION_MISSING" });
});

test("operator proof stays independent of CareerOS customer modules", () => {
  // The private beta route exists only on some branches. Always audit the
  // underlying session module and enforce the route boundary when present.
  const source = readFileSync(modulePath, "utf8");
  const file = ts.createSourceFile(modulePath, source, ts.ScriptTarget.Latest, true);
  const imports = file.statements.filter(ts.isImportDeclaration).map((item) => item.moduleSpecifier.text);
  assert.deepEqual(imports.sort(), ["./staffordosOperatorSessionRepository", "node:crypto"]);
  assert.doesNotMatch(source, /careerP0|CAREEROS_P0_COOKIE|careerOsBetaStore|CareerFact|CareerSource/i);
  for (const ext of ["ts", "js", "tsx", "jsx"]) {
    const route = proofRoutePath.replace(/\.ts$/, "." + ext);
    if (existsSync(route)) {
      const routeSource = readFileSync(route, "utf8");
      assert.match(routeSource, /authorizeStaffordOsOperatorRead/);
      assert.doesNotMatch(routeSource, /careerP0|CAREEROS_P0_COOKIE|careerOsBetaStore|CareerFact|CareerSource|resume|invite/i);
    }
  }
});

test("session option helper keeps Secure enabled for production configuration", () => {
  const options = sessionCookieOptions(testConfig({ cookieSecure: true }), 120);

  assert.equal(options.httpOnly, true);
  assert.equal(options.secure, true);
  assert.equal(options.sameSite, "lax");
  assert.equal(options.maxAge, 120);
});
