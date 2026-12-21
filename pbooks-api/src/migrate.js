import "dotenv/config";
import mysql from "mysql2/promise";
import { readdir, readFile } from "node:fs/promises";
import { createHash } from "node:crypto";

const connection = await mysql.createConnection({
  host: process.env.DB_HOST,
  database: process.env.DB_NAME,
  user: process.env.DB_USER,
  password: process.env.DB_PASS,
  multipleStatements: true,
});

let locked = false;
try {
  const lockName = "participabooks:migrations:" + process.env.DB_NAME;
  const [[lock]] = await connection.query("SELECT GET_LOCK(?, 60) AS acquired", [lockName]);
  if (lock.acquired !== 1) throw new Error("Could not acquire migration lock");
  locked = true;
  await connection.query(`CREATE TABLE IF NOT EXISTS schema_migrations (
    name VARCHAR(255) PRIMARY KEY,
    checksum CHAR(64) NOT NULL,
    applied_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
  )`);
  const directory = new URL("../migrations/", import.meta.url);
  const files = (await readdir(directory)).filter((name) => name.endsWith(".sql")).sort();
  for (const name of files) {
    const sql = await readFile(new URL(name, directory), "utf8");
    const checksum = createHash("sha256").update(sql).digest("hex");
    const [rows] = await connection.execute("SELECT checksum FROM schema_migrations WHERE name = ?", [name]);
    if (rows.length) {
      if (rows[0].checksum !== checksum) throw new Error(`Applied migration changed: ${name}`);
      continue;
    }
    console.log(`Applying migration: ${name}`);
    await connection.query(sql);
    await connection.execute("INSERT INTO schema_migrations (name, checksum) VALUES (?, ?)", [name, checksum]);
  }
} finally {
  if (locked) await connection.query("SELECT RELEASE_LOCK(?)", ["participabooks:migrations:" + process.env.DB_NAME]);
  await connection.end();
}