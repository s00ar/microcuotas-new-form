"use strict";

const fs = require("node:fs");
const path = require("node:path");

const expectedProjectId = "microcuotas-dev";
const projectDir = process.env.PROJECT_DIR || path.resolve(__dirname, "..");
const activeProjectId =
  process.env.GCLOUD_PROJECT || process.env.GCP_PROJECT || process.env.GOOGLE_CLOUD_PROJECT;
const rcPath = path.join(projectDir, ".firebaserc");

if (activeProjectId !== expectedProjectId) {
  console.error(
    `Deployment blocked: production Firebase project must be ${expectedProjectId}; received ${activeProjectId || "no project ID"}.`
  );
  process.exit(1);
}

if (process.argv.includes("--require-wrapper") && process.env.MICROCUOTAS_APPROVED_DEPLOYMENT !== "1") {
  console.error("Deployment blocked: use scripts/deploy-firebase-production.ps1 to validate the production target.");
  process.exit(1);
}

try {
  const config = JSON.parse(fs.readFileSync(rcPath, "utf8"));
  const projects = config?.projects || {};
  if (projects.default !== expectedProjectId || projects.prod !== expectedProjectId) {
    console.error("Deployment blocked: both default and prod aliases must target microcuotas-dev.");
    process.exit(1);
  }
} catch (error) {
  console.error("Deployment blocked: unable to verify the active Firebase aliases.");
  process.exit(1);
}

if (process.argv.includes("--deny-firebase-hosting")) {
  console.error(
    "Deployment blocked: app.microcuotas.com.ar is served by Hostinger; Firebase Hosting is not a production frontend target."
  );
  process.exit(1);
}

if (process.argv.includes("--require-wrapper")) {
  const targets = String(process.env.MICROCUOTAS_DEPLOY_TARGETS || "")
    .split(",")
    .map((target) => target.trim())
    .filter(Boolean);
  if (!targets.length) {
    console.error("Deployment blocked: the approved Firebase resources were not supplied by the production wrapper.");
    process.exit(1);
  }
  const requiresFrontendParity = targets.some((target) =>
    ["functions:submitSolicitud", "firestore:rules"].includes(target)
  );
  if (requiresFrontendParity && process.env.MICROCUOTAS_FRONTEND_PARITY_VERIFIED !== "1") {
    console.error("Deployment blocked: submitSolicitud and Firestore Rules require verified Hostinger bundle parity.");
    process.exit(1);
  }
}

console.log(`Firebase deployment target verified: ${expectedProjectId}.`);
