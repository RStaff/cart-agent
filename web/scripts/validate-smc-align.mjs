import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { dirname, relative, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const webRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const packageJson = JSON.parse(await readFile(resolve(webRoot, "package.json"), "utf8"));
assert.equal(typeof packageJson.main, "string", "web/package.json must declare its production entry");

const entryPath = resolve(webRoot, packageJson.main);
assert.ok(!relative(webRoot, entryPath).startsWith(".."), "production entry must remain inside web/");

const alignPath = resolve(dirname(entryPath), "smc-align.js");
const [entrySource, alignSource] = await Promise.all([
  readFile(entryPath, "utf8"),
  readFile(alignPath, "utf8"),
]);

function requireMatch(source, pattern, message) {
  if (!pattern.test(source)) throw new Error(message);
}

requireMatch(entrySource, /import\s*\{\s*installSmcAlign\s*\}\s*from\s*["']\.\/smc-align\.js["']\s*;/, `${relative(webRoot, entryPath)} must import its sibling smc-align.js installer`);
requireMatch(entrySource, /\b(?:const|let)\s+app\s*=\s*express\s*\(\s*\)\s*;/, "production entry must create the Express app");
requireMatch(entrySource, /\binstallSmcAlign\s*\(\s*app\s*\)\s*;/, "production entry must install SMC alignment on its Express app");
requireMatch(alignSource, /export\s+function\s+installSmcAlign\s*\(/, "SMC alignment module must export installSmcAlign");

const { installSmcAlign } = await import(pathToFileURL(alignPath));
const routes = [];
installSmcAlign({ get(path, handler) { routes.push({ method: "GET", path, handler }); } });

const route = routes.find((candidate) => candidate.method === "GET" && candidate.path === "/smc-align");
assert.ok(route, "SMC alignment installer must register GET /smc-align");

let statusCode;
let body;
route.handler({}, {
  status(value) { statusCode = value; return this; },
  json(value) { body = value; return this; },
});
assert.equal(statusCode, 200, "GET /smc-align must return HTTP 200");
assert.equal(body?.ok, true, "GET /smc-align must report ok: true");
assert.equal(body?.status, "aligned", "GET /smc-align must report aligned status");

console.log(`validated ${relative(webRoot, entryPath)} -> ${relative(webRoot, alignPath)} -> GET /smc-align`);
