import assert from "node:assert/strict";
import { once } from "node:events";
import test from "node:test";
import { randomUUID } from "node:crypto";
import { LocalStore } from "../server/storage.js";
import { createFullApplication } from "../server/app.js";
import { digest, passwordHash } from "../server/security.js";
import { seedLookups } from "../server/seed.js";
import { initializePostgres } from "../server/db/initialize.js";
import { loadAdmissionProfiles } from "../server/admissions-import.js";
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
  sourceDomainBasis: "official_university_domain",
  scoringMethodBasis: "standard_six_subject_aps",
  sourceClosingDate: close,
  sourceOpeningDate: "2027-04-01",
  openingDate: "2027-04-01",
  closingTime: null,
  sourceClosingTime: null,
  closingTimeBasis: "not_published",
  confirmedStudyModes: [{ id: 1, label: "Full-time" }],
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
  assert.equal(hasCurrentAdmissionSource(source, null), false);
  assert.equal(
    hasCurrentAdmissionSource({ ...source, sourceDomainBasis: null }),
    false,
  );
  assert.equal(
    hasCurrentAdmissionSource({ ...source, scoringMethodBasis: null }),
    false,
  );
  assert.equal(
    hasCurrentAdmissionSource({ ...source, sourceClosingDate: "2027-02-31" }),
    false,
  );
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
    offeringAvailability(source, close, new Date("2027-09-30T08:00:00Z")),
    "Closing time unconfirmed",
  );
  const exact = {
    ...source,
    closingTimeBasis: "official_source",
    sourceClosingTime: "17:00",
    closingTime: "17:00",
  };
  assert.equal(
    offeringAvailability(exact, close, new Date("2027-09-30T14:59:00Z")),
    "Open",
  );
  assert.equal(
    offeringAvailability(exact, close, new Date("2027-09-30T15:00:00Z")),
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
  const secondQualification = await db.insert("QUALIFICATIONS", {
    QUAL_NAME: "Second test qualification",
    PROGRAM_ID: prog.PROGRAM_ID,
  });
  const secondOffering = await db.insert("UNI_QUALIFICATIONS", {
    UNIVERSITY_ID: university.UNIVERSITY_ID,
    QUAL_ID: secondQualification.QUAL_ID,
    APPLICATION_CLOSING_DATE: close,
  });
  await db.insert("security.Policies", {
    UNI_QUAL_ID: secondOffering.UNI_QUAL_ID,
    PAYLOAD: JSON.stringify({ ...source, minScore: 40 }),
  });
  const exam = (
    await db.list("EXAM_TYPES", { EXAM_TYPE_NAME: "Grade 11 Final" })
  )[0];
  for (const [code] of marks) {
    const subject = (await db.list("SUBJECTS", { SUBJECT_CODE: code }))[0];
    await db.insert("LEARNER_RESULTS", {
      LEARNER_ID: own.PERSON_ID,
      EXAM_TYPE_ID: exam.EXAM_TYPE_ID,
      SUBJECT_ID: subject.SUBJECT_ID,
      PERCENTAGE: 70,
      VERIFICATION_STATUS_ID: 2,
    });
  }
  const documentTypes = await db.list("DOCUMENT_TYPES");
  for (const [label, blob, verification] of [
    ["Grade 11 Final Report", null, 2],
    ["Certified Copy of Identity Document", Buffer.from("synthetic file"), 1],
    ["Final NSC Certificate", Buffer.from("synthetic file"), 2],
  ]) {
    const type = documentTypes.find((d) => d.DOCUMENT_TYPE_NAME === label);
    await db.insert("DOCUMENTS", {
      PERSON_ID: own.PERSON_ID,
      DOCUMENT_TYPE_ID: type.DOCUMENT_TYPE_ID,
      DOCUMENT_NAME: label,
      DOCUMENT_BLOB: blob,
      VERIFICATION_STATUS_ID: verification,
    });
  }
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
    404,
  );
  assert.equal((await get(path + "999999/summary", teacherCookie)).status, 404);
  const ownSummary = await get(
    path + own.PERSON_ID + "/summary",
    teacherCookie,
  );
  assert.equal(ownSummary.status, 200, await ownSummary.clone().text());
  assert.deepEqual(await ownSummary.json(), {
    results: {
      milestone: "Grade 11 Final",
      examTypeId: exam.EXAM_TYPE_ID,
      subjectCount: 7,
      complete: true,
      verified: true,
      score: 36,
    },
    documentCount: 3,
    verifiedDocumentCount: 1,
    applicationCount: 0,
  });
  assert.equal((await get("/api/catalog")).status, 401);
  for (const cookie of [teacherCookie, ownCookie]) {
    const catalogue = await (await get("/api/catalog", cookie)).json();
    assert.deepEqual(
      catalogue.schools.map((r) => String(r.SCHOOL_ID)),
      [String(school.SCHOOL_ID)],
    );
    assert.ok(catalogue.schools.every((row) => !("EMIS_NUMBER" in row)));
  }
  assert.equal(
    (await (await get("/api/catalog", adminCookie)).json()).schools.length,
    2,
  );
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
  const catalogue = (await offered.json()).offerings;
  assert.equal(catalogue.length, 2);
  assert.equal(
    catalogue.find((o) => o.UNI_QUAL_ID === offering.UNI_QUAL_ID).availability,
    "Requirements pending verification",
  );
  const compare = (ids, cookie) =>
    get(
      "/api/offerings/compare?" +
        new URLSearchParams({
          examTypeId: String(exam.EXAM_TYPE_ID),
          offeringIds: ids.join(","),
        }),
      cookie,
    );
  assert.equal(
    (await compare([offering.UNI_QUAL_ID, secondOffering.UNI_QUAL_ID])).status,
    401,
  );
  assert.equal(
    (
      await compare(
        [offering.UNI_QUAL_ID, secondOffering.UNI_QUAL_ID],
        teacherCookie,
      )
    ).status,
    403,
  );
  assert.equal((await compare([offering.UNI_QUAL_ID], ownCookie)).status, 400);
  assert.equal(
    (await compare([offering.UNI_QUAL_ID, offering.UNI_QUAL_ID], ownCookie))
      .status,
    400,
  );
  const comparison = await compare(
    [offering.UNI_QUAL_ID, secondOffering.UNI_QUAL_ID],
    ownCookie,
  );
  assert.equal(comparison.status, 200, await comparison.clone().text());
  const compared = await comparison.json();
  assert.equal(compared.exam, "Grade 11 Final");
  assert.equal(compared.resultStatus, "Verified saved results");
  assert.equal(compared.comparisons.length, 2);
  assert.equal(compared.comparisons[0].total, 36);
  assert.equal(compared.comparisons[0].eligible, false);
  assert.equal(compared.comparisons[0].offering.officialSource, null);
  assert.equal(compared.comparisons[0].offering.config.source, null);
  assert.equal(
    compared.comparisons[0].planningOutcome,
    "meets_configured_minimum",
  );
  assert.equal(compared.comparisons[1].total, 36);
  assert.equal(compared.comparisons[1].eligible, false);
  assert.equal(compared.comparisons[0].contributions, undefined);
  assert.deepEqual(compared.comparisons[0].missingDocuments, [
    "Grade 11 Final Report",
  ]);
  assert.deepEqual(compared.comparisons[0].unverifiedDocuments, [
    "Certified Copy of Identity Document",
  ]);

  assert.equal(
    await db.count("APPLICATIONS"),
    0,
    "comparison must not create an application",
  );
  const writeOffering = (path, method, body) =>
    fetch("http://127.0.0.1:" + server.address().port + path, {
      method,
      headers: {
        cookie: adminCookie,
        "x-csrf-token": "test",
        "content-type": "application/json",
      },
      body: JSON.stringify(body),
    });
  const draft = {
    universityId: university.UNIVERSITY_ID,
    name: "Unpublished test programme",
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
  const created = await writeOffering("/api/admin/offerings", "POST", draft);
  assert.equal(created.status, 200, await created.clone().text());
  const createdId = (await created.json()).offeringId;
  const pending = (
    await db.list("security.Policies", { UNI_QUAL_ID: createdId })
  )[0];
  const pendingConfig = JSON.parse(pending.PAYLOAD);
  assert.equal(pendingConfig.minScore, null);
  assert.equal(pendingConfig.source, null);
  assert.equal(pendingConfig.closingDate, null);
  assert.equal(pendingConfig.closingTime, null);
  assert.ok(pendingConfig.staffEditedAt);
  const endpoint = "/api/admin/offerings/" + createdId;
  assert.equal(
    (await writeOffering(endpoint, "PATCH", { ...draft, verified: true }))
      .status,
    400,
  );
  assert.equal(
    (
      await writeOffering(endpoint, "PATCH", {
        ...draft,
        verified: true,
        source: "https://university.example/2028",
        minScore: 18,
        closingDate: close,
      })
    ).status,
    400,
  );
  const studyModes = await db.list("STUDY_MODES");
  const fullTime = studyModes.find(
      (mode) => mode.STUDY_MODE_NAME === "Full-time",
    ),
    partTime = studyModes.find((mode) => mode.STUDY_MODE_NAME === "Part-time");
  assert.equal(
    (
      await writeOffering(endpoint, "PATCH", {
        ...draft,
        verified: true,
        source: "https://university.example/2028",
        minScore: 18,
        openingDate: "2027-04-01",
        closingDate: close,
      })
    ).status,
    400,
  );
  const approvedSourceFixture = {
    ...draft,
    verified: true,
    source: university.WEBSITE,
    minScore: 18,
    openingDate: "2027-04-01",
    closingDate: close,
    confirmedStudyModeIds: [Number(fullTime.STUDY_MODE_ID)],
    deliveryCampusNote: "Verified test campus",
    scoringMode: "standard",
  };
  // Same complete payload with unapproved domain, credential query or absent score mode is rejected.
  for (const invalid of [
    { ...approvedSourceFixture, source: "https://university.example/2028" },
    {
      ...approvedSourceFixture,
      source: university.WEBSITE + "?token=synthetic",
    },
    { ...approvedSourceFixture, scoringMode: "" },
  ])
    assert.equal((await writeOffering(endpoint, "PATCH", invalid)).status, 400);
  const attestation = await writeOffering(
    endpoint,
    "PATCH",
    approvedSourceFixture,
  );
  assert.equal(attestation.status, 200, await attestation.clone().text());
  const reviewed = JSON.parse(
    (await db.list("security.Policies", { UNI_QUAL_ID: createdId }))[0].PAYLOAD,
  );
  assert.equal(reviewed.closingTimeBasis, "not_published");
  assert.equal(reviewed.sourceClosingTime, null);
  assert.equal(reviewed.sourceDomainBasis, "official_university_domain");
  assert.equal(reviewed.scoringMethodBasis, "standard_six_subject_aps");
  assert.deepEqual(reviewed.confirmedStudyModes, [
    { id: Number(fullTime.STUDY_MODE_ID), label: "Full-time" },
  ]);
  assert.equal(reviewed.deliveryCampusNote, "Verified test campus");

  assert.equal(hasCurrentAdmissionSource(reviewed, close), true);
  assert.ok(
    !(await db.dashboardOfferings({ unverified: true, limit: 20 })).some(
      (row) => row.UNI_QUAL_ID === createdId,
    ),
  );
  const reopened = await writeOffering(endpoint, "PATCH", {
    ...draft,
    verified: false,
  });
  assert.equal(reopened.status, 200);
  const cleared = JSON.parse(
    (await db.list("security.Policies", { UNI_QUAL_ID: createdId }))[0].PAYLOAD,
  );
  assert.equal(hasCurrentAdmissionSource(cleared, null), false);
  assert.equal(cleared.attestedAt, null);
  assert.ok(
    (await db.dashboardOfferings({ unverified: true, limit: 20 })).some(
      (row) => row.UNI_QUAL_ID === createdId,
    ),
  );
  const metadata = await (await get("/api/documents", ownCookie)).json();
  assert.equal(
    metadata.documents.find(
      (doc) => doc.DOCUMENT_NAME === "Grade 11 Final Report",
    ).hasFile,
    false,
  );
  assert.equal(
    metadata.documents.find(
      (doc) => doc.DOCUMENT_NAME === "Certified Copy of Identity Document",
    ).hasFile,
    true,
  );
  assert.ok(metadata.documents.every((doc) => !("DOCUMENT_BLOB" in doc)));
  const openDay = new Date(Date.now() - 86400000).toISOString().slice(0, 10);
  const closeDay = new Date(Date.now() + 30 * 86400000)
    .toISOString()
    .slice(0, 10);
  const openReview = await writeOffering(endpoint, "PATCH", {
    ...approvedSourceFixture,
    openingDate: openDay,
    closingDate: closeDay,
    confirmedStudyModeIds: [Number(fullTime.STUDY_MODE_ID)],
  });
  assert.equal(openReview.status, 200, await openReview.clone().text());
  const apply = (mode) =>
    fetch("http://127.0.0.1:" + server.address().port + "/api/applications", {
      method: "POST",
      headers: {
        cookie: ownCookie,
        "x-csrf-token": "test",
        "content-type": "application/json",
      },
      body: JSON.stringify({ offeringId: createdId, studyModeId: mode }),
    });
  const wrongMode = await apply(Number(partTime.STUDY_MODE_ID));
  assert.equal(wrongMode.status, 409);
  assert.match(await wrongMode.text(), /study mode is not confirmed/);
  const missingFile = await apply(Number(fullTime.STUDY_MODE_ID));
  assert.equal(missingFile.status, 409);
  assert.match(await missingFile.text(), /Upload Grade 11 Final Report/);
  const grade11Doc = metadata.documents.find(
    (d) => d.DOCUMENT_NAME === "Grade 11 Final Report",
  );
  await db.update(
    "DOCUMENTS",
    { DOCUMENT_ID: grade11Doc.DOCUMENT_ID },
    { DOCUMENT_BLOB: Buffer.from("synthetic test file") },
  );
  const successful = await apply(Number(fullTime.STUDY_MODE_ID));
  assert.equal(successful.status, 200, await successful.clone().text());
  assert.equal(
    (await successful.json()).application.STUDY_MODE_ID,
    fullTime.STUDY_MODE_ID,
  );
  const auditId = randomUUID();
  await db.insert("security.Audit", {
    AUDIT_ID: auditId,
    PERSON_ID: admin.PERSON_ID,
    EVENT: "admissions.results",
    DETAIL: JSON.stringify({
      rows: [{ PERCENTAGE: 99 }],
      notes: "PRIVATE REVIEW NOTE",
      token: "SECRET_TOKEN",
      count: 7,
      examId: exam.EXAM_TYPE_ID,
    }),
    CREATED_AT: new Date().toISOString(),
  });
  const auditResponse = await get("/api/admin/audit", adminCookie);
  assert.equal(auditResponse.status, 200);
  const event = (await auditResponse.json()).events.find(
    (v) => v.AUDIT_ID === auditId,
  );
  assert.deepEqual(JSON.parse(event.DETAIL), {
    count: 7,
    examId: exam.EXAM_TYPE_ID,
  });
  assert.equal((await get("/api/admin/audit", teacherCookie)).status, 403);
  const directoryResponse = await get("/api/admin/accounts", adminCookie);
  assert.equal(
    directoryResponse.status,
    200,
    await directoryResponse.clone().text(),
  );
  const directoryText = await directoryResponse.text();
  assert.doesNotMatch(
    directoryText,
    /PASSWORD_HASH|test-not-login|SECRET_TOKEN/,
  );
  for (const path of [
    "/assets/js/review.js",
    "/assets/js/portals.js",
    "/shared/review/workflow.js",
    "/shared/scoring/review.js",
  ]) {
    assert.equal(
      (await get(path)).status,
      404,
      "historical demo prototype must not be served",
    );
  }
});

