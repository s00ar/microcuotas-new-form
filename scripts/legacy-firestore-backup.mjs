import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { createGzip } from "node:zlib";
import { pipeline } from "node:stream/promises";
import { Readable } from "node:stream";

const projectId = "microcuotas-e86ba";
const outputPath = process.argv[2];
const accessToken = process.env.MICROCUOTAS_FIRESTORE_ACCESS_TOKEN;
if (!outputPath || !accessToken) {
  throw new Error("Pass a local output path and MICROCUOTAS_FIRESTORE_ACCESS_TOKEN.");
}
const absoluteOutputPath = path.resolve(outputPath);
const baseUrl = `https://firestore.googleapis.com/v1/projects/${projectId}/databases/(default)/documents`;
const countsByCollection = new Map();
const collectionInstances = new Set();

const requestJson = async (url, options = {}) => {
  const response = await fetch(url, {
    ...options,
    headers: {
      authorization: `Bearer ${accessToken}`,
      ...(options.body ? { "content-type": "application/json" } : {}),
      ...options.headers,
    },
  });
  if (!response.ok) throw new Error(`Firestore inventory request failed (${response.status}).`);
  return response.json();
};

const collectionIds = async (documentPath = "") => {
  const suffix = documentPath
    ? `/${documentPath.split("/").map(encodeURIComponent).join("/")}`
    : "";
  const collectionIdsFound = [];
  let pageToken;
  do {
    const url = new URL(`${baseUrl}${suffix}:listCollectionIds`);
    url.searchParams.set("pageSize", "1000");
    if (pageToken) url.searchParams.set("pageToken", pageToken);
    const result = await requestJson(url.href, { method: "POST", body: "{}" });
    collectionIdsFound.push(...(result.collectionIds || []));
    pageToken = result.nextPageToken || null;
  } while (pageToken);
  return collectionIdsFound;
};

const encodeDocumentPath = (value) => value.split("/").map(encodeURIComponent).join("/");

async function* firestoreDocuments() {
  const roots = await collectionIds();
  const queue = roots.map((id) => ({ path: id, root: id }));
  while (queue.length) {
    const collection = queue.shift();
    collectionInstances.add(collection.path);
    let pageToken;
    do {
      const url = new URL(`${baseUrl}/${encodeDocumentPath(collection.path)}`);
      url.searchParams.set("pageSize", "1000");
      if (pageToken) url.searchParams.set("pageToken", pageToken);
      const page = await requestJson(url.href);
      for (const document of page.documents || []) {
        countsByCollection.set(collection.root, (countsByCollection.get(collection.root) || 0) + 1);
        yield `${JSON.stringify(document)}\n`;
        const documentPath = document.name.split("/documents/")[1];
        const children = await collectionIds(documentPath);
        for (const childId of children) {
          queue.push({ path: `${documentPath}/${childId}`, root: collection.root });
        }
      }
      pageToken = page.nextPageToken || null;
    } while (pageToken);
  }
}

await fs.promises.mkdir(path.dirname(absoluteOutputPath), { recursive: true });
const output = fs.createWriteStream(absoluteOutputPath, { flags: "wx" });
const gzip = createGzip({ level: 6 });
const completed = pipeline(Readable.from(firestoreDocuments()), gzip, output);
await completed;

const digest = crypto.createHash("sha256");
for await (const chunk of fs.createReadStream(absoluteOutputPath)) digest.update(chunk);
const manifest = {
  projectId,
  database: "(default)",
  createdAt: new Date().toISOString(),
  format: "Firestore REST documents JSONL compressed with gzip",
  documentCount: [...countsByCollection.values()].reduce((sum, count) => sum + count, 0),
  rootCollectionCount: countsByCollection.size,
  collectionInstanceCount: collectionInstances.size,
  documentsByRootCollection: Object.fromEntries([...countsByCollection.entries()].sort()),
  archiveSha256: digest.digest("hex"),
  archiveBytes: (await fs.promises.stat(absoluteOutputPath)).size,
};
await fs.promises.writeFile(
  `${absoluteOutputPath}.manifest.json`,
  `${JSON.stringify(manifest, null, 2)}\n`,
  { flag: "wx" }
);
console.log(JSON.stringify(manifest, null, 2));
