# Varsity Vault

Varsity Vault helps learners and career educators explore university admissions and manage applications. The app uses Node.js 24, Express and PostgreSQL.

## Integration review (28 December 2026)

This is the reversible Varsity Vault / Path Finder admissions integration, not a production deployment. Review the [customer-facing release handoff](docs/release/release-handoff.md), [detailed integration audit and premium recommendations](docs/release/pathfinder-integration-audit.md), and [account security verification](docs/release/account-security.md) before promotion. Public registration and uploads remain disabled; no student data or Supabase project was migrated. A genuine public-only finder can be reviewed independently of the private university workflow.

## Database design

See the [implemented PostgreSQL ERD](docs/database/ERD.md), including security, migrations and the preserved historical design.

## Public university discovery

The guest directory at `/universities.html` includes 26 bundled university profiles, 260 bundled programme planning references and three separately checked WSU programme-page references (W60009, W60010 and W60020), with search, entry-route and province filters and official links. Official application-info research covers all 26 institution profiles: 22 directly retrieved pages, 2 indexed pages, one homepage Apply link, and a website fallback for the unconfirmed current Pretoria application page plus its separately linked earlier official 2026 EBIT faculty guide. This does not indicate applications are open. Exact university names and programme codes rank first; guests can compare up to three references, jump directly to their shortlist, open shareable public programme links and download a non-personal checklist without an account or marks. The public catalogue is generated solely from the bundled academic and separate public programme references; it does not access student records, draft staff policies or synthetic database records, and does not claim current 2028 offerings or eligibility. The current scoring engine is scoped to NSC school-leaver admissions; it does not establish advanced-diploma eligibility. Run `npm run audit:catalogue` to reproduce the bundled source inventory; see the [coverage report](docs/release/admissions-source-coverage.md).

## Optional database-independent public finder

Run `npm run build:public` into a new empty `dist-public/` directory to produce the real no-account public finder, with only the three public pages, whitelisted assets and 263 reference records. It offers discovery, search and shortlist comparison without any account, marks, storage backend, application or eligibility functions. It makes no API requests on the static host. The full Node/PostgreSQL app is unchanged. See [public finder release guide](docs/release/public-finder.md); no static hosting has been deployed.

## Admissions planning and school guidance

The authenticated learner comparison workspace supports searching the catalogue and side-by-side comparison of two or three programmes against the same saved examination milestone, with a score gap, configured document checklist and source status. The comparison request reads the saved marks once, so all programmes use the same evidence. Selected programmes remain in the current browser tab and can be downloaded as a public-material study checklist without personal marks or verification status. Unsaved academic marks are limited to the current browser tab; sign-out warns before clearing them. It does not create a record or submit anything to an external portal.

Imported prior-year requirements and projected dates are planning estimates. Reloading the bundled catalogue does not overwrite a current staff source or a manually edited pending draft. Staff can leave unpublished dates and scores unknown; source attestation requires an approved official HTTPS domain, an explicitly chosen calculation method, actual opening/closing dates, a published minimum and at least one programme-specific confirmed study mode. A delivery campus note is optional; a university campus directory alone never proves a programme is offered there. The platform does not invent a closing time. Only an authorized staff member who has reviewed the actual 2028 source and dates may explicitly attest an offering for internal application processing. A staff attestation does not establish admission or external portal submission.

Audited pure PostgreSQL reads use read-only repeatable snapshots without the global write lock; all mutations and audited file responses retain their transactional safeguards. See the [performance and data-minimization notes](docs/release/performance-concurrency.md).

The internal catalogue now requires an authenticated account and exposes only the caller's own school outside administrator access. Unapproved source URLs remain non-clickable draft information for staff and are omitted from learner-facing records.

The teacher's learner directory includes an on-demand, school-scoped guidance summary. The latest recorded examination milestone takes precedence, even when incomplete or lower than trial results; marks are never mixed across examinations. The current model does not combine multiple final-NSC attempts; UCT assessments explicitly disclose that limitation and direct learners to the institution. For the existing Grade-11-first internal workflow, a saved newer final NSC examination (even incomplete) prevents a new internal application based on earlier Grade 11 marks. Earlier comparisons are clearly historical; a completed school-leaver should use the official institution process for a new application. Existing internal tracker records continue. Direct-final initial decision rules require institution review. Independent official examples are documented in [worked score verification](docs/release/official-score-examples.md).

