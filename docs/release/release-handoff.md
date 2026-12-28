# Varsity Vault customer-facing release handoff

Reviewed 28 December 2026. This integration is a reversible branch, not a
production deployment. Campus Connect remains a separate product. Varsity Vault
is the canonical admissions app; the separate Path Finder source and the
legacy ERD repository are retained. No student data, account, storage or
Supabase migration was performed. The existing ERD was consolidated into
`docs/database/ERD.md` from the actual declared SQL schema; there are no schema
changes in this integration.

## What a learner can use

The public finder is a genuine planning service: anyone can explore 26
university profiles, search 263 non-exhaustive programme references (exact
institution names/codes first), filter by province/institution and school-leaver
versus tertiary progression, jump directly to the three-item shortlist from
a selected result and compare three shortlisted references, open shareable exact programme references,
download a generic checklist and open official university sites. It collects no student information. The public-only static
build uses the same sources, without a login, database, uploads, test records,
or an external applications API. It is the most practical first release
option until the private workspace has approval and durable hosting.

The private workspace is prepared to compare saved examinations, review
requirements, track internal applications, and attach a verified result only
after explicit review. Career educators have school-scoped guidance and an
explicit evidence-verification process; representatives cannot access
pre-screening learner identity or evidence. No public registration or uploads
were enabled. No data is sent to a university portal. A private internal
application does not establish an external submission, admission or offer.
The existing school workflow begins with Grade 11, then provisional and final
review. If later Grade 12 Final (NSC) marks are already saved, a new internal
Grade-11 application is refused (even for an incomplete newer record), earlier
comparisons are marked historical, and the learner is directed to the
institution's official application process. Existing tracker records remain.
Direct final-NSC initial or other tertiary entry decision workflows require
separate institution-approved rules and are not invented here.

## Verified source coverage, and what is still missing

The source inventory returned 263 public references: 240 earlier published
references, 20 project-configured references and three separately checked WSU
programme-page references. 233 have linked earlier or official programme
sources. All 26 university profiles have official homepage links; additional
application-information evidence is 22 directly retrieved official pages,
two indexed official pages, UJ's homepage Apply link, and UP's current-portal
website fallback plus a separately retrieved official 2026 EBIT faculty
guide. These are reference links, not verified 2028 opening dates.

The private NSC policy inventory contains 261 configured profiles (260
mandatory and one optional), 251 with 2027 source year and ten with unknown
source year. Ten Fort Hare profiles have incomplete technical scoring rules.
All 261 have configured intake windows, not verified 2028 dates; zero have
current-year staff attestation or confirmed programme-specific study modes.
A verified WSU tertiary progression reference such as W60020 is not assessed
with NSC APS. UCT's repeated final NSC subject rule requires an attempt
history not represented by the existing schema; the UI discloses this
limitation. Staff may keep an incomplete source as pending rather than
inventing criteria or dates.

## Release acceptance evidence

| Check | Result |
| --- | --- |
| Tests | 45/45 with a fresh isolated PostgreSQL 17.12 `_test` database; all synthetic records local only. |
| Full local browser | Guest discovery, mobile journey, learner comparison, private drafts, exact already-applied readiness beyond tracker page one, stale earlier-grade submit rejected after a later final NSC record, teacher guidance, evidence boundaries, staff source review, an explicitly confirmed internal application and optional administrator MFA covered. |
| Static local browser | Search, source labels, narrow-screen shortlist, exact shared-reference links, malformed link recovery and downloadable public checklist; no API calls, real account or external network data requests. |
| Accessibility | Twenty-eight full-app states and four static states, strict local axe-core WCAG 2.1 AA checks, zero reported findings. Viewport-fit assertions, keyboard/focus checks and representative screenshots supplement automation; not a WCAG certification. |
| Dependency advisory | `npm audit --omit=dev --json` returned zero reported vulnerabilities across the 80 reported production dependencies on 28 December 2026. Not a penetration test or future guarantee. |
| No demos | Archived former browser-only demo assets outside public path; old requests return 404. Sample import refuses production and requires a dedicated `_test` or `_sample` database. |
| Source/DB safety | No schema, migrations, hosting plan or production settings changes; no live DB inspected. |

The final usability pass corrected a specific regression: after the tracker
became paginated, the requirements wizard used to inspect only page one when
checking an earlier internal application. It now obtains an exact own-learner,
programme and 2028 status in the same read-only requirements snapshot, with
foreign-learner and beyond-page-one regression checks; the established server
write guard remains the ultimate duplicate check. The sign-in page now hides
unavailable registration tabs and offers the genuine public finder instead of
an empty choice; running a comparison moves focus to its result heading. The public directory now supports exact shareable reference links without exposing personal searches or marks in the URL. The future-upload pre-buffer gate also uses the same minimal account lookup as ordinary session authorization; an ambiguous account fails before a body is accepted. Existing optional administrator MFA now commits failed-enrolment counters, revokes pending challenges on account/password changes, rotates sessions, and works with alphanumeric recovery codes on mobile. No real enrolment occurred. See [account security verification](account-security.md).

## Recommended release order

1. Owner reviews the branch, exact change set, public source labels and the
   intended identity of the product. No automatic production promotion.
2. If approved, publish **only** the independent public finder first under an
   appropriate host and terms; verify headers, actual source links, mobile
   experience and public-only assets. Do not publish repository files or
   authentication routes as a static website.
3. Before deploying the private workspace, confirm durable PostgreSQL,
   backup/restore evidence, authorized operator, institution-approved access,
   retention/deletion, incident handling, a real first administrator and MFA,
   supported email and monitored delivery. The existing Render Free blueprint
   is not durable assurance (Free PostgreSQL expires after 30 days). No paid
   resource was added or provisioned.
4. Enable registration and document uploads only after approved onboarding,
   tested content scanning, retention, access logs and data responsibilities.
   The present basic type/shape check is not malware protection.
5. Review actual programme-specific rules, modes, campuses and dates as
   institutions publish their 2028 intake. Obtain permission before any real
   student workflow or external university integration. Never describe the
   earlier-source projections as authoritative admission results.

For implementation details, see [full integration audit](pathfinder-integration-audit.md),
[public finder release guide](public-finder.md), [source coverage](admissions-source-coverage.md),
[official calculation checks](official-score-examples.md),
[application tracker](application-tracker.md), [file evidence safety](file-evidence-safety.md),
and [concurrency verification](performance-concurrency.md).
