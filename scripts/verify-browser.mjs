// Optional local browser regression. Synthetic records exist only in a fresh in-memory store and loopback server.
import { LocalStore } from "../server/storage.js";
import { createFullApplication } from "../server/app.js";
import { seedLookups } from "../server/seed.js";
import { digest, passwordHash } from "../server/security.js";
import { currentTotp } from "../server/mfa.js";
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
import { randomUUID, randomBytes } from "node:crypto";
process.env.SECURITY_ENCRYPTION_KEY = randomBytes(32).toString("base64");
import { once } from "node:events";
import { readFile, mkdir } from "node:fs/promises";
import { join } from "node:path";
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
const representative = await db.createPerson(
  {
    FIRST_NAME: "Test",
    LAST_NAME: "Representative",
    EMAIL: "rep@example.test",
  },
  { type: "R", universityId: university.UNIVERSITY_ID },
);
const representativeToken = await session(representative);
const administrator = await db.createPerson(
  {
    FIRST_NAME: "Test",
    LAST_NAME: "Administrator",
    EMAIL: "admin@example.test",
  },
  { type: "A", schoolId: school.SCHOOL_ID },
);
const administratorToken = await session(administrator);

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
const submitted = (
  await db.list("APPLICATION_STATUSES", { STATUS_NAME: "Submitted" })
)[0];
const submittedAction = (
  await db.list("ACTIONS", { ACTION_NAME: "Submitted" })
)[0];
const studyMode = (await db.list("STUDY_MODES"))[0];
const app = await db.insert("APPLICATIONS", {
  APPLICATION_DATE: "2026-12-28",
  ACADEMIC_YEAR: 2028,
  STUDY_MODE_ID: studyMode.STUDY_MODE_ID,
  UNI_QUAL_ID: 1,
  LEARNER_ID: learner.PERSON_ID,
  STATUS_ID: submitted.STATUS_ID,
});
await db.insert("APPLICATION_PROCESSES", {
  APPLICATION_ID: app.APPLICATION_ID,
  ACTION_ID: submittedAction.ACTION_ID,
  ACTION_DATE: "2026-12-28",
});
for (const type of (await db.list("DOCUMENT_TYPES")).filter(
  (d) => d.IS_MANDATORY,
)) {
  await db.insert("DOCUMENTS", {
    PERSON_ID: learner.PERSON_ID,
    DOCUMENT_TYPE_ID: type.DOCUMENT_TYPE_ID,
    DOCUMENT_NAME: type.DOCUMENT_TYPE_NAME,
    DOCUMENT_BLOB: Buffer.from(
      "%PDF-1.7\n1 0 obj\n<< /Type /Catalog >>\nendobj\n%%EOF\n",
    ),
    FILE_NAME: "synthetic.pdf",
    MIME_TYPE: "application/pdf",
    VERIFICATION_STATUS_ID: 2,
  });
}
await db.insert("PROSPECTUSES", {
  UNIVERSITY_ID: university.UNIVERSITY_ID,
  PROSPECTUS_FILE: Buffer.from("%PDF-1.7\n%%EOF\n"),
  PROSPECTUS_FILENAME: "Test-only guide.pdf",
  PROSPECTUS_MIMETYPE: "application/pdf",
  PROSPECTUS_DATE: "2026-12-28",
});
const server = createFullApplication(db).listen(0, "127.0.0.1");
await once(server, "listening");
const url = "http://127.0.0.1:" + server.address().port;
let browser;
const axeScript = process.env.AXE_CORE_SCRIPT;
const captureDirectory = process.env.BROWSER_QA_CAPTURE_DIR;
const axeViolations = [];
async function checkAccessibility(page, scope, { capture = true } = {}) {
  if (!axeScript && !captureDirectory) return;
  await page.evaluate(() => document.fonts.ready);
  const viewport = page.viewportSize();
  if (viewport?.width <= 400) {
    assert.equal(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
      true,
      scope + " must fit the viewport",
    );
  }
  if (captureDirectory && capture) {
    await mkdir(captureDirectory, { recursive: true });
    const name = scope.toLowerCase().replace(/[^a-z0-9]+/g, "-");
    await page.screenshot({
      path: join(captureDirectory, name + "-" + viewport.width + ".png"),
      animations: "disabled",
    });
  }
  if (!axeScript) return;
  await page.evaluate(await readFile(axeScript, "utf8"));
  const result = await page.evaluate(() =>
    window.axe.run({
      runOnly: {
        type: "tag",
        values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"],
      },
    }),
  );
  const issues = result.violations.map(({ id, impact, nodes }) => ({
    id,
    impact,
    targets: nodes.map((n) => n.target),
  }));
  if (issues.length) axeViolations.push({ scope, issues });
}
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
  await checkAccessibility(gpage, "Guest landing");
  assert.equal(await gpage.locator("[data-lucide]:not(svg)").count(), 0);
  const mobile = await browser.newContext({
    viewport: { width: 390, height: 844 },
  });
  const mpage = await mobile.newPage();
  const mobileAssets = new Set();
  mpage.on("response", (res) => mobileAssets.add(new URL(res.url()).pathname));
  await mpage.goto(url + "/");
  assert.ok(mobileAssets.has("/assets/images/campus-hero-mobile.webp"));
  assert.equal(mobileAssets.has("/assets/images/campus-hero.jpg"), false);
  await mpage
    .getByRole("navigation", { name: "Main navigation" })
    .getByText("Help")
    .waitFor();
  assert.equal(await mpage.locator("[data-lucide]:not(svg)").count(), 0);
  await checkAccessibility(mpage, "Guest landing mobile");
  assert.equal(
    await mpage.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
    true,
  );
  await mobile.close();
  await gpage.goto(url + "/help.html");
  await gpage
    .getByText("Public registration is currently disabled.", { exact: false })
    .waitFor();
  await gpage
    .getByText("Self-service uploads are currently disabled.", { exact: false })
    .waitFor();
  assert.match(
    await gpage.locator("#application-checklist").innerText(),
    /not submission to a university/,
  );
  await checkAccessibility(gpage, "Guest help");
  await gpage.goto(url + "/login.html");
  await gpage
    .getByText("New learner registration is currently unavailable.", {
      exact: false,
    })
    .waitFor();
  assert.equal(await gpage.locator(".auth-tabs").isVisible(), false);
  assert.equal(
    await gpage
      .getByRole("link", { name: "university finder without an account" })
      .getAttribute("href"),
    "/universities.html",
  );
  await checkAccessibility(gpage, "Sign in");
  await gpage.setViewportSize({ width: 320, height: 720 });
  await gpage.locator("#auth-card").waitFor();
  await checkAccessibility(gpage, "Sign in mobile 320");
  await gpage.goto(url + "/mfa-setup.html");
  await gpage
    .getByText(
      "Sign in as an administrator to set up multi-factor authentication.",
    )
    .waitFor();
  assert.equal(await gpage.locator("#mfa-start").isVisible(), false);
  assert.equal(await gpage.locator("#mfa-skip").isVisible(), false);
  await checkAccessibility(gpage, "MFA guest setup unavailable mobile");
  await gpage.setViewportSize({ width: 1440, height: 900 });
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
  assert.equal(await gpage.locator(".directory-card").count(), 12);
  assert.match(
    await gpage.locator("#directory-status").innerText(),
    /Showing 12 of 13/,
  );
  await gpage.locator("#directory-more").click();
  assert.equal(await gpage.locator(".directory-card").count(), 13);
  assert.match(
    await gpage.locator(".directory-cards").innerText(),
    /Planning reference/,
  );

  await gpage.locator("#directory-route").selectOption("tertiary_progression");
  assert.equal(await gpage.locator(".directory-card").count(), 1);
  assert.match(await gpage.locator(".directory-card").innerText(), /W60020/);
  assert.match(
    await gpage.locator(".directory-card").innerText(),
    /no NSC APS/,
  );
  await gpage
    .locator(".directory-card")
    .getByRole("link", { name: "Open shareable reference", exact: false })
    .click();
  await gpage
    .getByText("Viewing one shareable public reference", { exact: false })
    .waitFor();
  assert.equal(await gpage.locator(".directory-card").count(), 1);
  assert.equal(
    await gpage.evaluate(() => location.hash),
    "#programme=wsu%7CW60020",
  );
  await checkAccessibility(gpage, "Public shared exact programme");
  await gpage.locator(".directory-card button[data-shortlist-key]").click();
  assert.equal(await gpage.locator(".directory-plan-card").count(), 1);
  await gpage
    .locator(".directory-card")
    .getByRole("button", { name: "View shortlist (1 of 3)" })
    .click();
  assert.equal(
    await gpage.evaluate(() => document.activeElement.id),
    "directory-plan-title",
  );
  await checkAccessibility(gpage, "Public progression reference and shortlist");
  await gpage.locator("#directory-plan-clear").click();
  await gpage.locator("#directory-clear").click();
  await gpage.locator('input[value="universities"]').check();
  await gpage.setViewportSize({ width: 390, height: 844 });
  assert.equal(
    await gpage.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
    true,
  );
  await checkAccessibility(gpage, "Guest directory mobile");
  assert.deepEqual(guestErrors, []);
  await guest.close();
  const ctx = await browser.newContext({
    viewport: { width: 1440, height: 900 },
  });
  await ctx.addCookies([{ name: "vv_session", value: learnerToken, url }]);
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(url + "/learner/overview.html");
  await page.locator(".sidebar a").first().waitFor();
  assert.equal(await page.locator("[data-lucide]:not(svg)").count(), 0);
  await checkAccessibility(page, "Learner dashboard");
  await page.goto(url + "/learner/documents.html");
  await page.locator("#documents-grid a").first().waitFor();
  assert.match(
    await page.locator("main").innerText(),
    /Self-service uploads are currently disabled/,
  );
  assert.equal(await page.locator("#upload").count(), 0);
  await checkAccessibility(page, "Learner documents");
  const docDownload = page.waitForEvent("download");
  await page.locator("#documents-grid a").first().click();
  const downloadedDoc = await docDownload;
  assert.equal(downloadedDoc.suggestedFilename(), "synthetic.pdf");
  await page.goto(url + "/learner/prospectuses.html");
  await page.getByRole("link", { name: "Test-only guide.pdf" }).waitFor();
  assert.match(
    await page.locator("main").innerText(),
    /Uploaded to Varsity Vault/i,
  );
  assert.match(
    await page.locator("main").innerText(),
    /not confirmation of the current intake/,
  );
  await checkAccessibility(page, "Learner prospectus list");
  await page.goto(url + "/learner/compare.html");
  await page.locator("#run-compare").waitFor();
  await checkAccessibility(page, "Learner comparison empty");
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
  assert.equal(
    await page.evaluate(() => document.activeElement.id),
    "comparison-results-heading",
  );
  assert.match(
    await page.locator("#comparison-results").innerText(),
    /Planning estimate from 2027 source/,
  );
  assert.match(
    await page.locator("#comparison-results").innerText(),
    /Meets configured planning minimum/,
  );

  await checkAccessibility(page, "Learner comparison results");
  const downloadEvent = page.waitForEvent("download");
  await page
    .getByRole("button", { name: "Download planning checklist" })
    .click();
  const download = await downloadEvent;
  assert.equal(
    download.suggestedFilename(),
    "varsity-vault-study-plan-2028.txt",
  );
  const exported = await readFile(await download.path(), "utf8");
  assert.match(exported, /Test qualification 1/);
  assert.match(exported, /Planning date only — NOT a confirmed deadline/);
  assert.doesNotMatch(
    exported,
    /Test Learner|36 APS|Uploaded, awaiting verification/,
  );
  await page.reload();
  await page.locator("#run-compare").waitFor();
  assert.equal(await selects.nth(0).inputValue(), "1");
  assert.equal(await selects.nth(1).inputValue(), "2");
  assert.equal(await page.locator("#export-compare").isDisabled(), true);
  await page.locator("#run-compare").click();
  await page.locator(".comparison-card").nth(1).waitFor();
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
  assert.equal(
    await page.evaluate(
      (key) => sessionStorage.getItem(key),
      "vv-comparison-plan-" + learner.PERSON_ID,
    ),
    null,
  );
  assert.equal(errors.length, 0, errors.join("\n"));
  await page.goto(url + "/learner/applications.html");
  await page.locator(".learner-application-card").waitFor();
  assert.match(
    await page.locator(".learner-application-card").innerText(),
    /university representative cannot access/,
  );
  await checkAccessibility(page, "Learner application cards mobile");
  await page.locator("[data-history]").click();
  await page.locator("#timeline-title").waitFor();
  assert.match(
    await page.locator("#detail").innerText(),
    /not submission to an external university portal/,
  );
  await page.locator("[data-supply]").click();
  await page.locator("#supply-title").waitFor();
  assert.match(
    await page.locator("#detail").innerText(),
    /Open Results to review the current saved examination version/,
  );
  assert.equal(await page.locator("#confirm-supply").count(), 0);
  await page.getByRole("link", { name: "Review saved results" }).click();
  await page.locator("[data-mark]").first().waitFor();
  await page.goto(url + "/learner/applications.html");
  await page.locator("[data-supply]").click();
  await page.locator("#confirm-supply").waitFor();
  await checkAccessibility(page, "Learner supply evidence confirmation");
  await page.locator("#confirm-supply").click();
  await page.waitForFunction(() =>
    document
      .querySelector("#feedback")
      ?.textContent.includes("Verified result version attached"),
  );
  await page.locator("[data-supply]").click();
  await page.locator("#supply-title").waitFor();
  assert.match(await page.locator("#detail").innerText(), /already attached/);
  assert.equal(await page.locator("#confirm-supply").count(), 0);

  assert.equal(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
    true,
  );
  await page.goto(url + "/learner/results.html?examTypeId=" + ex.EXAM_TYPE_ID);
  await page.locator("[data-mark]").first().waitFor();
  await checkAccessibility(page, "Learner results mobile");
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
  const rctx = await browser.newContext({
    viewport: { width: 1440, height: 900 },
  });
  await rctx.addCookies([
    { name: "vv_session", value: representativeToken, url },
  ]);
  const rp = await rctx.newPage();
  rp.on("pageerror", (e) => errors.push(e.message));
  await rp.goto(url + "/representative/applications.html");
  await rp.locator("#application-count").waitFor();
  assert.match(
    await rp.locator("#application-count").innerText(),
    /0 of 0 applications/,
  );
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
  await checkAccessibility(tp, "Teacher guidance");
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
  await tp.goto(url + "/teacher/documents.html");
  await tp.locator("#learner").waitFor();
  await tp.locator("#learner").selectOption(String(learner.PERSON_ID));
  await tp.locator("#documents-grid a").first().waitFor();
  await checkAccessibility(tp, "Teacher document verification");
  const educatorDownload = tp.waitForEvent("download");
  await tp.locator("#documents-grid a").first().click();
  await educatorDownload;
  tp.once("dialog", (dialog) => dialog.accept());
  await tp.locator("#documents-grid [data-doc]").first().click();
  await tp.waitForFunction(() =>
    document
      .querySelector("#feedback")
      ?.textContent.includes("Verification recorded"),
  );
  await tp.goto(url + "/teacher/applications.html");
  await tp.getByRole("button", { name: "Review before screening" }).click();
  await tp.locator("#application-decision").waitFor();
  assert.match(
    await tp.locator("#detail").innerText(),
    /cannot see the learner’s application/,
  );
  const decision = tp.locator("#decision-status");
  const value = await decision.locator("option").nth(1).getAttribute("value");
  await decision.selectOption(value);
  assert.equal(
    await tp.locator("#application-decision button").isEnabled(),
    true,
  );
  await tp.getByRole("button", { name: "Save screening" }).click();
  await tp
    .locator('tr[data-application-status="Screened by Career Teacher"]')
    .waitFor();
  await tctx.close();
  await rp.reload();
  await rp
    .locator('tr[data-application-status="Screened by Career Teacher"]')
    .waitFor();
  await rp.getByRole("button", { name: "Review application" }).click();
  await rp.locator("#review-title").waitFor();
  assert.match(await rp.locator("#detail").innerText(), /Grade 11 Final/);
  assert.equal(
    await rp
      .getByRole("heading", { name: "Grade 12 Final (NSC)", exact: true })
      .count(),
    0,
  );
  assert.equal(errors.length, 0, errors.join("\n"));
  await rctx.close();
  const actx = await browser.newContext({
    viewport: { width: 1440, height: 900 },
  });
  await actx.addCookies([
    { name: "vv_session", value: administratorToken, url },
  ]);
  const ap = await actx.newPage();
  ap.on("pageerror", (e) => errors.push(e.message));
  await ap.goto(url + "/admin/offerings.html");
  await ap.locator("#offering-filter-count").waitFor();
  assert.match(
    await ap.locator("#offering-filter-count").innerText(),
    /3 of 3/,
  );
  await ap.locator("#offering-search").fill("qualification 2");
  assert.match(
    await ap.locator("#offering-filter-count").innerText(),
    /1 of 3/,
  );
  await ap.locator("[data-edit-offering]:visible").click();
  assert.match(
    await ap.locator("#source-review-context").innerText(),
    /Planning estimate/,
  );
  assert.equal(await ap.locator('input[name="closingTime"]').inputValue(), "");
  await ap.locator("#offering-cancel").click();
  await ap.locator('input[name="name"]').fill("Unpublished test programme");
  await ap.locator('input[name="program"]').fill("Undergraduate");
  await ap.getByRole("button", { name: "Save pending offering" }).click();
  await ap.waitForFunction(() =>
    document
      .querySelector("#offering-filter-count")
      ?.textContent.includes("4 of 4"),
  );
  await ap.locator("#offering-search").fill("Unpublished test programme");
  await ap.locator("[data-edit-offering]:visible").click();
  assert.equal(await ap.locator('input[name="closingDate"]').inputValue(), "");
  assert.equal(await ap.locator('input[name="minScore"]').inputValue(), "");
  await ap.locator('input[name="verified"]').check();
  assert.equal(
    await ap.locator("#offering-form").evaluate((form) => form.checkValidity()),
    false,
  );
  await ap.locator('input[name="source"]').fill(university.WEBSITE);
  await ap.locator('select[name="scoringMode"]').selectOption("standard");
  await ap
    .locator('input[name="openingDate"]')
    .fill(new Date(Date.now() - 86400000).toISOString().slice(0, 10));
  await ap
    .locator('input[name="closingDate"]')
    .fill(new Date(Date.now() + 30 * 86400000).toISOString().slice(0, 10));
  await ap.locator('input[name="minScore"]').fill("18");
  await ap
    .locator('select[name="confirmedStudyModeIds"]')
    .selectOption({ label: "Full-time" });
  await ap
    .locator('input[name="deliveryCampusNote"]')
    .fill("Verified test campus");

  await ap.getByRole("button", { name: "Save staff attestation" }).click();
  await ap.waitForFunction(() =>
    [...document.querySelectorAll('[data-offering-state="reviewed"]')].some(
      (row) => row.textContent.includes("Unpublished test programme"),
    ),
  );
  await ap.locator("#offering-review-filter").selectOption("reviewed");
  assert.match(
    await ap.locator("#offering-filter-count").innerText(),
    /1 of 4/,
  );
  assert.equal(errors.length, 0, errors.join("\n"));
  await actx.close();
  const nextLearnerToken = randomUUID();
  await db.insert("security.Sessions", {
    TOKEN_HASH: digest(nextLearnerToken),
    PERSON_ID: learner.PERSON_ID,
    CSRF: "test",
    EXPIRES: new Date(Date.now() + 600000).toISOString(),
  });
  const nextCtx = await browser.newContext({
    viewport: { width: 1440, height: 900 },
  });
  await nextCtx.addCookies([
    { name: "vv_session", value: nextLearnerToken, url },
  ]);
  const nextPage = await nextCtx.newPage();
  nextPage.on("pageerror", (e) => errors.push(e.message));
  const qual = (
    await db.list("QUALIFICATIONS", { QUAL_NAME: "Unpublished test programme" })
  )[0];
  const nextOffering = (
    await db.list("UNI_QUALIFICATIONS", { QUAL_ID: qual.QUAL_ID })
  )[0];
  await nextPage.goto(
    url +
      "/learner/requirements.html?offeringId=" +
      nextOffering.UNI_QUAL_ID +
      "&examTypeId=" +
      ex.EXAM_TYPE_ID,
  );
  await nextPage.locator("#study-mode").waitFor();
  const modeOptions = await nextPage
    .locator("#study-mode option")
    .allTextContents();
  assert.equal(
    modeOptions.some((label) => label.trim() === "Part-time"),
    false,
  );
  assert.equal(
    modeOptions.some((label) => label.trim() === "Full-time"),
    true,
  );
  assert.match(
    await nextPage.locator(".qualification-information").innerText(),
    /Verified test campus/,
  );
  await nextPage.locator("#study-mode").selectOption({ label: "Full-time" });
  await nextPage.locator("#application-confirm").check();
  await nextPage
    .getByRole("button", { name: "Record internal application" })
    .click();
  await nextPage.waitForFunction(() =>
    document
      .querySelector("#feedback")
      ?.textContent.includes("Internal application recorded"),
  );
  assert.equal(
    await db.count("APPLICATIONS", {
      UNI_QUAL_ID: nextOffering.UNI_QUAL_ID,
      LEARNER_ID: learner.PERSON_ID,
    }),
    1,
  );
  // Verify the limitation appears in the actual learner UI, not only fixtures.
  const uct = (
    await db.list("UNIVERSITIES", {
      UNIVERSITY_NAME: "University of Cape Town",
    })
  )[0];
  assert.ok(uct);
  const uctOffering = await db.insert("UNI_QUALIFICATIONS", {
    UNIVERSITY_ID: uct.UNIVERSITY_ID,
    QUAL_ID: qual.QUAL_ID,
    APPLICATION_CLOSING_DATE: "2027-09-30",
  });
  await db.insert("security.Policies", {
    UNI_QUAL_ID: uctOffering.UNI_QUAL_ID,
    PAYLOAD: JSON.stringify({
      intake: 2028,
      status: "pending",
      source: "https://university.example/test",
      sourceAcademicYear: 2027,
      approvalBasis: "application_configuration",
      calendarBasis: "configured_intake_window",
      minScore: 20,
      active: true,
    }),
  });
  await nextPage.goto(url + "/learner/compare.html");
  await nextPage.locator("#run-compare").waitFor();
  const nextChoices = nextPage.locator("[data-compare-choice]");
  await nextChoices.nth(0).selectOption(String(nextOffering.UNI_QUAL_ID));
  await nextChoices.nth(1).selectOption(String(uctOffering.UNI_QUAL_ID));
  await nextPage.locator("#compare-exam").selectOption(String(ex.EXAM_TYPE_ID));
  await nextPage.locator("#run-compare").click();
  await nextPage
    .getByText("Varsity Vault cannot combine repeat attempts", { exact: false })
    .waitFor();
  assert.match(
    await nextPage.locator("#comparison-results").innerText(),
    /UCT's 2027 prospectus/,
  );
  await checkAccessibility(nextPage, "Learner repeat-context comparison");
  // Real pagination UI behavior, with isolated in-memory synthetic rows only.
  for (let i = 1; i <= 22; i++) {
    const q = await db.insert("QUALIFICATIONS", {
      QUAL_NAME: "Test tracker page " + String(i).padStart(2, "0"),
      PROGRAM_ID: prog.PROGRAM_ID,
    });
    const o = await db.insert("UNI_QUALIFICATIONS", {
      UNIVERSITY_ID: university.UNIVERSITY_ID,
      QUAL_ID: q.QUAL_ID,
      APPLICATION_CLOSING_DATE: "2027-10-01",
    });
    await db.insert("APPLICATIONS", {
      LEARNER_ID: learner.PERSON_ID,
      UNI_QUAL_ID: o.UNI_QUAL_ID,
      APPLICATION_DATE: "2026-12-28",
      ACADEMIC_YEAR: 2028,
      STUDY_MODE_ID: studyMode.STUDY_MODE_ID,
      STATUS_ID: submitted.STATUS_ID,
    });
  }
  await nextPage.goto(url + "/learner/applications.html");
  await nextPage.locator(".learner-application-card").nth(19).waitFor();
  assert.equal(await nextPage.locator(".learner-application-card").count(), 20);
  assert.match(
    await nextPage.locator("#application-page-label").innerText(),
    /Page 1 of 2/,
  );
  await nextPage.locator("#application-next").click();
  await nextPage.waitForFunction(() =>
    document
      .querySelector("#application-page-label")
      ?.textContent.includes("Page 2 of 2"),
  );
  assert.equal(await nextPage.locator(".learner-application-card").count(), 4);
  await nextPage.locator("#application-search").fill("tracker page 22");
  await nextPage.waitForFunction(() =>
    document
      .querySelector("#application-count")
      ?.textContent.includes("of 1 application"),
  );
  assert.equal(await nextPage.locator(".learner-application-card").count(), 1);
  assert.match(
    await nextPage.locator(".learner-application-card").innerText(),
    /Test tracker page 22/,
  );
  await nextPage.setViewportSize({ width: 390, height: 844 });
  await checkAccessibility(nextPage, "Learner paginated applications mobile");
  assert.equal(
    await nextPage.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
    true,
  );
  await nextPage.locator("#application-clear-filters").click();
  await nextPage.locator(".learner-application-card").nth(19).waitFor();
  assert.match(
    await nextPage.locator("#application-page-label").innerText(),
    /Page 1 of 2/,
  );
  // The earlier confirmed-mode application is on page two, even though a
  // page-one tracker fetch would miss it. Requirements must not offer a duplicate.
  await nextPage.goto(
    url +
      "/learner/requirements.html?offeringId=" +
      nextOffering.UNI_QUAL_ID +
      "&examTypeId=" +
      ex.EXAM_TYPE_ID,
  );
  await nextPage
    .getByText("You already submitted an application for this programme in", {
      exact: false,
    })
    .waitFor();
  assert.equal(await nextPage.locator("#apply").count(), 0);
  await checkAccessibility(
    nextPage,
    "Learner requirements existing application mobile",
  );
  // A different current-reviewed programme is genuinely ready for Grade 11
  // before a new final mark exists. A stale screen cannot submit it after a
  // newer final record arrives (even an incomplete/lower one).
  const nextQual = await db.insert("QUALIFICATIONS", {
    QUAL_NAME: "Test final-route boundary",
    PROGRAM_ID: prog.PROGRAM_ID,
  });
  const newOffer = await db.insert("UNI_QUALIFICATIONS", {
    UNIVERSITY_ID: nextOffering.UNIVERSITY_ID,
    QUAL_ID: nextQual.QUAL_ID,
    APPLICATION_CLOSING_DATE: nextOffering.APPLICATION_CLOSING_DATE,
  });
  const reviewedPolicy = (
    await db.list("security.Policies", {
      UNI_QUAL_ID: nextOffering.UNI_QUAL_ID,
    })
  )[0];
  await db.insert("security.Policies", {
    UNI_QUAL_ID: newOffer.UNI_QUAL_ID,
    PAYLOAD: reviewedPolicy.PAYLOAD,
  });
  const requirementUrl =
    url +
    "/learner/requirements.html?offeringId=" +
    newOffer.UNI_QUAL_ID +
    "&examTypeId=" +
    ex.EXAM_TYPE_ID;
  await nextPage.goto(requirementUrl);
  await nextPage.locator("#apply").waitFor();
  const finalExam = (
    await db.list("EXAM_TYPES", { EXAM_TYPE_NAME: "Grade 12 Final (NSC)" })
  )[0];
  const english = (await db.list("SUBJECTS", { SUBJECT_CODE: "ENGHL" }))[0];
  await db.insert("LEARNER_RESULTS", {
    LEARNER_ID: learner.PERSON_ID,
    EXAM_TYPE_ID: finalExam.EXAM_TYPE_ID,
    SUBJECT_ID: english.SUBJECT_ID,
    PERCENTAGE: 20,
    VERIFICATION_STATUS_ID: 2,
  });
  const stale = await nextPage.request.post(url + "/api/applications", {
    headers: { "x-csrf-token": "test" },
    data: {
      offeringId: newOffer.UNI_QUAL_ID,
      studyModeId: studyMode.STUDY_MODE_ID,
    },
  });
  assert.equal(stale.status(), 409);
  assert.match(
    (await stale.json()).error,
    /Grade 12 Final \(NSC\) results are already recorded/,
  );
  assert.equal(
    await db.count("APPLICATIONS", {
      LEARNER_ID: learner.PERSON_ID,
      UNI_QUAL_ID: newOffer.UNI_QUAL_ID,
    }),
    0,
  );
  await nextPage.reload();
  await nextPage
    .getByRole("heading", { name: "Apply through the university" })
    .waitFor();
  assert.equal(await nextPage.locator("#apply").count(), 0);
  assert.equal(await nextPage.locator("#review-grade11").count(), 0);
  assert.equal(
    await nextPage
      .locator("#requirements-content .score")
      .evaluate((score) =>
        score.previousElementSibling.textContent.includes(
          "historical comparison",
        ),
      ),
    true,
  );
  assert.match(
    await nextPage.locator("#requirements-content").innerText(),
    /historical comparison/,
  );
  assert.equal(
    await nextPage
      .getByRole("link", { name: "Find official application information" })
      .getAttribute("href"),
    "/universities.html",
  );
  await checkAccessibility(nextPage, "Learner final NSC route mobile");
  await nextPage.goto(url + "/learner/compare.html");
  await nextPage.locator("#run-compare").waitFor();
  const historicalChoices = nextPage.locator("[data-compare-choice]");
  await historicalChoices.nth(0).selectOption(String(newOffer.UNI_QUAL_ID));
  await historicalChoices.nth(1).selectOption(String(nextOffering.UNI_QUAL_ID));
  await nextPage.locator("#compare-exam").selectOption(String(ex.EXAM_TYPE_ID));
  await nextPage.locator("#run-compare").click();
  await nextPage
    .getByText(
      "This selected earlier examination is for historical planning only",
      { exact: false },
    )
    .waitFor();
  await checkAccessibility(nextPage, "Learner historical comparison mobile");
  await nextCtx.close();
  // Optional administrator MFA uses a new isolated local account; no live
  // enrollment, provider, credentials or screenshots of recovery secrets.
  const mfaEmail = randomUUID() + "@example.test",
    mfaPassword = "Isolated browser MFA password";
  const mfaAdmin = await db.createPerson(
    { FIRST_NAME: "Isolated", LAST_NAME: "MFA", EMAIL: mfaEmail },
    { type: "A", schoolId: school.SCHOOL_ID },
  );
  await db.insert("security.Accounts", {
    ACCOUNT_ID: randomUUID(),
    PERSON_ID: mfaAdmin.PERSON_ID,
    USERNAME: mfaEmail,
    PASSWORD_HASH: await passwordHash(mfaPassword),
    DISABLED: 0,
  });
  await db.insert("security.EmailVerifications", {
    PERSON_ID: mfaAdmin.PERSON_ID,
    VERIFIED_AT: new Date().toISOString(),
  });
  const mfaCtx = await browser.newContext({
      viewport: { width: 320, height: 720 },
    }),
    mfaPage = await mfaCtx.newPage();
  mfaPage.on("pageerror", (e) => errors.push(e.message));
  const mfaLogin = async () => {
    await mfaPage.goto(url + "/login.html");
    await mfaPage.locator("#login [name=username]").fill(mfaEmail);
    await mfaPage.locator("#login [name=password]").fill(mfaPassword);
    await mfaPage.locator("#login button").click();
  };
  await mfaLogin();
  await mfaPage.waitForURL(url + "/admin/overview.html");
  await mfaPage.goto(url + "/mfa-setup.html");
  await mfaPage.locator("#mfa-start").waitFor();
  await checkAccessibility(mfaPage, "MFA setup mobile");
  await mfaPage.locator("#mfa-start input").fill(mfaPassword);
  await mfaPage.locator("#mfa-start button").click();
  await mfaPage.locator("#mfa-enrolment").waitFor();
  await mfaPage.locator("#mfa-confirm input").fill("badcod");
  await mfaPage.locator("#mfa-confirm button").click();
  await mfaPage
    .getByText("Enter the current six-digit code from your authenticator app.")
    .waitFor();
  assert.equal(
    (await db.list("security.Mfa", { PERSON_ID: mfaAdmin.PERSON_ID }))[0]
      .SETUP_FAILURES,
    1,
  );
  await mfaPage.locator("#mfa-restart").click();
  assert.equal(await mfaPage.locator("#mfa-secret").textContent(), "");
  await mfaPage.locator("#mfa-start input").fill(mfaPassword);
  await mfaPage.locator("#mfa-start button").click();
  await mfaPage.locator("#mfa-enrolment").waitFor();
  const secret = await mfaPage.locator("#mfa-secret").textContent();
  await checkAccessibility(mfaPage, "MFA enrolment mobile", { capture: false });
  await mfaPage.locator("#mfa-confirm input").fill(currentTotp(secret));
  await mfaPage.locator("#mfa-confirm button").click();
  await mfaPage.locator("#recovery-section").waitFor();
  const recovery = (
    await mfaPage.locator("#recovery-codes").textContent()
  ).split("\n");
  assert.equal(recovery.length, 10);
  assert.equal(await mfaPage.locator("#mfa-secret").textContent(), "");
  await checkAccessibility(mfaPage, "MFA recovery codes mobile", {
    capture: false,
  });
  await mfaPage.locator("#mfa-signout").click();
  await mfaPage.waitForURL(url + "/login.html");
  assert.equal((await mfaPage.request.get(url + "/api/me")).status(), 401);
  await mfaLogin();
  await mfaPage.waitForURL(url + "/mfa-challenge.html");
  assert.equal(
    await mfaPage.locator("#mfa-form input").getAttribute("inputmode"),
    "text",
  );
  await checkAccessibility(mfaPage, "MFA challenge mobile");
  await mfaPage.locator("#mfa-form input").fill(recovery[0]);
  await mfaPage.locator("#mfa-form button").click();
  await mfaPage.waitForURL(url + "/admin/overview.html");
  assert.equal((await mfaPage.request.get(url + "/api/me")).status(), 200);
  assert.equal(
    (await mfaCtx.cookies()).some((c) => c.name === "vv_mfa_challenge"),
    false,
  );
  await mfaCtx.close();
  assert.equal(errors.length, 0, errors.join("\n"));
  console.log(
    "PASS guest discovery, learner comparison, source labels, private academic drafts, internal learner tracking, mobile keyboard navigation, teacher screening, representative evidence scope, staff source review, confirmed-mode internal application creation and isolated administrator MFA",
  );
  if (axeScript) {
    console.log(
      "Accessibility findings",
      JSON.stringify(axeViolations, null, 2),
    );
    if (process.env.AXE_STRICT === "1") assert.deepEqual(axeViolations, []);
  }
} finally {
  await browser?.close();
  await new Promise((r) => server.close(r));
  db.close();
}
