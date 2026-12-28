import test from "node:test";
import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { once } from "node:events";
import { readFile } from "node:fs/promises";
import { LocalStore } from "../server/storage.js";
import { createFullApplication } from "../server/app.js";
import { seedLookups } from "../server/seed.js";
import { passwordHash, digest } from "../server/security.js";
import { currentTotp } from "../server/mfa.js";
import { issueAccountToken } from "../server/account-email.js";

const PASSWORD = "Isolated admin password 2026!";
const NEW_PASSWORD = "Isolated changed password 2026!";
const RESET_PASSWORD = "Isolated reset password 2026!";
async function fixture(t) {
  process.env.SECURITY_ENCRYPTION_KEY = randomBytes(32).toString("base64");
  const db = new LocalStore(":memory:");
  t.after(() => db.close());
  await seedLookups(db, { development: true });
  const school = (await db.list("SCHOOLS"))[0];
  const createAccount = async (type = "A") => {
    const email = randomUUID() + "@example.test";
    const p = await db.createPerson(
      {
        FIRST_NAME: "Isolated",
        LAST_NAME: "Fixture",
        EMAIL: email,
        USERNAME: email,
      },
      { type, schoolId: school.SCHOOL_ID },
    );
    const accountId = randomUUID();
    await db.insert("security.Accounts", {
      ACCOUNT_ID: accountId,
      PERSON_ID: p.PERSON_ID,
      USERNAME: email,
      DISABLED: 0,
      PASSWORD_HASH: await passwordHash(PASSWORD),
    });
    await db.insert("security.EmailVerifications", {
      PERSON_ID: p.PERSON_ID,
      VERIFIED_AT: new Date().toISOString(),
    });
    return { id: p.PERSON_ID, accountId, email };
  };
  const server = createFullApplication(db, {
    sendEmail: () => assert.fail("No real email in this test"),
  }).listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => new Promise((r) => server.close(r)));
  const base = "http://127.0.0.1:" + server.address().port;
  const get = (path, session) =>
    fetch(base + path, { headers: session ? { cookie: session.cookie } : {} });
  const post = (path, body, session) =>
    fetch(base + path, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        ...(session
          ? {
              cookie: session.cookie,
              ...(session.csrf ? { "x-csrf-token": session.csrf } : {}),
            }
          : {}),
      },
      body: JSON.stringify(body),
    });
  const cookie = (response, name) => {
    const value = response.headers
      .getSetCookie()
      .find((v) => v.startsWith(name + "="));
    assert.ok(value, "Expected " + name + " cookie");
    return value.split(";")[0];
  };
  const sessionFrom = async (response) => {
    assert.equal(response.status, 200, await response.clone().text());
    const body = await response.json();
    assert.ok(body.csrf);
    return { cookie: cookie(response, "vv_session"), csrf: body.csrf, body };
  };
  const login = (acct, password = PASSWORD) =>
    post("/api/auth/login", { username: acct.email, password });
  const challenge = async (acct, password = PASSWORD) => {
    const response = await login(acct, password);
    assert.equal(response.status, 200, await response.clone().text());
    assert.deepEqual(await response.json(), { mfaRequired: true });
    assert.ok(
      response.headers
        .getSetCookie()
        .some((v) => v.startsWith("vv_session=;") && v.includes("Max-Age=0")),
    );
    return { cookie: cookie(response, "vv_mfa_challenge") };
  };
  const verify = (c, code) => post("/api/auth/mfa/verify", { code }, c);
  return {
    db,
    createAccount,
    get,
    post,
    sessionFrom,
    login,
    challenge,
    verify,
  };
}

