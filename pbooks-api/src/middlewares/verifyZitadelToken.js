import { createRemoteJWKSet, jwtVerify } from "jose";
import User from "../models/users.model.js";
import { resolveLocalUser } from "../services/resolve-local-user.js";
import { getProjectRole } from "../services/project-role.js";

const issuer = () => process.env.ZITADEL_ISSUER?.replace(/\/$/, "");
let jwks;
const getJwks = () => {
  if (!jwks) {
    jwks = createRemoteJWKSet(
      new URL(process.env.ZITADEL_JWKS_URI || `${issuer()}/oauth/v2/keys`)
    );
  }
  return jwks;
};

const getUserInfo = async (accessToken) => {
  const response = await fetch(
    process.env.ZITADEL_USERINFO_URL || `${issuer()}/oidc/v1/userinfo`,
    { headers: { Authorization: `Bearer ${accessToken}` } }
  );
  if (!response.ok) throw new Error("Impossible de récupérer le profil Zitadel.");
  return response.json();
};

export default (required = true) => async (req, res, next) => {
  const authorization = req.get("authorization");
  if (!authorization?.startsWith("Bearer ")) {
    if (!required) return next();
    return res.status(401).json({ error: "Accès refusé : jeton Bearer manquant." });
  }

  try {
    const accessToken = authorization.slice("Bearer ".length);
    const { payload } = await jwtVerify(accessToken, getJwks(), {
      issuer: issuer(),
      audience: process.env.ZITADEL_API_AUDIENCE,
    });
    const profile = await getUserInfo(accessToken);
    if (!profile.sub || profile.sub !== payload.sub) throw new Error("Identite Zitadel incoherente.");
    if (!profile.email_verified || !profile.email || !profile.preferred_username) {
      return res.status(403).json({ error: "Votre adresse e-mail Zitadel doit être vérifiée." });
    }

    req.user = await resolveLocalUser(User, {
      subject: payload.sub,
      email: profile.email.toLowerCase(),
      pseudo: profile.preferred_username,
      role: getProjectRole(profile, process.env.ZITADEL_PROJECT_ID, process.env.ZITADEL_ROLE_CLAIM),
    });
    if (req.user.status !== "actif") {
      return res.status(403).json({ error: "Votre compte est désactivé." });
    }
    req.auth = { subject: payload.sub, claims: payload };
    return next();
  } catch (error) {
    console.error("Vérification Zitadel impossible:", error.message);
    const response = { error: "Jeton Zitadel invalide ou expiré." };
    if (process.env.NODE_ENV === "development") response.detail = error.message;
    return res.status(401).json(response);
  }
};
