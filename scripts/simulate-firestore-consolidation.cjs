/* eslint-disable no-console */
// Read-only Firestore inventory and migration simulation. It never writes to
// Firestore. Source-only documents remain candidates for manual review because
// this scan cannot distinguish an intentional deletion from a missing record.
const fs = require("node:fs");
const path = require("node:path");
const readline = require("node:readline");
const zlib = require("node:zlib");
const admin = require("firebase-admin");

const root = path.resolve(__dirname, "..");
const targetId = "microcuotas-dev";
const sourceId = "formulario-reactjs-f7217";
const targetKeyPath = path.resolve(root, "dev-key.json");
const sourceKeyPath = path.resolve(root, "formulario-key.json");
const legacyArchivePath = process.argv[2];
const rootOnly = process.argv.includes("--root-only");

if (!legacyArchivePath) {
  throw new Error("Pass the verified read-only Firestore archive for microcuotas-e86ba.");
}

const targetKey = JSON.parse(fs.readFileSync(targetKeyPath, "utf8"));
const sourceKey = JSON.parse(fs.readFileSync(sourceKeyPath, "utf8"));
if (targetKey.project_id !== targetId || sourceKey.project_id !== sourceId) {
  throw new Error("Service-account project IDs do not match the fixed read-only comparison targets.");
}

const mapLimit = async (items, limit, callback) => {
  const results = new Array(items.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, async () => {
      while (true) {
        const index = next;
        next += 1;
        if (index >= items.length) return;
        results[index] = await callback(items[index]);
      }
    })
  );
  return results;
};

async function inventoryFirestore(app, includeSubcollections = true) {
  const db = app.firestore();
  const documents = new Map();
  const countsByRootCollection = {};
  const collectionPaths = new Set();
  const queue = (await db.listCollections()).map((collection) => ({
    collection,
    rootCollection: collection.id,
  }));

  while (queue.length) {
    const { collection, rootCollection } = queue.shift();
    collectionPaths.add(collection.path);
    let lastDocument = null;

    while (true) {
      let query = collection.orderBy(admin.firestore.FieldPath.documentId()).limit(500);
      if (lastDocument) query = query.startAfter(lastDocument);
      const page = await query.get();
      if (!page.size) break;

      for (const document of page.docs) {
        documents.set(document.ref.path, document.updateTime?.toMillis() || 0);
        countsByRootCollection[rootCollection] = (countsByRootCollection[rootCollection] || 0) + 1;
      }

      if (includeSubcollections) {
        const childCollections = await mapLimit(page.docs, 24, (document) => document.ref.listCollections());
        for (let index = 0; index < childCollections.length; index += 1) {
          for (const child of childCollections[index]) {
            queue.push({ collection: child, rootCollection });
          }
        }
      }

      lastDocument = page.docs[page.docs.length - 1];
      if (page.size < 500) break;
    }
  }

  return { documents, countsByRootCollection, collectionPathCount: collectionPaths.size };
}

