import assert from "node:assert/strict";
import { once } from "node:events";
import test from "node:test";
import { createFullApplication } from "../server/app.js";
import { inviteFirstAdministrator } from "../server/first-admin.js";
import { emailDeliveryReady, sendAccountEmail } from "../server/mailer.js";
import { LocalStore } from "../server/storage.js";

test("first administrator verifies their inbox and chooses a password with a single-use link", async (t) => {
  const db = new LocalStore(":memory:");
  t.after(() => db.close());
  process.env.FIRST_ADMIN_EMAIL = "first-admin@example.test";
  process.env.PUBLIC_APP_URL = "https://varsityvault.example.test";
  let invite;
  assert.equal(
    await inviteFirstAdministrator(db, async (message) => {
      invite = message;
    }),
    true,
  );
  assert.equal(invite.to, "first-admin@example.test");
  assert.equal(
    await inviteFirstAdministrator(db, () => assert.fail("duplicate email")),
    false,
  );
  const invitation = new URL(invite.text.match(/https:[^\s]+/)[0]);
  assert.equal(invitation.pathname, "/reset-password.html");
  assert.equal(invitation.origin, process.env.PUBLIC_APP_URL);
  const token = invitation.searchParams.get("token");
  const server = createFullApplication(db, { sendEmail: () => {} }).listen(
    0,
    "127.0.0.1",
  );
  await once(server, "listening");
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const base = `http://127.0.0.1:${server.address().port}`;
  const post = (path, body) =>
    fetch(base + path, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });
  const password = "Integration test password";
  const body = { token, password, confirmPassword: password };
  assert.equal(
    (await post("/api/auth/password-reset/complete", body)).status,
    200,
  );
  assert.equal(
    (await post("/api/auth/password-reset/complete", body)).status,
    400,
  );
  const login = await post("/api/auth/login", {
    username: invite.to,
    password,
  });
  assert.equal(login.status, 200);
  assert.equal((await login.json()).user.role, "admin");
  assert.equal((await post("/api/auth/register", {})).status, 403);
  assert.equal((await post("/api/documents", {})).status, 403);
  assert.equal((await post("/api/prospectuses", {})).status, 403);
});

test("Brevo transport sends account email over HTTPS and surfaces provider rejection", async (t) => {
  process.env.PUBLIC_APP_URL = "https://varsityvault.example.test";
  process.env.EMAIL_MODE = "brevo";
  process.env.BREVO_FROM = "sender@example.test";
  delete process.env.BREVO_API_KEY;
  assert.equal(emailDeliveryReady(), false);
  process.env.BREVO_API_KEY = "fake-test-key";
  assert.equal(emailDeliveryReady(), true);
  const mock = t.mock.method(globalThis, "fetch", async (url, options) => {
    assert.equal(url, "https://api.brevo.com/v3/smtp/email");
    assert.equal(options.headers["api-key"], "fake-test-key");
    assert.equal(JSON.parse(options.body).sender?.email, "sender@example.test");
    assert.deepEqual(JSON.parse(options.body).to, [
      { email: "recipient@example.test" },
    ]);
    return new Response("{}", { status: 201 });
  });
  const message = {
    to: "recipient@example.test",
    subject: "Test",
    text: "Test message",
  };
  await sendAccountEmail(message);
  assert.equal(mock.mock.callCount(), 1);
  mock.mock.mockImplementation(async () => new Response("{}", { status: 403 }));
  await assert.rejects(sendAccountEmail(message), { code: "BREVO_403" });
});