test("bundled catalogue reload preserves current staff-attested data", async (t) => {
  const db = new LocalStore(":memory:");
  t.after(() => db.close());
  // Exercise the real initial catalogue + reload routines without a production connection.
  await initializePostgres({
    migrate(_key, fn) {
      return db.tx(fn);
    },
  });
  assert.equal(await db.count("security.Policies"), 260);
  const item = (await db.list("UNI_QUALIFICATIONS"))[0];
  const before = (
    await db.list("security.Policies", { UNI_QUAL_ID: item.UNI_QUAL_ID })
  )[0];
  const previous = JSON.parse(before.PAYLOAD);
  const staffReviewed = {
    ...previous,
    ...source,
    sourceClosingDate: close,
    calendarBasis: "official_source",
    approvalBasis: "manual_source_attestation",
    scoringMethodBasis: "configured_policy",
    minScore: 31,
  };
  await db.update(
    "security.Policies",
    { UNI_QUAL_ID: item.UNI_QUAL_ID },
    { PAYLOAD: JSON.stringify(staffReviewed) },
  );
  await db.update(
    "UNI_QUALIFICATIONS",
    { UNI_QUAL_ID: item.UNI_QUAL_ID },
    { APPLICATION_CLOSING_DATE: close },
  );
  const second = (await db.list("UNI_QUALIFICATIONS"))[1];
  const staffDraft = {
    ...profiles[1].config,
    status: "pending",
    staffEditedAt: "2026-12-28T08:00:00Z",
    minScore: null,
    source: null,
  };
  await db.update(
    "security.Policies",
    { UNI_QUAL_ID: second.UNI_QUAL_ID },
    { PAYLOAD: JSON.stringify(staffDraft) },
  );
  const imported = await db.tx(loadAdmissionProfiles);
  assert.equal(imported.preservedStaffReviewed, 1);
  assert.equal(imported.totalUpdated, 258);
  assert.equal(imported.preservedStaffDrafts, 1);
  assert.deepEqual(
    JSON.parse(
      (
        await db.list("security.Policies", { UNI_QUAL_ID: second.UNI_QUAL_ID })
      )[0].PAYLOAD,
    ),
    staffDraft,
  );
  const after = (
    await db.list("security.Policies", { UNI_QUAL_ID: item.UNI_QUAL_ID })
  )[0];
  assert.deepEqual(JSON.parse(after.PAYLOAD), staffReviewed);
});

