import assert from "node:assert/strict";
import test from "node:test";
import { createHash } from "node:crypto";
import { evaluateConfiguredScoring } from "../shared/scoring/policy-engine.js";
import profiles from "../data/admissions-complete.json" with { type: "json" };

// Regression fingerprint from the exact pre-optimization exhaustive search.
// Marks below are synthetic, never saved, and do not represent real eligibility.
test("all 261 bundled admission profiles retain exact pre-optimization scoring outputs", () => {
  const scenarios = [
    [
      ["ENGHL", 78],
      ["ZULFAL", 80],
      ["MATH", 75],
      ["LFSC", 66],
      ["PHSC", 79],
      ["GEOG", 63],
      ["LO", 80],
    ],
    [
      ["ENGFAL", 74],
      ["AFRHL", 71],
      ["MLIT", 81],
      ["BUS", 64],
      ["ACC", 70],
      ["GEOG", 68],
      ["LO", 89],
      ["ECON", 66],
    ],
    [
      ["ENGHL", 91],
      ["ISIXHOSAFAL", 65],
      ["MATH", 80],
      ["PHSC", 72],
      ["LFSC", 83],
      ["GEOG", 86],
      ["LO", 93],
      ["ACC", 78],
      ["BUS", 90],
      ["ECON", 56],
    ],
  ].map((rows) => rows.map(([code, mark], i) => ({ id: i + 1, code, mark })));
  const outcomes = [];
  for (const { config } of profiles) {
    let group = 101;
    const requirements = [
      ...(config.subjectGroups || []),
      ...(config.requiredCodes || []).map((code) => ({
        group: group++,
        code,
        minimum: 0,
      })),
    ];
    for (const rows of scenarios)
      for (const quintile of [null, 1])
        outcomes.push(
          evaluateConfiguredScoring(
            config.scoring,
            rows,
            requirements,
            quintile,
          ),
        );
  }
  assert.equal(outcomes.length, 1566);
  assert.equal(
    createHash("sha256").update(JSON.stringify(outcomes)).digest("hex"),
    "f13c105e298ee240d61a4083de16f4b355c8f0a7de50faf4bef7460b6cb27443",
  );
});

const base = {
  version: 1,
  qualification: "NSC",
  status: "READY",
  mode: "RAW",
  count: 4,
  divisor: 1,
  floor: 0,
  label: "Synthetic score",
  requirements: "SELECTED",
  exclude: [],
  overrides: [],
  groups: [],
  bonuses: [],
  bands: [],
};
function bruteForce(cfg, marks, requirements) {
  const rows = marks
    .map((m) => ({
      ...m,
      points:
        m.mark *
        (cfg.overrides.find((o) => o.codes.includes(m.code))?.weight ?? 1),
    }))
    .sort(
      (a, b) =>
        b.points - a.points ||
        b.mark - a.mark ||
        (a.code < b.code ? -1 : a.code > b.code ? 1 : 0),
    );
  let best = null,
    score = -Infinity;
  function choose(start, selected) {
    if (selected.length === cfg.count) {
      const valid =
        cfg.groups.every((g) => {
          const n = selected.filter((r) => g.codes.includes(r.code)).length;
          return n >= g.min && n <= g.max;
        }) &&
        requirements.every((r) =>
          requirements.some(
            (other) =>
              other.group === r.group &&
              selected.some(
                (m) => m.code === other.code && m.mark >= other.minimum,
              ),
          ),
        );
      const total = selected.reduce((sum, r) => sum + r.points, 0);
      if (valid && total > score) {
        score = total;
        best = selected.map((r) => r.code);
      }
      return;
    }
    for (let i = start; i <= rows.length - (cfg.count - selected.length); i++)
      choose(i + 1, [...selected, rows[i]]);
  }
  choose(0, []);
  return best
    ? {
        score: Math.round((score / cfg.divisor + Number.EPSILON) * 100) / 100,
        selected: best,
      }
    : null;
}

test("pruning matches independent exhaustive weighted selection over deterministic random cases", () => {
  let seed = 20281228;
  const random = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 2 ** 32;
  };
  const int = (max) => Math.floor(random() * max);
  for (let run = 0; run < 150; run++) {
    const marks = Array.from({ length: 9 }, (_, i) => ({
      code: "S" + i,
      mark: 40 + int(61),
    }));
    const cfg = {
      ...base,
      count: 1 + int(6),
      divisor: [1, 2, 10][int(3)],
      overrides: [
        { codes: ["S0"], weight: 1.5 },
        { codes: ["S1"], weight: 0.5 },
      ],
      groups: [{ codes: ["S0", "S2", "S4"], min: int(3), max: 3 }],
    };
    const reqs = [
      { group: 1, code: "S" + int(9), minimum: 60 },
      { group: 1, code: "S" + int(9), minimum: 65 },
    ];
    const expected = bruteForce(cfg, marks, reqs);
    const result = evaluateConfiguredScoring(cfg, marks, reqs);
    assert.deepEqual(
      evaluateConfiguredScoring(cfg, [...marks].reverse(), reqs),
      result,
    );
    if (!expected) assert.equal(result.status, "NO_VALID_SELECTION");
    else {
      assert.equal(result.status, "OK");
      assert.equal(result.score, expected.score);
      assert.deepEqual(
        result.selected.map((r) => r.code),
        expected.selected,
      );
    }
  }
});
test("twenty-subject constrained and impossible cases remain exact", () => {
  const codes = Array.from(
    { length: 20 },
    (_, i) => "S" + String(i).padStart(2, "0"),
  );
  const cfg = {
    ...base,
    count: 10,
    groups: [{ codes: codes.slice(10), min: 5, max: 5 }],
  };
  const marks = codes.map((code) => ({ code, mark: 70 }));
  const actual = evaluateConfiguredScoring(cfg, marks);
  assert.equal(actual.score, 700);
  assert.deepEqual(
    actual.selected.map((r) => r.code),
    [...codes.slice(0, 5), ...codes.slice(10, 15)],
  );
  assert.equal(
    evaluateConfiguredScoring(cfg, marks, [
      { group: 1, code: "ABSENT", minimum: 50 },
    ]).status,
    "NO_VALID_SELECTION",
  );
});