University representatives cannot see a learner’s submitted application until career educator screening, and receive only relevant verified academic evidence for their own university and current workflow stage. A document record without an attached file cannot satisfy mandatory evidence requirements; evidence summaries use metadata rather than loading private file bodies. Individual file downloads check role scope before reading bytes and commit a minimal authorization audit. Educator verification requires explicit review after their own recent recognized-format download. The optional uploads remain disabled by default; basic format checks are not malware scanning. See [file evidence safety](docs/release/file-evidence-safety.md). The learner tracker has role-scoped server-side search and bounded pages (20 records by default, 50 maximum), and clearly identifies internal decisions, not external university submissions. Supplying another verified examination version now opens a readiness check and explicit attachment confirmation; bulk list responses contain no evidence review token, and duplicate attachment requests are idempotent.

These features adapt the application-planning and teacher-guidance ideas in the separate [Varsity Path Finder project](https://github.com/kagiso1904/varsity-path-finder) (reviewed at commit `f524794cd9b07a7b584037299ce74d7a2f90dd31`) without connecting its Supabase project, accounts, database or files. The PostgreSQL ERD remains unchanged. The help centre reflects actual registration and document upload availability and distinguishes internal educator guidance from official university applications.

## Run locally

1. Install dependencies with `npm ci`.
2. Copy `.env.example` to `.env` and set `DATABASE_URL` for a PostgreSQL database you control.
3. Run `npm run db:check`, then `npm start`. On first startup the app creates its schema, loads the university directory and links 260 admissions profiles from the supplied catalogue. It creates zero schools or user accounts in PostgreSQL.

Use `APP_MODE=local` for the existing loopback-only SQLite development mode. To create an administrator in a configured database, set `ADMIN_EMAIL`, `ADMIN_PASSWORD` and, for PostgreSQL, an existing `ADMIN_SCHOOL_ID`, then run `npm run setup`. Email delivery is required for verification. Use `EMAIL_MODE=console` only on a local development machine. For production, configure an HTTPS `PUBLIC_APP_URL` and a working email transport before onboarding accounts.

## Run integration tests

Set `TEST_DATABASE_URL` to a dedicated, empty PostgreSQL database whose name ends in `_test`, then run `npm test`. The suite initializes the schema and writes synthetic records to that database.

### Optional browser regression

The browser smoke script uses an in-memory test database and a loopback-only server. It verifies guest discovery and public sharing, learner comparison, responsive navigation, private drafts, school-scoped teacher guidance, representative evidence boundaries, staff source review, confirmed-mode internal application creation, stale earlier-score rejection, and optional administrator MFA. It never uses a production database. The final isolated SQL run passed 45/45; local browser automated WCAG 2.1 AA checks cover 28 full-app and four public-only states, not an accessibility certification.

For a local test environment, install Playwright without adding it to the production dependency set, prepare its Chromium browser, then run `npm run test:browser`. Alternatively provide a local `BROWSER_TEST_CHROMIUM` executable and optional `PLAYWRIGHT_MODULE` path to a preinstalled Playwright module. `BROWSER_TEST_ARGS` may contain a JSON array of launch arguments for that local test browser. Optional `AXE_CORE_SCRIPT=/absolute/path/to/axe.min.js AXE_STRICT=1 npm run test:browser` runs WCAG 2.1 AA automated checks using a locally installed axe-core; it does not change Content Security Policy. Run `npm run test:public-browser` with the same local browser options to test the separate static export. `BROWSER_QA_CAPTURE_DIR` is an optional local screenshot directory; MFA enrolment/recovery secrets are excluded. Run `node scripts/build-icons.mjs --check` to verify the compact vendored icon asset.

## Render

`render.yaml` defines a Free Node web service and Free PostgreSQL database in Frankfurt, with the database reachable only over Render's private network. Public registration and file uploads default to disabled and are explicitly disabled in the Blueprint. Render's Free PostgreSQL database expires 30 days after creation. See [Render Free instances](https://render.com/docs/free#free-render-postgres).

### First administrator on Render Free

Set `EMAIL_MODE=brevo`, `BREVO_FROM` to a verified sender, `BREVO_API_KEY` directly in Render, and `PUBLIC_APP_URL` to the site's HTTPS address. Brevo's HTTPS API sends invitations and account recovery emails. Render Free blocks the standard SMTP ports.

Set `FIRST_ADMIN_EMAIL` to the initial administrator's inbox. To assign a school during setup, set `FIRST_ADMIN_SCHOOL` to a JSON object with `name`, `emis`, `city` and `province` fields. On a database with no administrator or previous bootstrap, the app creates the account and emails a one-time link to set the password and verify the inbox. If delivery fails, correct the email settings and use the account recovery page to request a new invitation. Remove the two `FIRST_ADMIN_*` settings after provisioning.