test("public catalogue uses 26 bundled university profiles, 260 bundled and 3 independently source-reviewed references, not database records", async (t) => {
  const db = new LocalStore(":memory:");
  t.after(() => db.close());
  await db.insert("UNIVERSITIES", {
    UNIVERSITY_NAME: "Synthetic test school",
    WEBSITE: "https://example.test",
  });
  const server = createFullApplication(db).listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const get = (path) =>
    fetch("http://127.0.0.1:" + server.address().port + path);
  const response = await get("/api/universities");
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("cache-control"), "public, max-age=300");
  const directory = await response.json();
  assert.equal(directory.count, 26);
  assert.ok(
    directory.universities.some(
      (u) => u.name === "Walter Sisulu University" && u.locations.length === 4,
    ),
  );
  assert.ok(
    directory.universities.every(
      (u) =>
        u.name !== "Synthetic test school" && u.website.startsWith("https://"),
    ),
  );
  const linked = directory.universities.filter((u) => u.applicationInformation);
  assert.equal(linked.length, 25);
  assert.equal(
    directory.universities.filter(
      (u) => u.applicationInformationEvidence === "opened_official_page",
    ).length,
    22,
  );
  assert.equal(
    directory.universities.filter(
      (u) => u.applicationInformationEvidence === "indexed_official_page",
    ).length,
    2,
  );
  assert.equal(
    directory.universities.find((u) => u.name === "University of Pretoria")
      .applicationInformation,
    null,
  );
  const pretoria = directory.universities.find(
    (u) => u.name === "University of Pretoria",
  );
  assert.equal(pretoria.earlierApplicationGuide.year, 2026);
  assert.match(
    pretoria.earlierApplicationGuide.url,
    /^https:\/\/www\.up\.ac\.za\/.*\.pdf#page=4$/,
  );
  assert.match(
    pretoria.earlierApplicationGuide.scope,
    /Engineering, Built Environment and Information Technology/,
  );
  assert.match(
    directory.universities.find((u) => u.name === "Stellenbosch University")
      .applicationInformation,
    /^https:\/\/www\.su\.ac\.za\//,
  );
  assert.match(
    directory.universities.find((u) => u.name === "Walter Sisulu University")
      .applicationInformation,
    /^https:\/\/www\.waltersisulu\.ac\.za\//,
  );
  const programmes = await (await get("/api/public-programmes")).json();
  assert.equal(programmes.count, 263);
  assert.equal(programmes.bundledCount, 260);
  assert.equal(programmes.reviewedSourceCount, 3);
  assert.equal(
    new Set(
      programmes.references.map(
        (r) => r.universityId + "|" + (r.programmeCode || r.qualification),
      ),
    ).size,
    programmes.references.length,
  );
  const advanced = programmes.references.find(
    (r) => r.programmeCode === "W60020",
  );
  assert.equal(advanced.entryRoute, "tertiary_progression");
  assert.equal(advanced.nqfLevel, 7);
  assert.equal(advanced.credits, 120);
  assert.equal(advanced.durationYears, 1);
  assert.match(advanced.deliveryCampus, /Potsdam/);
  assert.match(advanced.summary, /Not an NSC APS route/);
  assert.equal(advanced.referenceBasis, "official_programme_page");
  assert.equal(advanced.sourceAcademicYear, null);
  assert.equal(advanced.sourceCheckedDate, "2026-12-28");
  assert.match(advanced.source, /^https:\/\/www\.waltersisulu\.ac\.za\//);
  assert.equal(
    programmes.references.filter((r) => r.entryRoute === "tertiary_progression")
      .length,
    1,
  );
  assert.ok(
    programmes.references.every(
      (r) =>
        r.status === "planning_reference" &&
        !("minScore" in r) &&
        !("eligible" in r) &&
        !("closingDate" in r),
    ),
  );
  assert.ok(
    programmes.references.every((r) =>
      directory.universities.some((u) => u.id === r.universityId),
    ),
  );
  assert.equal((await get("/api/offerings")).status, 401);
  assert.equal((await get("/api/catalog")).status, 401);
  assert.match(
    await (await get("/universities.html")).text(),
    /No account needed to\s+explore/,
  );
});

