# Varsity Vault account security verification

Reviewed 28 December 2026 on the reversible integration branch. The existing
optional administrator multi-factor authentication (MFA) is corrected, not
enabled for any real account. No email provider, secret, database or production
configuration was changed. Administrator MFA remains an explicit deployment /
onboarding requirement before accepting institutional records, not a claim
that all existing administrators have enrolled.

## Findings and corrections

- **MFA enrolment attempt counters were not durable.** The invalid-code branch
  updated the setup failure count and then threw an HTTP error inside a SQL
  transaction. Both SQLite and PostgreSQL roll back thrown operations, so the
  intended lockout could disappear. Failed confirmations now commit before
  returning their HTTP error, and the fifth failure deletes the pending factor
  and records an audit event. The existing account/IP rate-limit mechanism
  bounds further attempts in the 15-minute window. Wrong password attempts
  on setup start and self-service password change are now bounded as well.
- **Password and account changes revoke incomplete MFA challenges.** A
  password change, completed password reset, account disable/restore or
  successful MFA enrolment removes existing sessions and any pending challenge
  for that account. An old challenge cannot create a new session or consume a
  recovery code. Completing a sign-in challenge rechecks the account is active
  with an unambiguous administrator role, even if its state changed elsewhere.
- **Session cookies and replay defense.** When a password-authenticated MFA
  challenge starts, the previous session cookie is cleared and a challenge
  cookie set. Successful verification sets the new session and clears the
  challenge cookie in separate headers. The used challenge, repeated TOTP
  step and one-time recovery code cannot be replayed. Password reset preserves
  an already-enabled MFA factor. Stored factor secrets are encrypted;
  recovery codes are hashed, not logged in the audit details.
- **Read-only identity and accessible setup.** A normal `/api/me` read no
  longer erases another tab's pending MFA setup. The setup page shows the form
  only to an authenticated administrator, allows a clean restart, clears
  temporary secret text, displays the one-time recovery codes only on success,
  and actually invalidates the session when its sign-out button is used.
  The challenge input accepts alphanumeric recovery codes on mobile.
- **Sensitive form fallback.** Authentication, password, personal record and
  workspace write forms explicitly use POST, so a native form fallback does
  not place credentials, codes or record values into a query string if the
  JavaScript handler is unavailable.

## Independent regression checks

- Fresh isolated SQLite account flows: five incorrect setup codes persist the
  counter and invalidate the pending factor, following attempt is rate limited;
  wrong setup/password-change passwords are bounded; learner enrolment is
  refused; successful enrolment rotates the session; replay/used recovery
  codes, password reset/change, disable/restore and stale disabled-account
  challenges are checked. A form fallback test checks the actual HTML and
  generated form templates.
- Fresh isolated PostgreSQL 17.12 test: the counter and fifth-failure audit
  actually commit on the declared SQL schema, further confirmation is
  rate-limited, and password change removes the session and pending challenge.
- Local Chromium only: 320-pixel administrator setup workflow, no guest setup,
  explicit restart, verified authenticator enrolment, real sign-out, new
  password login requiring the second factor, alphanumeric recovery and
  resulting authenticated dashboard. Accessibility checks cover these states
  without saving screenshots of setup/recovery secret text.

These tests use generated local fixtures, not live administrators or real
provider services. They are not a penetration test. Before a real deployment,
verify the actual first administrator, secure persistent encryption key and
recovery procedure, HTTPS/cookies, delivery of transactional email, backup and
incident recovery. Do not enable student registration or document uploads
until legitimate institutional approval and data-handling controls exist.
