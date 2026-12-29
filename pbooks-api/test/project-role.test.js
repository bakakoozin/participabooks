import test from "node:test";
import assert from "node:assert/strict";
import { getProjectRole } from "../src/services/project-role.js";

test("lit le role du projet attendu et privilegie le plus eleve", () => {
  const profile = { "urn:zitadel:iam:org:project:42:roles": { user: {}, moderator: {} } };
  assert.equal(getProjectRole(profile, "42"), "moderator");
});
test("ignore les roles des autres projets", () => {
  const profile = { "urn:zitadel:iam:org:project:other:roles": { admin: {} } };
  assert.equal(getProjectRole(profile, "42"), "user");
});
test("respecte une revendication explicitement configuree", () => {
  assert.equal(getProjectRole({ configured: { admin: {} } }, "42", "configured"), "admin");
});