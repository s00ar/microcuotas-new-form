import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

const root = path.resolve(process.argv[2] || "");
if (!process.argv[2]) throw new Error("Pass the directory containing the three Auth export JSON files.");

const projects = ["microcuotas-dev", "microcuotas-e86ba", "formulario-reactjs-f7217"];
const usersByProject = new Map();
const normalizeUid = (user) => String(user.localId || user.uid || "");
const emailKey = (email) =>
  crypto.createHash("sha256").update(String(email || "").trim().toLowerCase()).digest("hex");

for (const project of projects) {
  const file = path.join(root, `${project}-users.json`);
  const exported = JSON.parse(fs.readFileSync(file, "utf8"));
  const users = Array.isArray(exported) ? exported : exported.users || [];
  usersByProject.set(project, users);
}

const production = usersByProject.get("microcuotas-dev");
const productionUids = new Set(production.map(normalizeUid).filter(Boolean));
const productionEmails = new Map();
for (const user of production) {
  if (!user.email) continue;
  const key = emailKey(user.email);
  if (!productionEmails.has(key)) productionEmails.set(key, new Set());
  productionEmails.get(key).add(normalizeUid(user));
}

const comparisons = [];
for (const project of projects.slice(1)) {
  const users = usersByProject.get(project);
  let sameUid = 0;
  let sameEmailDifferentUid = 0;
  for (const user of users) {
    const uid = normalizeUid(user);
    if (uid && productionUids.has(uid)) sameUid += 1;
    if (!user.email) continue;
    const owners = productionEmails.get(emailKey(user.email));
    if (owners && !owners.has(uid)) sameEmailDifferentUid += 1;
  }
  comparisons.push({
    sourceProject: project,
    accounts: users.length,
    sameUidAsProduction: sameUid,
    sameEmailWithDifferentUid: sameEmailDifferentUid,
  });
}

console.log(JSON.stringify({
  accountCounts: Object.fromEntries(projects.map((project) => [project, usersByProject.get(project).length])),
  passwordHashFieldPresent: Object.fromEntries(projects.map((project) => [
    project,
    usersByProject.get(project).some((user) => Boolean(user.passwordHash || user.salt)),
  ])),
  comparisons,
}, null, 2));
