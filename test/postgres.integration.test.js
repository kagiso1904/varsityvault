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
        const landing = await get("/");
        assert.match(await landing.text(), /Varsity Vault/);
        assert.equal(landing.headers.get("cache-control"), "no-store");
        const icon = await get("/assets/icons/lucide.min.js");
        assert.equal(
          icon.headers.get("cache-control"),
          "public, max-age=300, must-revalidate",
        );
        assert.ok((await icon.arrayBuffer()).byteLength < 12000);
        const hero = await get("/assets/images/campus-hero-mobile.webp");
        assert.equal(hero.headers.get("content-type"), "image/webp");
        assert.ok((await hero.arrayBuffer()).byteLength < 100000);
        assert.equal(
          (await get("/api/public-config")).headers.get("cache-control"),
          "no-store",
        );
        assert.equal(
          (await get("/api/me")).headers.get("cache-control"),
          "no-store",
        );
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
        assert.equal((await get("/api/catalog")).status, 401);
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
          if (role === "learner") {
            const catalogue = await (
              await get("/api/offerings", sessionCookie)
            ).json();
            const projected = catalogue.offerings
              .filter(
                (o) => o.config.calendarBasis === "configured_intake_window",
              )
              .slice(0, 2);
            assert.equal(projected.length, 2);
            const academic = await (
              await get("/api/catalog", sessionCookie)
            ).json();
            const exam = academic.examTypes.find(
              (e) => e.EXAM_TYPE_NAME === "Grade 11 Final",
            );
            const comparison = await get(
              "/api/offerings/compare?" +
                new URLSearchParams({
                  examTypeId: String(exam.EXAM_TYPE_ID),
                  offeringIds: projected.map((o) => o.UNI_QUAL_ID).join(","),
                }),
              sessionCookie,
            );
            assert.equal(
              comparison.status,
              200,
              await comparison.clone().text(),
            );
            const results = await comparison.json();
            assert.equal(results.comparisons.length, 2);
            assert.ok(
              results.comparisons.every(
                (result) =>
                  !result.eligible &&
                  Array.isArray(result.missingDocuments) &&
                  Array.isArray(result.unverifiedDocuments),
              ),
            );
            const uct = catalogue.offerings
              .filter((o) => o.university === "University of Cape Town")
              .slice(0, 2);
            assert.equal(uct.length, 2);
            const uctComparison = await get(
              "/api/offerings/compare?" +
                new URLSearchParams({
                  examTypeId: String(exam.EXAM_TYPE_ID),
                  offeringIds: uct.map((o) => o.UNI_QUAL_ID).join(","),
                }),
              sessionCookie,
            );
            assert.equal(uctComparison.status, 200);
            const uctResults = (await uctComparison.json()).comparisons;
            assert.ok(
              uctResults.every(
                (r) => !r.eligible && /repeat attempts/.test(r.contextNote),
              ),
            );
            assert.equal((await get("/api/public-programmes")).status, 200);
            const blocked = await post(
              "/api/applications",
              {
                offeringId: projected[0].UNI_QUAL_ID,
                studyModeId: academic.studyModes[0].STUDY_MODE_ID,
              },
              { cookie: sessionCookie, "x-csrf-token": session.csrf },
            );
            assert.equal(blocked.status, 409);
          }
          if (role === "teacher") {
            const learners = await (
              await get("/api/teacher/learners", sessionCookie)
            ).json();
            assert.ok(learners.learners.length > 0);
            const summary = await get(
              "/api/teacher/learners/" +
                learners.learners[0].PERSON_ID +
                "/summary",
              sessionCookie,
            );
            assert.equal(summary.status, 200, await summary.clone().text());
            const body = await summary.json();
            assert.ok(
              body.results &&
                typeof body.documentCount === "number" &&
                typeof body.verifiedDocumentCount === "number",
            );
            assert.equal(
              (await get("/api/teacher/learners/999999/summary", sessionCookie))
                .status,
              404,
            );
          }
          if (role === "representative") {
            const catalogue = await (
              await get("/api/offerings", sessionCookie)
            ).json();
            assert.ok(
              catalogue.offerings.every(
                (o) =>
                  String(o.UNIVERSITY_ID) === String(session.user.universityId),
              ),
            );
          }
          if (role === "admin") {
            const state = await (
              await get("/api/dashboard/summary", sessionCookie)
            ).json();
            assert.ok(
              state.actionQueue.length > 0 &&
                state.actionQueue.every((x) => x.status === "pending"),
            );
            const academic = await (
              await get("/api/catalog", sessionCookie)
            ).json();
            const draft = {
              universityId: academic.universities[0].UNIVERSITY_ID,
              name: "Unpublished source test",
              program: "Undergraduate",
              intake: 2028,
              verified: false,
              minScore: null,
              source: null,
              openingDate: null,
              closingDate: null,
              closingTime: null,
              scoring: null,
              subjectGroups: [],
            };
            const created = await post("/api/admin/offerings", draft, {
              cookie: sessionCookie,
              "x-csrf-token": session.csrf,
            });
            assert.equal(created.status, 200, await created.clone().text());
            const createdId = (await created.json()).offeringId;
            const row = (
              await store.list("UNI_QUALIFICATIONS", { UNI_QUAL_ID: createdId })
            )[0];
            assert.equal(row.APPLICATION_CLOSING_DATE, null);
            const config = JSON.parse(
              (
                await store.list("security.Policies", {
                  UNI_QUAL_ID: createdId,
                })
              )[0].PAYLOAD,
            );
            assert.equal(config.minScore, null);
            const update = (body) =>
              fetch(base + "/api/admin/offerings/" + createdId, {
                method: "PATCH",
                headers: {
                  cookie: sessionCookie,
                  "x-csrf-token": session.csrf,
                  "content-type": "application/json",
                },
                body: JSON.stringify(body),
              });
            assert.equal(
              (await update({ ...draft, verified: true })).status,
              400,
            );
            const reviewed = await update({
              ...draft,
              verified: true,
              minScore: 18,
              source: academic.universities[0].WEBSITE,
              scoringMode: "standard",
              openingDate: "2027-04-01",
              closingDate: "2027-09-30",
              confirmedStudyModeIds: [
                Number(academic.studyModes[0].STUDY_MODE_ID),
              ],
            });
            assert.equal(reviewed.status, 200, await reviewed.clone().text());
            const attested = JSON.parse(
              (
                await store.list("security.Policies", {
                  UNI_QUAL_ID: createdId,
                })
              )[0].PAYLOAD,
            );
            assert.equal(attested.closingTimeBasis, "not_published");
            const closing = await store.dashboardOfferings({
              closingFrom: "2027-09-29",
              closingTo: "2027-10-01",
              limit: 20,
            });
            assert.ok(closing.some((x) => x.UNI_QUAL_ID === createdId));
            assert.equal((await update(draft)).status, 200);
            assert.equal(
              (
                await store.dashboardOfferings({
                  closingFrom: "2027-09-29",
                  closingTo: "2027-10-01",
                  limit: 20,
                })
              ).some((x) => x.UNI_QUAL_ID === createdId),
              false,
            );
            const auditId = randomBytes(16).toString("hex");
            await store.insert("security.Audit", {
              AUDIT_ID: auditId,
              PERSON_ID: account.personId,
              EVENT: "admissions.results",
              DETAIL: JSON.stringify({
                rows: [{ PERCENTAGE: 99 }],
                notes: "private synthetic note",
                token: "private synthetic token",
                count: 7,
              }),
              CREATED_AT: new Date().toISOString(),
            });
            const audit = await get("/api/admin/audit", sessionCookie);
            assert.equal(audit.status, 200, await audit.clone().text());
            assert.deepEqual(
              JSON.parse(
                (await audit.json()).events.find(
                  (event) => event.AUDIT_ID === auditId,
                ).DETAIL,
              ),
              { count: 7 },
            );
            const accounts = await get("/api/admin/accounts", sessionCookie);
            assert.equal(accounts.status, 200, await accounts.clone().text());
            assert.doesNotMatch(
              await accounts.text(),
              /PASSWORD_HASH|private synthetic token/,
            );
          }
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

    await t.test(
      "representative cannot see pre-screening identities/evidence; educator screening releases only verified stage-specific evidence",
      async () => {
        const loginRole = async (role) => {
          const account = fixture.accounts.find((x) => x.role === role);
          const login = await post("/api/auth/login", {
            username: account.email,
            password,
          });
          assert.equal(login.status, 200);
          const cookie = login.headers.get("set-cookie").split(";")[0];
          const data = await (await get("/api/me", cookie)).json();
          return {
            cookie,
            user: data.user,
            headers: { cookie, "x-csrf-token": data.csrf },
          };
        };
        const teacher = await loginRole("teacher"),
          rep = await loginRole("representative");
        const ownUniId = rep.user.universityId;
        const anotherUni = (await store.list("UNIVERSITIES")).find(
          (row) => String(row.UNIVERSITY_ID) !== String(ownUniId),
        );
        const pdf = Buffer.from(
          "%PDF-1.7\n1 0 obj\n<< /Type /Catalog >>\nendobj\n%%EOF\n",
        );
        const guide = await store.insert("PROSPECTUSES", {
          UNIVERSITY_ID: ownUniId,
          PROSPECTUS_FILE: pdf,
          PROSPECTUS_FILENAME: "Isolated guide.pdf",
          PROSPECTUS_MIMETYPE: "application/pdf",
          PROSPECTUS_DATE: "2026-12-28",
        });
        const otherGuide = await store.insert("PROSPECTUSES", {
          UNIVERSITY_ID: anotherUni.UNIVERSITY_ID,
          PROSPECTUS_FILE: pdf,
          PROSPECTUS_FILENAME: "Other isolated guide.pdf",
          PROSPECTUS_MIMETYPE: "application/pdf",
          PROSPECTUS_DATE: "2026-12-28",
        });
        const prospectuses = (
          await (await get("/api/prospectuses", rep.cookie)).json()
        ).prospectuses;
        assert.ok(
          prospectuses.some(
            (p) =>
              String(p.PROSPECTUS_ID) === String(guide.PROSPECTUS_ID) &&
              p.hasFile,
          ),
        );
        assert.ok(
          prospectuses.every(
            (p) =>
              String(p.UNIVERSITY_ID) === String(ownUniId) &&
              !("PROSPECTUS_FILE" in p),
          ),
        );
        assert.equal(
          (
            await get(
              "/api/prospectuses/" + otherGuide.PROSPECTUS_ID + "/download",
              rep.cookie,
            )
          ).status,
          404,
        );
        const guideDownload = await get(
          "/api/prospectuses/" + guide.PROSPECTUS_ID + "/download",
          rep.cookie,
        );
        assert.equal(guideDownload.status, 200);
        assert.match(
          guideDownload.headers.get("content-type"),
          /^application\/pdf/,
        );
        assert.deepEqual(Buffer.from(await guideDownload.arrayBuffer()), pdf);
        const submitted = fixture.seededApplications.find(
          (x) => x.initialState === "Submitted",
        );
        const learner = fixture.accounts.find(
          (x) => x.key === submitted.learner,
        );
        const appId = submitted.applicationId;
        const allBefore = await (
          await get("/api/applications", rep.cookie)
        ).json();
        assert.equal(
          allBefore.applications.some((a) => a.APPLICATION_ID === appId),
          false,
        );
        for (const part of ["timeline", "evidence", "review"]) {
          assert.equal(
            (await get("/api/applications/" + appId + "/" + part, rep.cookie))
              .status,
            404,
            part,
          );
        }
        const docs = await store.list("DOCUMENTS", {
          PERSON_ID: learner.personId,
        });
        assert.ok(docs.length >= 2);
        assert.equal(
          (
            await get(
              "/api/documents/" + docs[0].DOCUMENT_ID + "/download",
              rep.cookie,
            )
          ).status,
          404,
        );
        const reviewPath = "/api/applications/" + appId + "/review";
        const before = await (await get(reviewPath, teacher.cookie)).json();
        assert.equal(before.currentStatus, "Submitted");
        assert.equal(before.canReviewEvidence, true);
        assert.equal(before.actions.length, 1);
        assert.equal(before.actions[0].status, "Screened by Career Teacher");
        assert.equal(before.actions[0].enabled, false);
        const grade11 = (
          await store.list("EXAM_TYPES", { EXAM_TYPE_NAME: "Grade 11 Final" })
        )[0];
        const current = await (
          await get(
            "/api/results?" +
              new URLSearchParams({
                learnerId: String(learner.personId),
                examTypeId: String(grade11.EXAM_TYPE_ID),
              }),
            teacher.cookie,
          )
        ).json();
        assert.equal(
          (
            await post(
              "/api/teacher/verify",
              {
                learnerId: learner.personId,
                examTypeId: grade11.EXAM_TYPE_ID,
                resultVersion: current.resultVersion,
                decision: "Verified",
              },
              teacher.headers,
            )
          ).status,
          200,
        );
        for (const d of docs) {
          const body = {
            learnerId: learner.personId,
            documentId: d.DOCUMENT_ID,
            decision: "Verified",
            reviewedDocument: true,
          };
          assert.equal(
            (await post("/api/teacher/verify", body, teacher.headers)).status,
            409,
            "verify requires educator's own download",
          );
          const file = await get(
            "/api/documents/" + d.DOCUMENT_ID + "/download",
            teacher.cookie,
          );
          assert.equal(file.status, 200);
          assert.match(file.headers.get("content-type"), /^application\/pdf/);
          await file.arrayBuffer();
          assert.equal(
            (await post("/api/teacher/verify", body, teacher.headers)).status,
            200,
          );
        }
        const ready = await (await get(reviewPath, teacher.cookie)).json();
        assert.equal(ready.actions[0].enabled, true);
        // Evidence changes invalidate the exact review version shown to staff.
        const mark = current.rows[0];
        await store.update(
          "LEARNER_RESULTS",
          {
            LEARNER_ID: learner.personId,
            EXAM_TYPE_ID: grade11.EXAM_TYPE_ID,
            SUBJECT_ID: mark.SUBJECT_ID,
          },
          { PERCENTAGE: mark.PERCENTAGE - 1 },
        );
        const stale = await post(
          "/api/applications/" + appId + "/transition",
          {
            status: "Screened by Career Teacher",
            reviewToken: ready.reviewToken,
          },
          teacher.headers,
        );
        assert.equal(stale.status, 409);
        await store.update(
          "LEARNER_RESULTS",
          {
            LEARNER_ID: learner.personId,
            EXAM_TYPE_ID: grade11.EXAM_TYPE_ID,
            SUBJECT_ID: mark.SUBJECT_ID,
          },
          { PERCENTAGE: mark.PERCENTAGE },
        );
        const latest = await (await get(reviewPath, teacher.cookie)).json();
        const screened = await post(
          "/api/applications/" + appId + "/transition",
          {
            status: "Screened by Career Teacher",
            reviewToken: latest.reviewToken,
          },
          teacher.headers,
        );
        assert.equal(screened.status, 200, await screened.clone().text());

        const types = await store.list("DOCUMENT_TYPES");
        const finalType = types.find(
          (t) => t.DOCUMENT_TYPE_NAME === "Final NSC Certificate",
        );
        const trialType = types.find(
          (t) => t.DOCUMENT_TYPE_NAME === "Grade 12 June/Trial Report",
        );
        const verified = (
          await store.list("VERIFICATION_STATUSES", {
            VERIFICATION_STATUS_NAME: "Verified",
          })
        )[0];
        const optional = [];
        for (const type of [finalType, trialType]) {
          optional.push(
            await store.insert("DOCUMENTS", {
              PERSON_ID: learner.personId,
              DOCUMENT_TYPE_ID: type.DOCUMENT_TYPE_ID,
              DOCUMENT_NAME: type.DOCUMENT_TYPE_NAME,
              FILE_NAME: "synthetic-test.pdf",
              MIME_TYPE: "application/pdf",
              DOCUMENT_BLOB: Buffer.from("%PDF-synthetic-test"),
              VERIFICATION_STATUS_ID: verified.VERIFICATION_STATUS_ID,
            }),
          );
        }
        const allAfter = await (
          await get("/api/applications", rep.cookie)
        ).json();
        assert.ok(
          allAfter.applications.some(
            (a) =>
              a.APPLICATION_ID === appId &&
              a.status === "Screened by Career Teacher",
          ),
        );
        const timeline = await (
          await get("/api/applications/" + appId + "/timeline", rep.cookie)
        ).json();
        assert.ok(
          timeline.timeline.some(
            (step) => step.status === "Screened by Career Teacher",
          ),
        );
        assert.ok(
          timeline.resultBindings.every((binding) => !("rows" in binding)),
        );
        const evidence = await (
          await get("/api/applications/" + appId + "/evidence", rep.cookie)
        ).json();
        assert.deepEqual(
          evidence.exams.map((x) => x.name),
          ["Grade 11 Final"],
        );
        assert.ok(evidence.exams[0].rows.length >= 7);
        assert.ok(evidence.documents.length >= 2);
        for (const d of optional) {
          assert.equal(
            evidence.documents.some((x) => x.DOCUMENT_ID === d.DOCUMENT_ID),
            false,
          );
          assert.equal(
            (
              await get(
                "/api/documents/" + d.DOCUMENT_ID + "/download",
                rep.cookie,
              )
            ).status,
            404,
          );
        }
        const authorizedFile = await get(
          "/api/documents/" + evidence.documents[0].DOCUMENT_ID + "/download",
          rep.cookie,
        );
        assert.equal(authorizedFile.status, 200);
        assert.match(
          authorizedFile.headers.get("content-disposition"),
          /^attachment;/,
        );
        assert.equal(authorizedFile.headers.get("cache-control"), "no-store");
        assert.ok((await authorizedFile.arrayBuffer()).byteLength > 0);
        const downloadAudit = await store.list("security.Audit", {
          EVENT: "document.download.authorized",
          PERSON_ID: rep.user.personId,
        });
        assert.ok(
          downloadAudit.some(
            (event) =>
              String(JSON.parse(event.DETAIL).documentId) ===
              String(evidence.documents[0].DOCUMENT_ID),
          ),
        );
        assert.ok(
          downloadAudit.every(
            (event) => !("filename" in JSON.parse(event.DETAIL)),
          ),
        );

        const provisional = fixture.seededApplications.find(
          (x) => x.initialState === "Provisionally Accepted",
        );
        const provisionalEvidence = await (
          await get(
            "/api/applications/" + provisional.applicationId + "/evidence",
            rep.cookie,
          )
        ).json();
        assert.deepEqual(
          provisionalEvidence.exams.map((x) => x.name),
          ["Grade 11 Final", "Grade 12 Final (NSC)"],
        );
        assert.ok(
          provisionalEvidence.documents.some(
            (d) => d.DOCUMENT_TYPE_ID === finalType.DOCUMENT_TYPE_ID,
          ),
        );
      },
    );
    await t.test("ambiguous normalized legacy logins fail closed", async () => {
      const account = fixture.accounts.find((x) => x.role === "learner");
      const duplicate = await store.createPerson(
        {
          FIRST_NAME: "Synthetic",
          LAST_NAME: "Duplicate",
          EMAIL: "synthetic-only@example.test",
        },
        { type: "L", schoolId: fixture.schoolId },
      );
      await store.insert("security.Accounts", {
        ACCOUNT_ID: randomBytes(16).toString("hex"),
        PERSON_ID: duplicate.PERSON_ID,
        USERNAME: account.email.toUpperCase(),
        PASSWORD_HASH: "unused-test-hash",
        DISABLED: 0,
      });
      assert.equal(
        (await store.findAccountsByUsername(account.email)).length,
        2,
      );
      const result = await post("/api/auth/login", {
        username: account.email,
        password,
      });
      assert.equal(result.status, 401);
      assert.equal(result.headers.get("set-cookie"), null);
    });
  },
);