test("unsaved academic marks are tab-only, minimal and scoped to the signed-in learner", async () => {
  const {
    resultDraftKey,
    readPrivateDraft,
    writePrivateDraft,
    clearPrivateDrafts,
    hasPrivateDrafts,
  } = await import("../shared/scoring/private-draft.js");
  const storage = () => {
    const entries = new Map();
    return {
      get length() {
        return entries.size;
      },
      key(i) {
        return [...entries.keys()][i] ?? null;
      },
      getItem(key) {
        return entries.get(key) ?? null;
      },
      setItem(key, value) {
        entries.set(key, value);
      },
      removeItem(key) {
        entries.delete(key);
      },
    };
  };
  const local = storage(),
    tab = storage(),
    exam = 1,
    key = resultDraftKey(12, exam),
    other = resultDraftKey(123, exam);
  const rows = [
    {
      SUBJECT_ID: 1,
      SUBJECT_NAME: "Mathematics",
      SUBJECT_CODE: "MATH",
      SUBJECT_CATEGORY: "MATHEMATICS",
      PERCENTAGE: 78,
      LEARNER_ID: 12,
      VERIFIED_BY_TEACHER_ID: 44,
    },
  ];
  local.setItem(key, JSON.stringify(rows));
  local.setItem(other, JSON.stringify(rows));
  assert.equal(readPrivateDraft(tab, local, 12, exam)[0].PERCENTAGE, 78);
  const blocked = {
    setItem() {
      throw Error("quota");
    },
  };
  assert.equal(writePrivateDraft(blocked, local, 12, exam, rows), false);
  assert.ok(
    local.getItem(key),
    "old draft must survive failed session transfer",
  );
  assert.equal(writePrivateDraft(tab, local, 12, exam, rows), true);
  assert.equal(local.getItem(key), null);
  assert.equal(readPrivateDraft(tab, local, 12, exam)[0].PERCENTAGE, 78);
  assert.equal(
    "LEARNER_ID" in readPrivateDraft(tab, local, 12, exam)[0],
    false,
  );
  assert.equal(
    "VERIFIED_BY_TEACHER_ID" in readPrivateDraft(tab, local, 12, exam)[0],
    false,
  );
  assert.equal(hasPrivateDrafts(tab, local, 12), true);
  clearPrivateDrafts(tab, local, 12);
  assert.equal(hasPrivateDrafts(tab, local, 12), false);
  assert.ok(
    local.getItem(other),
    "other learners' drafts must remain untouched",
  );
});