test("administrator MFA enrolment failures commit, lockout persists, and wrong passwords are bounded", async (t) => {
  const f = await fixture(t),
    a = await f.createAccount();
  const session = await f.sessionFrom(await f.login(a));
  const setup = await f.post(
    "/api/me/mfa/setup",
    { currentPassword: PASSWORD },
    session,
  );
  assert.equal(setup.status, 200);
  const issued = await setup.json();
  assert.equal(typeof issued.secret, "string");
  const factor = () => f.db.list("security.Mfa", { PERSON_ID: a.id });
  assert.notEqual((await factor())[0].SECRET_CIPHERTEXT, issued.secret);
  assert.equal((await f.get("/api/me", session)).status, 200);
  assert.equal(
    (await factor()).length,
    1,
    "read-only account inspection must preserve enrolment",
  );
  for (let failures = 1; failures <= 5; failures++) {
    const response = await f.post(
      "/api/me/mfa/confirm",
      { code: "not-a-code" },
      session,
    );
    assert.equal(response.status, 400);
    if (failures < 5)
      assert.equal((await factor())[0].SETUP_FAILURES, failures);
    else {
      assert.equal((await factor()).length, 0);
      assert.match((await response.json()).error, /Start MFA setup again/);
    }
  }
  assert.equal(
    await f.db.count("security.Audit", {
      EVENT: "admin.mfa.setup.locked",
      PERSON_ID: a.id,
    }),
    1,
  );
  assert.equal(
    (
      await f.post(
        "/api/me/mfa/confirm",
        { code: currentTotp(issued.secret) },
        session,
      )
    ).status,
    429,
  );
  const limits = await f.db.list("security.LoginAttempts");
  assert.ok(limits.some((r) => r.FAILURES >= 6 && r.BLOCKED_UNTIL));
  for (let i = 0; i < 5; i++)
    assert.equal(
      (
        await f.post(
          "/api/me/mfa/setup",
          { currentPassword: "wrong password" },
          session,
        )
      ).status,
      400,
    );
  assert.equal(
    (await f.post("/api/me/mfa/setup", { currentPassword: PASSWORD }, session))
      .status,
    429,
  );
  for (let i = 0; i < 5; i++)
    assert.equal(
      (
        await f.post(
          "/api/me/password",
          { currentPassword: "wrong password", newPassword: NEW_PASSWORD },
          session,
        )
      ).status,
      400,
    );
  assert.equal(
    (
      await f.post(
        "/api/me/password",
        { currentPassword: PASSWORD, newPassword: NEW_PASSWORD },
        session,
      )
    ).status,
    429,
  );
  const learner = await f.createAccount("L");
  const learnerSession = await f.sessionFrom(await f.login(learner));
  assert.equal(
    (
      await f.post(
        "/api/me/mfa/setup",
        { currentPassword: PASSWORD },
        learnerSession,
      )
    ).status,
    403,
  );
});

