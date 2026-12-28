import assert from "node:assert/strict";
import { once } from "node:events";
import test from "node:test";
import { randomUUID } from "node:crypto";
import { LocalStore } from "../server/storage.js";
import { createFullApplication } from "../server/app.js";
import { digest } from "../server/security.js";
import { seedLookups } from "../server/seed.js";
import { assessSubjects } from "../shared/scoring/subjects.js";
import { offeringAvailability } from "../shared/scoring/programme.js";
import { evaluateConfiguredScoring } from "../shared/scoring/policy-engine.js";
import { latestMilestone } from "../shared/scoring/milestones.js";
import {
  hasCurrentAdmissionSource,
  admissionEvidenceLabel,
} from "../shared/scoring/provenance.js";
import profiles from "../data/admissions-complete.json" with { type: "json" };

const marks = [
  ["ENGHL", "HOME_LANGUAGE"],
  ["ZULFAL", "FIRST_ADDITIONAL_LANGUAGE"],
  ["MATH", "MATHEMATICS"],
  ["LFSC", "ELECTIVE"],
  ["GEOG", "ELECTIVE"],
  ["PHSC", "ELECTIVE"],
  ["LO", "LIFE_ORIENTATION"],
];
const records = (mark) =>
  marks.map(([SUBJECT_CODE, SUBJECT_CATEGORY], i) => ({
    SUBJECT_ID: i + 1,
    SUBJECT_CODE,
    SUBJECT_CATEGORY,
    PERCENTAGE: mark,
    VERIFICATION_STATUS_ID: 2,
  }));