function compareInventory(target, source) {
  let sourceOnlyDocuments = 0;
  let sourceNewerDocuments = 0;
  let targetNewerDocuments = 0;
  let equalUpdateTimeDocuments = 0;
  const byRootCollection = {};
  for (const [documentPath, sourceUpdateTime] of source.documents) {
    const rootCollection = documentPath.split("/")[0];
    const rootStats = byRootCollection[rootCollection] || {
      sourceDocuments: 0,
      sourceOnlyDocuments: 0,
      sharedPathSourceNewerByFirestoreUpdateTime: 0,
      sharedPathTargetNewerByFirestoreUpdateTime: 0,
      sharedPathEqualFirestoreUpdateTime: 0,
    };
    rootStats.sourceDocuments += 1;
    if (!target.documents.has(documentPath)) {
      sourceOnlyDocuments += 1;
      rootStats.sourceOnlyDocuments += 1;
      byRootCollection[rootCollection] = rootStats;
      continue;
    }
    const targetUpdateTime = target.documents.get(documentPath);
    if (sourceUpdateTime > targetUpdateTime) {
      sourceNewerDocuments += 1;
      rootStats.sharedPathSourceNewerByFirestoreUpdateTime += 1;
    } else if (targetUpdateTime > sourceUpdateTime) {
      targetNewerDocuments += 1;
      rootStats.sharedPathTargetNewerByFirestoreUpdateTime += 1;
    } else {
      equalUpdateTimeDocuments += 1;
      rootStats.sharedPathEqualFirestoreUpdateTime += 1;
    }
    byRootCollection[rootCollection] = rootStats;
  }
  return {
    sourceDocumentCount: source.documents.size,
    sourceCollectionPathCount: source.collectionPathCount,
    sourceCountsByRootCollection: source.countsByRootCollection,
    comparisonByRootCollection: byRootCollection,
    sourceOnlyDocuments,
    sharedPathSourceNewerByFirestoreUpdateTime: sourceNewerDocuments,
    sharedPathTargetNewerByFirestoreUpdateTime: targetNewerDocuments,
    sharedPathEqualFirestoreUpdateTime: equalUpdateTimeDocuments,
    writeSimulation: {
      selectedForAutomaticMigration: 0,
      heldForManualReview: sourceOnlyDocuments + sourceNewerDocuments,
      reason: "No writes are made; source-only records may have been intentionally deleted, and newer conflicting records need field-level/history review.",
    },
  };
}

async function inventoryLegacyArchive(archivePath) {
  const documents = new Map();
  const countsByRootCollection = {};
  const input = fs.createReadStream(path.resolve(archivePath)).pipe(zlib.createGunzip());
  const lines = readline.createInterface({ input, crlfDelay: Infinity });
  for await (const line of lines) {
    if (!line) continue;
    const document = JSON.parse(line);
    const marker = "/documents/";
    const markerIndex = document.name.indexOf(marker);
    if (markerIndex < 0) throw new Error("Archive contains an invalid Firestore document name.");
    const documentPath = document.name.slice(markerIndex + marker.length);
    const rootCollection = documentPath.split("/")[0];
    documents.set(documentPath, Date.parse(document.updateTime || "") || 0);
    countsByRootCollection[rootCollection] = (countsByRootCollection[rootCollection] || 0) + 1;
  }
  const collectionPaths = new Set();
  for (const documentPath of documents.keys()) {
    const segments = documentPath.split("/");
    for (let index = 0; index < segments.length; index += 2) {
      collectionPaths.add(segments.slice(0, index + 1).join("/"));
    }
  }
  return { documents, countsByRootCollection, collectionPathCount: collectionPaths.size };
}

(async () => {
  const targetApp = admin.initializeApp({ credential: admin.credential.cert(targetKey), projectId: targetId }, "readonly-target");
  const sourceApp = admin.initializeApp({ credential: admin.credential.cert(sourceKey), projectId: sourceId }, "readonly-formulario-source");
  try {
    const [target, formularioSource, legacySource] = await Promise.all([
      inventoryFirestore(targetApp, !rootOnly),
      inventoryFirestore(sourceApp, !rootOnly),
      inventoryLegacyArchive(legacyArchivePath),
    ]);
    console.log(JSON.stringify({
      mode: "read-only simulation; no Firestore writes",
      targetProjectId: targetId,
      targetDocumentCount: target.documents.size,
      targetCollectionPathCount: target.collectionPathCount,
      targetCountsByRootCollection: target.countsByRootCollection,
      sources: {
        "formulario-reactjs-f7217": compareInventory(target, formularioSource),
        "microcuotas-e86ba": compareInventory(target, legacySource),
      },
    }, null, 2));
  } finally {
    await Promise.allSettled([targetApp.delete(), sourceApp.delete()]);
  }
})().catch((error) => {
  console.error(error.message || "Read-only Firestore comparison failed.");
  process.exitCode = 1;
});
