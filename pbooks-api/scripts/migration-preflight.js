import "dotenv/config";
import mysql from "mysql2/promise";
import options from "../src/config/db-options.js";

const expectedHost = process.env.MIGRATION_EXPECTED_DB_HOST;
const expectedDatabase = process.env.MIGRATION_EXPECTED_DB_NAME;
if (!expectedHost || !expectedDatabase || options.host !== expectedHost || options.database !== expectedDatabase) {
  throw new Error("La base cible ne correspond pas a la base explicitement demandee.");
}
const connection = await mysql.createConnection(options);
try {
  const [rows] = await connection.query(
    "SELECT email, password, role, status, zitadel_subject FROM users"
  );
  const summary = {
    total: rows.length, alreadyLinked: 0, eligible: 0,
    blocked: 0, unsupportedStatus: 0, unsupportedRole: 0,
    missingEmail: 0, invalidPasswordHash: 0, duplicateEmail: 0,
  };
  const counts = new Map();
  for (const row of rows) {
    const email = typeof row.email === "string" ? row.email.trim().toLowerCase() : "";
    if (email) counts.set(email, (counts.get(email) || 0) + 1);
  }
  for (const row of rows) {
    if (row.zitadel_subject) { summary.alreadyLinked++; continue; }
    const email = typeof row.email === "string" ? row.email.trim().toLowerCase() : "";
    const blocked = row.status === "bloqué";
    const unsupportedStatus = !["actif", "bloqué"].includes(row.status);
    const unsupportedRole = !["user", "moderator", "admin"].includes(row.role);
    const missingEmail = !email || !email.includes("@");
    const invalidPasswordHash = typeof row.password !== "string" ||
      !/^\$2[ab]\$\d{2}\$[./A-Za-z0-9]{53}$/.test(row.password);
    const duplicateEmail = Boolean(email && counts.get(email) > 1);
    if (blocked) summary.blocked++;
    if (unsupportedStatus) summary.unsupportedStatus++;
    if (unsupportedRole) summary.unsupportedRole++;
    if (missingEmail) summary.missingEmail++;
    if (invalidPasswordHash) summary.invalidPasswordHash++;
    if (duplicateEmail) summary.duplicateEmail++;
    if (!blocked && !unsupportedStatus && !unsupportedRole && !missingEmail &&
        !invalidPasswordHash && !duplicateEmail) summary.eligible++;
  }
  console.log(JSON.stringify(summary, null, 2));
} finally {
  await connection.end();
}