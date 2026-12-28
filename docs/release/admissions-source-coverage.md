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
The separately reviewed public finder now distinguishes the official WSU main
stream W60009 and extended W60010 routes and adds W60020 tertiary progression,
with exact codes, NQF level, credits, published duration and programme-page
delivery site. See [public finder](public-finder.md). These are **three**
additional public-only factsheets, not modifications to the bundled NSC
scoring policies. The Advanced Diploma W60020 is not represented by the
261 NSC scoring profiles and must never use school-leaver APS.
The optional existing ICT policy remains separately flagged for source review.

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

The public catalogue separately includes 3 reviewed WSU programme-page references (263 total), with 233 allowed official-domain source links; the 30 earlier references with unavailable or unapproved source domains continue to direct learners to the institution website. The page check establishes published facts, not an intake-specific requirement. It creates zero scoring policies or learner records.

Official application information links were independently researched for all 26 university profiles. Evidence is recorded per institution: 22 pages retrieved, 2 official search-indexed pages whose direct retrieval was unavailable (CPUT, UNIVEN), UJ homepage Apply link, and UP dedicated page not established. The website remains available for every institution. The verified Stellenbosch legacy domain redirects to su.ac.za; the official-domain allowlist includes that exact alias, adding ten valid earlier programme links without accepting unrelated domains.
