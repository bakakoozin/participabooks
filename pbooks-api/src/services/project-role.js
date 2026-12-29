export function getProjectRole(profile, projectId, claimOverride) {
  const claimName = claimOverride || `urn:zitadel:iam:org:project:${projectId}:roles`;
  const roles = profile[claimName] || {};
  return ["admin", "moderator", "user"].find((role) => Object.hasOwn(roles, role)) || "user";
}