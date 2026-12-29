import "dotenv/config";
import mysql from "mysql2/promise";
import { pathToFileURL } from "node:url";
import options from "../src/config/db-options.js";

const ROLES = new Set(["user", "moderator", "admin"]);
const HASH = /^\$2[ab]\$\d{2}\$[./A-Za-z0-9]{53}$/;

export async function migrateOne({ db, request, orgId, projectId, userId, execute, alternateUsername = false }) {
  const projectResponse = await request("GET", `/projects/${encodeURIComponent(projectId)}`);
  if (projectResponse.project?.id !== projectId || projectResponse.project?.details?.resourceOwner !== orgId) {
    throw new Error("Le projet ne correspond pas a l'organisation demandee.");
  }

  const [rows] = await db.execute(
    "SELECT id, email, pseudo, password, role, status, zitadel_subject FROM users WHERE id = ?",
    [userId]
  );
  if (rows.length !== 1) throw new Error("Compte local introuvable.");
  const user = rows[0];
  if (user.zitadel_subject) throw new Error("Le compte est deja lie : aucune modification.");
  if (user.status !== "actif") throw new Error("Le compte n'est pas actif : aucune modification.");
  if (!ROLES.has(user.role)) throw new Error("Role non reconnu : aucune modification.");
  if (typeof user.password !== "string" || !HASH.test(user.password)) {
    throw new Error("Hachage bcrypt non pris en charge : aucune modification.");
  }
  if (typeof user.email !== "string" || !user.email.trim() || !user.email.includes("@")) {
    throw new Error("Adresse e-mail invalide : aucune modification.");
  }
  const email = user.email.trim();
  const [duplicates] = await db.execute(
    "SELECT COUNT(*) AS n FROM users WHERE LOWER(TRIM(email)) = LOWER(?)",
    [email]
  );
  if (Number(duplicates[0].n) !== 1) throw new Error("Adresse locale en double : aucune modification.");

  const rolesResponse = await request("POST", `/projects/${encodeURIComponent(projectId)}/roles/_search`, { query: { limit: 100 }, queries: [] });
  if (!(rolesResponse.result || []).some((role) => role.key === user.role)) {
    throw new Error("Le role du compte n'existe pas dans le projet : aucune modification.");
  }
  const username = alternateUsername ? `participabooks-${projectId}-${user.id}` : email;
  const usernameCheck = await request("GET", `/users/_is_unique?${new URLSearchParams({ userName: username })}`);
  if (usernameCheck.isUnique !== true) throw new Error("Identifiant deja utilise ou unicite non verifiable : aucune modification.");

  let offset = 0;
  while (true) {
    const page = await request("POST", "/users/_search", { query: { limit: 100, offset: String(offset) }, queries: [] });
    const users = page.result || [];
    for (const candidate of users) {
      if (!candidate.details?.resourceOwner) throw new Error("Organisation d'un compte introuvable : aucune modification.");
      if (candidate.details.resourceOwner === orgId &&
          candidate.human?.email?.email?.trim().toLowerCase() === email.toLowerCase()) {
        throw new Error("Adresse deja presente dans l'organisation cible : aucune modification.");
      }
    }
    if (users.length < 100) break;
    offset += users.length;
  }
  if (!execute) return { state: "eligible", localId: String(user.id), role: user.role };

  let imported;
  try {
    imported = await request("POST", "/users/human/_import", {
      userName: username,
      profile: { firstName: user.pseudo || "Utilisateur", lastName: "Participabooks", displayName: user.pseudo || "Utilisateur" },
      email: { email, isEmailVerified: false },
      hashedPassword: { value: user.password, algorithm: "bcrypt" },
      passwordChangeRequired: false,
    });
  } catch (error) {
    throw new Error(`Import interrompu : son resultat peut etre incertain. Verifier Zitadel avant toute relance. ${error.message}`);
  }
  const subject = imported.userId;
  if (!subject || imported.details?.resourceOwner !== orgId) {
    throw new Error("Import potentiellement effectue mais identite ou organisation inattendue ; verification manuelle obligatoire.");
  }
  try {
    await request("POST", `/users/${encodeURIComponent(subject)}/grants`, {
      projectId, roleKeys: [user.role],
    });
  } catch (error) {
    throw new Error(`Compte Zitadel ${subject} cree, attribution du role echouee ; intervention manuelle requise. ${error.message}`);
  }
  return { state: "imported", localId: String(user.id), subject, role: user.role };
}

async function main() {
  const host = process.env.MIGRATION_EXPECTED_DB_HOST;
  const database = process.env.MIGRATION_EXPECTED_DB_NAME;
  const orgId = process.env.MIGRATION_ORG_ID;
  const projectId = process.env.MIGRATION_PROJECT_ID;
  const token = process.env.MIGRATION_SERVICE_TOKEN;
  const issuer = process.env.ZITADEL_ISSUER?.replace(/\/$/, "");
  const userId = process.env.MIGRATION_USER_ID;
  const execute = process.argv.includes("--execute");
  if (!host || !database || options.host !== host || options.database !== database ||
      !orgId || !projectId || !token || !issuer?.startsWith("https://") || !/^\d+$/.test(userId || "")) {
    throw new Error("Configuration explicite, jeton ou identifiant du compte manquant ou incoherent.");
  }
  if (execute && process.env.MIGRATION_ALLOW_IMPORT !== "SEND_INITIALIZATION_EMAIL") {
    throw new Error("Execution refusee : autorisation explicite de l'envoi d'e-mail manquante.");
  }
  const request = async (method, resource, body) => {
    const response = await fetch(`${issuer}/management/v1${resource}`, {
      method,
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json", "x-zitadel-orgid": orgId },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      redirect: "error", signal: AbortSignal.timeout(15000),
    });
    if (!response.ok) throw new Error(`Requete Zitadel refusee (HTTP ${response.status}).`);
    return response.json();
  };
  const db = await mysql.createConnection(options);
  try {
    const result = await migrateOne({ db, request, orgId, projectId, userId, execute, alternateUsername: process.env.MIGRATION_ALTERNATE_USERNAME === "true" });
    console.log(JSON.stringify(result));
  } finally { await db.end(); }
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => { console.error(error.message); process.exitCode = 1; });
}