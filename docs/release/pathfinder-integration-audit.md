# Varsity Vault / Path Finder integration audit

**Scope:** Canonical Varsity Vault implementation, reviewed against the separate
Varsity Path Finder project (`f524794cd9b07a7b584037299ce74d7a2f90dd31`).
The integration branch starts from the ERD consolidation on Varsity Vault
(`1496a809a4ca418fa6559837aa7773a956372f68`). The separate Path Finder source,
its Supabase project and all user databases remain untouched.

## What was adopted and improved

| Area | Implementation |
| --- | --- |
| Guest discovery | Official application information now has explicit evidence strength: 22 directly retrieved pages, 2 official indexed pages, UJ homepage Apply link and a UP current-portal website fallback with a separately linked earlier official 2026 EBIT faculty guide. A responsive, searchable directory of the 26 bundled South African university profiles, 260 bundled planning references and three separately reviewed WSU programme-page references, with province, institution and entry-route filters. Guests can shortlist up to three, jump from a selected card or the full-shortlist notice to the comparison with keyboard focus, compare publicly available information, open an exact shareable public programme reference, and download a checklist with official and shareable links without sign-in or personal data. Exact university names and programme codes rank ahead of broad campus or text matches. Its static public API excludes staff drafts, learner records and synthetic database rows. |
| Public-only release option | A genuine static finder can be built without a database or backend; three public pages, allowlisted assets, 263 planning references, memory-only shortlist and no account, marks, submissions or eligibility. The full app and existing host remain unchanged. See [release guide](public-finder.md). |
| Personal planning | Compare two or three programmes against one saved exam snapshot, respecting each programme's exact configured scoring scale and subject rules. Show score gaps, missing files, unverified files and linked sources. Shortlist choices stay in the current tab; a downloadable checklist contains only public programme references and generic document types. |
| Admissions truthfulness | All 261 bundled profiles had configured 2028 dates and older or unspecified source years. They remain useful for planning, not official application deadlines or confirmed eligibility. A searchable staff review queue distinguishes pending/reviewed/inactive source states. Unknown minima, dates and links can remain blank; current attestation requires the institution's approved official HTTPS domain, explicit calculation method, score, opening/closing dates, a confirmed programme-specific study mode and READY scoring rules. An optional campus note distinguishes actual programme delivery from a generic university campus directory. An unpublished closing time is not fabricated: on the closing date the internal platform conservatively asks the learner to check the university directly. Reimport preserves both reviewed sources and manual pending drafts. |
| Source and qualification scope | The [source inventory](admissions-source-coverage.md) identifies 20 project-configured references, 10 incomplete Fort Hare scoring profiles, 10 unspecified source years and zero confirmed 2028 study modes; it explicitly excludes unsupported advanced-diploma eligibility. Guest references distinguish project-configured information from earlier published sources. |
| Document readiness | A missing attachment cannot satisfy file evidence even when a metadata row exists. Application creation, teacher screening and representative decisions require actual relevant evidence. Metadata reads avoid retrieving document BLOBs until an authorized download. Foreign/unknown document requests have the same response; successful authorization is audited before bytes leave. Educator verification requires their own recognized-format download within 24 hours and explicit file review. Prospectus listings use file metadata and show upload dates, not asserted publication dates. The isolated future-upload gate uses the same minimal, fail-closed account lookup as regular session authorization and tests auth/role/CSRF before large-body buffering, 6 MB basic shape/format limits and safe attachment extensions. These checks are not malware scanning; uploads remain off. |
| Exam precedence | A learner's most recent exam milestone takes precedence, even when incomplete or lower than previous marks. No mixing of marks between examinations. The existing new internal application path is Grade-11-first/provisional/final; a saved later final NSC record, even incomplete, now blocks new use of the earlier Grade 11 route and points to the official university process. Historical comparison is explicitly labeled; existing internal applications can continue. Deterministic tie-breaking and required subject-group checks improve the existing policy engine. Constrained search prunes only impossible or non-improving combinations, with exact equivalence against the original exhaustive search. |
| Student and teacher UX | Learner internal application cards and timelines show the next step. Application lists are role-scoped, server-paged and search actual matching records (20 default, 50 maximum; literal search); filters persist while updating. Supplying results requires a per-application readiness review and explicit confirmation, with stale or already-supplied version handling (see [tracker verification](application-tracker.md)); teacher guidance shows latest milestone, verified document counts and internal applications, with school-scoped links. Unsaved marks stay in the current tab, with sign-out warning and safe migration of a legacy draft. |
| Catalogue privacy | The old unauthenticated internal catalogue is now authenticated; learner and teacher see only their own school name/id, and unapproved source URLs are withheld from learner-facing data/downloads. Public registration and document uploads remain disabled by default. |
| Role privacy | A university representative cannot see an application's learner identity or evidence before career educator screening. Later access is restricted to the assigned university, workflow stage, complete verified exam evidence and relevant verified files. Timeline bindings expose version metadata instead of raw marks. Career educator screening requires the current evidence-review token. |
| Accessibility and performance | Mobile navigation has accurate expanded state, hides inactive links from keyboard focus and restores focus on Escape. Programme search is responsive; button hover contrast and long selected programme labels were corrected. Catalogue reads use bounded table queries; staff list no longer computes a private evidence hash for every application. Audited pure PostgreSQL reads use concurrent repeatable-read snapshots; all write/evidence-version and download audit transactions retain serialization. Session authorization no longer retrieves password hashes, phone numbers or identity numbers; evidence history queries exact record/migrated keys, not all learner rows. Guest and mobile navigation retain direct Help and discovery links. The help centre reflects the actual registration/upload configuration and clearly explains internal vs official applications. |
| Low-data experience | The existing licensed 398 KB Lucide asset is replaced by the 7.4 KB same-icon renderer (31 icons; original preserved). The existing hero image is re-encoded as a 188 KB desktop WebP and 82 KB mobile WebP with JPEG fallback. The browser verified the smaller mobile image, and static assets use a five-minute revalidation cache without caching private HTML/API responses. |
| Account and audit safety | Normalized login lookup returns only matching accounts, fails ambiguous legacy identities closed and limits distributed account guessing and IP password spraying. Account directory no longer reads password hashes; the audit list returns at most 200 redacted event summaries rather than raw marks or private notes. MFA setup counters now commit on error, password/account state changes revoke pending challenges and sessions, and the optional administrator setup UI actually signs out and accepts mobile alphanumeric recovery codes. See [account security](account-security.md). |
| No public demos | Four obsolete browser-only demo files were preserved unchanged outside the public/shared static directories. Their old URLs return 404. The optional sample seeder requires a dedicated `_test` or `_sample` database and refuses production mode. |

