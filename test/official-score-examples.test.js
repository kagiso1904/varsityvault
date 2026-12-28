import assert from "node:assert/strict";
import test from "node:test";
import { evaluateConfiguredScoring } from "../shared/scoring/policy-engine.js";
import { academicScopeNotice } from "../shared/scoring/milestones.js";
import profiles from "../data/admissions-complete.json" with { type: "json" };

// Independent, source-year-specific numeric fixtures. These are published worked
// examples, not real student records, imported programme policies or 2028 eligibility.
// WSU 2026 brochure p4–5:
// https://www.waltersisulu.ac.za/media/attachments/2025/06/10/wsu-2026-undergraduate-admission-requirements.pdf#page=5
// UCT 2027 prospectus p17–18:
// https://undergrad.uct.ac.za/sites/default/files/media/documents/2027-uct-undergraduate-prospectus-1-april-2026.pdf#page=17
const marks = (rows) =>
  rows.map(([code, mark], i) => ({ id: i + 1, code, mark }));
const base = {
  version: 1,
  qualification: "NSC",
  status: "READY",
  count: 6,
  divisor: 1,
  mode: "RAW",
  floor: 0,
  exclude: ["LO"],
  bands: [],
  overrides: [],
  groups: [],
  bonuses: [],
  requirements: "SELECTED",
};
const wsu = {
  ...base,
  mode: "BANDS",
  floor: 0,
  bands: [
    [0, 30, 1],
    [30, 40, 2],
    [40, 50, 3],
    [50, 60, 4],
    [60, 70, 5],
    [70, 80, 6],
    [80, 90, 7],
    [90, 101, 8],
  ],
  groups: [
    { codes: ["ENGHL"], min: 1, max: 1 },
    { codes: ["XHOFAL"], min: 1, max: 1 },
  ],
};
const student1 = marks([
  ["ENGHL", 55],
  ["XHOFAL", 60],
  ["MATH", 80],
  ["S1", 62],
  ["S2", 55],
  ["S3", 91],
  ["LO", 90],
]);
const student2 = marks([
  ["ENGHL", 65],
  ["XHOFAL", 52],
  ["MATH", 55],
  ["S1", 50],
  ["S2", 70],
  ["S3", 49],
  ["S4", 65],
  ["LO", 85],
]);
const student3 = marks([
  ["ENGHL", 40],
  ["XHOFAL", 62],
  ["MATH", 59],
  ["S1", 67],
  ["S2", 80],
  ["S3", 55],
  ["LO", 80],
]);
test("WSU 2026 published ordinary APS examples score 33 and 28, excluding Life Orientation", () => {
  for (const [records, total] of [
    [student1, 33],
    [student3, 28],
  ]) {
    const result = evaluateConfiguredScoring(wsu, records);
    assert.equal(result.status, "OK");
    assert.equal(result.score, total);
    assert.equal(
      result.selected.some((r) => r.code === "LO"),
      false,
    );
  }
});
test("WSU 2026 Foundation Phase named exception counts LO, 35 vs ordinary 28", () => {
  const ordinary = evaluateConfiguredScoring(wsu, student2);
  assert.equal(ordinary.status, "OK");
  assert.equal(ordinary.score, 28);
  const exception = evaluateConfiguredScoring(
    {
      ...wsu,
      count: 7,
      exclude: [],
      groups: [...wsu.groups, { codes: ["LO"], min: 1, max: 1 }],
    },
    student2,
  );
  assert.equal(exception.status, "OK");
  assert.equal(exception.score, 35);
  assert.equal(
    exception.selected.some(
      (r) => r.code === "LO" && r.points_before_divisor === 7,
    ),
    true,
  );
  // This named 2026 programme is not a bundled WSU policy.
  assert.equal(
    profiles.some(
      (p) =>
        p.university === "Walter Sisulu University" &&
        /Foundation Phase/i.test(p.qualification),
    ),
    false,
  );
});
test("Bundled WSU academic scoring agrees with the ordinary 2026 worked calculations, not the named exception", () => {
  for (const p of profiles.filter(
    (p) => p.university === "Walter Sisulu University",
  )) {
    assert.equal(
      evaluateConfiguredScoring(p.config.scoring, student1).score,
      33,
      p.qualification,
    );
    assert.equal(
      evaluateConfiguredScoring(p.config.scoring, student2).score,
      28,
      p.qualification,
    );
    assert.equal(
      evaluateConfiguredScoring(p.config.scoring, student3).score,
      28,
      p.qualification,
    );
  }
});
const uct = {
  ...base,
  floor: 40,
  exclude: ["LO", "APMATH", "MATH3"],
  groups: [{ codes: ["ENGHL", "ENGFAL"], min: 1, max: 1 }],
};
const uctMarks = marks([
  ["ENGHL", 75],
  ["XHOFAL", 70],
  ["MATH", 84],
  ["PHSC", 86],
  ["GEOG", 79],
  ["ACC", 69],
  ["LO", 80],
]);
test("UCT 2027 ordinary six-subject academic score is 463/600", () => {
  const result = evaluateConfiguredScoring(uct, uctMarks);
  assert.equal(result.status, "OK");
  assert.equal(result.score, 463);
  for (const p of profiles.filter(
    (p) => p.university === "University of Cape Town",
  ))
    assert.equal(
      evaluateConfiguredScoring(p.config.scoring, uctMarks).score,
      463,
      p.qualification,
    );
});
test("UCT 2027 Science faculty worked calculation is 633/800 with two double-weighted subjects", () => {
  const science = {
    ...uct,
    overrides: [
      { codes: ["MATH"], weight: 2 },
      { codes: ["PHSC"], weight: 2 },
    ],
  };
  const result = evaluateConfiguredScoring(science, uctMarks, [
    { group: 1, code: "MATH", minimum: 0 },
    { group: 2, code: "PHSC", minimum: 0 },
  ]);
  assert.equal(result.status, "OK");
  assert.equal(result.score, 633);
  // Engineering profiles in the catalogue are not Faculty of Science programmes.
  assert.equal(
    profiles
      .filter((p) => p.university === "University of Cape Town")
      .every((p) => p.config.scoring.overrides.length === 0),
    true,
  );
});
test("UCT 2027 Health Sciences worked example adds 165 NBT points to 463 for 628/900 — no runtime NBT model", () => {
  const records = marks([
    ["ENGHL", 75],
    ["XHOFAL", 70],
    ["MATH", 84],
    ["LFSC", 86],
    ["PHSC", 79],
    ["DESI", 69],
    ["LO", 80],
  ]);
  const academic = evaluateConfiguredScoring(uct, records);
  assert.equal(academic.status, "OK");
  assert.equal(academic.score, 463);
  // Reference arithmetic only: the NSC scoring API does not collect NBT values.
  assert.equal(academic.score + [55, 60, 50].reduce((a, b) => a + b, 0), 628);
  assert.equal(
    profiles.some(
      (p) =>
        p.university === "University of Cape Town" &&
        /Medicine|Health Science|Physiotherapy/i.test(p.qualification),
    ),
    false,
  );
});
test("UCT repeat-final-NSC limitation is distinct from ordinary milestone precedence", () => {
  const notice = academicScopeNotice("University of Cape Town");
  assert.match(notice, /repeat/i);
  assert.match(notice, /single saved examination/i);
  assert.match(notice, /2027/);
  assert.match(notice, /official/i);
  assert.equal(academicScopeNotice("Walter Sisulu University"), null);
  // The engine rejects duplicate subject rows rather than merging final attempts.
  const result = evaluateConfiguredScoring(uct, [
    ...uctMarks,
    { id: 8, code: "MATH", mark: 92 },
  ]);
  assert.equal(result.status, "INPUT_ERROR");
});
