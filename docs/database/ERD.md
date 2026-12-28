# Varsity Vault | implemented database ERD

Schema snapshot: **Varsity Vault 2.8.0**, main commit [259c635](https://github.com/kagiso1904/varsityvault/tree/259c635a04eed9da70cacdec7898840fd94b91a3), checked 28 December 2026. This describes fresh PostgreSQL schema created by source; not a live database inspection. It supersedes the historical Oracle-style design, retained byte-for-byte in [legacy-erd.md](legacy-erd.md) with its license and [origin commit](https://github.com/kagiso1904/varsityvauld_erd/tree/a2025c6aeecadaf9d10c76297da22e9a2ddbdade).

**40 tables**: 30 domain, 9 security, 1 migration bookkeeping; 165 declared columns and 50 explicit foreign keys. Source of truth: [table map](../../config/table-map.json), [foreign keys](../../server/db/relations.js), [DDL generator and security tables](../../server/storage.js). PostgreSQL DDL creates all mapped tables, FK indexes, and unique constraints; `schema-contract.json` is a legacy object inventory, not evidence that stored procedures, views or triggers are created in PostgreSQL. The actual workflow lives in JavaScript. SQLite local mode has different DDL and does not generate these FK constraints.

## Academic domain (public schema)

```mermaid
erDiagram
    ACTIONS {
        integer ACTION_ID PK
        varchar(100) ACTION_NAME
    }
    ADDRESS_TYPES {
        integer ADDRESS_TYPE_ID PK
        varchar(50) ADDRESS_TYPE_NAME
    }
    CITIES {
        integer CITY_ID PK
        varchar(100) CITY_NAME
        integer PROVINCE_ID FK
    }
    DOCUMENT_TYPES {
        integer DOCUMENT_TYPE_ID PK
        varchar(50) DOCUMENT_TYPE_NAME
        smallint IS_MANDATORY
        smallint IS_LOCKED_UNTIL_FINAL
    }
    EXAM_TYPES {
        integer EXAM_TYPE_ID PK
        varchar(50) EXAM_TYPE_NAME
    }
    PROGRAMS {
        integer PROGRAM_ID PK
        varchar(100) PROGRAM_NAME
    }
    STUDY_MODES {
        integer STUDY_MODE_ID PK
        varchar(50) STUDY_MODE_NAME
    }
    VERIFICATION_STATUSES {
        integer VERIFICATION_STATUS_ID PK
        varchar(50) VERIFICATION_STATUS_NAME
    }
    PROVINCES {
        integer PROVINCE_ID PK
        varchar(50) PROVINCE_NAME
    }
    APPLICATION_STATUSES {
        integer STATUS_ID PK
        varchar(50) STATUS_NAME
        smallint USES_FINAL_RESULTS
    }
    ACHIEVEMENT_LEVELS {
        smallint LEVEL_NO PK
        varchar(50) LEVEL_DESCRIPTION
        numeric MIN_PERCENT
        smallint APS_POINTS
    }
    PERSONS {
        integer PERSON_ID PK
        varchar(100) FIRST_NAME
        varchar(100) LAST_NAME
        varchar(255) EMAIL
        varchar(100) USERNAME
        varchar(10) PHONE_NUMBER
        varchar(13) SA_ID_NUMBER
        varchar(1) PERSON_TYPE
    }
    SCHOOLS {
        integer SCHOOL_ID PK
        varchar(150) SCHOOL_NAME
        varchar(30) EMIS_NUMBER
        integer CITY_ID FK
        integer PROVINCE_ID FK
    }
    UNIVERSITIES {
        integer UNIVERSITY_ID PK
        varchar(150) UNIVERSITY_NAME
        varchar(255) WEBSITE
        integer PROVINCE_ID FK
    }
    QUALIFICATIONS {
        integer QUAL_ID PK
        varchar(150) QUAL_NAME
        integer PROGRAM_ID FK
    }
    SUBJECTS {
        integer SUBJECT_ID PK
        varchar(100) SUBJECT_NAME
        varchar(20) SUBJECT_CODE
        integer SCHOOL_ID FK
        varchar(30) SUBJECT_CATEGORY
    }
    TEACHERS {
        integer PERSON_ID PK, FK
        integer SCHOOL_ID FK
        varchar(100) DEPARTMENT
        varchar(50) DESIGNATION
    }
    LEARNERS {
        integer PERSON_ID PK, FK
        integer SCHOOL_ID FK
    }
    ITADMINS {
        integer PERSON_ID PK, FK
        integer SCHOOL_ID FK
    }
    PERSON_ADDRESSES {
        integer ADDRESS_ID PK
        integer PERSON_ID FK
        integer ADDRESS_TYPE_ID FK
        varchar(150) STREET_NAME
        integer CITY_ID FK
    }
    UNIVERSITY_ADDRESSES {
        integer ADDRESS_ID PK
        integer UNIVERSITY_ID FK
        varchar(150) STREET_NAME
        integer CITY_ID FK
        integer ADDRESS_TYPE_ID FK
    }
    UNIVERSITY_REPS {
        integer PERSON_ID PK, FK
        integer UNIVERSITY_ID FK
    }
    PROSPECTUSES {
        integer PROSPECTUS_ID PK
        integer UNIVERSITY_ID FK
        bytea PROSPECTUS_FILE
        varchar(255) PROSPECTUS_FILENAME
        varchar(100) PROSPECTUS_MIMETYPE
        varchar(20) PROSPECTUS_DATE
    }
    UNI_QUALIFICATIONS {
        integer UNI_QUAL_ID PK
        integer UNIVERSITY_ID FK
        integer QUAL_ID FK
        date APPLICATION_CLOSING_DATE
    }
    QUALIFICATION_REQUIREMENTS {
        integer REQUIREMENT_ID PK
        integer UNI_QUAL_ID FK, UK
        smallint MIN_APS_SCORE
        numeric MIN_MATH_SCORE
        numeric MIN_ENG_SCORE
        varchar(400) NOTES
    }
    APPLICATIONS {
        integer APPLICATION_ID PK
        varchar(20) APPLICATION_DATE
        smallint ACADEMIC_YEAR
        integer STUDY_MODE_ID FK
        integer UNI_QUAL_ID FK
        integer LEARNER_ID FK
        integer TEACHER_ID FK
        integer STATUS_ID FK
        integer REVIEWED_BY_REP_ID FK
        varchar(20) REVIEW_DATE
        varchar(400) REVIEW_NOTES
    }
    APPLICATION_PROCESSES {
        integer APP_PROC_ID PK
        integer APPLICATION_ID FK
        integer ACTION_ID FK
        varchar(20) ACTION_DATE
    }
    DOCUMENTS {
        integer DOCUMENT_ID PK
        varchar(150) DOCUMENT_NAME
        integer DOCUMENT_TYPE_ID FK
        varchar(20) UPLOAD_DATE
        integer PERSON_ID FK
        varchar(255) FILE_NAME
        varchar(255) MIME_TYPE
        bytea DOCUMENT_BLOB
        integer VERIFICATION_STATUS_ID FK
        integer VERIFIED_BY_TEACHER_ID FK
        varchar(20) VERIFIED_DATE
    }
    LEARNER_RESULTS {
        integer LEARNER_ID PK, FK
        integer SUBJECT_ID PK, FK
        integer EXAM_TYPE_ID PK, FK
        numeric PERCENTAGE
        integer VERIFICATION_STATUS_ID FK
        integer VERIFIED_BY_TEACHER_ID FK
        varchar(20) VERIFIED_DATE
    }
    LEARNER_SUBJECTS {
        integer LEARNER_SUBJECT_ID PK
        integer LEARNER_ID FK
        integer SUBJECT_ID FK
        varchar(20) ENROLLMENT_DATE
    }
    PROVINCES |o..o{ CITIES : "PROVINCE_ID"
    CITIES |o..o{ SCHOOLS : "CITY_ID"
    PROVINCES |o..o{ SCHOOLS : "PROVINCE_ID"
    PROVINCES |o..o{ UNIVERSITIES : "PROVINCE_ID"
    SCHOOLS |o..o{ SUBJECTS : "SCHOOL_ID"
    PROGRAMS |o..o{ QUALIFICATIONS : "PROGRAM_ID"
    PERSONS |o..o{ PERSON_ADDRESSES : "PERSON_ID"
    ADDRESS_TYPES |o..o{ PERSON_ADDRESSES : "ADDRESS_TYPE_ID"
    CITIES |o..o{ PERSON_ADDRESSES : "CITY_ID"
    UNIVERSITIES |o..o{ UNIVERSITY_ADDRESSES : "UNIVERSITY_ID"
    ADDRESS_TYPES |o..o{ UNIVERSITY_ADDRESSES : "ADDRESS_TYPE_ID"
    CITIES |o..o{ UNIVERSITY_ADDRESSES : "CITY_ID"
    PERSONS ||--o| LEARNERS : "PERSON_ID"
    SCHOOLS |o..o{ LEARNERS : "SCHOOL_ID"
    PERSONS ||--o| TEACHERS : "PERSON_ID"
    SCHOOLS |o..o{ TEACHERS : "SCHOOL_ID"
    PERSONS ||--o| ITADMINS : "PERSON_ID"
    SCHOOLS |o..o{ ITADMINS : "SCHOOL_ID"
    PERSONS ||--o| UNIVERSITY_REPS : "PERSON_ID"
    UNIVERSITIES |o..o{ UNIVERSITY_REPS : "UNIVERSITY_ID"
    UNIVERSITIES |o..o{ PROSPECTUSES : "UNIVERSITY_ID"
    UNIVERSITIES |o..o{ UNI_QUALIFICATIONS : "UNIVERSITY_ID"
    QUALIFICATIONS |o..o{ UNI_QUALIFICATIONS : "QUAL_ID"
    UNI_QUALIFICATIONS |o..o| QUALIFICATION_REQUIREMENTS : "UNI_QUAL_ID"
    LEARNERS |o..o{ APPLICATIONS : "LEARNER_ID"
    TEACHERS |o..o{ APPLICATIONS : "TEACHER_ID"
    UNIVERSITY_REPS |o..o{ APPLICATIONS : "REVIEWED_BY_REP_ID"
    STUDY_MODES |o..o{ APPLICATIONS : "STUDY_MODE_ID"
    UNI_QUALIFICATIONS |o..o{ APPLICATIONS : "UNI_QUAL_ID"
    APPLICATION_STATUSES |o..o{ APPLICATIONS : "STATUS_ID"
    APPLICATIONS |o..o{ APPLICATION_PROCESSES : "APPLICATION_ID"
    ACTIONS |o..o{ APPLICATION_PROCESSES : "ACTION_ID"
    PERSONS |o..o{ DOCUMENTS : "PERSON_ID"
    DOCUMENT_TYPES |o..o{ DOCUMENTS : "DOCUMENT_TYPE_ID"
    VERIFICATION_STATUSES |o..o{ DOCUMENTS : "VERIFICATION_STATUS_ID"
    TEACHERS |o..o{ DOCUMENTS : "VERIFIED_BY_TEACHER_ID"
    LEARNERS ||--o{ LEARNER_RESULTS : "LEARNER_ID"
    SUBJECTS ||--o{ LEARNER_RESULTS : "SUBJECT_ID"
    EXAM_TYPES ||--o{ LEARNER_RESULTS : "EXAM_TYPE_ID"
    VERIFICATION_STATUSES |o..o{ LEARNER_RESULTS : "VERIFICATION_STATUS_ID"
    TEACHERS |o..o{ LEARNER_RESULTS : "VERIFIED_BY_TEACHER_ID"
    LEARNERS |o..o{ LEARNER_SUBJECTS : "LEARNER_ID"
    SUBJECTS |o..o{ LEARNER_SUBJECTS : "SUBJECT_ID"
```

## Account security / migrations

PERSONS and UNI_QUALIFICATIONS shown as reference stubs. SECURITY_ aliases represent quoted `security.<table>`, not literal table names. The migration ledger is public.varsityvault_migrations. Audit events have PERSON_ID but no declared database FK; this is intentionally not depicted as an enforced link.

```mermaid
erDiagram
    PERSONS {
        integer PERSON_ID PK
    }
    UNI_QUALIFICATIONS {
        integer UNI_QUAL_ID PK
    }
    SECURITY_Accounts {
        varchar(50) ACCOUNT_ID PK
        integer PERSON_ID FK, UK
        varchar(255) USERNAME UK
        varchar(255) PASSWORD_HASH
        smallint DISABLED
    }
    SECURITY_Sessions {
        varchar(64) TOKEN_HASH PK
        integer PERSON_ID FK
        varchar(64) CSRF
        varchar(30) EXPIRES
    }
    SECURITY_Audit {
        varchar(50) AUDIT_ID PK
        integer PERSON_ID
        varchar(100) EVENT
        text DETAIL
        varchar(30) CREATED_AT
    }
    SECURITY_Policies {
        integer UNI_QUAL_ID PK, FK
        text PAYLOAD
    }
    SECURITY_LoginAttempts {
        varchar(64) ATTEMPT_KEY PK
        integer FAILURES
        varchar(30) WINDOW_START
        varchar(30) BLOCKED_UNTIL
    }
    SECURITY_AccountTokens {
        varchar(64) TOKEN_HASH PK
        integer PERSON_ID FK
        varchar(30) PURPOSE
        varchar(30) EXPIRES
        varchar(30) CREATED_AT
    }
    SECURITY_EmailVerifications {
        integer PERSON_ID PK, FK
        varchar(30) VERIFIED_AT
    }
    SECURITY_Mfa {
        integer PERSON_ID PK, FK
        varchar(500) SECRET_CIPHERTEXT
        text RECOVERY_HASHES
        smallint ENABLED
        integer LAST_STEP
        integer SETUP_FAILURES
    }
    SECURITY_MfaChallenges {
        varchar(64) TOKEN_HASH PK
        integer PERSON_ID FK
        varchar(30) EXPIRES
        integer FAILURES
    }
    VARSITYVAULT_MIGRATIONS {
        text version PK
        timestamptz applied_at
    }
    PERSONS |o..o| SECURITY_Accounts : "PERSON_ID"
    PERSONS |o..o{ SECURITY_AccountTokens : "PERSON_ID"
    PERSONS ||--o| SECURITY_EmailVerifications : "PERSON_ID"
    PERSONS ||--o| SECURITY_Mfa : "PERSON_ID"
    PERSONS |o..o{ SECURITY_MfaChallenges : "PERSON_ID"
    PERSONS |o..o{ SECURITY_Sessions : "PERSON_ID"
    UNI_QUALIFICATIONS ||--o| SECURITY_Policies : "UNI_QUAL_ID"
```

## Database constraints and interpretation

- PK = primary key (not null); FK = actual database foreign key; UK = single-column unique key. A multi-column PK marks all its components; optional links reflect nullable FK columns in generated DDL, not necessarily all application validation rules. Solid identifying edges mean FK participates in child PK; dashed edges are non-identifying.
- PostgreSQL additionally declares these uniqueness constraints:
  - `APPLICATIONS (LEARNER_ID, UNI_QUAL_ID, ACADEMIC_YEAR)`
  - `LEARNER_SUBJECTS (LEARNER_ID, SUBJECT_ID)`
  - `UNI_QUALIFICATIONS (UNIVERSITY_ID, QUAL_ID)`
  - `QUALIFICATION_REQUIREMENTS (UNI_QUAL_ID)`
  - `security.Accounts (USERNAME)`
  - `security.Accounts (PERSON_ID)`
- Person roles use shared PERSON_ID PK/FK. Application logic creates exactly the selected role (learner, teacher, IT admin or university representative); the diagram does not imply DB-enforced disjointness.
- Numeric columns use unconstrained PostgreSQL numeric; BIT maps to smallint with 0/1 check; VARBINARY maps to bytea; VARCHAR MAX maps to text. Some dates/timestamps are strings in implementation. DDL does not declare general NOT NULL checks for non-PK columns.
- The original Oracle ERD had separate LEARNER_ID/TEACHER_ID and ADDRESSES, direct university/application links, and separate marks per exam milestone. The implemented model instead uses shared person role IDs, PERSON_ADDRESSES/UNIVERSITY_ADDRESSES, offerings and normalized lookup tables, and LEARNER_RESULTS by subject/exam type with verification metadata. Security, university representatives, and policies are added. No proposed-only entity appears in this diagram.
- Admissions profiles are policy payloads in security.Policies, linked to university offerings. Historical admission decisions and policy versions are represented in audit/workflow records as implemented, not invented as separate tables.

## Maintenance

When table-map.json, storage.js extras/uniqueKeys, or relations.js changes, regenerate these diagrams and cross-check actual PostgreSQL DDL. This snapshot was cross-checked against each declared FK column, unique/primary key and the 30-table inventory/columns in schema-contract.json. Do not apply a migration from this documentation alone. No live user records are included.
