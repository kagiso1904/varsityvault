import test from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { request as httpRequest } from "node:http";
import { randomUUID } from "node:crypto";
import { LocalStore } from "../server/storage.js";
import { createFullApplication } from "../server/app.js";
import { seedLookups } from "../server/seed.js";
import { digest } from "../server/security.js";
import {
  allowedFileMime,
  fileShapeValid,
  matchingFileExtension,
  MAX_UPLOAD_BYTES,
} from "../server/file-safety.js";
// Original one-pixel synthetic images generated for this isolated test only.
const png = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGPQSukBAAHWARvS37TSAAAAAElFTkSuQmCC",
  "base64",
);
const jpeg = Buffer.from(
  "/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/2wBDAQkJCQwLDBgNDRgyIRwhMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjL/wAARCAABAAEDASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9oADAMBAAIRAxEAPwDlqKKK9s8M/9k=",
  "base64",
);
const pdf = Buffer.from(
  "%PDF-1.7\n1 0 obj\n<< /Type /Catalog >>\nendobj\ntrailer\n<< /Root 1 0 R >>\n%%EOF\n",
);
test("basic file structure accepts matching PDF, PNG and JPEG and rejects malformed/signature-only/oversized shapes", () => {
  assert.equal(allowedFileMime("image/png; something=x"), "image/png");
  assert.equal(allowedFileMime("text/html"), null);
  for (const [data, mime] of [
    [png, "image/png"],
    [jpeg, "image/jpeg"],
    [pdf, "application/pdf"],
  ]) {
    assert.equal(fileShapeValid(data, mime), true, mime);
    assert.equal(fileShapeValid(data.subarray(0, 12), mime), false, mime);
  }
  assert.equal(fileShapeValid(pdf, "image/png"), false);
  const huge = Buffer.from(png);
  huge.writeUInt32BE(50000, 16);
  assert.equal(fileShapeValid(huge, "image/png"), false);
  assert.equal(
    fileShapeValid(
      Buffer.concat([pdf, Buffer.alloc(MAX_UPLOAD_BYTES)]),
      "application/pdf",
    ),
    false,
  );
  assert.equal(matchingFileExtension("report.html", "image/png"), "report.png");
  assert.equal(
    matchingFileExtension("report.JPEG", "image/jpeg"),
    "report.JPEG",
  );
  assert.equal(
    matchingFileExtension("legacy.exe", "application/octet-stream"),
    "legacy.bin",
  );
});

