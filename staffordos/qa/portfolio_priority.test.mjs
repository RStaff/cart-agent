import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
import { evaluateMission002ShopifixerReadiness } from "./evaluate_mission_002_shopifixer_execution_readiness_v1.mjs";

const root = fileURLToPath(new URL("../../", import.meta.url));
const registryPath = "staffordos/authority/authority_registry_v1.json";
const registry = JSON.parse(readFileSync(join(root, registryPath), "utf8"));

test("portfolio priority and merchant readiness are distinct", () => {
  assert.equal(registry.next_required_phase, "BLUEPRINT_FIRST_PAID_FULFILLMENT");
  const result = evaluateMission002ShopifixerReadiness();
  assert.equal(result.status, "GO");
  assert.equal(result.next_payment_phase, "S2H_CONTROLLED_REAL_PAYMENT_VALIDATION");
  assert.equal(result.payment_activity_permitted, false);
  assert.equal(result.payment_phase_requires_separate_authority, true);
});

test("registry rejects a merchant override, missing S2H or missing approval", (t) => {
  const cwd = mkdtempSync(join(tmpdir(), "staffordos-priority-"));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  mkdirSync(dirname(join(cwd, registryPath)), { recursive: true });
  writeFileSync(join(cwd, registry.portfolio_roadmap), readFileSync(join(root, registry.portfolio_roadmap)));
  function validate(overrides) {
    writeFileSync(join(cwd, registryPath), JSON.stringify({ ...registry, ...overrides }));
    const run = spawnSync(process.execPath, [join(root, "staffordos/authority/validate_authority_registry_v1.mjs")], { cwd, encoding: "utf8" });
    const result = JSON.parse(run.stdout);
    assert.equal(run.status, result.failures.length ? 1 : 0);
    return result.failures;
  }
  assert.deepEqual(validate({}), []);
  assert.deepEqual(validate({ next_required_phase: registry.product_payment_phases.ShopiFixer }), ["portfolio_priority_must_be_blueprint_first"]);
  assert.deepEqual(validate({ product_payment_phases: {} }), ["shopifixer_requires_s2h"]);
  assert.deepEqual(validate({ separate_authority_required: [] }), ["real_payment_requires_separate_authority"]);
});
