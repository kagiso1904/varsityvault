import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  buildPublicFinder,
  publicAssetPaths,
} from "../scripts/build-public-finder.mjs";
import {
  publicDirectory,
  publicProgrammeReferences,
} from "../server/public-directory.js";
const walk = async (root) => {
  const all = await readdir(root, { recursive: true, withFileTypes: true });
  return all
    .filter((e) => e.isFile())
    .map((e) =>
      join(e.parentPath, e.name)
        .slice(root.length + 1)
        .replaceAll("\\", "/"),
    )
    .sort();
};
test("static public finder exports only reviewed public reference data and allowed assets, with no account backend", async (t) => {
  const out = await mkdtemp(join(tmpdir(), "vv-public-test-"));
  t.after(() => rm(out, { recursive: true, force: true }));
  const result = await buildPublicFinder(out);
  assert.equal(result.universities, 26);
  assert.equal(result.programmeReferences, 263);
  assert.deepEqual(
    await walk(out),
    [
      ...publicAssetPaths,
      "index.html",
      "help.html",
      "universities.html",
      "data/universities.json",
      "data/programmes.json",
      "_headers",
    ].sort(),
  );
  const directory = JSON.parse(
    await readFile(join(out, "data/universities.json"), "utf8"),
  );
  const programmes = JSON.parse(
    await readFile(join(out, "data/programmes.json"), "utf8"),
  );
  assert.deepEqual(directory, publicDirectory());
  assert.deepEqual(programmes, publicProgrammeReferences());
  assert.ok(
    programmes.references.every(
      (r) =>
        r.status === "planning_reference" &&
        !r.minScore &&
        !r.eligible &&
        !r.closingDate,
    ),
  );
  for (const page of ["index.html", "help.html", "universities.html"]) {
    const html = await readFile(join(out, page), "utf8");
    assert.doesNotMatch(
      html,
      /\/login\.html|\/(admin|learner|teacher|representative)\/|\/api\//,
    );
  }
  assert.match(
    await readFile(join(out, "universities.html"), "utf8"),
    /data-directory-data="static"/,
  );
  assert.match(
    await readFile(join(out, "_headers"), "utf8"),
    /Content-Security-Policy/,
  );
  await assert.rejects(buildPublicFinder(out), /empty output directory/);
  await writeFile(join(out, "sentinel.txt"), "existing file");
  await assert.rejects(buildPublicFinder(out), /empty output directory/);
  assert.equal(
    await readFile(join(out, "sentinel.txt"), "utf8"),
    "existing file",
  );
});