test("MFA challenge, one-time recovery, and session/challenge revocation follow account changes", async (t) => {
  const f = await fixture(t),
    a = await f.createAccount(),
    manager = await f.createAccount();
  const oldSession = await f.sessionFrom(await f.login(a));
  const managerSession = await f.sessionFrom(await f.login(manager));
  const setup = await f.post(
    "/api/me/mfa/setup",
    { currentPassword: PASSWORD },
    oldSession,
  );
  assert.equal(setup.status, 200);
  const { secret } = await setup.json(),
    usedTotp = currentTotp(secret);
  const confirmation = await f.sessionFrom(
    await f.post("/api/me/mfa/confirm", { code: usedTotp }, oldSession),
  );
  const recovery = confirmation.body.recoveryCodes;
  assert.equal(recovery.length, 10);
  assert.equal((await f.get("/api/me", oldSession)).status, 401);
  assert.equal((await f.get("/api/me", confirmation)).status, 200);
  const factor = async () =>
    (await f.db.list("security.Mfa", { PERSON_ID: a.id }))[0];
  const stored = await factor();
  assert.equal(stored.ENABLED, 1);
  assert.notEqual(stored.SECRET_CIPHERTEXT, secret);
  assert.ok(
    JSON.parse(stored.RECOVERY_HASHES).includes(
      digest(recovery[0].replaceAll("-", "").toLowerCase()),
    ),
  );
  assert.ok(!stored.RECOVERY_HASHES.includes(recovery[0]));
  const challenge = await f.challenge(a);
  assert.equal((await f.get("/api/me", challenge)).status, 401);
  assert.equal(
    (await f.verify(challenge, usedTotp)).status,
    401,
    "TOTP step cannot replay",
  );
  const passed = await f.verify(challenge, recovery[0]);
  assert.ok(
    passed.headers
      .getSetCookie()
      .some(
        (v) => v.startsWith("vv_mfa_challenge=;") && v.includes("Max-Age=0"),
      ),
  );
  const authenticated = await f.sessionFrom(passed);
  assert.equal(authenticated.body.user.role, "admin");
  assert.equal((await f.get("/api/me", authenticated)).status, 200);
  assert.equal(JSON.parse((await factor()).RECOVERY_HASHES).length, 9);
  assert.equal(
    (await f.verify(challenge, recovery[1])).status,
    401,
    "completed challenge cannot replay",
  );
  const pending = await f.challenge(a);
  assert.equal(
    (await f.verify(pending, recovery[0])).status,
    401,
    "one-time recovery code cannot replay",
  );
  assert.equal(
    (
      await f.post(
        "/api/me/password",
        { currentPassword: PASSWORD, newPassword: NEW_PASSWORD },
        authenticated,
      )
    ).status,
    200,
  );
  assert.equal(await f.db.count("security.Sessions", { PERSON_ID: a.id }), 0);
  assert.equal(
    await f.db.count("security.MfaChallenges", { PERSON_ID: a.id }),
    0,
  );
  assert.equal((await f.verify(pending, recovery[1])).status, 401);
  assert.equal(
    JSON.parse((await factor()).RECOVERY_HASHES).length,
    9,
    "stale challenge cannot consume recovery code",
  );
  assert.equal((await f.login(a, PASSWORD)).status, 401);
  const afterChange = await f.challenge(a, NEW_PASSWORD);
  const changedSession = await f.sessionFrom(
    await f.verify(afterChange, recovery[1]),
  );
  const resetPending = await f.challenge(a, NEW_PASSWORD);
  const resetToken = await issueAccountToken(f.db, a.id, "password-reset", 20);
  assert.equal(
    (
      await f.post("/api/auth/password-reset/complete", {
        token: resetToken,
        password: RESET_PASSWORD,
        confirmPassword: RESET_PASSWORD,
      })
    ).status,
    200,
  );
  assert.equal((await f.get("/api/me", changedSession)).status, 401);
  assert.equal((await f.verify(resetPending, recovery[2])).status, 401);
  assert.equal(
    await f.db.count("security.MfaChallenges", { PERSON_ID: a.id }),
    0,
  );
  assert.equal((await factor()).ENABLED, 1, "password reset must preserve MFA");
  const disablePending = await f.challenge(a, RESET_PASSWORD);
  assert.equal(
    (
      await f.post(
        "/api/admin/accounts/" + a.accountId + "/disable",
        {},
        managerSession,
      )
    ).status,
    200,
  );
  assert.equal(
    await f.db.count("security.MfaChallenges", { PERSON_ID: a.id }),
    0,
  );
  assert.equal(
    (
      await f.post(
        "/api/admin/accounts/" + a.accountId + "/enable",
        {},
        managerSession,
      )
    ).status,
    200,
  );
  assert.equal((await f.verify(disablePending, recovery[2])).status, 401);
  // Defensive boundary for a stale legacy challenge when account state changed out of band.
  const stale = await f.challenge(a, RESET_PASSWORD);
  await f.db.update(
    "security.Accounts",
    { ACCOUNT_ID: a.accountId },
    { DISABLED: 1 },
  );
  assert.equal((await f.verify(stale, recovery[2])).status, 401);
  assert.equal(
    await f.db.count("security.MfaChallenges", { PERSON_ID: a.id }),
    0,
  );
  await f.db.update(
    "security.Accounts",
    { ACCOUNT_ID: a.accountId },
    { DISABLED: 0 },
  );
  const finalChallenge = await f.challenge(a, RESET_PASSWORD);
  for (let i = 1; i <= 5; i++) {
    assert.equal((await f.verify(finalChallenge, "invalid-code")).status, 401);
    if (i < 5)
      assert.equal(
        (await f.db.list("security.MfaChallenges", { PERSON_ID: a.id }))[0]
          .FAILURES,
        i,
      );
  }
  assert.equal(
    await f.db.count("security.MfaChallenges", { PERSON_ID: a.id }),
    0,
  );
  assert.equal((await f.verify(finalChallenge, recovery[2])).status, 401);
  const logs = await f.db.list("security.Audit", { PERSON_ID: a.id });
  assert.ok(
    logs.every(
      (row) =>
        !row.DETAIL.includes(secret) &&
        recovery.every((code) => !row.DETAIL.includes(code)),
    ),
  );
});

test("authentication and personal-data forms use POST fallback, never default query-string submission", async () => {
  for (const path of [
    "public/account-recovery.html",
    "public/reset-password.html",
    "public/mfa-setup.html",
    "public/mfa-challenge.html",
    "public/assets/js/full.js",
  ]) {
    const content = await readFile(
      new URL("../" + path, import.meta.url),
      "utf8",
    );
    const forms = content.match(/<form\b[^>]*>/g) || [];
    assert.ok(forms.length, path);
    assert.ok(
      forms.every((form) => /method="post"/.test(form)),
      path,
    );
  }
});
