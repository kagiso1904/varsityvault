# Independent admissions score verification

These are historical worked calculations from the institutions themselves,
not test accounts, sample records in a live database, or 2028 eligibility
proof. Run `node --test test/official-score-examples.test.js`.

| Official example | Expected / actual | Scope verified |
| --- | --- | --- |
| WSU 2026 ordinary example 1 | 33 / 33 | Six selected subjects, two languages, WSU point bands; no Life Orientation |
| WSU 2026 Foundation Phase Teaching exception | 35 / 35 | Explicitly named seven-subject rule; ordinary calculation on the same marks is 28 |
| WSU 2026 ordinary example 3 | 28 / 28 | Ordinary six-subject rule; no Life Orientation |
| UCT 2027 ordinary APS/FPS | 463/600 | Raw NSC percentages; no Life Orientation; programme-required subject selection |
| UCT 2027 Health Sciences FPS | 628/900 | Arithmetic check: 463 academic + 165 NBT; **runtime NBT inputs/model not implemented** |
| UCT 2027 Science FPS | 633/800 | Isolated configured engine check, requiring and doubling mathematics and physical sciences |

The independent tests also exercise the 11 actual bundled WSU configurations
and ten UCT configurations against the ordinary numeric fixtures. This checks
the calculation, not each qualification's requirement correctness or a future
2028 intake. The bundled WSU catalogue does not contain Foundation Phase
Teaching; the bundled UCT profiles are Humanities and Engineering, not the
Faculty of Science or Health Sciences. Do not activate those unmodelled routes
from these examples.

Sources accessed 28 December 2026:
- [WSU 2026 Undergraduate Information Brochure, pp. 4–5](https://www.waltersisulu.ac.za/media/attachments/2025/06/10/wsu-2026-undergraduate-admission-requirements.pdf#page=5)
- [UCT 2027 Undergraduate Prospectus, examples p. 17 and repeated NSC subjects p. 18](https://undergrad.uct.ac.za/sites/default/files/media/documents/2027-uct-undergraduate-prospectus-1-april-2026.pdf#page=17)
- [UCT 2027 National Senior Certificate Guidelines, p. 2](https://video.uct.ac.za/sites/default/files/media/documents/2027-national-senior-certificate-nsc-guidelines-for-admissions.pdf#page=2)

## Important technical limits

The current result schema stores one subject mark per learner and exam
milestone; there is no dated final-result attempt history. A lower Grade 12
final must not be replaced by a higher Grade 11 or trial result. This is
distinct from UCT's 2027 published rule selecting the better result for a
repeated final NSC subject. The UI now prominently identifies that it uses a
single saved exam and cannot combine repeated NSC attempts. The current
engine rejects duplicate subject codes rather than arbitrarily choosing one.
Learners who have repeat attempts must use official university requirements
and authenticated academic records; this release does not infer or manufacture
attempts or claim final eligibility.

The engine does not implement UCT's complete NBT, WPS, selection or
institution-specific disadvantage-factor model. Do not collect sensitive
selection context to demonstrate these calculations. The 2028 sources,
required data model and institutional approval must be reviewed before
implementing or activating unsupported policies.