The guest directory intentionally does not claim that every qualification offered
in South Africa is covered, or that a listed programme is offered at every
campus. It does not expose a numerical APS minimum from outdated or unconfirmed
sources. Varsity Vault's existing detailed programme-specific assessment remains
available in the authenticated workspace.

## Verification

- Node.js 24: syntax checks, regression tests and diff checks passed.
- Fresh loopback-only PostgreSQL 17.12 `varsityvault_test` database: **45/45
  tests passed**, including real schema initialization, account/role scope,
  application screening and stale-evidence rejection, unknown-source draft/attestation transitions, unconfirmed mode, wrong-domain/credential URL, ambiguous score-method, empty attachment and unauthorized evidence download/verification rejection, and disabled public
  registration and upload endpoints, plus actual PostgreSQL MFA lockout and challenge revocation.
- Browser regression using fresh synthetic in-memory records passed guest
  searches/filters, learner comparison, shortlist download, responsive layout,
  keyboard navigation, privacy-preserving drafts, internal application
  tracking, teacher screening, the representative evidence boundary, learner documents/guide lists, explicit verified-result attachment, paginated tracker searches, educator verified-file review, staff source review and confirmed-mode internal application creation. Run
  the optional `npm run test:browser` in a local test environment.
- Twenty-eight public, learner, teacher and administrator browser screens/states were checked with local axe-core WCAG 2.1 AA rules; three serious automated findings were corrected (sign-in contrast, sign-in brand and application timeline accessible names). Final automated result: zero findings on those screens and the four separately tested static finder pages/states. This is not a certification or substitute for manual/assistive-technology testing. Narrow screens also passed viewport-fit checks; visual review corrected the empty disabled-registration tab area and added a direct public finder link. Comparison results now receive keyboard focus after the requested assessment.
- Requirements now query the exact authenticated learner/programme/intake in the same snapshot, rather than relying on a paginated tracker list. Existing applications beyond page one and foreign-learner exclusion are covered.
- The 28 December 2026 production dependency advisory audit returned zero reported vulnerabilities (`npm audit --omit=dev --json`, 80 production dependencies). This is not a penetration test or guarantee.
- All academic and identity fixtures were isolated from external systems.

