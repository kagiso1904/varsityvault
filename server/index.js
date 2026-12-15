import { createFullApplication } from "./app.js";
import { LocalStore, PostgresStore } from "./storage.js";
import { seedLocal } from "./seed.js";
import { encryptionKey } from "./mfa.js";
import { initializePostgres } from "./db/initialize.js";
import { ensureReferenceData } from "./reference-data.js";
import { inviteFirstAdministrator } from "./first-admin.js";
const port = Number(process.env.PORT || 3000);
if (!Number.isInteger(port) || port < 1 || port > 65535)
  throw new Error("PORT must be 1–65535.");
const host = process.env.HOST || "127.0.0.1";
const mode = process.env.APP_MODE || "postgres";
if (!["local", "postgres"].includes(mode))
  throw new Error("APP_MODE must be local or postgres.");
if (
  ["true", "false"].includes(
    String(process.env.TRUST_PROXY || "")
      .trim()
      .toLowerCase(),
  )
)
  throw new Error(
    "TRUST_PROXY must identify trusted proxy addresses or hop count, not true/false.",
  );
if (mode === "local" && !["127.0.0.1", "localhost", "::1"].includes(host))
  throw new Error("Local development mode must bind to loopback.");
if (
  process.env.NODE_ENV === "production" &&
  (mode !== "postgres" || process.env.COOKIE_SECURE !== "true")
)
  throw new Error("Production requires PostgreSQL and secure HTTPS cookies.");
if (process.env.NODE_ENV === "production") encryptionKey();
const store =
  mode === "postgres"
    ? await PostgresStore.open()
    : new LocalStore(
        process.env.LOCAL_DATABASE || ".data/varsity-vault.sqlite",
      );
if (mode === "local") await store.tx(seedLocal);
else await initializePostgres(store);
const referenceData = await ensureReferenceData(store);
if (referenceData.inserted.length)
  console.log(
    "Added missing application lookup values:",
    referenceData.inserted.join(", "),
  );
if (referenceData.locations.linksAdded)
  console.log(
    "Linked university campus cities:",
    referenceData.locations.linksAdded,
  );
const server = createFullApplication(store).listen(port, host, () => {
  console.log(`Varsity Vault (${mode}): http://${host}:${port}/`);
  if (mode === "postgres" && process.env.FIRST_ADMIN_EMAIL) {
    void inviteFirstAdministrator(store)
      .then((sent) => {
        if (sent)
          console.log(
            "First administrator invitation accepted by the email transport.",
          );
      })
      .catch((error) => {
        console.error(
          "First administrator setup failed:",
          error.code || error.name,
        );
      });
  }
});
for (const signal of ["SIGINT", "SIGTERM"])
  process.on(signal, () =>
    server.close(async () => {
      await store.close();
      process.exit(0);
    }),
  );
