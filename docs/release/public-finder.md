# Varsity Vault public finder release option

The full app remains the canonical Node.js/PostgreSQL codebase. A static
finder is a separate build **from that same source**, not a demo, dormant
login screen or claim that the university systems are integrated. It may
be useful as a real public planning service while durable hosting and
institutional rules for the private records workspace are being established.

## Included functionality

- 26 university profiles; 260 bundled non-exhaustive programme references
  plus three separately source-checked WSU programme-page references.
- Search by university, province, qualification and known programme code; exact names and codes rank before broader matches.
  filter school-leaver and tertiary progression routes. Each institution has its official website link; application-information links additionally distinguish retrieved pages, indexed pages and homepage-only fallback.
- Compare up to three public programme references and download a checklist
  of facts, questions, official links and exact shareable reference links.
  Choices are in page memory only. Selected result cards have an in-flow shortcut to the shortlist with keyboard focus; attempting to add a fourth opens the existing three choices and explains how to remove one, without an overlay. An explicit reference link contains only
  a known public programme identifier in a URL fragment (never search text,
  marks or account data); the fragment opens one exact reference. Retired or
  malformed references show a plain recovery notice, and filters clear the
  exact-reference mode.
- No account, mark entry, document uploads, submissions, official eligibility
  assessment, external analytics or database. No invented records.
- Clear labels for earlier-source references, project-configured references
  and undated official programme pages. No confirmed 2028 admissions claim.

### Additional WSU public references

Official programme pages accessed on 28 December 2026 identify these
routes:

| Programme code | Published qualification route | NQF | Credits | Duration | Site |
| --- | --- | ---: | ---: | --- | --- |
| W60009 | Diploma in ICT in Applications Development, main stream | 6 | 360 | 3 years | Buffalo City, Potsdam |
| W60010 | Same diploma, extended stream | 6 | 360 | 4 years | Buffalo City, Potsdam |
| W60020 | Advanced Diploma in ICT in Applications Development | 7 | 120 | 1 year | Buffalo City, Potsdam |

[WSU main and extended official programme page](https://www.waltersisulu.ac.za/index.php/en/academic-programmes-dept-business/diploma-in-information-and-communications-technology-in-applications-development-extended)
and [WSU official advanced-diploma page](https://www.waltersisulu.ac.za/index.php/en/faculties-wsu/engineering-built-environment-and-it/faculty-departments/department-of-business-and-application-development/programmes/advanced-diploma-in-information-and-communications-technology-in-applications-development).

The W60020 page describes a relevant NQF 6, 360-credit tertiary
qualification, a major-mark requirement and possible consideration of
relevant experience. The finder does not calculate eligibility against that
route. The programme pages do not establish exact 2028 dates, current
study modes or availability. These additional facts are a public-only
source record; they are not newly activated academic policies.

## Application information source coverage

Reference-link review on 28 December 2026 found 22 directly retrieved official university application-information pages, two indexed official pages (CPUT, UNIVEN; direct content retrieval unavailable), and UJ's official homepage Apply link. A dedicated UP application-information page could not be independently established; its university website remains the current fallback. A separate, retrieved [UP 2026 Engineering, Built Environment and Information Technology faculty undergraduate guide (page 4)](https://www.up.ac.za/media/shared/368/Faculty%20Brochures/2026/up_fb-ebit-2026.zp260332.pdf#page=4) is now linked as an explicitly earlier reference. It identifies the official application route, but the present `up.ac.za/apply` page was not retrievable and no 2028 dates or working portal are asserted. The exact URLs and evidence labels are in [the public application-source inventory](../../config/universities/public-application-sources.json). Website research does not establish that any 2028 application is open, accepts the learner or supports a particular study mode. Use the institution's current published instructions.

## Build and verify locally

```sh
npm run build:public
npm run test:public-browser
```

Use `npm run build:public -- ./dist-public-new` to build into another
empty directory; the generator refuses to overwrite an existing
nonempty directory. The optional browser test uses an isolated loopback-only
static file server and the same Playwright and axe-core options documented
in README. The static finder test proves its real public searches, route
filtering, three-item shortlist/download, independent exact shared-reference visit,
malformed link recovery, mobile layout and source labels, and verifies no account routes or API calls exist.

Deploy only the generated directory itself as the host's root, not the
repository, templates, private app source, configuration tree or database.
Use equivalent security and cache headers to the generated `_headers`
file. Verify the host's actual current terms and headers before publication;
do not infer commercial production readiness from a free hosting allowance.

The current repository blueprint uses Render Free PostgreSQL; its
[Free instance documentation](https://render.com/docs/free) describes a
30-day Free PostgreSQL expiry and other free-tier limits. This is a hosting
design restriction, not evidence that any currently deployed database is
about to expire. Do not enable student-record collection until durable
hosting, backup/restore, legitimate access, data retention and support
are established. This export does not alter any deployment or hosting plan.
