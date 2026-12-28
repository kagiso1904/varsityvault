import { representativeVisibleStatuses } from "../shared/review/access.js";
import { DatabaseSync } from "node:sqlite";
import { mkdirSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import pg from "pg";
import { foreignKeys } from "./db/relations.js";
import { databaseConfig } from "./db/config.js";
export const metadata = JSON.parse(
  readFileSync(new URL("../config/table-map.json", import.meta.url)),
);
const extras = {
  Accounts: {
    primary: ["ACCOUNT_ID"],
    columns: {
      ACCOUNT_ID: { type: "VARCHAR", size: "50" },
      PERSON_ID: { type: "INT" },
      USERNAME: { type: "VARCHAR", size: "255" },
      PASSWORD_HASH: { type: "VARCHAR", size: "255" },
      DISABLED: { type: "BIT" },
    },
  },
  Sessions: {
    primary: ["TOKEN_HASH"],
    columns: {
      TOKEN_HASH: { type: "VARCHAR", size: "64" },
      PERSON_ID: { type: "INT" },
      CSRF: { type: "VARCHAR", size: "64" },
      EXPIRES: { type: "VARCHAR", size: "30" },
    },
  },
  Audit: {
    primary: ["AUDIT_ID"],
    columns: {
      AUDIT_ID: { type: "VARCHAR", size: "50" },
      PERSON_ID: { type: "INT" },
      EVENT: { type: "VARCHAR", size: "100" },
      DETAIL: { type: "VARCHAR", size: "MAX" },
      CREATED_AT: { type: "VARCHAR", size: "30" },
    },
  },
  Policies: {
    primary: ["UNI_QUAL_ID"],
    columns: {
      UNI_QUAL_ID: { type: "INT" },
      PAYLOAD: { type: "VARCHAR", size: "MAX" },
    },
  },
  LoginAttempts: {
    primary: ["ATTEMPT_KEY"],
    columns: {
      ATTEMPT_KEY: { type: "VARCHAR", size: "64" },
      FAILURES: { type: "INT" },
      WINDOW_START: { type: "VARCHAR", size: "30" },
      BLOCKED_UNTIL: { type: "VARCHAR", size: "30" },
    },
  },
  AccountTokens: {
    primary: ["TOKEN_HASH"],
    columns: {
      TOKEN_HASH: { type: "VARCHAR", size: "64" },
      PERSON_ID: { type: "INT" },
      PURPOSE: { type: "VARCHAR", size: "30" },
      EXPIRES: { type: "VARCHAR", size: "30" },
      CREATED_AT: { type: "VARCHAR", size: "30" },
    },
  },
  EmailVerifications: {
    primary: ["PERSON_ID"],
    columns: {
      PERSON_ID: { type: "INT" },
      VERIFIED_AT: { type: "VARCHAR", size: "30" },
    },
  },
  Mfa: {
    primary: ["PERSON_ID"],
    columns: {
      PERSON_ID: { type: "INT" },
      SECRET_CIPHERTEXT: { type: "VARCHAR", size: "500" },
      RECOVERY_HASHES: { type: "VARCHAR", size: "MAX" },
      ENABLED: { type: "BIT" },
      LAST_STEP: { type: "INT" },
      SETUP_FAILURES: { type: "INT" },
    },
  },
  MfaChallenges: {
    primary: ["TOKEN_HASH"],
    columns: {
      TOKEN_HASH: { type: "VARCHAR", size: "64" },
      PERSON_ID: { type: "INT" },
      EXPIRES: { type: "VARCHAR", size: "30" },
      FAILURES: { type: "INT" },
    },
  },
};
for (const [key, value] of Object.entries(extras))
  metadata["security." + key] = value;
const info = (table) => {
  if (!Object.hasOwn(metadata, table))
    throw new Error("Unknown repository table.");
  return metadata[table];
};
const values = (table, data) => {
  for (const key of Object.keys(data))
    if (!Object.hasOwn(info(table).columns, key))
      throw new Error("Unknown repository column.");
};
const storageValue = (value) =>
  typeof value === "boolean" ? Number(value) : (value ?? null);
const cloneRow = (row) =>
  Object.fromEntries(
    Object.entries(row).map(([k, v]) => [
      k,
      v instanceof Uint8Array ? Buffer.from(v) : v,
    ]),
  );
const dashboardJoins = (db) =>
  `FROM ${db.name("APPLICATIONS")} A JOIN ${db.name("LEARNERS")} L ON L.PERSON_ID=A.LEARNER_ID JOIN ${db.name("PERSONS")} P ON P.PERSON_ID=L.PERSON_ID JOIN ${db.name("UNI_QUALIFICATIONS")} O ON O.UNI_QUAL_ID=A.UNI_QUAL_ID JOIN ${db.name("UNIVERSITIES")} U ON U.UNIVERSITY_ID=O.UNIVERSITY_ID JOIN ${db.name("QUALIFICATIONS")} Q ON Q.QUAL_ID=O.QUAL_ID JOIN ${db.name("APPLICATION_STATUSES")} S ON S.STATUS_ID=A.STATUS_ID LEFT JOIN ${db.name("security.Policies")} C ON C.UNI_QUAL_ID=O.UNI_QUAL_ID LEFT JOIN ${db.name("QUALIFICATION_REQUIREMENTS")} R ON R.UNI_QUAL_ID=O.UNI_QUAL_ID`;
const dashboardProjection = `A.*,S.STATUS_NAME AS APPLICATION_STATUS,P.FIRST_NAME AS LEARNER_FIRST_NAME,P.LAST_NAME AS LEARNER_LAST_NAME,Q.QUAL_NAME AS OFFERING_QUALIFICATION,U.UNIVERSITY_NAME AS OFFERING_UNIVERSITY,U.UNIVERSITY_ID AS OFFERING_UNIVERSITY_ID,O.APPLICATION_CLOSING_DATE AS OFFERING_CLOSING_DATE,C.PAYLOAD AS POLICY_PAYLOAD,R.MIN_APS_SCORE AS LEGACY_MIN_APS_SCORE,R.MIN_MATH_SCORE AS LEGACY_MIN_MATH_SCORE,R.MIN_ENG_SCORE AS LEGACY_MIN_ENG_SCORE,R.NOTES AS LEGACY_NOTES`;
function dashboardConditions(user, status, search = "") {
  const conditions = [],
    params = [];
  if (user.role === "learner") {
    conditions.push("L.PERSON_ID=?");
    params.push(user.recordId);
  } else if (user.role === "teacher") {
    conditions.push("L.SCHOOL_ID=?");
    params.push(user.schoolId);
  } else if (user.role === "representative") {
    conditions.push("O.UNIVERSITY_ID=?");
    params.push(user.universityId);
    conditions.push(
      "S.STATUS_NAME IN (" +
        representativeVisibleStatuses.map(() => "?").join(",") +
        ")",
    );
    params.push(...representativeVisibleStatuses);
  } else if (user.role !== "admin") throw new Error("Unknown dashboard role.");
  if (status) {
    conditions.push("S.STATUS_NAME=?");
    params.push(status);
  }
  if (search) {
    const searchable =
      "COALESCE(Q.QUAL_NAME,'') || ' ' || COALESCE(U.UNIVERSITY_NAME,'')" +
      (user.role === "learner"
        ? ""
        : " || ' ' || COALESCE(P.FIRST_NAME,'') || ' ' || COALESCE(P.LAST_NAME,'')");
    for (const term of search.toLowerCase().split(/\s+/).filter(Boolean)) {
      conditions.push(`LOWER(${searchable}) LIKE ? ESCAPE '!'`);
      params.push("%" + term.replace(/[!%_]/g, (value) => "!" + value) + "%");
    }
  }
  return { conditions, params };
}
const accountAuditEvents = [
  "register",
  "account.create",
  "account.link",
  "sample.seed",
  "demo.seed",
  "profile.update",
  "admin.person.update",
  "account.identity.sync",
  "account.disable",
  "account.enable",
];
const auditLimit = (value) =>
  Math.max(1, Math.min(200, Math.trunc(Number(value) || 200)));
const pageLimit = (value) =>
  Math.max(1, Math.min(50, Math.trunc(Number(value) || 20)));
const safeLimit = (value) =>
  Math.max(1, Math.min(20, Math.trunc(Number(value) || 8)));
class Store {
  // SQLite's existing serialized transaction stays the local development
  // fallback. PostgreSQL overrides this with a genuine read-only snapshot.
  read(fn) {
    return this.tx(fn);
  }
  async createPerson(data, { type, schoolId = null, universityId = null }) {
    const roles = {
      L: "LEARNERS",
      T: "TEACHERS",
      A: "ITADMINS",
      R: "UNIVERSITY_REPS",
    };
    if (!Object.hasOwn(roles, type))
      throw new Error("Choose a valid person type.");
    if (type === "R" ? !universityId : !schoolId)
      throw new Error("Assign the person to their school or university.");
    const person = await this.insert("PERSONS", { ...data, PERSON_TYPE: type });
    await this.insert(roles[type], {
      PERSON_ID: person.PERSON_ID,
      ...(type === "R"
        ? { UNIVERSITY_ID: universityId }
        : { SCHOOL_ID: schoolId }),
      ...(type === "T"
        ? {
            DEPARTMENT: "Career Guidance",
            DESIGNATION: "Career Guidance Teacher",
          }
        : {}),
    });
    return person;
  }
}
export class LocalStore extends Store {
  constructor(path) {
    super();
    this.mode = "local";
    if (path !== ":memory:")
      mkdirSync(dirname(resolve(path)), { recursive: true });
    this.db = new DatabaseSync(path);
    this.db.exec("PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000;");
    this.queue = Promise.resolve();
    for (const [table, m] of Object.entries(metadata)) {
      const name = table.replace("security.", "VV_");
      const sharedRole = [
        "LEARNERS",
        "TEACHERS",
        "ITADMINS",
        "UNIVERSITY_REPS",
      ].includes(table);
      const cols = Object.entries(m.columns).map(
        ([k, c]) =>
          `"${k}" ${m.identity === k && !sharedRole ? "INTEGER PRIMARY KEY AUTOINCREMENT" : c.type === "VARBINARY" ? "BLOB" : ["INT", "BIT", "TINYINT", "SMALLINT"].includes(c.type) ? "INTEGER" : c.type === "DECIMAL" ? "REAL" : "TEXT"}`,
      );
      if ((!m.identity || sharedRole) && m.primary?.length)
        cols.push(
          "PRIMARY KEY (" + m.primary.map((k) => '"' + k + '"').join(",") + ")",
        );
      this.db.exec(`CREATE TABLE IF NOT EXISTS "${name}" (${cols.join(",")})`);
    }
    for (const table of ["LEARNERS", "TEACHERS", "ITADMINS", "UNIVERSITY_REPS"])
      this.db.exec(
        `CREATE UNIQUE INDEX IF NOT EXISTS shared_${table} ON ${table}(PERSON_ID)`,
      );
    this.db.exec(
      "CREATE UNIQUE INDEX IF NOT EXISTS vv_accounts_username ON VV_Accounts(USERNAME); CREATE UNIQUE INDEX IF NOT EXISTS vv_accounts_person ON VV_Accounts(PERSON_ID); CREATE UNIQUE INDEX IF NOT EXISTS vv_apps_unique ON APPLICATIONS(LEARNER_ID,UNI_QUAL_ID,ACADEMIC_YEAR); CREATE UNIQUE INDEX IF NOT EXISTS vv_enrol_unique ON LEARNER_SUBJECTS(LEARNER_ID,SUBJECT_ID);",
    );
  }
  name(t) {
    info(t);
    return '"' + t.replace("security.", "VV_") + '"';
  }
  async list(t, where = {}) {
    values(t, where);
    const keys = Object.keys(where);
    const rows = this.db
      .prepare(
        `SELECT * FROM ${this.name(t)}${keys.length ? " WHERE " + keys.map((k) => '"' + k + '" IS ?').join(" AND ") : ""}`,
      )
      .all(...keys.map((k) => where[k]));
    return rows.map(cloneRow);
  }
  async count(t, where = {}) {
    values(t, where);
    const keys = Object.keys(where);
    return Number(
      this.db
        .prepare(
          `SELECT COUNT(*) AS n FROM ${this.name(t)}${keys.length ? " WHERE " + keys.map((k) => '"' + k + '" IS ?').join(" AND ") : ""}`,
        )
        .get(...keys.map((k) => where[k])).n,
    );
  }
  async findAccountsByUsername(normalized) {
    return this.db
      .prepare(
        `SELECT * FROM ${this.name("security.Accounts")} WHERE lower(trim(USERNAME, ' ' || char(9) || char(10) || char(13)))=? ORDER BY ACCOUNT_ID LIMIT 2`,
      )
      .all(normalized)
      .map(cloneRow);
  }
  async accountAccess(personId) {
    const rows = this.db
      .prepare(
        `SELECT ACCOUNT_ID,PERSON_ID,USERNAME,DISABLED FROM ${this.name("security.Accounts")} WHERE PERSON_ID=? LIMIT 2`,
      )
      .all(personId);
    return rows.length === 1 ? cloneRow(rows[0]) : null;
  }
  async personAccess(personId) {
    const row = this.db
      .prepare(
        `SELECT PERSON_ID,FIRST_NAME,LAST_NAME,EMAIL,USERNAME,PERSON_TYPE FROM ${this.name("PERSONS")} WHERE PERSON_ID=?`,
      )
      .get(personId);
    return row ? cloneRow(row) : null;
  }
  async roleAccess(personId) {
    const queries = [
      ["learner", "LEARNERS", "SCHOOL_ID", null],
      ["teacher", "TEACHERS", "SCHOOL_ID", null],
      ["representative", "UNIVERSITY_REPS", null, "UNIVERSITY_ID"],
      ["admin", "ITADMINS", "SCHOOL_ID", null],
    ].map(
      ([role, table, school, university]) =>
        `SELECT '${role}' AS role,PERSON_ID AS "recordId",${school || "NULL"} AS "schoolId",${university || "NULL"} AS "universityId" FROM ${this.name(table)} WHERE PERSON_ID=?`,
    );
    return this.db
      .prepare(queries.join(" UNION ALL "))
      .all(personId, personId, personId, personId)
      .map(cloneRow);
  }
  async accountDirectory() {
    return this.db
      .prepare(
        `SELECT ACCOUNT_ID,PERSON_ID,USERNAME,DISABLED FROM ${this.name("security.Accounts")}`,
      )
      .all()
      .map(cloneRow);
  }
  async accountAuditEvents() {
    return this.db
      .prepare(
        `SELECT PERSON_ID,EVENT,DETAIL,CREATED_AT FROM ${this.name("security.Audit")} WHERE EVENT IN (${accountAuditEvents.map(() => "?").join(",")})`,
      )
      .all(...accountAuditEvents)
      .map(cloneRow);
  }
  async recentAuditEvents(limit = 200) {
    return this.db
      .prepare(
        `SELECT A.AUDIT_ID,A.EVENT,A.DETAIL,A.CREATED_AT,P.FIRST_NAME,P.LAST_NAME FROM ${this.name("security.Audit")} A LEFT JOIN ${this.name("PERSONS")} P ON P.PERSON_ID=A.PERSON_ID ORDER BY A.CREATED_AT DESC,A.AUDIT_ID DESC LIMIT ?`,
      )
      .all(auditLimit(limit))
      .map(cloneRow);
  }
  async documentMetadata(personId) {
    const columns = Object.keys(info("DOCUMENTS").columns)
      .filter((key) => key !== "DOCUMENT_BLOB")
      .map((key) => '"' + key + '"')
      .join(",");
    return this.db
      .prepare(
        `SELECT ${columns},CASE WHEN length(DOCUMENT_BLOB)>0 THEN 1 ELSE 0 END AS "hasFile" FROM ${this.name("DOCUMENTS")} WHERE PERSON_ID=?`,
      )
      .all(personId)
      .map((row) => ({ ...cloneRow(row), hasFile: Boolean(row.hasFile) }));
  }
  async latestAuditEvent(event) {
    const row = this.db
      .prepare(
        `SELECT AUDIT_ID,DETAIL,CREATED_AT FROM ${this.name("security.Audit")} WHERE EVENT=? ORDER BY CREATED_AT DESC,AUDIT_ID DESC LIMIT 1`,
      )
      .get(event);
    return row ? cloneRow(row) : null;
  }
  async auditRecordsByKey(
    event,
    key,
    { legacyKeys = null, legacyIds = [] } = {},
  ) {
    const field =
      "CASE WHEN EVENT=? THEN CAST(json_extract(DETAIL,'$.key') AS TEXT) END";
    const split = legacyKeys !== null && legacyIds.length > 0;
    const condition = split
      ? `((${field}=? AND AUDIT_ID NOT IN (SELECT value FROM json_each(?))) OR (${field} IN (SELECT value FROM json_each(?)) AND AUDIT_ID IN (SELECT value FROM json_each(?))))`
      : `${field}=?`;
    const params = split
      ? [
          event,
          event,
          String(key),
          JSON.stringify(legacyIds),
          event,
          JSON.stringify(legacyKeys),
          JSON.stringify(legacyIds),
        ]
      : [event, event, String(key)];
    return this.db
      .prepare(
        `SELECT AUDIT_ID,DETAIL,CREATED_AT FROM ${this.name("security.Audit")} WHERE EVENT=? AND ${condition}`,
      )
      .all(...params)
      .map(cloneRow);
  }
  async scoringPolicyRecords(universityId = null) {
    const filter =
      universityId == null
        ? ""
        : " AND CASE WHEN EVENT='admissions.policy' THEN CAST(json_extract(DETAIL,'$.universityId') AS TEXT) END=?";
    return this.db
      .prepare(
        `SELECT DETAIL FROM ${this.name("security.Audit")} WHERE EVENT='admissions.policy'${filter}`,
      )
      .all(...(universityId == null ? [] : [String(universityId)]))
      .map(cloneRow);
  }
  async latestDocumentDownload(personId, documentId) {
    return (
      this.db
        .prepare(
          `SELECT DETAIL,CREATED_AT FROM ${this.name("security.Audit")} WHERE PERSON_ID=? AND EVENT='document.download.authorized' AND CASE WHEN json_valid(DETAIL) THEN CAST(json_extract(DETAIL,'$.documentId') AS TEXT) END=? ORDER BY CREATED_AT DESC LIMIT 1`,
        )
        .get(personId, String(documentId)) || null
    );
  }
  async documentMetadataForId(documentId) {
    const columns = Object.keys(info("DOCUMENTS").columns)
      .filter((key) => key !== "DOCUMENT_BLOB")
      .map((key) => '"' + key + '"')
      .join(",");
    const row = this.db
      .prepare(
        `SELECT ${columns},CASE WHEN length(DOCUMENT_BLOB)>0 THEN 1 ELSE 0 END AS "hasFile" FROM ${this.name("DOCUMENTS")} WHERE DOCUMENT_ID=?`,
      )
      .get(documentId);
    return row ? { ...cloneRow(row), hasFile: Boolean(row.hasFile) } : null;
  }
  async prospectusMetadata(universityId = null) {
    const columns = Object.keys(info("PROSPECTUSES").columns)
      .filter((key) => key !== "PROSPECTUS_FILE")
      .map((key) => '"' + key + '"')
      .join(",");
    const where = universityId == null ? "" : " WHERE UNIVERSITY_ID=?";
    return this.db
      .prepare(
        `SELECT ${columns},CASE WHEN length(PROSPECTUS_FILE)>0 THEN 1 ELSE 0 END AS "hasFile" FROM ${this.name("PROSPECTUSES")}${where}`,
      )
      .all(...(universityId == null ? [] : [universityId]))
      .map((row) => ({ ...cloneRow(row), hasFile: Boolean(row.hasFile) }));
  }
  async documentEvidence(personId, verifiedId) {
    return this.db
      .prepare(
        `SELECT DOCUMENT_TYPE_ID, COUNT(*) AS recorded, SUM(CASE WHEN length(DOCUMENT_BLOB)>0 THEN 1 ELSE 0 END) AS uploaded, SUM(CASE WHEN length(DOCUMENT_BLOB)>0 AND VERIFICATION_STATUS_ID=? THEN 1 ELSE 0 END) AS verified FROM ${this.name("DOCUMENTS")} WHERE PERSON_ID=? GROUP BY DOCUMENT_TYPE_ID`,
      )
      .all(verifiedId, personId)
      .map(cloneRow);
  }
  async resultMilestones(learnerId) {
    return this.db
      .prepare(
        "SELECT DISTINCT EXAM_TYPE_ID FROM LEARNER_RESULTS WHERE LEARNER_ID IS ?",
      )
      .all(learnerId)
      .map((row) => String(row.EXAM_TYPE_ID));
  }
  async dashboardApplications(
    user,
    { status, limit = 8, order = "DESC" } = {},
  ) {
    const { conditions, params } = dashboardConditions(user, status),
      direction = order === "ASC" ? "ASC" : "DESC",
      where = conditions.length ? " WHERE " + conditions.join(" AND ") : "";
    return this.db
      .prepare(
        `SELECT ${dashboardProjection},COUNT(*) OVER() AS TOTAL_COUNT ${dashboardJoins(this)}${where} ORDER BY A.APPLICATION_DATE ${direction},A.APPLICATION_ID ${direction} LIMIT ?`,
      )
      .all(...params, safeLimit(limit))
      .map(cloneRow);
  }
  async applicationPage(
    user,
    { status = null, search = "", page = 1, pageSize = 20 } = {},
  ) {
    const { conditions, params } = dashboardConditions(user, status, search);
    const where = conditions.length ? " WHERE " + conditions.join(" AND ") : "";
    const total = Number(
      this.db
        .prepare(`SELECT COUNT(*) AS n ${dashboardJoins(this)}${where}`)
        .get(...params).n,
    );
    const size = pageLimit(pageSize),
      totalPages = Math.max(1, Math.ceil(total / size)),
      currentPage = Math.min(Math.max(1, Math.trunc(page) || 1), totalPages);
    const rows = this.db
      .prepare(
        `SELECT ${dashboardProjection} ${dashboardJoins(this)}${where} ORDER BY A.APPLICATION_DATE DESC,A.APPLICATION_ID DESC LIMIT ? OFFSET ?`,
      )
      .all(...params, size, (currentPage - 1) * size)
      .map(cloneRow);
    return {
      rows,
      pagination: { page: currentPage, pageSize: size, total, totalPages },
    };
  }
  async allApplications(user) {
    const { conditions, params } = dashboardConditions(user),
      where = conditions.length ? " WHERE " + conditions.join(" AND ") : "";
    return this.db
      .prepare(
        `SELECT ${dashboardProjection} ${dashboardJoins(this)}${where} ORDER BY A.APPLICATION_DATE DESC,A.APPLICATION_ID DESC`,
      )
      .all(...params)
      .map(cloneRow);
  }
  async dashboardApplicationCount(user, status) {
    const { conditions, params } = dashboardConditions(user, status),
      where = conditions.length ? " WHERE " + conditions.join(" AND ") : "";
    return Number(
      this.db
        .prepare(`SELECT COUNT(*) AS n ${dashboardJoins(this)}${where}`)
        .get(...params).n,
    );
  }
  async dashboardOfferings({
    unverified = false,
    closingFrom,
    closingTo,
    limit = 8,
  } = {}) {
    const currentSource =
      "(json_extract(C.PAYLOAD,'$.status')='verified' AND json_extract(C.PAYLOAD,'$.intake')=2028 AND json_extract(C.PAYLOAD,'$.sourceAcademicYear')=2028 AND json_extract(C.PAYLOAD,'$.approvalBasis')='manual_source_attestation' AND json_extract(C.PAYLOAD,'$.calendarBasis')='official_source' AND json_extract(C.PAYLOAD,'$.sourceDomainBasis')='official_university_domain' AND json_extract(C.PAYLOAD,'$.sourceClosingDate')=O.APPLICATION_CLOSING_DATE AND json_extract(C.PAYLOAD,'$.sourceOpeningDate')=json_extract(C.PAYLOAD,'$.openingDate') AND json_extract(C.PAYLOAD,'$.sourceOpeningDate')<=json_extract(C.PAYLOAD,'$.sourceClosingDate') AND ((json_extract(C.PAYLOAD,'$.closingTimeBasis')='official_source' AND json_extract(C.PAYLOAD,'$.sourceClosingTime')=json_extract(C.PAYLOAD,'$.closingTime')) OR (json_extract(C.PAYLOAD,'$.closingTimeBasis')='not_published' AND json_extract(C.PAYLOAD,'$.closingTime') IS NULL AND json_extract(C.PAYLOAD,'$.sourceClosingTime') IS NULL)) AND json_extract(C.PAYLOAD,'$.source') LIKE 'https://%' AND json_array_length(C.PAYLOAD,'$.confirmedStudyModes')>0 AND typeof(json_extract(C.PAYLOAD,'$.minScore')) IN ('integer','real') AND ((json_extract(C.PAYLOAD,'$.scoring') IS NULL AND json_extract(C.PAYLOAD,'$.scoringMethodBasis')='standard_six_subject_aps') OR (json_extract(C.PAYLOAD,'$.scoring.status')='READY' AND json_extract(C.PAYLOAD,'$.scoringMethodBasis')='configured_policy')))";
    const c = this.name("security.Policies"),
      u = this.name("UNI_QUALIFICATIONS"),
      uni = this.name("UNIVERSITIES"),
      q = this.name("QUALIFICATIONS"),
      filter = unverified
        ? `NOT COALESCE(${currentSource}, 0)`
        : closingFrom && closingTo
          ? `${currentSource} AND O.APPLICATION_CLOSING_DATE>=? AND O.APPLICATION_CLOSING_DATE<=?`
          : "0=1",
      params =
        closingFrom && closingTo && !unverified ? [closingFrom, closingTo] : [];
    return this.db
      .prepare(
        `SELECT O.UNI_QUAL_ID,O.UNIVERSITY_ID,O.APPLICATION_CLOSING_DATE,U.UNIVERSITY_NAME,Q.QUAL_NAME,C.PAYLOAD,COALESCE(json_extract(C.PAYLOAD,'$.status'),'pending') AS POLICY_STATUS,COUNT(*) OVER() AS TOTAL_COUNT FROM ${u} O JOIN ${uni} U ON U.UNIVERSITY_ID=O.UNIVERSITY_ID JOIN ${q} Q ON Q.QUAL_ID=O.QUAL_ID LEFT JOIN ${c} C ON C.UNI_QUAL_ID=O.UNI_QUAL_ID WHERE ${filter} ORDER BY CASE WHEN O.APPLICATION_CLOSING_DATE IS NULL THEN 1 ELSE 0 END,O.APPLICATION_CLOSING_DATE ASC,O.UNI_QUAL_ID ASC LIMIT ?`,
      )
      .all(...params, safeLimit(limit))
      .map(cloneRow);
  }
  async insert(t, data) {
    const sharedRole = [
      "LEARNERS",
      "TEACHERS",
      "ITADMINS",
      "UNIVERSITY_REPS",
    ].includes(t);
    values(t, data);
    const keys = Object.keys(data);
    const r = this.db
      .prepare(
        `INSERT INTO ${this.name(t)} (${keys.map((k) => '"' + k + '"')}) VALUES (${keys.map(() => "?")})`,
      )
      .run(...keys.map((k) => storageValue(data[k])));
    return {
      ...data,
      ...(info(t).identity && !sharedRole
        ? { [info(t).identity]: Number(r.lastInsertRowid) }
        : {}),
    };
  }
  async update(t, where, data) {
    values(t, where);
    values(t, data);
    if (!Object.keys(where).length) throw new Error("Unscoped update.");
    const k = Object.keys(data),
      w = Object.keys(where);
    return this.db
      .prepare(
        `UPDATE ${this.name(t)} SET ${k.map((c) => '"' + c + '"=?')} WHERE ${w.map((c) => '"' + c + '" IS ?').join(" AND ")}`,
      )
      .run(...k.map((c) => storageValue(data[c])), ...w.map((c) => where[c]))
      .changes;
  }
  async remove(t, where) {
    values(t, where);
    const k = Object.keys(where);
    if (!k.length) throw new Error("Unscoped delete.");
    return this.db
      .prepare(
        `DELETE FROM ${this.name(t)} WHERE ${k.map((c) => '"' + c + '" IS ?').join(" AND ")}`,
      )
      .run(...k.map((c) => where[c])).changes;
  }
  tx(fn) {
    const operation = this.queue.then(async () => {
      this.db.exec("BEGIN IMMEDIATE");
      try {
        const result = await fn(this);
        this.db.exec("COMMIT");
        return result;
      } catch (error) {
        this.db.exec("ROLLBACK");
        throw error;
      }
    });
    this.queue = operation.catch(() => {});
    return operation;
  }
  close() {
    this.db.close();
  }
}

const quote = (identifier) => '"' + identifier.replaceAll('"', '""') + '"';
const placeholders = (params, offset = 0) =>
  params.map((_, i) => "$" + (i + offset + 1));
const postgresSql = (sql) => {
  let position = 0;
  return sql.replaceAll("?", () => "$" + ++position);
};
const postgresType = (column) =>
  ({
    INT: "integer",
    SMALLINT: "smallint",
    TINYINT: "smallint",
    BIT: "smallint",
    DECIMAL: "numeric",
    DATE: "date",
    VARBINARY: "bytea",
    VARCHAR: column.size === "MAX" ? "text" : `varchar(${column.size})`,
  })[column.type];
const uniqueKeys = {
  APPLICATIONS: [["LEARNER_ID", "UNI_QUAL_ID", "ACADEMIC_YEAR"]],
  LEARNER_SUBJECTS: [["LEARNER_ID", "SUBJECT_ID"]],
  UNI_QUALIFICATIONS: [["UNIVERSITY_ID", "QUAL_ID"]],
  QUALIFICATION_REQUIREMENTS: [["UNI_QUAL_ID"]],
  "security.Accounts": [["USERNAME"], ["PERSON_ID"]],
};

export class PostgresStore extends Store {
  constructor(pool, client = null) {
    super();
    this.pool = pool;
    this.client = client;
    this.mode = "postgres";
  }

  static async open() {
    const types = {
      getTypeParser(oid, format) {
        if (oid === pg.types.builtins.DATE) return (value) => value;
        if (oid === pg.types.builtins.NUMERIC) return Number;
        return pg.types.getTypeParser(oid, format);
      },
    };
    const pool = new pg.Pool({ ...databaseConfig(), types });
    pool.on("error", (error) =>
      console.error("PostgreSQL connection error:", error.code || error.name),
    );
    const store = new PostgresStore(pool);
    try {
      await store.migrate("001-schema", (db) => db.createSchema());
      return store;
    } catch (error) {
      await store.close();
      throw error;
    }
  }

  name(table) {
    info(table);
    const [schema, name] = table.startsWith("security.")
      ? table.split(".")
      : ["public", table];
    return `${quote(schema)}.${quote(name)}`;
  }

  query(sql, params) {
    return (this.client || this.pool).query(sql, params);
  }

  async ping() {
    await this.query("SELECT 1");
  }

  async migrate(version, apply) {
    await this.tx(async (db) => {
      await db.query(`
        CREATE TABLE IF NOT EXISTS public.varsityvault_migrations (
          version text PRIMARY KEY,
          applied_at timestamptz NOT NULL DEFAULT now()
        )
      `);
      const result = await db.query(
        "SELECT 1 FROM public.varsityvault_migrations WHERE version = $1",
        [version],
      );
      if (result.rowCount) return;
      await apply(db);
      await db.query(
        "INSERT INTO public.varsityvault_migrations (version) VALUES ($1)",
        [version],
      );
    });
  }

  async createSchema() {
    await this.query("CREATE SCHEMA IF NOT EXISTS security");
    for (const [table, definition] of Object.entries(metadata)) {
      const columns = Object.entries(definition.columns).map(
        ([name, column]) => {
          const key = quote(name);
          const identity =
            definition.identity === name
              ? " GENERATED BY DEFAULT AS IDENTITY"
              : "";
          const check =
            column.type === "BIT" ? ` CHECK (${key} IN (0, 1))` : "";
          return `${key} ${postgresType(column)}${identity}${check}`;
        },
      );
      columns.push(`PRIMARY KEY (${definition.primary.map(quote).join(", ")})`);
      for (const key of uniqueKeys[table] || [])
        columns.push(`UNIQUE (${key.map(quote).join(", ")})`);
      await this.query(
        `CREATE TABLE ${this.name(table)} (${columns.join(", ")})`,
      );
    }
    for (const { child, column, parent } of foreignKeys) {
      const key = quote(column);
      await this.query(
        `ALTER TABLE ${this.name(child)} ADD FOREIGN KEY (${key}) REFERENCES ${this.name(parent)}`,
      );
      await this.query(`CREATE INDEX ON ${this.name(child)} (${key})`);
    }
  }

  where(table, filters, offset = 0) {
    values(table, filters);
    const params = [];
    const clauses = Object.entries(filters).map(([key, value]) => {
      if (value == null) return `${quote(key)} IS NULL`;
      params.push(storageValue(value));
      return `${quote(key)} = $${offset + params.length}`;
    });
    return {
      sql: clauses.length ? " WHERE " + clauses.join(" AND ") : "",
      params,
    };
  }

  async list(table, filters = {}) {
    const where = this.where(table, filters);
    const result = await this.query(
      `SELECT * FROM ${this.name(table)}${where.sql}`,
      where.params,
    );
    return result.rows;
  }

  async count(table, filters = {}) {
    const where = this.where(table, filters);
    const result = await this.query(
      `SELECT COUNT(*) AS n FROM ${this.name(table)}${where.sql}`,
      where.params,
    );
    return Number(result.rows[0].n);
  }

  async findAccountsByUsername(normalized) {
    return (
      await this.query(
        `SELECT * FROM ${this.name("security.Accounts")} WHERE lower(btrim("USERNAME", ' ' || chr(9) || chr(10) || chr(13)))=$1 ORDER BY "ACCOUNT_ID" LIMIT 2`,
        [normalized],
      )
    ).rows;
  }
  async accountAccess(personId) {
    const rows = (
      await this.query(
        `SELECT "ACCOUNT_ID","PERSON_ID","USERNAME","DISABLED" FROM ${this.name("security.Accounts")} WHERE "PERSON_ID"=$1 LIMIT 2`,
        [personId],
      )
    ).rows;
    return rows.length === 1 ? rows[0] : null;
  }
  async personAccess(personId) {
    return (
      (
        await this.query(
          `SELECT "PERSON_ID","FIRST_NAME","LAST_NAME","EMAIL","USERNAME","PERSON_TYPE" FROM ${this.name("PERSONS")} WHERE "PERSON_ID"=$1`,
          [personId],
        )
      ).rows[0] || null
    );
  }
  async roleAccess(personId) {
    const queries = [
      ["learner", "LEARNERS", "SCHOOL_ID", null],
      ["teacher", "TEACHERS", "SCHOOL_ID", null],
      ["representative", "UNIVERSITY_REPS", null, "UNIVERSITY_ID"],
      ["admin", "ITADMINS", "SCHOOL_ID", null],
    ].map(
      ([role, table, school, university]) =>
        `SELECT '${role}' AS role,"PERSON_ID" AS "recordId",${school ? quote(school) : "NULL::integer"} AS "schoolId",${university ? quote(university) : "NULL::integer"} AS "universityId" FROM ${this.name(table)} WHERE "PERSON_ID"=$1`,
    );
    return (await this.query(queries.join(" UNION ALL "), [personId])).rows;
  }
  async accountDirectory() {
    return (
      await this.query(
        `SELECT "ACCOUNT_ID","PERSON_ID","USERNAME","DISABLED" FROM ${this.name("security.Accounts")}`,
      )
    ).rows;
  }
  async accountAuditEvents() {
    return (
      await this.query(
        `SELECT "PERSON_ID","EVENT","DETAIL","CREATED_AT" FROM ${this.name("security.Audit")} WHERE "EVENT"=ANY($1::text[])`,
        [accountAuditEvents],
      )
    ).rows;
  }
  async recentAuditEvents(limit = 200) {
    return (
      await this.query(
        `SELECT A."AUDIT_ID",A."EVENT",A."DETAIL",A."CREATED_AT",P."FIRST_NAME",P."LAST_NAME" FROM ${this.name("security.Audit")} A LEFT JOIN ${this.name("PERSONS")} P ON P."PERSON_ID"=A."PERSON_ID" ORDER BY A."CREATED_AT" DESC,A."AUDIT_ID" DESC LIMIT $1`,
        [auditLimit(limit)],
      )
    ).rows;
  }

  async documentMetadata(personId) {
    const columns = Object.keys(info("DOCUMENTS").columns)
      .filter((key) => key !== "DOCUMENT_BLOB")
      .map(quote)
      .join(",");
    return (
      await this.query(
        `SELECT ${columns},COALESCE(octet_length("DOCUMENT_BLOB")>0,FALSE) AS "hasFile" FROM ${this.name("DOCUMENTS")} WHERE "PERSON_ID"=$1`,
        [personId],
      )
    ).rows;
  }
  async latestAuditEvent(event) {
    return (
      (
        await this.query(
          `SELECT "AUDIT_ID","DETAIL","CREATED_AT" FROM ${this.name("security.Audit")} WHERE "EVENT"=$1 ORDER BY "CREATED_AT" DESC,"AUDIT_ID" DESC LIMIT 1`,
          [event],
        )
      ).rows[0] || null
    );
  }
  async auditRecordsByKey(
    event,
    key,
    { legacyKeys = null, legacyIds = [] } = {},
  ) {
    const field = `CASE WHEN "EVENT"=$1 THEN ("DETAIL"::jsonb ->> 'key') END`;
    const split = legacyKeys !== null && legacyIds.length > 0;
    const condition = split
      ? `((${field}=$2 AND NOT ("AUDIT_ID"::text=ANY($3::text[]))) OR (${field}=ANY($4::text[]) AND "AUDIT_ID"::text=ANY($3::text[])))`
      : `${field}=$2`;
    const params = split
      ? [event, String(key), legacyIds, legacyKeys]
      : [event, String(key)];
    return (
      await this.query(
        `SELECT "AUDIT_ID","DETAIL","CREATED_AT" FROM ${this.name("security.Audit")} WHERE "EVENT"=$1 AND ${condition}`,
        params,
      )
    ).rows;
  }
  async scoringPolicyRecords(universityId = null) {
    const filter =
      universityId == null
        ? ""
        : ` AND CASE WHEN "EVENT"='admissions.policy' THEN ("DETAIL"::jsonb ->> 'universityId') END=$1`;
    return (
      await this.query(
        `SELECT "DETAIL" FROM ${this.name("security.Audit")} WHERE "EVENT"='admissions.policy'${filter}`,
        universityId == null ? [] : [String(universityId)],
      )
    ).rows;
  }
  async latestDocumentDownload(personId, documentId) {
    return (
      (
        await this.query(
          `SELECT "DETAIL","CREATED_AT" FROM ${this.name("security.Audit")} WHERE "PERSON_ID"=$1 AND "EVENT"='document.download.authorized' AND CASE WHEN "EVENT"='document.download.authorized' THEN ("DETAIL"::jsonb ->> 'documentId') END=$2 ORDER BY "CREATED_AT" DESC LIMIT 1`,
          [personId, String(documentId)],
        )
      ).rows[0] || null
    );
  }
  async documentMetadataForId(documentId) {
    const columns = Object.keys(info("DOCUMENTS").columns)
      .filter((key) => key !== "DOCUMENT_BLOB")
      .map(quote)
      .join(",");
    return (
      (
        await this.query(
          `SELECT ${columns},COALESCE(octet_length("DOCUMENT_BLOB")>0,FALSE) AS "hasFile" FROM ${this.name("DOCUMENTS")} WHERE "DOCUMENT_ID"=$1`,
          [documentId],
        )
      ).rows[0] || null
    );
  }
  async prospectusMetadata(universityId = null) {
    const columns = Object.keys(info("PROSPECTUSES").columns)
      .filter((key) => key !== "PROSPECTUS_FILE")
      .map(quote)
      .join(",");
    const where = universityId == null ? "" : ' WHERE "UNIVERSITY_ID"=$1';
    return (
      await this.query(
        `SELECT ${columns},COALESCE(octet_length("PROSPECTUS_FILE")>0,FALSE) AS "hasFile" FROM ${this.name("PROSPECTUSES")}${where}`,
        universityId == null ? [] : [universityId],
      )
    ).rows;
  }
  async documentEvidence(personId, verifiedId) {
    const result = await this.query(
      `SELECT "DOCUMENT_TYPE_ID", COUNT(*) AS recorded, COUNT(*) FILTER (WHERE octet_length("DOCUMENT_BLOB")>0) AS uploaded, COUNT(*) FILTER (WHERE octet_length("DOCUMENT_BLOB")>0 AND "VERIFICATION_STATUS_ID"=$1) AS verified FROM ${this.name("DOCUMENTS")} WHERE "PERSON_ID"=$2 GROUP BY "DOCUMENT_TYPE_ID"`,
      [verifiedId, personId],
    );
    return result.rows.map((row) => ({
      ...row,
      recorded: Number(row.recorded),
      uploaded: Number(row.uploaded),
      verified: Number(row.verified),
    }));
  }

  async insert(table, data) {
    values(table, data);
    const keys = Object.keys(data);
    const result = await this.query(
      `INSERT INTO ${this.name(table)} (${keys.map(quote).join(", ")}) VALUES (${placeholders(keys).join(", ")}) RETURNING *`,
      keys.map((key) => storageValue(data[key])),
    );
    return result.rows[0];
  }

  async update(table, filters, data) {
    values(table, data);
    const entries = Object.entries(data);
    const where = this.where(table, filters, entries.length);
    if (!where.sql) throw new Error("Unscoped update.");
    if (!entries.length) return 0;
    const assignments = entries.map(([key], i) => `${quote(key)} = $${i + 1}`);
    const result = await this.query(
      `UPDATE ${this.name(table)} SET ${assignments.join(", ")}${where.sql}`,
      [...entries.map(([, value]) => storageValue(value)), ...where.params],
    );
    return result.rowCount;
  }

  async remove(table, filters) {
    const where = this.where(table, filters);
    if (!where.sql) throw new Error("Unscoped delete.");
    const result = await this.query(
      `DELETE FROM ${this.name(table)}${where.sql}`,
      where.params,
    );
    return result.rowCount;
  }

  async resultMilestones(learnerId) {
    const result = await this.query(
      `SELECT DISTINCT "EXAM_TYPE_ID" FROM ${this.name("LEARNER_RESULTS")} WHERE "LEARNER_ID" = $1`,
      [learnerId],
    );
    return result.rows.map((row) => String(row.EXAM_TYPE_ID));
  }

  async dashboardApplications(
    user,
    { status, limit = 8, order = "DESC" } = {},
  ) {
    const direction = order === "ASC" ? "ASC" : "DESC";
    return this.applicationRows(
      user,
      status,
      `${dashboardProjection}, COUNT(*) OVER() AS TOTAL_COUNT`,
      ` ORDER BY A.APPLICATION_DATE ${direction}, A.APPLICATION_ID ${direction} LIMIT ${safeLimit(limit)}`,
    );
  }

  async applicationPage(
    user,
    { status = null, search = "", page = 1, pageSize = 20 } = {},
  ) {
    const count = await this.applicationRows(
      user,
      status,
      "COUNT(*) AS n",
      "",
      search,
    );
    const total = Number(count[0].n),
      size = pageLimit(pageSize),
      totalPages = Math.max(1, Math.ceil(total / size)),
      currentPage = Math.min(Math.max(1, Math.trunc(page) || 1), totalPages);
    const rows = await this.applicationRows(
      user,
      status,
      dashboardProjection,
      ` ORDER BY A.APPLICATION_DATE DESC,A.APPLICATION_ID DESC LIMIT ${size} OFFSET ${(currentPage - 1) * size}`,
      search,
    );
    return {
      rows,
      pagination: { page: currentPage, pageSize: size, total, totalPages },
    };
  }
  allApplications(user) {
    return this.applicationRows(
      user,
      null,
      dashboardProjection,
      " ORDER BY A.APPLICATION_DATE DESC, A.APPLICATION_ID DESC",
    );
  }

  async dashboardApplicationCount(user, status) {
    const rows = await this.applicationRows(user, status, "COUNT(*) AS n");
    return Number(rows[0].n);
  }

  async applicationRows(user, status, projection, suffix = "", search = "") {
    const { conditions, params } = dashboardConditions(user, status, search);
    const where = conditions.length ? " WHERE " + conditions.join(" AND ") : "";
    const sql = postgresDashboardIdentifiers(
      `SELECT ${projection} ${dashboardJoins(this)}${where}${suffix}`,
    );
    return (await this.query(postgresSql(sql), params)).rows;
  }

  async dashboardOfferings({
    unverified = false,
    closingFrom,
    closingTo,
    limit = 8,
  } = {}) {
    const state = "(C.PAYLOAD::jsonb ->> 'status')";
    const intake = "(C.PAYLOAD::jsonb ->> 'intake')";
    const currentSource = `(${state} = 'verified' AND ${intake} = '2028' AND (C.PAYLOAD::jsonb ->> 'sourceAcademicYear') = '2028' AND (C.PAYLOAD::jsonb ->> 'approvalBasis') = 'manual_source_attestation' AND (C.PAYLOAD::jsonb ->> 'calendarBasis') = 'official_source' AND (C.PAYLOAD::jsonb ->> 'sourceDomainBasis') = 'official_university_domain' AND (C.PAYLOAD::jsonb ->> 'sourceClosingDate') = O.APPLICATION_CLOSING_DATE::text AND (C.PAYLOAD::jsonb ->> 'sourceOpeningDate')=(C.PAYLOAD::jsonb ->> 'openingDate') AND (C.PAYLOAD::jsonb ->> 'sourceOpeningDate') <= (C.PAYLOAD::jsonb ->> 'sourceClosingDate') AND (((C.PAYLOAD::jsonb ->> 'closingTimeBasis')='official_source' AND (C.PAYLOAD::jsonb ->> 'sourceClosingTime')=(C.PAYLOAD::jsonb ->> 'closingTime')) OR ((C.PAYLOAD::jsonb ->> 'closingTimeBasis')='not_published' AND (C.PAYLOAD::jsonb ->> 'closingTime') IS NULL AND (C.PAYLOAD::jsonb ->> 'sourceClosingTime') IS NULL)) AND (C.PAYLOAD::jsonb ->> 'source') LIKE 'https://%' AND (CASE WHEN jsonb_typeof(C.PAYLOAD::jsonb -> 'confirmedStudyModes')='array' THEN jsonb_array_length(C.PAYLOAD::jsonb -> 'confirmedStudyModes')>0 ELSE FALSE END) AND jsonb_typeof(C.PAYLOAD::jsonb -> 'minScore') = 'number' AND (((C.PAYLOAD::jsonb ->> 'scoring') IS NULL AND (C.PAYLOAD::jsonb ->> 'scoringMethodBasis')='standard_six_subject_aps') OR ((C.PAYLOAD::jsonb -> 'scoring' ->> 'status')='READY' AND (C.PAYLOAD::jsonb ->> 'scoringMethodBasis')='configured_policy')))`;
    const window = !unverified && closingFrom && closingTo;
    const params = window ? [closingFrom, closingTo] : [];
    const filter = unverified
      ? `NOT COALESCE(${currentSource}, FALSE)`
      : window
        ? `${currentSource} AND O.APPLICATION_CLOSING_DATE BETWEEN $1 AND $2`
        : "FALSE";
    const sql = postgresDashboardIdentifiers(`
      SELECT O.UNI_QUAL_ID, O.UNIVERSITY_ID, O.APPLICATION_CLOSING_DATE,
             U.UNIVERSITY_NAME, Q.QUAL_NAME, C.PAYLOAD,
             COALESCE(${state}, 'pending') AS POLICY_STATUS, COUNT(*) OVER() AS TOTAL_COUNT
      FROM ${this.name("UNI_QUALIFICATIONS")} O
      JOIN ${this.name("UNIVERSITIES")} U ON U.UNIVERSITY_ID = O.UNIVERSITY_ID
      JOIN ${this.name("QUALIFICATIONS")} Q ON Q.QUAL_ID = O.QUAL_ID
      LEFT JOIN ${this.name("security.Policies")} C ON C.UNI_QUAL_ID = O.UNI_QUAL_ID
      WHERE ${filter}
      ORDER BY O.APPLICATION_CLOSING_DATE ASC NULLS LAST, O.UNI_QUAL_ID ASC
      LIMIT ${safeLimit(limit)}
    `);
    return (await this.query(sql, params)).rows;
  }

  async read(fn) {
    if (this.client) return fn(this);
    const client = await this.pool.connect();
    let broken;
    try {
      await client.query(
        "BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY",
      );
      const result = await fn(new PostgresStore(this.pool, client));
      await client.query("COMMIT");
      return result;
    } catch (error) {
      try {
        await client.query("ROLLBACK");
      } catch (rollbackError) {
        broken = rollbackError;
      }
      throw error;
    } finally {
      client.release(broken);
    }
  }

  async tx(fn) {
    if (this.client) return fn(this);
    const client = await this.pool.connect();
    let broken;
    try {
      await client.query("BEGIN");
      // The API checks and updates related records across several tables.
      await client.query("SELECT pg_advisory_xact_lock(84720315)");
      const result = await fn(new PostgresStore(this.pool, client));
      await client.query("COMMIT");
      return result;
    } catch (error) {
      try {
        await client.query("ROLLBACK");
      } catch (rollbackError) {
        broken = rollbackError;
      }
      throw error;
    } finally {
      client.release(broken);
    }
  }

  close() {
    return this.pool.end();
  }
}

// Shared dashboard SQL uses unquoted uppercase names for SQLite.
function postgresDashboardIdentifiers(sql) {
  return sql.replace(
    /(\b[A-Z]\.)([A-Z][A-Z_]+)\b|\bAS ([A-Z][A-Z_]+)\b/g,
    (_, alias, column, projection) =>
      projection ? `AS ${quote(projection)}` : alias + quote(column),
  );
}
