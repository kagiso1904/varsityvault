export function databaseConfig(env = process.env) {
  let url;
  try {
    url = new URL(env.DATABASE_URL);
  } catch {
    throw new Error("Set DATABASE_URL to the PostgreSQL connection URL.");
  }
  if (
    !["postgres:", "postgresql:"].includes(url.protocol) ||
    !url.hostname ||
    url.pathname.length < 2
  )
    throw new Error(
      "DATABASE_URL must identify a PostgreSQL host and database.",
    );
  return {
    connectionString: url.href,
    max: 4,
    connectionTimeoutMillis: 10000,
    idleTimeoutMillis: 10000,
    statement_timeout: 15000,
    idle_in_transaction_session_timeout: 30000,
  };
}
