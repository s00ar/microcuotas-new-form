import fs from "node:fs";
import path from "node:path";
import { cert, initializeApp } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getFirestore } from "firebase-admin/firestore";

const root = process.cwd();
const projectId = "microcuotas-dev";
const aliases = JSON.parse(fs.readFileSync(path.join(root, ".firebaserc"), "utf8")).projects || {};
if (aliases.default !== projectId || aliases.prod !== projectId) throw new Error("Auditoría bloqueada: alias Firebase incorrecto.");
const serviceAccount = JSON.parse(fs.readFileSync(path.join(root, "dev-key.json"), "utf8"));
if (serviceAccount.project_id !== projectId) throw new Error("La cuenta de servicio no pertenece al proyecto productivo autorizado.");

const app = initializeApp({ credential: cert(serviceAccount), projectId }, "readonly-production-role-audit");
const db = getFirestore(app);
const auth = getAuth(app);
const profileCounts = {};
const profileAuthStatusByRole = {};
const profilesByUid = new Map();
const rolesByUid = new Map();
const profileSnapshot = await db.collection("users").get();
let profileWithoutAuthCount = 0;
let profileMissingUidCount = 0;
let profileDocUidMismatchCount = 0;

for (const profile of profileSnapshot.docs) {
  const data = profile.data() || {};
  const role = String(data.role || "missing");
  profileCounts[role] = (profileCounts[role] || 0) + 1;
  const uid = String(data.uid || profile.id).trim();
  if (!uid) {
    profileMissingUidCount += 1;
    continue;
  }
  if (uid !== profile.id) profileDocUidMismatchCount += 1;
  profilesByUid.set(uid, role);
  const uidRoles = rolesByUid.get(uid) || new Set();
  uidRoles.add(role);
  rolesByUid.set(uid, uidRoles);
  const status = profileAuthStatusByRole[role] || { active: 0, disabled: 0, missing: 0 };
  try {
    const authUser = await auth.getUser(uid);
    if (authUser.disabled) status.disabled += 1;
    else status.active += 1;
  } catch (error) {
    if (error.code === "auth/user-not-found") {
      profileWithoutAuthCount += 1;
      status.missing += 1;
    }
    else throw error;
  }
  profileAuthStatusByRole[role] = status;
}

// Firestore authorizes by users/{auth.uid}, not by the embedded uid field.
const byDocumentId = new Map(profileSnapshot.docs.map(profile => [profile.id, profile.data()]));
const enabledAccountsByDocumentRole = {};
let mismatchedDocumentsWithAccount = 0;
let mismatchedDocumentsWithCanonicalRole = 0;
for (const [id, data] of byDocumentId) {
  const uid = String(data.uid || id).trim();
  if (uid !== id && byDocumentId.get(uid)?.role === data.role && data.role) {
    mismatchedDocumentsWithCanonicalRole++;
  }
}
const claimsRoleCounts = {};
let authUserCount = 0;
let authUsersWithProfileCount = 0;
let pageToken;
do {
  const page = await auth.listUsers(1000, pageToken);
  authUserCount += page.users.length;
  for (const user of page.users) {
    const profile = byDocumentId.get(user.uid);
    if (profile) {
      if (String(profile.uid || user.uid).trim() !== user.uid) mismatchedDocumentsWithAccount++;
      if (!user.disabled) {
        const documentRole = ["admin", "report", "user"].includes(profile.role) ? profile.role : "other";
        enabledAccountsByDocumentRole[documentRole] = (enabledAccountsByDocumentRole[documentRole] || 0) + 1;
      }
    }
    if (profilesByUid.has(user.uid)) authUsersWithProfileCount += 1;
    const role = String(user.customClaims?.role || "none");
    claimsRoleCounts[role] = (claimsRoleCounts[role] || 0) + 1;
  }
  pageToken = page.pageToken;
} while (pageToken);

await app.delete();
console.log(JSON.stringify({
  projectId,
  profileCount: profileSnapshot.size,
  profileRoleCounts: profileCounts,
  uniqueProfileUidCount: rolesByUid.size,
  duplicateUidProfileCount: [...rolesByUid.keys()].reduce((count, uid) => count + Math.max(0, profileSnapshot.docs.filter((profile) => String(profile.data()?.uid || profile.id).trim() === uid).length - 1), 0),
  conflictingRoleUidCount: [...rolesByUid.values()].filter((roles) => roles.size > 1).length,
  profileDocUidMismatchCount,
  mismatchedDocumentsWithAccount,
  mismatchedDocumentsWithCanonicalRole,
  enabledAccountsByDocumentRole,
  profilesWithoutAuthenticationAccount: profileWithoutAuthCount,
  profileAuthStatusByRole,
  profilesMissingUid: profileMissingUidCount,
  authUserCount,
  authUsersWithRoleProfile: authUsersWithProfileCount,
  authCustomClaimRoleCounts: claimsRoleCounts,
}, null, 2));
