import test from "node:test";
import assert from "node:assert/strict";
import { migrateOne } from "../scripts/migrate-one-user.js";

function fixture(overrides = {}) {
  const calls = [];
  const user = { id: 5, email: "test@example.invalid", pseudo: "test", password: "$2b$10$" + "A".repeat(53), role: "moderator", status: "actif", zitadel_subject: null, ...overrides };
  const db = { execute: async (sql) => sql.startsWith("SELECT COUNT") ? [[{ n: 1 }]] : [[user]] };
  const request = async (method, path, body) => {
    calls.push({ method, path, body });
    if (path === "/projects/project") return { project: { id: "project", details: { resourceOwner: "org" } } };
    if (path.endsWith("/roles/_search")) return { result: [{ key: "moderator" }] };
    if (path.startsWith("/users/_is_unique?")) return { isUnique: true };
    if (path === "/users/_search") return { result: [] };
    if (path === "/users/human/_import") return { userId: "subject", details: { resourceOwner: "org" } };
    if (path === "/users/subject/grants") return {};
    throw Error("Unexpected request");
  };
  return { calls, db, request, orgId: "org", projectId: "project", userId: "5" };
}
test("la simulation verifie le compte sans rien importer", async () => {
  const f = fixture();
  assert.deepEqual(await migrateOne({ ...f, execute: false }), { state: "eligible", localId: "5", role: "moderator" });
  assert.equal(f.calls.some((c) => c.path === "/users/human/_import"), false);
});
test("importe le hachage et conserve le role sans declarer l'adresse verifiee", async () => {
  const f = fixture();
  assert.deepEqual(await migrateOne({ ...f, execute: true }), { state: "imported", localId: "5", subject: "subject", role: "moderator" });
  const creation = f.calls.find((c) => c.path === "/users/human/_import");
  assert.equal(creation.body.hashedPassword.value, "$2b$10$" + "A".repeat(53));
  assert.equal(creation.body.email.isEmailVerified, false);
  assert.deepEqual(f.calls.find((c) => c.path === "/users/subject/grants").body, { projectId: "project", roleKeys: ["moderator"] });
});
test("ne migre jamais un compte bloque", async () => {
  const f = fixture({ status: "bloqué" });
  await assert.rejects(migrateOne({ ...f, execute: true }), /pas actif/);
  assert.equal(f.calls.some((c) => c.path === "/users/human/_import"), false);
});
test("s'arrete lorsqu'un utilisateur est deja lie", async () => {
  const f = fixture({ zitadel_subject: "linked" });
  await assert.rejects(migrateOne({ ...f, execute: true }), /deja lie/);
});
test("signale un import partiel si l'attribution du role echoue", async () => {
  const f = fixture();
  const request = async (...args) => {
    if (args[1] === "/users/subject/grants") throw Error("refuse");
    return f.request(...args);
  };
  await assert.rejects(migrateOne({ ...f, request, execute: true }), /subject.*intervention manuelle/);
});
test("accepte une adresse identique dans une autre organisation", async () => {
  const f = fixture();
  const request = async (...args) => {
    if (args[1] === "/users/_search") return { result: [
      { details: { resourceOwner: "other-org" }, human: { email: { email: "test@example.invalid" } } },
    ] };
    return f.request(...args);
  };
  assert.equal((await migrateOne({ ...f, request, execute: false })).state, "eligible");
});
test("refuse une adresse identique dans l'organisation cible", async () => {
  const f = fixture();
  const request = async (...args) => {
    if (args[1] === "/users/_search") return { result: [
      { details: { resourceOwner: "org" }, human: { email: { email: "TEST@example.invalid" } } },
    ] };
    return f.request(...args);
  };
  await assert.rejects(migrateOne({ ...f, request, execute: false }), /deja presente/);
});
test("importe avec un identifiant alternatif sans modifier l'adresse du compte", async () => {
  const f = fixture();
  await migrateOne({ ...f, execute: true, alternateUsername: true });
  const creation = f.calls.find((c) => c.path === "/users/human/_import");
  assert.equal(creation.body.userName, "participabooks-project-5");
  assert.equal(creation.body.email.email, "test@example.invalid");
});