test("shortlist sanitization and downloadable planning checklist contain no personal assessment data", async () => {
  const { sanitizeComparisonPlan, planningChecklist } =
    await import("../shared/scoring/planner-export.js");
  assert.deepEqual(
    sanitizeComparisonPlan(
      { offeringIds: [1, 1, 2, 3, 4, 99], examTypeId: 2 },
      [1, 2, 3, 4],
      [1, 2],
    ),
    { offeringIds: ["1", "2", "3"], examTypeId: "2" },
  );
  const exportText = planningChecklist([
    {
      offering: {
        university: "Example University",
        qualification: "Diploma in Example",
        APPLICATION_CLOSING_DATE: close,
        config: {
          ...source,
          sourceAcademicYear: 2027,
          calendarBasis: "configured_intake_window",
          notes: "PRIVATE STAFF NOTE",
        },
      },
      eligible: true,
      total: 39,
      learnerName: "PRIVATE LEARNER",
      missingDocuments: ["PERSONAL DOCUMENT STATUS"],
      unverifiedDocuments: ["PRIVATE VERIFICATION"],
      requiredDocuments: [
        "Grade 11 Final Report",
        "Certified Copy of Identity Document",
      ],
    },
  ]);
  assert.match(exportText, /Planning date only — NOT a confirmed deadline/);
  assert.match(exportText, /Diploma in Example/);
  assert.match(exportText, /Grade 11 Final Report/);
  assert.doesNotMatch(
    exportText,
    /PRIVATE STAFF NOTE|PRIVATE LEARNER|PERSONAL DOCUMENT STATUS|PRIVATE VERIFICATION|39 APS/,
  );
  assert.doesNotMatch(
    planningChecklist([
      {
        offering: {
          config: { source: "https://user:pass@example.test" },
          university: "Example",
          qualification: "Test",
        },
      },
    ]),
    /user:pass/,
  );
});

