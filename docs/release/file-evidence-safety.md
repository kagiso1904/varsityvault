# File evidence safety and release gates

The application still defaults to disabled public registration and document/
prospectus upload. None of the following changes enables a live upload route
or reads, modifies or imports a real student's records.

## Implemented behavior

- When an institution eventually authorizes uploads, the upload middleware
  checks the session, account, exact role, origin and CSRF before the
  6 MB file-body parser. The normal transactional API checks are repeated
  before saving, so the early check does not replace authorization.
- Basic structure checks reject mismatched or truncated PDF/PNG/JPEG files,
  missing PDF end marker, missing image headers/end markers and excessive
  image dimensions (10,000 pixels per dimension/40 million pixels maximum).
  File extensions are canonicalized to their recognized MIME type.
- Download authorization uses a single document metadata record without
  reading the stored file body. Unknown and foreign-scope IDs have the same
  404 response. Only the owner, authorized administrator, same-school
  educator, or assigned university representative with approved stage-specific
  evidence can retrieve the actual bytes. The response is a no-store
  attachment. A legacy file whose type/shape is not recognized is preserved
  and served only as an octet-stream `.bin` attachment, not as active HTML
  or a trusted PDF. The user is advised to obtain a valid replacement.
- A successful file-download **authorization** (not proof the reader opened
  it) records only actor, document ID/type, byte count, role and basic-format
  recognition. The transaction commits before the response body is sent.
  It does not log document content or filename.
- An educator must explicitly acknowledge reviewing a file and have their
  own successful recognized-format download authorization for that document
  in the preceding 24 hours before marking it verified. The verification
  action does not read the file BLOB again. It does not imply that the
  software performed human document verification.
- University representative prospectus listings and downloads use assigned
  institution scope. All authenticated learners can access public-purpose
  uploaded guides. Lists retrieve metadata, not file content; missing
  attachments are not presented as downloadable. An upload date is
  distinguished from the university's publication date or admission year.
- Verification audit records now whitelist only relevant decision and record
  identifiers rather than retaining arbitrary request-body fields.

## Verification and remaining conditions

Local synthetic tests use one-pixel images, a generated PDF fixture and
malformed/oversized input, and assert an unauthenticated oversized request
receives an authorization response before transmitting the body. They assert
zero BLOB reads for denied document requests, a committed audit for
authorized downloads, no foreign prospectus access, byte/filename safety and
teacher acknowledgement/download requirements. Real isolated PostgreSQL
tests separately exercise role scope and audit queries. No example files or
accounts exist on a live deployment.

These format checks are **not** virus/malware detection, PDF sanitization,
full file-format decoding or proof of document genuineness. Before a real
institution enables uploads, agree file content scanning/quarantine,
individual and global storage quotas, confirmed backup and recovery,
retention/deletion, lawful access, incident response and the responsible
support contact. Legacy stored files may need review; no existing
production verification status or file was changed by this work.
The relational ERD is unchanged.

Final pass: pre-buffer account authorization now uses the same minimal, exact account projection as the ordinary authenticated request (no password hash or arbitrary first account row). An isolated test rejects an unavailable/ambiguous account projection before reading an oversized declared request body; registration and production upload settings remain unchanged.
