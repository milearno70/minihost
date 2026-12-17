#!/usr/bin/env bash
set -Eeuo pipefail
cd "${APP_DIR:-/opt/minihost}"

docker compose exec -T backend node --input-type=module -e '
import pg from "pg";
const { Pool } = pg;
const pool = new Pool({
  host: process.env.SQL_HOST,
  port: Number(process.env.SQL_PORT || 5432),
  user: process.env.SQL_USER,
  password: process.env.SQL_PASSWORD,
  database: process.env.SQL_DB_NAME,
  connectionTimeoutMillis: 8000,
  max: 1
});
try {
  const result = await pool.query("SELECT current_database() AS database, inet_server_addr()::text AS server_address, now() AS checked_at");
  console.log(JSON.stringify({status:"connected", ...result.rows[0]}));
} catch (error) {
  console.error(JSON.stringify({status:"failed", message:error instanceof Error ? error.message : "unknown"}));
  process.exitCode = 1;
} finally {
  await pool.end();
}
'
