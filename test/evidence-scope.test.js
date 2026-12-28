import test from "node:test";
import assert from "node:assert/strict";
import { LocalStore } from "../server/storage.js";
import { records } from "../server/admission-versions.js";
import { userContext } from "../server/security.js";
import { seedLookups } from "../server/seed.js";
test("legacy evidence history reads only the correct current and migrated keys, not unrelated/colliding records", async (t) => {
  const db = new LocalStore(":memory:");
  t.after(() => db.close());
  const insert = (id, event, detail, date) =>
    db.insert("security.Audit", {
      AUDIT_ID: id,
      PERSON_ID: null,
      EVENT: event,
      DETAIL: JSON.stringify(detail),
      CREATED_AT: date,
    });
  await insert(
    "old-map",
    "schema.person-keys",
    { learners: [{ oldId: 5, personId: 999 }] },
    "2026-01-01T00:00:00Z",
  );
  await insert(
    "latest-map",
    "schema.person-keys",
    {
      legacyAuditIds: [{ auditId: "old-match" }, { auditId: "old-collision" }],
      learners: [
        { oldId: 5, personId: 101 },
        { oldId: 101, personId: 303 },
      ],
      teachers: [{ oldId: 9, personId: 202 }],
    },
    "2026-01-02T00:00:00Z",
  );
  await insert(
    "old-match",
    "admissions.results",
    {
      key: "5:7",
      version: 1,
      learnerId: 5,
      examId: 7,
      rows: [{ LEARNER_ID: 5, VERIFIED_BY_TEACHER_ID: 9, PERCENTAGE: 70 }],
    },
    "2026-01-03T00:00:00Z",
  );
  await insert(
    "new-match",
    "admissions.results",
    {
      key: "101:7",
      version: 2,
      learnerId: 101,
      examId: 7,
      rows: [{ LEARNER_ID: 101, VERIFIED_BY_TEACHER_ID: 202, PERCENTAGE: 74 }],
    },
    "2026-01-04T00:00:00Z",
  );
  await insert(
    "old-collision",
    "admissions.results",
    { key: "101:7", version: 91, learnerId: 101, rows: [{ PERCENTAGE: 12 }] },
    "2026-01-05T00:00:00Z",
  );
  await insert(
    "new-other",
    "admissions.results",
    { key: "5:7", version: 92, learnerId: 5, rows: [{ PERCENTAGE: 13 }] },
    "2026-01-06T00:00:00Z",
  );
  await insert(
    "unrelated",
    "admissions.results",
    { key: "900:7", version: 99, learnerId: 900, rows: [{ PERCENTAGE: 14 }] },
    "2026-01-07T00:00:00Z",
  );
  const original = db.auditRecordsByKey.bind(db),
    readIds = [];
  db.auditRecordsByKey = async (...args) => {
    const rows = await original(...args);
    readIds.push(...rows.map((r) => r.AUDIT_ID));
    return rows;
  };
  const broad = db.list.bind(db);
  db.list = async (table, where) => {
    if (table === "security.Audit") throw new Error("unscoped audit read");
    return broad(table, where);
  };
  const history = await records(db, "admissions.results", "101:7");
  assert.deepEqual(readIds.sort(), ["new-match", "old-match"]);
  assert.deepEqual(
    history.map((r) => r.version),
    [1, 2],
  );
  assert.deepEqual(history[0].rows, [
    { LEARNER_ID: 101, VERIFIED_BY_TEACHER_ID: 202, PERCENTAGE: 70 },
  ]);
  assert.equal(history[0].learnerId, 101);
  assert.equal(history[1].rows[0].PERCENTAGE, 74);
});
test("session identity projections exclude password hashes, identity numbers, phone numbers and ambiguous roles", async (t) => {
  const db = new LocalStore(":memory:");
  t.after(() => db.close());
  await seedLookups(db, { development: true });
  const school = (await db.list("SCHOOLS"))[0];
  const person = await db.createPerson(
    {
      FIRST_NAME: "Test",
      LAST_NAME: "Learner",
      EMAIL: "fixture@example.test",
      PHONE_NUMBER: "0123456789",
      SA_ID_NUMBER: "synthetic",
    },
    { type: "L", schoolId: school.SCHOOL_ID },
  );
  await db.insert("security.Accounts", {
    ACCOUNT_ID: "fixture",
    PERSON_ID: person.PERSON_ID,
    USERNAME: "fixture@example.test",
    PASSWORD_HASH: "synthetic-hash-should-not-load",
    DISABLED: 0,
  });
  const account = await db.accountAccess(person.PERSON_ID),
    identity = await db.personAccess(person.PERSON_ID);
  assert.equal("PASSWORD_HASH" in account, false);
  for (const privateField of ["SA_ID_NUMBER", "PHONE_NUMBER"])
    assert.equal(privateField in identity, false);
  const context = await userContext(db, person.PERSON_ID);
  assert.equal(context.role, "learner");
  assert.equal(String(context.schoolId), String(school.SCHOOL_ID));
  await db.insert("TEACHERS", {
    PERSON_ID: person.PERSON_ID,
    SCHOOL_ID: school.SCHOOL_ID,
  });
  assert.equal(await userContext(db, person.PERSON_ID), null);
});