test("isolated future-upload gates authorize before buffering, metadata before files, safe downloads and minimal audit", async (t) => {
  // This local in-memory test explicitly exercises otherwise-disabled upload gates.
  // It creates no production account, document or setting.
  const before = process.env.DOCUMENT_UPLOADS_ENABLED;
  process.env.DOCUMENT_UPLOADS_ENABLED = "true";
  t.after(() => {
    if (before === undefined) delete process.env.DOCUMENT_UPLOADS_ENABLED;
    else process.env.DOCUMENT_UPLOADS_ENABLED = before;
  });
  const db = new LocalStore(":memory:");
  t.after(() => db.close());
  await seedLookups(db, { development: true });
  const school = (await db.list("SCHOOLS"))[0];
  const school2 = await db.insert("SCHOOLS", {
    SCHOOL_NAME: "Isolated other school",
    EMIS_NUMBER: "TEST-OTHER",
  });
  const universities = (await db.list("UNIVERSITIES")).slice(0, 2);
  const person = async (type, schoolId, universityId) => {
    const p = await db.createPerson(
      {
        FIRST_NAME: "Synthetic",
        LAST_NAME: type,
        EMAIL: randomUUID() + "@example.test",
      },
      { type, schoolId, universityId },
    );
    const token = randomUUID();
    await db.insert("security.Accounts", {
      ACCOUNT_ID: randomUUID(),
      PERSON_ID: p.PERSON_ID,
      USERNAME: randomUUID(),
      DISABLED: 0,
      PASSWORD_HASH: "synthetic",
    });
    await db.insert("security.Sessions", {
      TOKEN_HASH: digest(token),
      PERSON_ID: p.PERSON_ID,
      CSRF: "test",
      EXPIRES: new Date(Date.now() + 60000).toISOString(),
    });
    return { id: p.PERSON_ID, cookie: "vv_session=" + token };
  };
  const learner = await person("L", school.SCHOOL_ID);
  const other = await person("L", school2.SCHOOL_ID);
  const teacher = await person("T", school.SCHOOL_ID);
  const rep = await person("R", null, universities[0].UNIVERSITY_ID);
  const rep2 = await person("R", null, universities[1].UNIVERSITY_ID);
  const type = (await db.list("DOCUMENT_TYPES")).find(
    (r) => !r.IS_LOCKED_UNTIL_FINAL,
  );
  const server = createFullApplication(db).listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const base = "http://127.0.0.1:" + server.address().port;
  const get = (path, account) =>
    fetch(base + path, { headers: account ? { cookie: account.cookie } : {} });
  const upload = (
    path,
    account,
    body,
    mime,
    csrf = "test",
    name = "report.html",
  ) =>
    fetch(base + path, {
      method: "POST",
      headers: {
        "content-type": mime,
        "x-document-type": String(type.DOCUMENT_TYPE_ID),
        "x-file-name": name,
        ...(account ? { cookie: account.cookie } : {}),
        ...(csrf ? { "x-csrf-token": csrf } : {}),
      },
      body,
    });
  // Send only a large declared length, not a file. Unauthorized request must answer without waiting for body.
  const earlyUploadStatus = (account) =>
    new Promise((resolve, reject) => {
      const req = httpRequest(
        base + "/api/documents",
        {
          method: "POST",
          headers: {
            "content-type": "application/pdf",
            "content-length": MAX_UPLOAD_BYTES + 1,
            ...(account
              ? { cookie: account.cookie, "x-csrf-token": "test" }
              : {}),
          },
        },
        (res) => {
          const status = res.statusCode;
          res.resume();
          req.destroy();
          resolve(status);
        },
      );
      req.on("error", reject);
      req.setTimeout(2000, () =>
        req.destroy(new Error("Unauthorized upload waited for body")),
      );
      req.flushHeaders();
    });
  assert.equal(await earlyUploadStatus(), 401);
  // A failed/ambiguous account projection must fail before a large body is
  // read, just as it does for ordinary session authorization.
  const originalAccountAccess = db.accountAccess.bind(db);
  db.accountAccess = async (id) =>
    id === other.id ? null : originalAccountAccess(id);
  assert.equal(await earlyUploadStatus(other), 401);
  db.accountAccess = originalAccountAccess;
  assert.equal(
    (await upload("/api/documents", teacher, pdf, "application/pdf")).status,
    403,
  );
  assert.equal(
    (await upload("/api/documents", learner, pdf, "application/pdf", null))
      .status,
    403,
  );
  assert.equal(
    (
      await upload(
        "/api/documents",
        learner,
        Buffer.from("%PDF-1.7\n"),
        "application/pdf",
      )
    ).status,
    400,
  );
  assert.equal(
    (await upload("/api/documents", learner, pdf, "image/png")).status,
    400,
  );
  assert.equal(
    (await upload("/api/documents", learner, png, "image/png")).status,
    200,
  );
  const records = (await (await get("/api/documents", learner)).json())
    .documents;
  assert.equal(records.length, 1);
  const d = records[0];
  assert.equal(d.FILE_NAME, "report.png");
  assert.equal(d.hasFile, true);
  assert.equal("DOCUMENT_BLOB" in d, false);
  const path = "/api/documents/" + d.DOCUMENT_ID + "/download";
  const originalList = db.list.bind(db);
  let documentBlobReads = 0,
    prospectusBlobReads = 0;
  db.list = async (table, where) => {
    if (table === "DOCUMENTS") documentBlobReads++;
    if (table === "PROSPECTUSES") prospectusBlobReads++;
    return originalList(table, where);
  };
  const denied = await get(path, other);
  assert.equal(denied.status, 404);
  const missing = await get("/api/documents/999999/download", other);
  assert.deepEqual(await denied.json(), await missing.json());
  assert.equal((await get(path, rep)).status, 404);
  assert.equal(documentBlobReads, 0, "denied requests must not read BLOB rows");
  const owner = await get(path, learner);
  assert.equal(owner.status, 200);
  assert.match(owner.headers.get("content-type"), /^image\/png/);
  assert.match(
    owner.headers.get("content-disposition"),
    /attachment; filename="report.png"/,
  );
  assert.equal(owner.headers.get("cache-control"), "no-store");
  assert.deepEqual(Buffer.from(await owner.arrayBuffer()), png);
  assert.equal(documentBlobReads, 1);
  const logs = await db.list("security.Audit", {
    EVENT: "document.download.authorized",
  });
  assert.equal(logs.length, 1);
  assert.equal(logs[0].PERSON_ID, learner.id);
  const detail = JSON.parse(logs[0].DETAIL);
  assert.equal(detail.documentId, d.DOCUMENT_ID);
  assert.equal(detail.bytes, png.length);
  assert.equal("filename" in detail, false);
  const verifyRequest = () =>
    fetch(base + "/api/teacher/verify", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        cookie: teacher.cookie,
        "x-csrf-token": "test",
      },
      body: JSON.stringify({
        learnerId: learner.id,
        documentId: d.DOCUMENT_ID,
        decision: "Verified",
        reviewedDocument: true,
        unneededSecret: "synthetic extra should not be logged",
      }),
    });
  assert.equal(
    (await verifyRequest()).status,
    409,
    "owner download is not educator review",
  );
  const teacherDownload = await get(path, teacher);
  assert.equal(teacherDownload.status, 200);
  await teacherDownload.arrayBuffer();
  const verify = await verifyRequest();
  assert.equal(verify.status, 200);
  assert.equal(
    documentBlobReads,
    2,
    "teacher verification must not read file bodies",
  );
  assert.doesNotMatch(
    (await db.list("security.Audit", { EVENT: "teacher.verify" }))[0].DETAIL,
    /unneededSecret|synthetic extra/,
  );
  // A legacy corrupt file is preserved as an octet-stream .bin attachment; never served as HTML/PDF.
  const legacy = await db.insert("DOCUMENTS", {
    PERSON_ID: learner.id,
    DOCUMENT_TYPE_ID: type.DOCUMENT_TYPE_ID,
    DOCUMENT_NAME: "Legacy",
    DOCUMENT_BLOB: Buffer.from("<html>legacy synthetic</html>"),
    MIME_TYPE: "text/html",
    FILE_NAME: "legacy.html",
  });
  const binary = await get(
    "/api/documents/" + legacy.DOCUMENT_ID + "/download",
    learner,
  );
  assert.equal(binary.status, 200);
  assert.match(
    binary.headers.get("content-type"),
    /^application\/octet-stream/,
  );
  assert.match(binary.headers.get("content-disposition"), /legacy.bin/);
  assert.equal(
    (await upload("/api/prospectuses", learner, pdf, "application/pdf")).status,
    403,
  );
  assert.equal(
    (
      await upload(
        "/api/prospectuses",
        rep,
        pdf,
        "application/pdf",
        "test",
        "guide.html",
      )
    ).status,
    200,
  );
  const p = (await (await get("/api/prospectuses", rep)).json())
    .prospectuses[0];
  assert.equal(p.PROSPECTUS_FILENAME, "guide.pdf");
  assert.equal(p.hasFile, true);
  assert.equal("PROSPECTUS_FILE" in p, false);
  assert.deepEqual(
    (await (await get("/api/prospectuses", rep2)).json()).prospectuses,
    [],
  );
  assert.equal(prospectusBlobReads, 0);
  assert.equal(
    (await get("/api/prospectuses/" + p.PROSPECTUS_ID + "/download", rep2))
      .status,
    404,
  );
  assert.equal(
    (await get("/api/prospectuses/" + p.PROSPECTUS_ID + "/download", learner))
      .status,
    200,
  );
});
