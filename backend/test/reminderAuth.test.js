import { test } from "node:test";
import assert from "node:assert/strict";
import { generateKeyPair, SignJWT } from "jose";
import { isReminderJob } from "../src/services/reminderAuth.js";

test("reminders accept only a signed GitHub identity for the main Qshift reminder job", async () => {
  const { publicKey, privateKey } = await generateKeyPair("RS256");
  const claims = {
    repository_id: "1239355494", ref: "refs/heads/main", event_name: "schedule",
    workflow_ref: "quyetcodeweb/Qshift/.github/workflows/push-reminders.yml@refs/heads/main",
    iss: "https://token.actions.githubusercontent.com", aud: "https://qshift.vercel.app/api/personal/dispatch",
    sub: "repo:quyetcodeweb/Qshift:ref:refs/heads/main", exp: Math.floor(Date.now()/1000) + 300,
  };
  const authorize = async overrides => {
    const token = await new SignJWT({ ...claims, ...overrides }).setIssuedAt()
      .setProtectedHeader({ alg: "RS256" }).sign(privateKey);
    return isReminderJob("Bearer " + token, publicKey);
  };
  assert.ok(await authorize({}));
  assert.ok(await authorize({ event_name: "workflow_dispatch" }));
  assert.equal(await isReminderJob(undefined), false);
  for (const invalid of [{ repository_id: "other" }, { ref: "refs/heads/dev" }, { event_name: "pull_request" },
    { workflow_ref: "check.yml" }, { aud: "not-qshift" }, { iss: "other" }, { exp: 0 }]) {
    assert.equal(await authorize(invalid), false);
  }
});
