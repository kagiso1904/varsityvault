import { PostgresStore } from "../server/storage.js";
import { SAMPLE_PASSWORD, seedSampleData } from "../server/sample-fixture.js";

const mode = process.env.APP_MODE || "postgres";
if (process.env.NODE_ENV === "production") {
  console.error(
    "Refusing to seed sample workflow data when NODE_ENV=production.",
  );
  process.exit(1);
}
if (mode !== "postgres") {
  console.error(
    "The sample seeder only supports APP_MODE=postgres. Refusing to modify a local/test database.",
  );
  process.exit(1);
}
let databaseName;
try {
  databaseName = new URL(process.env.DATABASE_URL).pathname.slice(1);
} catch {
  console.error(
    "Sample data requires an explicit, dedicated test database URL.",
  );
  process.exit(1);
}
if (!/_(test|sample)$/.test(databaseName)) {
  console.error(
    "Sample data may only be seeded into an isolated database whose name ends in _test or _sample.",
  );
  process.exit(1);
}
if (process.env.SAMPLE_DATA_CONFIRM !== "varsityvault") {
  console.error(
    "No data was changed. To confirm this is your sample workflow database, set SAMPLE_DATA_CONFIRM=varsityvault and run npm run data:seed again.",
  );
  process.exit(1);
}

let store;
try {
  store = await PostgresStore.open();
  const summary = await seedSampleData(store);
  console.log(
    "\nVarsity Vault synthetic sample data is ready. No existing records were deleted.",
  );
  console.log(JSON.stringify(summary, null, 2));
  console.log(
    "\nWORKFLOW ACCOUNT PASSWORD (all sample accounts): " + SAMPLE_PASSWORD,
  );
  console.log(
    "Use only in a private local environment. Change this password before wider use.",
  );
} catch (error) {
  console.error(
    "sample seed failed and its database transaction was rolled back.",
  );
  console.error(error.message);
  process.exitCode = 1;
} finally {
  if (store) await store.close().catch(() => {});
}
