// Isolated restore using the Firebase CLI Auth emulator in process. No HTTP listener.
const fs = require("node:fs");
const crypto = require("node:crypto");
const {
  AgentProjectState,
} = require("../tests/firestore/node_modules/firebase-tools/lib/emulator/auth/state.js");
const {
  authOperations,
} = require("../tests/firestore/node_modules/firebase-tools/lib/emulator/auth/operations.js");
const { batchCreate, batchGet } =
  authOperations.identitytoolkit.projects.accounts;

function verify(file, description) {
  const raw = fs.readFileSync(file);
  const manifest = JSON.parse(
    fs.readFileSync(description, "utf8").replace(/\\n\s*$/, ""),
  );
  if (
    crypto.createHash("sha256").update(raw).digest("hex") !==
      manifest.file.sha256 ||
    raw.length !== manifest.file.bytes
  )
    throw Error();
  const { users } = JSON.parse(raw);
  const originals = new Map(users.map((user) => [user.localId, user]));
  if (
    !users.length ||
    originals.size !== manifest.accountCount ||
    originals.size !== users.length
  )
    throw Error();
  const state = new AgentProjectState("demo-microcuotas-restore");
  let failures = 0;
  for (let i = 0; i < users.length; i += 1000) {
    const group = users
      .slice(i, i + 1000)
      .map((u) => ({ ...u, lastLoginAt: u.lastSignedInAt }));
    const response = batchCreate(state, { users: group });
    failures += response.errors?.length || 0;
  }
  const diff = {};
  let nextPageToken,
    count = 0;
  do {
    const page = batchGet(
      state,
      {},
      { params: { query: { maxResults: 1000, nextPageToken } } },
    );
    for (const restored of page.users) {
      const expected = originals.get(restored.localId);
      if (!expected) throw Error();
      originals.delete(restored.localId);
      count++;
      for (const key of [
        "email",
        "passwordHash",
        "salt",
        "disabled",
        "emailVerified",
        "createdAt",
        "lastSignedInAt",
      ]) {
        const value = restored[key === "lastSignedInAt" ? "lastLoginAt" : key];
        const normalize = (v) =>
          ["emailVerified", "disabled"].includes(key)
            ? Boolean(v)
            : String(v ?? "");
        if (normalize(value) !== normalize(expected[key]))
          diff[key] = (diff[key] || 0) + 1;
      }
      for (const provider of expected.providerUserInfo || []) {
        if (
          !restored.providerUserInfo?.some(
            (p) =>
              p.providerId === provider.providerId &&
              p.rawId === provider.rawId,
          )
        )
          diff.providers = (diff.providers || 0) + 1;
      }
    }
    nextPageToken = page.nextPageToken;
  } while (nextPageToken);
  console.log({ expected: users.length, restored: count, failures, diff });
  if (failures || originals.size || Object.keys(diff).length) throw Error();
}
const args = process.argv.slice(2);
if (!args.length || args.length % 2)
  throw Error("Supply export and manifest pairs");
for (let i = 0; i < args.length; i += 2) {
  try {
    verify(args[i], args[i + 1]);
  } catch {
    console.error("Restore check failed", 1 + i / 2);
    process.exitCode = 1;
  }
}
