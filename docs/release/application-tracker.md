# Application tracker and evidence attachment

## Applicant and staff experience

The list retrieves a bounded page of 20 records by default (server permits
at most 50). Search and status filters execute on the server, against the
same role scope used for every application: learner's own records,
educator's school, university representative's assigned institution and
screened visible states, administrator oversight. Search text is
parameterized; `%`, `_` and other SQL wildcard characters are literal text.
A deterministic date/id order and consistent read-only snapshot make page counts
and page navigation reviewable. The list no longer loads private file bodies
or calculates an evidence hash for every displayed learner application.

Learner cards show their internal status, next action, recorded date and
study mode. Clicking “Supply verified results” checks the exact application
and its required examination milestone. If the saved version is incomplete,
unverified or needs synchronization, the user receives that specific next
step. If ready, a separate explicit attachment action records the current
verified version for the **internal** application. There is no implied
submission to an external university.

The single-application readiness endpoint returns only metadata and a fresh
review token for a ready version. The write checks role, stage, exact
saved/verified version and current evidence token again within a serialized
transaction. Attaching an already supplied version is idempotent and does
not duplicate application history. Newly attached binding metadata changes
the educator/representative review token, preventing approval from a stale
evidence panel.

## Verification

An isolated test creates 26 learner applications and a foreign-school
application, checks two deterministic pages, literal wildcard searches,
staff/representative/foreign-school boundaries, rejection of oversized or
invalid filters, no bulk document-body reads, lazy context, stale result
versions, duplicate requests and closed-application behavior. Real isolated
PostgreSQL tests exercise the same paging and verified attachment logic.
Local browser automation uses 24 synthetic application rows to verify
next-page navigation, filtered search, clear filters and mobile layout,
and exercises the explicit verified evidence attachment action. No sample
records or accounts were created in a live service; no database schema
or deployed site changes.