const close = "2027-09-30";
const source = {
  intake: 2028,
  status: "verified",
  source: "https://university.example/test",
  minScore: 18,
  sourceAcademicYear: 2028,
  approvalBasis: "manual_source_attestation",
  calendarBasis: "official_source",
  sourceClosingDate: close,
  openingDate: "2027-04-01",
  active: true,
};
test("all imported configured profiles disclose their provenance and cannot open an application", () => {
  assert.equal(profiles.length, 261);
  for (const row of profiles) {
    assert.equal(
      hasCurrentAdmissionSource(row.config, row.config.closingDate),
      false,
    );
    assert.equal(
      offeringAvailability(row.config, row.config.closingDate),
      "Requirements pending verification",
    );
    assert.match(
      admissionEvidenceLabel(row.config),
      /Planning estimate|not confirmed|awaiting/,
    );
  }
});
test("projection can inform planning but never qualify; explicit current staff attestation enables review only", () => {
  const projected = {
    ...source,
    sourceAcademicYear: 2027,
    calendarBasis: "configured_intake_window",
  };
  const result = assessSubjects(records(80), null, projected);
  assert.equal(result.total, 42);
  assert.equal(result.eligible, false);
  assert.equal(result.planningOutcome, "meets_configured_minimum");
  assert.equal(assessSubjects(records(80), null, source).eligible, true);
  assert.equal(
    offeringAvailability(source, close, new Date("2027-05-01T12:00:00Z")),
    "Open",
  );
  assert.equal(
    offeringAvailability(
      source,
      "2027-10-01",
      new Date("2027-05-01T12:00:00Z"),
    ),
    "Requirements pending verification",
  );
  assert.equal(
    offeringAvailability(source, close, new Date("2027-10-01T12:00:00Z")),
    "Closed",
  );
  assert.equal(
    assessSubjects(records(80), null, {
      ...source,
      requiredCodes: ["UNKNOWN_CODE"],
    }).eligible,
    false,
  );
});
test("final exam supersedes higher trial result; incomplete latest exam is never backfilled", () => {
  const trial = {
    name: "Grade 12 June/Trial",
    examTypeId: 2,
    rows: records(90),
  };
  const final = {
    name: "Grade 12 Final (NSC)",
    examTypeId: 3,
    rows: records(50),
  };
  assert.deepEqual(
    latestMilestone([trial, final], 2),
    latestMilestone([final, trial], 2),
  );
  assert.equal(latestMilestone([trial, final], 2).score, 24);
  assert.equal(
    latestMilestone([trial, { ...final, rows: final.rows.slice(0, 3) }], 2)
      .score,
    null,
  );
  assert.equal(
    latestMilestone([trial, { ...final, rows: final.rows.slice(0, 3) }], 2)
      .milestone,
    final.name,
  );
  assert.equal(latestMilestone([trial, { ...final, rows: [] }], 2).score, 42);
});
test("subject tie-break is reproducible and ALL rules cannot ignore missing required subjects", () => {
  const cfg = {
    version: 1,
    qualification: "NSC",
    status: "READY",
    mode: "RAW",
    count: 2,
    divisor: 1,
    floor: 0,
    label: "Raw score",
    requirements: "ALL",
    exclude: [],
    overrides: [],
    groups: [],
    bonuses: [],
    bands: [],
  };
  const rows = [
    { code: "Z", mark: 80 },
    { code: "A", mark: 80 },
    { code: "B", mark: 80 },
  ];
  assert.deepEqual(
    evaluateConfiguredScoring(cfg, rows),
    evaluateConfiguredScoring(cfg, [...rows].reverse()),
  );
  assert.deepEqual(
    evaluateConfiguredScoring(cfg, rows).selected.map((x) => x.code),
    ["A", "B"],
  );
  const output = assessSubjects(records(75), null, {
    ...source,
    scoring: { ...cfg, count: 6, divisor: 10, exclude: ["LO"] },
    requiredCodes: ["UNKNOWN_CODE"],
  });
  assert.equal(output.eligible, false);
  assert.ok(output.issues.some((x) => x.includes("Subject requirement group")));
});
test("school-scoped summary rejects unauthorized and cross-school requests, and projections appear in review queue", async (t) => {
  const db = new LocalStore(":memory:");
  t.after(() => db.close());
  await seedLookups(db, { development: true });
  const school = (await db.list("SCHOOLS"))[0];
  const second = await db.insert("SCHOOLS", {
    SCHOOL_NAME: "Second test school",
    EMIS_NUMBER: "TEST-SECOND",
  });
  const createPerson = (type, schoolId) =>
    db.createPerson(
      {
        FIRST_NAME: "Test",
        LAST_NAME: type,
        EMAIL: randomUUID() + "@example.test",
      },
      { type, schoolId },
    );
  const teacher = await createPerson("T", school.SCHOOL_ID);
  const own = await createPerson("L", school.SCHOOL_ID);
  const other = await createPerson("L", second.SCHOOL_ID);
  const admin = await createPerson("A", school.SCHOOL_ID);
  await db.insert("PERSONS", {
    FIRST_NAME: "Unassigned",
    LAST_NAME: "Teacher",
    PERSON_TYPE: "T",
  });
  const session = async (person) => {
    const token = randomUUID();
    await db.insert("security.Accounts", {
      ACCOUNT_ID: randomUUID(),
      PERSON_ID: person.PERSON_ID,
      USERNAME: randomUUID(),
      DISABLED: 0,
      PASSWORD_HASH: "test-not-login",
    });
    await db.insert("security.Sessions", {
      TOKEN_HASH: digest(token),
      PERSON_ID: person.PERSON_ID,
      CSRF: "test",
      EXPIRES: new Date(Date.now() + 60000).toISOString(),
    });
    return "vv_session=" + token;
  };
  const [teacherCookie, ownCookie, adminCookie] = await Promise.all([
    session(teacher),
    session(own),
    session(admin),
  ]);
  const university = (await db.list("UNIVERSITIES"))[0];
  const prog = await db.insert("PROGRAMS", { PROGRAM_NAME: "Test programme" });
  const qual = await db.insert("QUALIFICATIONS", {
    QUAL_NAME: "Test qualification",
    PROGRAM_ID: prog.PROGRAM_ID,
  });
  const offering = await db.insert("UNI_QUALIFICATIONS", {
    UNIVERSITY_ID: university.UNIVERSITY_ID,
    QUAL_ID: qual.QUAL_ID,
    APPLICATION_CLOSING_DATE: close,
  });
  await db.insert("security.Policies", {
    UNI_QUAL_ID: offering.UNI_QUAL_ID,
    PAYLOAD: JSON.stringify({ ...source, sourceAcademicYear: 2027 }),
  });
  const server = createFullApplication(db).listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const get = (path, cookie) =>
    fetch("http://127.0.0.1:" + server.address().port + path, {
      headers: cookie ? { cookie } : {},
    });
  const path = "/api/teacher/learners/";
  assert.equal((await get(path + own.PERSON_ID + "/summary")).status, 401);
  assert.equal(
    (await get(path + own.PERSON_ID + "/summary", ownCookie)).status,
    403,
  );
  assert.equal(
    (await get(path + other.PERSON_ID + "/summary", teacherCookie)).status,
    403,
  );
  const ownSummary = await get(
    path + own.PERSON_ID + "/summary",
    teacherCookie,
  );
  assert.equal(ownSummary.status, 200, await ownSummary.clone().text());
  assert.deepEqual(await ownSummary.json(), {
    results: {
      milestone: null,
      subjectCount: 0,
      complete: false,
      verified: false,
      score: null,
    },
    documentCount: 0,
    verifiedDocumentCount: 0,
    applicationCount: 0,
  });
  const queue = await get("/api/dashboard/summary", adminCookie);
  assert.equal(queue.status, 200, await queue.clone().text());
  assert.equal(
    (await queue.json()).actionQueue.some(
      (x) => x.title === "Test qualification",
    ),
    true,
  );
  const offered = await get("/api/offerings", ownCookie);
  assert.equal(offered.status, 200, await offered.clone().text());
  assert.equal(
    (await offered.json()).offerings[0].availability,
    "Requirements pending verification",
  );
});
