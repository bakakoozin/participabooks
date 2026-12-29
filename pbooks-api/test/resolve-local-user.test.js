import test from "node:test";
import assert from "node:assert/strict";
import { resolveLocalUser } from "../src/services/resolve-local-user.js";

const claims = { subject: "subject-1", email: "test@example.invalid", pseudo: "test", role: "user" };

test("recupere le profil cree par une requete concurrente", async () => {
  let reads = 0;
  const User = {
    findByZitadelSubject: async () => ++reads === 1 ? null : { id: 7, zitadel_subject: claims.subject },
    findUnlinkedByEmail: async () => null,
    createZitadelUser: async () => { throw Object.assign(new Error("duplicate"), { code: "ER_DUP_ENTRY" }); },
  };
  assert.deepEqual(await resolveLocalUser(User, claims), { id: 7, zitadel_subject: claims.subject, role: "user" });
});

test("refuse un rattachement concurrent vers un autre compte", async () => {
  const User = {
    findByZitadelSubject: async () => null,
    findUnlinkedByEmail: async () => ({ id: 7 }),
    attachZitadelSubject: async () => [{ affectedRows: 0 }],
  };
  await assert.rejects(resolveLocalUser(User, claims), /Impossible de rattacher/);
});

test("ne masque pas un doublon sans profil pour ce sujet", async () => {
  const duplicate = Object.assign(new Error("duplicate"), { code: "ER_DUP_ENTRY" });
  const User = {
    findByZitadelSubject: async () => null,
    findUnlinkedByEmail: async () => null,
    createZitadelUser: async () => { throw duplicate; },
  };
  await assert.rejects(resolveLocalUser(User, claims), (error) => error === duplicate);
});