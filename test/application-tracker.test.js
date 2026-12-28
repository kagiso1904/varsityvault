import test from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { randomUUID } from "node:crypto";
import { LocalStore } from "../server/storage.js";
import { createFullApplication } from "../server/app.js";
import { seedLookups } from "../server/seed.js";
import { digest } from "../server/security.js";
import {
  snapshot,
  records,
  reviewVersion,
} from "../server/admission-versions.js";

test("bounded application pages search only in-role records and supply evidence lazily and idempotently", async (t) => {
  const db = new LocalStore(":memory:");
  t.after(() => db.close());
  await seedLookups(db, { development: true });
  const school = (await db.list("SCHOOLS"))[0],
    otherSchool = await db.insert("SCHOOLS", {
      SCHOOL_NAME: "Other isolated school",
      EMIS_NUMBER: "TEST-OTHER",
    });
  const [uni, otherUni] = await db.list("UNIVERSITIES");
  const account = async (type, schoolId, universityId, firstName) => {
    const p = await db.createPerson(
      {
        FIRST_NAME: firstName,
        LAST_NAME: "Fixture",
        EMAIL: randomUUID() + "@example.test",
      },
      { type, schoolId, universityId },
    );
    const token = randomUUID();
    await db.insert("security.Accounts", {
      ACCOUNT_ID: randomUUID(),
      PERSON_ID: p.PERSON_ID,
      USERNAME: randomUUID(),
      DISABLED: 0,
      PASSWORD_HASH: "synthetic",
    });
    await db.insert("security.Sessions", {
      TOKEN_HASH: digest(token),
      PERSON_ID: p.PERSON_ID,
      CSRF: "test",
      EXPIRES: new Date(Date.now() + 60000).toISOString(),
    });
    return { id: p.PERSON_ID, cookie: "vv_session=" + token };
  };
  const learner = await account("L", school.SCHOOL_ID, null, "LearnerOne");
  const other = await account("L", otherSchool.SCHOOL_ID, null, "SecretOther");
  const teacher = await account("T", school.SCHOOL_ID, null, "Teacher");
  const rep = await account("R", null, uni.UNIVERSITY_ID, "Representative");
  const admin = await account("A", school.SCHOOL_ID, null, "Administrator");
  const program = await db.insert("PROGRAMS", {
    PROGRAM_NAME: "Isolated study area",
  });
  const mode = (await db.list("STUDY_MODES"))[0];
  const statuses = await db.list("APPLICATION_STATUSES");
  const statusId = (name) =>
    statuses.find((s) => s.STATUS_NAME === name).STATUS_ID;
  const applications = [];
  for (let n = 1; n <= 26; n++) {
    const qual = await db.insert("QUALIFICATIONS", {
      QUAL_NAME:
        "Planning programme " +
        String(n).padStart(2, "0") +
        (n === 5 ? "% literal" : ""),
      PROGRAM_ID: program.PROGRAM_ID,
    });
    const offer = await db.insert("UNI_QUALIFICATIONS", {
      UNIVERSITY_ID: n % 2 ? uni.UNIVERSITY_ID : otherUni.UNIVERSITY_ID,
      QUAL_ID: qual.QUAL_ID,
      APPLICATION_CLOSING_DATE: "2027-09-30",
    });
    const status =
      n === 26
        ? "Admitted"
        : n % 3 === 0
          ? "Screened by Career Teacher"
          : "Submitted";
    applications.push(
      await db.insert("APPLICATIONS", {
        LEARNER_ID: learner.id,
        UNI_QUAL_ID: offer.UNI_QUAL_ID,
        APPLICATION_DATE: "2026-12-28",
        ACADEMIC_YEAR: 2028,
        STUDY_MODE_ID: mode.STUDY_MODE_ID,
        STATUS_ID: statusId(status),
      }),
    );
    if (n === 1)
      await db.insert("APPLICATIONS", {
        LEARNER_ID: other.id,
        UNI_QUAL_ID: offer.UNI_QUAL_ID,
        APPLICATION_DATE: "2026-12-28",
        ACADEMIC_YEAR: 2028,
        STUDY_MODE_ID: mode.STUDY_MODE_ID,
        STATUS_ID: statusId("Submitted"),
      });
  }
  const server = createFullApplication(db).listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const base = "http://127.0.0.1:" + server.address().port;
  const get = (path, acct) =>
    fetch(base + path, { headers: acct ? { cookie: acct.cookie } : {} });
  const post = (path, acct, body) =>
    fetch(base + path, {
      method: "POST",
      headers: {
        cookie: acct.cookie,
        "x-csrf-token": "test",
        "content-type": "application/json",
      },
      body: JSON.stringify(body),
    });
  const query = async (acct, params = {}) => {
    const response = await get(
      "/api/applications?" + new URLSearchParams(params),
      acct,
    );
    assert.equal(response.status, 200, await response.clone().text());
    return response.json();
  };
  const originalList = db.list.bind(db);
  let fileRowsRead = 0;
  db.list = async (table, where) => {
    if (table === "DOCUMENTS") fileRowsRead++;
    return originalList(table, where);
  };
  const first = await query(learner),
    second = await query(learner, { page: "2" });
  assert.deepEqual(first.pagination, {
    page: 1,
    pageSize: 20,
    total: 26,
    totalPages: 2,
  });
  assert.equal(first.applications.length, 20);
  assert.equal(second.applications.length, 6);
  assert.equal(
    new Set(
      [...first.applications, ...second.applications].map(
        (a) => a.APPLICATION_ID,
      ),
    ).size,
    26,
  );
  assert.ok(first.applications.every((a) => !("reviewToken" in a)));
  assert.equal(
    fileRowsRead,
    0,
    "bulk application listing must not hash private file bodies",
  );
  assert.equal((await query(learner, { page: "999" })).pagination.page, 2);
  assert.equal(
    (await query(learner, { q: "programme 05" })).pagination.total,
    1,
  );
  assert.equal(
    (await query(learner, { q: "%" })).pagination.total,
    1,
    "wildcards must be treated literally",
  );
  assert.equal(
    (await query(learner, { q: "SecretOther" })).pagination.total,
    0,
  );
  assert.equal(
    (await query(teacher, { q: "SecretOther" })).pagination.total,
    0,
  );
  assert.equal((await query(admin, { q: "SecretOther" })).pagination.total, 1);
  assert.equal((await query(rep, { status: "Submitted" })).pagination.total, 0);
  const repList = await query(rep, { pageSize: "50" });
  assert.ok(
    repList.applications.every(
      (a) =>
        String(a.offering.UNIVERSITY_ID) === String(uni.UNIVERSITY_ID) &&
        a.status !== "Submitted",
    ),
  );
  for (const bad of [
    { page: "0" },
    { pageSize: "51" },
    { q: "x".repeat(121) },
    { status: "Invented" },
  ])
    assert.equal(
      (await get("/api/applications?" + new URLSearchParams(bad), learner))
        .status,
      400,
    );

  const app = applications[0],
    contextPath = "/api/applications/" + app.APPLICATION_ID + "/supply-context",
    supplyPath = "/api/applications/" + app.APPLICATION_ID + "/supply-results";
  assert.equal((await get(contextPath, other)).status, 404);
  assert.equal((await get(contextPath, teacher)).status, 403);
  assert.equal(
    (await (await get(contextPath, learner)).json()).canSupply,
    false,
  );
  const exam = (
      await db.list("EXAM_TYPES", { EXAM_TYPE_NAME: "Grade 11 Final" })
    )[0],
    verified = (
      await db.list("VERIFICATION_STATUSES", {
        VERIFICATION_STATUS_NAME: "Verified",
      })
    )[0];
  const requirement = async (acct, offeringId) => {
    const response = await get(
      "/api/offerings/" +
        offeringId +
        "/requirements?examTypeId=" +
        exam.EXAM_TYPE_ID,
      acct,
    );
    assert.equal(response.status, 200, await response.clone().text());
    return response.json();
  };
  // The oldest application is on page two. Exact requirements status must
  // still detect it, but never expose another learner's application.
  assert.ok(
    second.applications.some((a) => a.APPLICATION_ID === app.APPLICATION_ID),
  );
  assert.equal(
    (await requirement(learner, app.UNI_QUAL_ID)).alreadyApplied,
    true,
  );
  assert.equal(
    (await requirement(other, applications[1].UNI_QUAL_ID)).alreadyApplied,
    false,
  );
  assert.equal(
    (await requirement(other, app.UNI_QUAL_ID)).alreadyApplied,
    true,
  );
  const subjectIds = [];
  for (const code of [
    "ENGHL",
    "ZULFAL",
    "MATH",
    "LFSC",
    "GEOG",
    "PHSC",
    "LO",
  ]) {
    const subject = (await db.list("SUBJECTS", { SUBJECT_CODE: code }))[0];
    subjectIds.push(subject.SUBJECT_ID);
    await db.insert("LEARNER_RESULTS", {
      LEARNER_ID: learner.id,
      EXAM_TYPE_ID: exam.EXAM_TYPE_ID,
      SUBJECT_ID: subject.SUBJECT_ID,
      PERCENTAGE: 70,
      VERIFICATION_STATUS_ID: verified.VERIFICATION_STATUS_ID,
    });
  }
  let context = await (await get(contextPath, learner)).json();
  assert.equal(context.complete, true);
  assert.equal(context.verified, true);
  assert.equal(context.resultVersion, null);
  assert.equal(context.canSupply, false);
  assert.equal("reviewToken" in context, false);
  await snapshot(db, learner.id, learner.id, exam.EXAM_TYPE_ID);
  context = await (await get(contextPath, learner)).json();
  assert.equal(context.canSupply, true);
  assert.ok(context.reviewToken);
  assert.equal("rows" in context, false);
  const original = {
    examTypeId: context.examTypeId,
    resultVersion: context.resultVersion,
    reviewToken: context.reviewToken,
  };
  await db.update(
    "LEARNER_RESULTS",
    {
      LEARNER_ID: learner.id,
      EXAM_TYPE_ID: exam.EXAM_TYPE_ID,
      SUBJECT_ID: subjectIds[0],
    },
    { PERCENTAGE: 71 },
  );
  await snapshot(db, learner.id, learner.id, exam.EXAM_TYPE_ID);
  assert.equal((await post(supplyPath, learner, original)).status, 409);
  assert.equal(
    (await records(db, "admissions.binding", String(app.APPLICATION_ID)))
      .length,
    0,
  );
  context = await (await get(contextPath, learner)).json();
  assert.equal(context.canSupply, true);
  const before = await reviewVersion(db, app),
    body = {
      examTypeId: context.examTypeId,
      resultVersion: context.resultVersion,
      reviewToken: context.reviewToken,
    };
  const result = await post(supplyPath, learner, body);
  assert.equal(result.status, 200, await result.clone().text());
  assert.notEqual(
    await reviewVersion(db, app),
    before,
    "binding metadata must invalidate prior evidence token",
  );
  const again = await post(supplyPath, learner, body);
  assert.equal(again.status, 200);
  assert.equal((await again.json()).alreadySupplied, true);
  assert.equal(
    (await records(db, "admissions.binding", String(app.APPLICATION_ID)))
      .length,
    1,
  );
  assert.equal(
    await db.count("APPLICATION_PROCESSES", {
      APPLICATION_ID: app.APPLICATION_ID,
    }),
    1,
  );
  context = await (await get(contextPath, learner)).json();
  assert.equal(context.alreadySupplied, true);
  assert.equal(context.canSupply, false);
  assert.equal("reviewToken" in context, false);
  const closed = await (
    await get(
      "/api/applications/" +
        applications.at(-1).APPLICATION_ID +
        "/supply-context",
      learner,
    )
  ).json();
  assert.equal(closed.canSupply, false);
  assert.match(closed.reason, /closed/);
  assert.equal(
    (await requirement(learner, app.UNI_QUAL_ID)).initialApplicationRoute,
    "grade11_school_workflow",
  );
  // An incomplete newer final NSC record still invalidates the earlier-score
  // basis for a *new* internal Grade-11-first application, but does not hide
  // existing tracker records or another learner's own route.
  const finalExam = (
    await db.list("EXAM_TYPES", { EXAM_TYPE_NAME: "Grade 12 Final (NSC)" })
  )[0];
  await db.insert("LEARNER_RESULTS", {
    LEARNER_ID: learner.id,
    EXAM_TYPE_ID: finalExam.EXAM_TYPE_ID,
    SUBJECT_ID: subjectIds[0],
    PERCENTAGE: 20,
    VERIFICATION_STATUS_ID: verified.VERIFICATION_STATUS_ID,
  });
  const historical = await requirement(learner, app.UNI_QUAL_ID);
  assert.equal(historical.initialApplicationRoute, "official_final_nsc");
  assert.equal(historical.alreadyApplied, true);
  assert.equal(
    (await requirement(other, app.UNI_QUAL_ID)).initialApplicationRoute,
    "grade11_school_workflow",
  );
  const rejected = await post("/api/applications", learner, {
    offeringId: app.UNI_QUAL_ID,
    studyModeId: mode.STUDY_MODE_ID,
  });
  assert.equal(rejected.status, 409);
  assert.match(
    (await rejected.json()).error,
    /Grade 12 Final \(NSC\) results are already recorded/,
  );
  assert.equal((await query(learner)).pagination.total, 26);
});
