import { Pool } from "pg";
import { databaseConfig } from "./config.js";

const pool = new Pool(databaseConfig());
try {
  const {
    rows: [database],
  } = await pool.query(
    "SELECT current_database() AS name, current_setting('server_version') AS version",
  );
  console.log(
    `Connected to PostgreSQL ${database.version} (${database.name}).`,
  );
} finally {
  await pool.end();
}
