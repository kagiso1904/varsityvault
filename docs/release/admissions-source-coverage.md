# Bundled admissions catalogue coverage

This is a source inventory, not a live verification of university websites.
Run `npm run audit:catalogue` to reproduce the counts from the bundled catalogue
without accessing any user database.

## Actual source coverage

| Check | Result |
| --- | ---: |
| University profiles | 26 |
| Mandatory programme references | 260 (10 per university) |
| Optional additional profile | 1 |
| Total bundled profiles | 261 |
| Source year 2027 | 251 |
| Source year unspecified | 10 (University of Mpumalanga) |
| Requirements tagged published source | 231 |
| Requirements tagged published programme page | 10 |
| Requirements based on an existing project profile | 20 |
| Programme scoring policy READY | 251 |
| Programme scoring policy REVIEW | 10 |
| Configured application calendar (not official 2028 source) | 261 |
| Source-review approval from application configuration | 261 |
| Current 2028 staff-attested source in bundled data | 0 |
| Programme-specific confirmed study modes in bundled data | 0 |

The 20 project-configured references are Durban University of Technology (10),
Mangosuthu University of Technology (4), Sefako Makgatho Health Sciences
University (5), and the University of the Western Cape (1). They are explicitly
labelled as project-configured in the guest directory; no numerical entry
minimum or confirmed deadline is published through the guest API.

All ten University of Fort Hare profiles are marked `REVIEW` by the bundled
policy. Their source note says the full conversion matrix and Life Orientation
cap were not established in the earlier guide. The application does not
substitute a generic APS or allow those technical-review policies to be
attested. Obtain the official complete rules and test the actual calculation
before activating them.

## Qualification scope

The current assessment engine is specifically for **NSC school-leaver entry**.
All 261 scoring policies declare NSC. Programme lists are intentionally
non-exhaustive, and the university campus directory is not proof that a
particular qualification is delivered at every listed campus.

Walter Sisulu University's ten mandatory references presently cover business,
accounting, economics and management qualifications. A separately marked
optional profile is titled “Diploma In Information Technology Applications
Development”; the bundled link points to an extended-course programme page.
Check the actual qualification title and route directly with WSU before using
it. The Advanced Diploma in ICT Applications Development (`W60020`) is not
represented by this bundled dataset. Do not calculate its admission eligibility
from school-leaver APS; prior tertiary qualification rules need a separate
official programme model.

## Verification sequence before eligibility

For each programme and intended intake:

1. Locate the current official programme page or prospectus and record its
   exact qualification title, source year and public link.
2. Confirm entry route and full scoring policy, including subject-specific
   rules, routes, exclusions, bonuses and final-result requirements. If any
   essential rule is unresolved, retain pending status.
3. Confirm actual delivery campus information when published; never infer it
   from a university's general office address.
4. Record the exact offered study modes. The internal application form will
   allow only modes explicitly attested for that qualification.
5. Enter genuine opening/closing dates. Enter a closing time only if published;
   otherwise the service clearly indicates that time is not known.
6. Confirm the document checklist and any additional selection conditions.
7. Obtain authorized staff review; an attestation is not a guarantee of
   admission or external university submission.

The current integration deliberately leaves registration/uploads disabled and
does not activate any bundled projection as a real 2028 offer.