Independent publisher-based checks are documented in [official worked score examples](official-score-examples.md). The WSU 2026 ordinary and named Foundation Phase exception cases, UCT 2027 ordinary and Science calculations, and Health Sciences reference arithmetic match their published values. The latter is explicitly not a runtime NBT model. The single-examination limitation for repeated final NSC subjects is now visible in UCT assessments and comparisons.

A separate local scoring comparison covered 1,566 synthetic combinations across all 261 bundled policy profiles, with zero output differences, and 150 independent weighted brute-force cases. A constrained 20-subject/10-selection synthetic workload measured median 92.990 ms before the optimization and 0.019 ms after; the impossible-required-subject case measured 89.508 ms and 0.015 ms. These measurements describe an isolated computation, not production latency or throughput.

Two isolated PostgreSQL 17.12 measurements found 16 synthetic concurrent 20 ms SQL waits completed in 339–351 ms under the old serialized read path, compared with 84–88 ms under read-only snapshots. The same 16 authenticated catalogue HTTP requests in the local fixture took 105–130 ms serialized and 55–78 ms in the new read-only path. The final re-run also measured 346 ms versus 86 ms for synthetic waits, but 126 ms versus 139 ms for the catalogue HTTP batch, illustrating local timing variability. The database pool remains limited to four connections; the figures are local test observations, not a production capacity or universal latency claim. See [concurrency verification](performance-concurrency.md).

No database schema, migration ledger, infrastructure settings or ERD entities
were changed by the integration. The consolidated implementation ERD remains
at [docs/database/ERD.md](../database/ERD.md). No live deployment, live database
inspection, registration enablement, document upload enablement, external
university submissions, paid service or public test accounts were introduced.

## Remaining release gates

1. Review the official 2028 programme catalogue, entry rules, exact deadlines,
   campuses and study modes as institutions publish them. Do not repurpose an
   earlier prospectus as confirmed 2028 information.
2. Confirm actual hosting, persistent PostgreSQL backup/recovery, email
   delivery, first administrator and MFA with the institution's authorization.
   Free test infrastructure is not a guarantee of durable commercial hosting.
3. Agree institution onboarding, access responsibilities, lawful handling of
   learner data, retention/deletion, support and incident response. Obtain
   approval before enabling real registration or document uploads.
4. Before enabling uploads, verify file content scanning, storage limits,
   retention, download auditing and testing of malformed files.
5. Validate accessibility and low-data/mobile usability with genuine consenting
   learners and educators. Review the exact final academic/decision workflows
   with the participating institution.
6. Keep the separate Path Finder repository and the consolidated ERD history
   until the owner explicitly authorizes any further repository cleanup.

## Premium next steps

- Verified programme search by exact qualification level and delivery campus,
  verified application portal links, accessible deadlines and plain-language
  explanations of alternative admission routes.
- A student-approved account-backed shortlist, optional calendar reminders and
  a portfolio of document checklists only after the data handling model is
  approved; the current tab-only shortlist deliberately does not create
  application records.
- School guidance dashboards showing aggregate learner bottlenecks without
  exposing individual marks to unauthorized people.
- Accessible bilingual or multilingual user journeys reviewed by native
  speakers, not automatically assumed correct.
- Stress-test large schools/universities and tune database access/indexing.
  The current transactional design deliberately prioritizes consistency; a
  production-scale benchmark and availability plan are still needed.
- Institution-approved identity and admission-system integration rather than
  implying external submissions or offers are already connected.

See the [customer-facing release handoff](release-handoff.md) for the consolidated release decision and remaining approval gates.
