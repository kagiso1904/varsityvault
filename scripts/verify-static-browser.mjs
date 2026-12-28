// Independent local browser verification: no database initialization,
// no API endpoints, no live hosting or student records.
import { mkdtemp, readFile, rm, mkdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { once } from "node:events";
import assert from "node:assert/strict";
import express from "express";
import { buildPublicFinder } from "./build-public-finder.mjs";
const pw = await import(process.env.PLAYWRIGHT_MODULE || "playwright");
const chromium = pw.chromium || pw.default?.chromium;
const directory = await mkdtemp(join(tmpdir(), "vv-static-browser-"));
let browser, server;
try {
  await buildPublicFinder(directory);
  const app = express();
  app.use((req, res, next) => {
    res.set(
      "Content-Security-Policy",
      "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; object-src 'none'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'",
    );
    next();
  });
  app.use(express.static(directory));
  server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  const url = "http://127.0.0.1:" + server.address().port;
  browser = await chromium.launch({
    executablePath: process.env.BROWSER_TEST_CHROMIUM || undefined,
    args: process.env.BROWSER_TEST_ARGS
      ? JSON.parse(process.env.BROWSER_TEST_ARGS)
      : [],
  });
  const ctx = await browser.newContext({
    viewport: { width: 390, height: 844 },
  });
  const page = await ctx.newPage(),
    requests = [],
    errors = [];
  page.on("request", (r) => requests.push(r.url()));
  page.on("pageerror", (e) => errors.push(e.message));
  const axe = async (name) => {
    const capture = process.env.BROWSER_QA_CAPTURE_DIR;
    if (!process.env.AXE_CORE_SCRIPT && !capture) return;
    await page.evaluate(() => document.fonts.ready);
    if (capture) {
      await mkdir(capture, { recursive: true });
      await page.screenshot({
        path: join(
          capture,
          name.toLowerCase().replace(/[^a-z0-9]+/g, "-") +
            "-" +
            page.viewportSize().width +
            ".png",
        ),
        animations: "disabled",
      });
    }
    if (!process.env.AXE_CORE_SCRIPT) return;
    await page.evaluate(await readFile(process.env.AXE_CORE_SCRIPT, "utf8"));
    const result = await page.evaluate(() =>
      window.axe.run({
        runOnly: {
          type: "tag",
          values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"],
        },
      }),
    );
    const findings = result.violations.map((v) => ({
      id: v.id,
      targets: v.nodes.map((n) => n.target),
    }));
    console.log(name, JSON.stringify(findings));
    if (process.env.AXE_STRICT === "1") assert.deepEqual(findings, []);
  };
  await page.goto(url + "/");
  assert.match(
    await page.locator("main").innerText(),
    /No account or personal academic record needed/,
  );
  await axe("Public-only home");
  await page
    .locator('.landing-hero-actions a[href="/universities.html"]')
    .click();
  await page.locator(".directory-card").nth(11).waitFor();
  await page.locator("#directory-query").fill("University of Pretoria");
  // Other universities can have Pretoria campuses; select the exact name.
  const pretoriaCard = page.locator(".directory-card").filter({
    has: page.getByRole("heading", {
      name: "University of Pretoria",
      exact: true,
    }),
  });
  assert.equal(await pretoriaCard.count(), 1);
  assert.equal(
    await page.locator(".directory-card h2").first().innerText(),
    "University of Pretoria",
  );
  const olderGuide = pretoriaCard.getByRole("link", {
    name: "Earlier official 2026 application guide (PDF)",
  });
  assert.match(
    await olderGuide.getAttribute("href"),
    /^https:\/\/www\.up\.ac\.za\/.*\.pdf#page=4$/,
  );
  assert.match(
    await pretoriaCard.innerText(),
    /Earlier reference only; verify the current application process/,
  );
  await page.locator("#directory-query").fill("WSU");
  assert.equal(await page.locator(".directory-card").count(), 1);
  const applyLink = page.locator(".directory-card").getByRole("link", {
    name: "Official application information",
    exact: true,
  });
  assert.match(
    await applyLink.getAttribute("href"),
    /waltersisulu\.ac\.za.*how-to-apply-the-process/,
  );
  await page.locator(".directory-card button").click();
  await page.locator("#directory-route").selectOption("tertiary_progression");
  assert.equal(await page.locator(".directory-card").count(), 1);
  assert.match(await page.locator(".directory-card").innerText(), /W60020/);
  assert.match(await page.locator(".directory-card").innerText(), /no NSC APS/);
  const referenceLink = page
    .locator(".directory-card")
    .getByRole("link", { name: "Open shareable reference", exact: false });
  const sharedHref = await referenceLink.getAttribute("href");
  assert.equal(sharedHref, "/universities.html#programme=wsu%7CW60020");
  await referenceLink.click();
  await page
    .getByText("Viewing one shareable public reference", { exact: false })
    .waitFor();
  assert.equal(await page.locator(".directory-card").count(), 1);
  await page.reload(); // independently open the same URL, without a shortlist or browser state
  await page
    .getByText("Viewing one shareable public reference", { exact: false })
    .waitFor();
  assert.equal(await page.locator(".directory-card").count(), 1);
  assert.match(await page.locator(".directory-card").innerText(), /W60020/);
  await axe("Public-only shared programme reference");
  await page.locator(".directory-card button[data-shortlist-key]").click();
  const jump = page
    .locator(".directory-card")
    .getByRole("button", { name: "View shortlist (1 of 3)" });
  await jump.click();
  assert.equal(
    await page.evaluate(() => document.activeElement.id),
    "directory-plan-title",
  );
  await page.locator("#directory-route").selectOption("school_leaver");
  assert.equal(await page.evaluate(() => location.hash), "");
  await page.locator("#directory-query").fill("ict app dev");
  assert.equal(await page.locator(".directory-card").count(), 2);
  await page
    .locator(".directory-card button[data-shortlist-key]")
    .nth(0)
    .click();
  await page
    .locator(".directory-card button[data-shortlist-key]")
    .nth(1)
    .click();
  assert.equal(await page.locator(".directory-plan-card").count(), 3);
  await page.locator("#directory-query").fill("");
  const another = page
    .locator(".directory-card button[data-shortlist-key][aria-pressed='false']")
    .first();
  assert.match(await another.innerText(), /Shortlist full/);
  await another.click();
  assert.equal(
    await page.evaluate(() => document.activeElement.id),
    "directory-plan-title",
  );
  assert.match(
    await page.locator("#directory-plan-status").innerText(),
    /Remove one/,
  );
  assert.equal(await page.locator(".directory-plan-card").count(), 3);
  await page.setViewportSize({ width: 320, height: 720 });
  assert.equal(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
    true,
  );
  await axe("Public-only directory and shortlist");
  const downloadEvent = page.waitForEvent("download");
  await page.locator("#directory-download").click();
  const file = await downloadEvent;
  assert.equal(
    file.suggestedFilename(),
    "varsity-vault-programme-checklist.txt",
  );
  const contents = await readFile(await file.path(), "utf8");
  for (const code of ["W60009", "W60010", "W60020"])
    assert.match(contents, new RegExp(code));
  assert.match(contents, /Not an admission result or submission/);
  assert.match(contents, /Tertiary progression/);
  assert.match(
    contents,
    /Varsity Vault public reference: http:\/\/127\.0\.0\.1:\d+\/universities\.html#programme=wsu%7CW60020/,
  );
  assert.match(contents, /waltersisulu\.ac\.za/);
  assert.match(
    contents,
    /Application information: https:\/\/www\.waltersisulu\.ac\.za/,
  );
  assert.equal(
    await page.evaluate(() => localStorage.length + sessionStorage.length),
    0,
  );
  await page.locator("#directory-plan-clear").click();
  assert.equal(await page.locator(".directory-plan-card").count(), 0);
  await page.goto(url + "/universities.html#programme=%E0%A4%A");
  await page
    .getByText("This shared reference is no longer available", { exact: false })
    .waitFor();
  assert.doesNotMatch(
    await page.locator("#directory-shared-notice").innerText(),
    /%E0/,
  );
  await page.locator("#directory-clear").click();
  assert.equal(await page.evaluate(() => location.hash), "");
  assert.equal(
    await page.locator("#directory-shared-notice").isVisible(),
    false,
  );
  await page
    .getByRole("navigation", { name: "Main navigation" })
    .getByText("Help")
    .click();
  assert.match(
    await page.locator("main").innerText(),
    /cannot submit applications/,
  );
  await axe("Public-only help");
  for (const route of [
    "/login.html",
    "/learner/results.html",
    "/api/me",
    "/api/offerings",
  ])
    assert.equal((await page.request.get(url + route)).status(), 404);
  assert.deepEqual(errors, []);
  assert.ok(
    requests.every(
      (request) => request.startsWith(url + "/") && !request.includes("/api/"),
    ),
    JSON.stringify(requests),
  );
  assert.equal(await page.locator('a[href="/login.html"]').count(), 0);
  await ctx.close();
  console.log(
    "PASS database-independent static finder: actual public records, shareable public references, 3 programme shortlist, no account/backend/network data, mobile layout and download",
  );
} finally {
  await browser?.close();
  if (server) await new Promise((resolve) => server.close(resolve));
  await rm(directory, { recursive: true, force: true });
}
