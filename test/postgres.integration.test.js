import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { once } from "node:events";
import test from "node:test";
import { createFullApplication } from "../server/app.js";
import { initializePostgres } from "../server/db/initialize.js";
import { ensureReferenceData } from "../server/reference-data.js";
import { seedSampleData } from "../server/sample-fixture.js";
import { PostgresStore } from "../server/storage.js";

const url = process.env.TEST_DATABASE_URL;
test(
  "PostgreSQL catalogue, authenticated workflows and disabled public writes",
  { skip: !url },
  async (t) => {
    assert.match(new URL(url).pathname, /_test$/);
    process.env.DATABASE_URL = url;
    process.env.PUBLIC_REGISTRATION_ENABLED = "false";
    process.env.DOCUMENT_UPLOADS_ENABLED = "false";
    process.env.SECURITY_ENCRYPTION_KEY = randomBytes(32).toString("base64");
    const store = await PostgresStore.open();
    t.after(() => store.close());
    await initializePostgres(store);
    await initializePostgres(store);
    await ensureReferenceData(store);

    const server = createFullApplication(store, { secureCookies: true }).listen(
      0,
      "127.0.0.1",
    );
    await once(server, "listening");
    t.after(() => new Promise((resolve) => server.close(resolve)));
    const base = `http://127.0.0.1:${server.address().port}`;
    async function get(path, cookie) {
      return fetch(base + path, { headers: cookie ? { cookie } : {} });
    }
    async function post(path, body, headers = {}) {
      return fetch(base + path, {
        method: "POST",
        headers: { "content-type": "application/json", ...headers },
        body: typeof body === "string" ? body : JSON.stringify(body),
      });
    }

    await t.test(
      "serves the landing page and the PostgreSQL-backed directory",
      async () => {
        assert.match(await (await get("/")).text(), /Varsity Vault/);
        const health = await (await get("/api/health")).json();
        assert.equal(health.database, "PostgreSQL");
        const directory = await (await get("/api/universities")).json();
        assert.ok(directory.count >= 26);
        assert.ok(
          directory.universities.some(
            (university) => university.name === "University of Pretoria",
          ),
        );
        assert.equal(
          await store.count("security.Policies", { UNI_QUAL_ID: null }),
          0,
        );
        assert.ok((await store.count("security.Policies")) >= 260);
      },
    );

    await t.test(
      "rejects public registration and both upload routes before parsing request bodies",
      async () => {
        const config = await (await get("/api/public-config")).json();
        assert.equal(config.publicRegistration, false);
        assert.equal(config.documentUploads, false);
        assert.equal((await get("/api/registration-schools")).status, 403);
        assert.equal((await get("/api/me")).status, 401);
        for (const path of [
          "/api/auth/register",
          "/api/documents",
          "/api/prospectuses",
        ])
          assert.equal((await post(path, "invalid JSON")).status, 403, path);
      },
    );

    const password = randomBytes(20).toString("hex");
    const fixture = await seedSampleData(store, { password });
    for (const role of ["learner", "teacher", "representative", "admin"]) {
      await t.test(
        `authenticates the ${role} and loads their dashboard`,
        async () => {
          const account = fixture.accounts.find(
            (candidate) =>
              candidate.role === role &&
              (role !== "learner" ||
                fixture.seededApplications.some(
                  ({ learner }) => learner === candidate.key,
                )),
          );
          assert.ok(account);
          const login = await post("/api/auth/login", {
            username: account.email,
            password,
          });
          assert.equal(login.status, 200, await login.clone().text());
          const cookie = login.headers.get("set-cookie");
          assert.match(cookie, /HttpOnly; SameSite=Strict; .*Secure/);
          const sessionCookie = cookie.split(";")[0];
          const session = await (await get("/api/me", sessionCookie)).json();
          assert.equal(session.user.role, role);
          const dashboard = await get("/api/dashboard/summary", sessionCookie);
          assert.equal(dashboard.status, 200, await dashboard.clone().text());
          const applications = await get("/api/applications", sessionCookie);
          assert.equal(
            applications.status,
            200,
            await applications.clone().text(),
          );
          assert.ok((await applications.json()).applications.length);
          const forbidden = await post(
            "/api/auth/logout",
            {},
            { cookie: sessionCookie },
          );
          assert.equal(forbidden.status, 403);
          const logout = await post(
            "/api/auth/logout",
            {},
            {
              cookie: sessionCookie,
              "x-csrf-token": session.csrf,
            },
          );
          assert.equal(logout.status, 200);
          assert.equal((await get("/api/me", sessionCookie)).status, 401);
        },
      );
    }
  },
);