test("normalized duplicate accounts fail sign-in closed instead of selecting an arbitrary legacy identity", async (t) => {
  const db = new LocalStore(":memory:");
  t.after(() => db.close());
  await seedLookups(db, { development: true });
  const school = (await db.list("SCHOOLS"))[0];
  const password = "synthetic long password";
  const hash = await passwordHash(password);
  const first = await db.createPerson(
    { FIRST_NAME: "Test", LAST_NAME: "First", EMAIL: "duplicate@example.test" },
    { type: "L", schoolId: school.SCHOOL_ID },
  );
  const second = await db.createPerson(
    { FIRST_NAME: "Test", LAST_NAME: "Second", EMAIL: "second@example.test" },
    { type: "L", schoolId: school.SCHOOL_ID },
  );
  const account = async (person, username) =>
    db.insert("security.Accounts", {
      ACCOUNT_ID: randomUUID(),
      PERSON_ID: person.PERSON_ID,
      USERNAME: username,
      PASSWORD_HASH: hash,
      DISABLED: 0,
    });
  await account(first, "duplicate@example.test");
  await db.insert("security.EmailVerifications", {
    PERSON_ID: first.PERSON_ID,
    VERIFIED_AT: new Date().toISOString(),
  });
  const server = createFullApplication(db).listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const login = () =>
    fetch("http://127.0.0.1:" + server.address().port + "/api/auth/login", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ username: "DUPLICATE@example.test", password }),
    });
  assert.equal((await login()).status, 200);
  await account(second, " DUPLICATE@EXAMPLE.TEST ");
  assert.equal(
    (await db.findAccountsByUsername("duplicate@example.test")).length,
    2,
  );
  assert.ok(
    (await db.accountDirectory()).every((row) => !("PASSWORD_HASH" in row)),
  );
  const ambiguous = await login();
  assert.equal(ambiguous.status, 401);
  assert.equal(ambiguous.headers.get("set-cookie"), null);
  assert.doesNotMatch(
    await ambiguous.text(),
    /duplicate|ambiguous|administrator review/i,
  );
});

