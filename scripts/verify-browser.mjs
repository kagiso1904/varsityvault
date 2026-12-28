// Optional local browser regression. Synthetic records exist only in a fresh in-memory store and loopback server.
import { LocalStore } from "../server/storage.js";
import { createFullApplication } from "../server/app.js";
import { seedLookups } from "../server/seed.js";
import { digest } from "../server/security.js";
const playwright = await import(
  process.env.PLAYWRIGHT_MODULE || "playwright"
).catch(() => {
  throw new Error(
    "Install Playwright in a local test environment or set PLAYWRIGHT_MODULE to its module path. Browser tests never download or deploy anything.",
  );
});
const chromium = playwright.chromium || playwright.default?.chromium;
process.env.PUBLIC_REGISTRATION_ENABLED = "false";
process.env.DOCUMENT_UPLOADS_ENABLED = "false";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import assert from "node:assert/strict";
const db = new LocalStore(":memory:");
await seedLookups(db, { development: true });
const school = (await db.list("SCHOOLS"))[0];
const learner = await db.createPerson(
  { FIRST_NAME: "Test", LAST_NAME: "Learner", EMAIL: "learner@example.test" },
  { type: "L", schoolId: school.SCHOOL_ID },
);
const teacher = await db.createPerson(
  { FIRST_NAME: "Test", LAST_NAME: "Teacher", EMAIL: "teacher@example.test" },
  { type: "T", schoolId: school.SCHOOL_ID },
);
const session = async (person) => {
  const token = randomUUID();
  await db.insert("security.Accounts", {
    ACCOUNT_ID: randomUUID(),
    PERSON_ID: person.PERSON_ID,
    USERNAME: randomUUID(),
    DISABLED: 0,
    PASSWORD_HASH: "not-login",
  });
  await db.insert("security.Sessions", {
    TOKEN_HASH: digest(token),
    PERSON_ID: person.PERSON_ID,
    CSRF: "test",
    EXPIRES: new Date(Date.now() + 600000).toISOString(),
  });
  return token;
};
const [learnerToken, teacherToken] = await Promise.all([
  session(learner),
  session(teacher),
]);
const university = (await db.list("UNIVERSITIES"))[0];
const prog = await db.insert("PROGRAMS", { PROGRAM_NAME: "Test study area" });
for (let n of [1, 2, 3]) {
  const qualification = await db.insert("QUALIFICATIONS", {
    QUAL_NAME: "Test qualification " + n,
    PROGRAM_ID: prog.PROGRAM_ID,
  });
  const offering = await db.insert("UNI_QUALIFICATIONS", {
    UNIVERSITY_ID: university.UNIVERSITY_ID,
    QUAL_ID: qualification.QUAL_ID,
    APPLICATION_CLOSING_DATE: "2027-09-30",
  });
  await db.insert("security.Policies", {
    UNI_QUAL_ID: offering.UNI_QUAL_ID,
    PAYLOAD: JSON.stringify({
      intake: 2028,
      status: "verified",
      source: "https://university.example/test",
      sourceAcademicYear: 2027,
      approvalBasis: "application_configuration",
      calendarBasis: "configured_intake_window",
      minScore: n * 10,
      active: true,
      openingDate: "2027-04-01",
      closingTime: "23:59",
    }),
  });
}
const ex = (await db.list("EXAM_TYPES"))[0];
for (const code of ["ENGHL", "ZULFAL", "MATH", "LFSC", "GEOG", "PHSC", "LO"]) {
  const subject = (await db.list("SUBJECTS", { SUBJECT_CODE: code }))[0];
  await db.insert("LEARNER_RESULTS", {
    LEARNER_ID: learner.PERSON_ID,
    EXAM_TYPE_ID: ex.EXAM_TYPE_ID,
    SUBJECT_ID: subject.SUBJECT_ID,
    PERCENTAGE: 70,
    VERIFICATION_STATUS_ID: 2,
  });
}
const server = createFullApplication(db).listen(0, "127.0.0.1");
await once(server, "listening");
const url = "http://127.0.0.1:" + server.address().port;
let browser;
try {
  browser = await chromium.launch({
    executablePath: process.env.BROWSER_TEST_CHROMIUM || undefined,
    args: process.env.BROWSER_TEST_ARGS
      ? JSON.parse(process.env.BROWSER_TEST_ARGS)
      : [],
  });

  const guest = await browser.newContext({
    viewport: { width: 1440, height: 900 },
  });
  const gpage = await guest.newPage();
  const guestErrors = [];
  gpage.on("pageerror", (e) => guestErrors.push(e.message));
  await gpage.goto(url + "/");
  await gpage
    .locator('.landing-hero-actions a[href="/universities.html"]')
    .click();
  await gpage.locator(".directory-card").nth(11).waitFor();
  assert.match(
    await gpage.locator("#directory-status").innerText(),
    /Showing 12 of 26 universities/,
  );
  await gpage.locator("#directory-more").click();
  assert.equal(await gpage.locator(".directory-card").count(), 24);
  await gpage.locator("#directory-query").fill("WSU");
  assert.equal(await gpage.locator(".directory-card").count(), 1);
  assert.match(
    await gpage.locator(".directory-card").innerText(),
    /Walter Sisulu University/,
  );
  await gpage.locator("#directory-province").selectOption("Gauteng");
  assert.equal(await gpage.locator(".directory-card").count(), 0);
  await gpage.locator("#directory-province").selectOption("Eastern Cape");
  assert.equal(await gpage.locator(".directory-card").count(), 1);
  await gpage.locator(".directory-card button").click();
  assert.equal(
    await gpage.locator("#directory-university").inputValue(),
    "wsu",
  );
  assert.equal(await gpage.locator(".directory-card").count(), 10);
  assert.match(
    await gpage.locator(".directory-card").first().innerText(),
    /Planning reference/,
  );

  await gpage.locator("#directory-clear").click();
  await gpage.locator('input[value="universities"]').check();
  await gpage.setViewportSize({ width: 390, height: 844 });
  assert.equal(
    await gpage.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
    true,
  );
  assert.deepEqual(guestErrors, []);
  await guest.close();
  const ctx = await browser.newContext({
    viewport: { width: 1440, height: 900 },
  });
  await ctx.addCookies([{ name: "vv_session", value: learnerToken, url }]);
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(url + "/learner/compare.html");
  await page.locator("#run-compare").waitFor();
  const selects = page.locator("[data-compare-choice]");
  await page.locator("#compare-search").fill("qualification 2");
  assert.equal(await selects.nth(0).locator("option").count(), 2);
  await page.locator("#compare-search").fill("");
  await selects.nth(0).selectOption("1");
  await selects.nth(1).selectOption("1");
  await page.locator("#run-compare").click();
  assert.match(
    await page.locator("#comparison-results").innerText(),
    /different programmes/,
  );
  await selects.nth(1).selectOption("2");
  await page.locator("#compare-exam").selectOption(String(ex.EXAM_TYPE_ID));
  await page.locator("#run-compare").click();
  await page.locator(".comparison-card").nth(1).waitFor();
  assert.equal(await page.locator(".comparison-card").count(), 2);
  assert.match(
    await page.locator("#comparison-results").innerText(),
    /Planning estimate from 2027 source/,
  );
  assert.match(
    await page.locator("#comparison-results").innerText(),
    /Meets configured planning minimum/,
  );

  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForFunction(
    () =>
      document
        .querySelector("#sidebar-toggle")
        .getAttribute("aria-expanded") === "false" &&
      document.querySelector(".sidebar").inert &&
      document.querySelector(".sidebar").getBoundingClientRect().right <= 0,
  );
  assert.equal(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
    true,
  );
  await page.locator("#sidebar-toggle").click();
  await page.waitForFunction(
    () =>
      document
        .querySelector("#sidebar-toggle")
        .getAttribute("aria-expanded") === "true" &&
      !document.querySelector(".sidebar").inert,
  );
  await page.keyboard.press("Escape");
  await page.waitForFunction(
    () =>
      document.activeElement.id === "sidebar-toggle" &&
      document.querySelector(".sidebar").inert &&
      document.querySelector(".sidebar").getBoundingClientRect().right <= 0,
  );
  await page.locator("#clear-compare").click();
  assert.equal(await selects.nth(0).inputValue(), "");
  assert.equal(errors.length, 0, errors.join("\n"));
  await page.goto(url + "/learner/results.html?examTypeId=" + ex.EXAM_TYPE_ID);
  await page.locator("[data-mark]").first().waitFor();
  const draftKey =
    "vv-results-draft-" + learner.PERSON_ID + "-" + ex.EXAM_TYPE_ID;
  await page.locator("[data-mark]").first().fill("73");
  assert.equal(
    await page.evaluate((key) => localStorage.getItem(key), draftKey),
    null,
  );
  assert.ok(
    await page.evaluate((key) => sessionStorage.getItem(key), draftKey),
  );
  await page.reload();
  await page.locator("[data-mark]").first().waitFor();
  assert.equal(await page.locator("[data-mark]").first().inputValue(), "73");
  page.once("dialog", (d) => d.dismiss());
  await page.locator(".portal-account").click();
  assert.match(page.url(), /learner\/results/);
  page.once("dialog", (d) => d.accept());
  await page.locator(".portal-account").click();
  await page.waitForURL(url + "/");
  assert.equal(
    await page.evaluate((key) => sessionStorage.getItem(key), draftKey),
    null,
  );
  assert.equal(
    await db.count("LEARNER_RESULTS", { LEARNER_ID: learner.PERSON_ID }),
    7,
  );
  await ctx.close();
  const tctx = await browser.newContext({
    viewport: { width: 1440, height: 900 },
  });
  await tctx.addCookies([{ name: "vv_session", value: teacherToken, url }]);
  const tp = await tctx.newPage();
  tp.on("pageerror", (e) => errors.push(e.message));
  await tp.goto(url + "/teacher/learners.html");
  await tp.locator("[data-learner-summary]").hover();
  assert.equal(
    await tp
      .locator("[data-learner-summary]")
      .evaluate((el) => getComputedStyle(el).color),
    "rgb(59, 41, 40)",
  );
  await tp.locator("[data-learner-summary]").click();
  await tp.getByText("Test Learner · Guidance summary").waitFor();
  assert.match(
    await tp.locator("#guidance-summary").innerText(),
    /Grade 11 Final/,
  );
  assert.match(await tp.locator("#guidance-summary").innerText(), /36/);
  assert.equal(errors.length, 0, errors.join("\n"));
  await tp.locator("#guidance-summary a").click();
  await tp.getByText("Results Verification").waitFor();
  assert.equal(
    await tp.locator("#learner").inputValue(),
    String(learner.PERSON_ID),
  );
  await tctx.close();
  console.log(
    "PASS guest discovery, learner comparison, source labels, private academic drafts, mobile keyboard navigation and teacher guidance",
  );
} finally {
  await browser?.close();
  await new Promise((r) => server.close(r));
  db.close();
}
