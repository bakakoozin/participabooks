import test from "node:test";
import assert from "node:assert/strict";
import { getProjectRoles, setProjectRole } from "../src/services/zitadel.service.js";

test("affiche les roles du projet et modifie uniquement le grant concerne", async (t) => {
  const previousFetch = globalThis.fetch;
  const previousProject = process.env.ZITADEL_PROJECT_ID;
  const previousIssuer = process.env.ZITADEL_ISSUER;
  process.env.ZITADEL_PROJECT_ID = "project";
  process.env.ZITADEL_ISSUER = "https://zitadel.test";
  t.after(() => {
    globalThis.fetch = previousFetch;
    if (previousProject === undefined) delete process.env.ZITADEL_PROJECT_ID;
    else process.env.ZITADEL_PROJECT_ID = previousProject;
    if (previousIssuer === undefined) delete process.env.ZITADEL_ISSUER;
    else process.env.ZITADEL_ISSUER = previousIssuer;
  });
  const calls = [];
  globalThis.fetch = async (url, options = {}) => {
    calls.push({ url, options });
    let body = {};
    if (url.endsWith("/oauth/v2/token")) body = { access_token: "mock" };
    else if (url.endsWith("/users/grants/_search")) body = { result: [
      { id: "grant", userId: "subject", projectId: "project", roleKeys: ["user", "other"] },
      { id: "unrelated", userId: "subject", projectId: "other-project", roleKeys: ["admin"] },
      { id: "another-user", userId: "different", projectId: "project", roleKeys: ["admin"] },
    ] };
    else if (!url.endsWith("/users/subject/grants/grant")) throw Error("Unexpected request");
    return { ok: true, status: 200, json: async () => body };
  };
  assert.deepEqual(await getProjectRoles(["subject"]), { subject: "user" });
  await setProjectRole("subject", "moderator");
  const search = calls.find(({ url }) => url.endsWith("/users/grants/_search"));
  assert.deepEqual(JSON.parse(search.options.body).queries, [
    { projectIdQuery: { projectId: "project" } },
  ]);
  const update = calls.find(({ url }) => url.endsWith("/users/subject/grants/grant"));
  assert.equal(update.options.method, "PUT");
  assert.deepEqual(JSON.parse(update.options.body), { roleKeys: ["other", "moderator"] });
  assert.equal(calls.some(({ options }) => options.method === "DELETE"), false);
});