test("login limits distributed account guessing and password spraying without storing clear-text identities", async (t) => {
  const db = new LocalStore(":memory:");
  t.after(() => db.close());
  const previous = process.env.TRUST_PROXY;
  process.env.TRUST_PROXY = "1";
  t.after(() => {
    if (previous === undefined) delete process.env.TRUST_PROXY;
    else process.env.TRUST_PROXY = previous;
  });
  const server = createFullApplication(db).listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const login = (username, ip) =>
    fetch("http://127.0.0.1:" + server.address().port + "/api/auth/login", {
      method: "POST",
      headers: { "content-type": "application/json", "x-forwarded-for": ip },
      body: JSON.stringify({
        username,
        password: "synthetic incorrect password",
      }),
    });
  for (let i = 1; i <= 10; i++) {
    const result = await login("absent@example.test", "198.51.100." + i);
    assert.equal(result.status, i === 10 ? 429 : 401);
  }
  assert.equal(
    (await login("absent@example.test", "198.51.100.11")).status,
    429,
  );
  assert.equal(
    (await login("another@example.test", "198.51.100.11")).status,
    401,
  );
  const ip = "203.0.113.12";
  const key = digest("login|ip|" + ip);
  await db.insert("security.LoginAttempts", {
    ATTEMPT_KEY: key,
    FAILURES: 99,
    WINDOW_START: new Date().toISOString(),
    BLOCKED_UNTIL: "",
  });
  assert.equal((await login("spray@example.test", ip)).status, 429);
  const rows = await db.list("security.LoginAttempts");
  assert.ok(rows.every((row) => /^[a-f0-9]{64}$/.test(row.ATTEMPT_KEY)));
});

test("official source allowlist handles verified aliases, rejects lookalikes, credentials and nonmatching institutions", async () => {
  const { officialUniversitySource } =
    await import("../server/public-directory.js");
  assert.ok(
    officialUniversitySource(
      "https://www.waltersisulu.ac.za/programme",
      "Walter Sisulu University",
    ),
  );
  assert.ok(
    officialUniversitySource(
      "https://www.su.ac.za/en/apply",
      "Stellenbosch University",
    ),
  );
  for (const invalid of [
    "https://www.wsu.ac.za.example.test/",
    "https://www.up.ac.za/test",
    "http://wsu.ac.za/test",
    "https://user:password@wsu.ac.za",
    "https://wsu.ac.za/test?token=abc",
    "https://wsu.ac.za:444/test",
  ])
    assert.equal(
      officialUniversitySource(invalid, "Walter Sisulu University"),
      null,
      invalid,
    );
});
