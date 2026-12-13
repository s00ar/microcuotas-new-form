import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const baseUrl = new URL("https://app.microcuotas.com.ar/");
const capturedAt = new Date();
const stamp = capturedAt.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}Z$/, "Z");
const outputRoot = path.join(root, "artifacts", "hostinger", `live-backup-${stamp}`);
const queue = [baseUrl.href];
const visited = new Set();
const resources = [];

const localAssetReferences = (text, contentType) => {
  const found = new Set();
  const patterns = [];
  if (/text\/html/i.test(contentType)) {
    patterns.push(/(?:src|href)=["']([^"']+)["']/gi);
  }
  if (/text\/css/i.test(contentType)) {
    patterns.push(/url\(\s*["']?([^"')]+)["']?\s*\)/gi);
  }
  if (/javascript/i.test(contentType)) {
    patterns.push(/["'](\/static\/media\/[^"']+)["']/gi);
  }
  if (/json/i.test(contentType)) {
    patterns.push(/"(?:src|href)"\s*:\s*"([^"']+)"/gi);
  }
  for (const pattern of patterns) {
    for (const match of text.matchAll(pattern)) {
      const raw = match[1]?.trim();
      if (!raw || raw.startsWith("data:") || raw.startsWith("#")) continue;
      try {
        const url = new URL(raw, baseUrl);
        if (url.origin === baseUrl.origin) {
          url.hash = "";
          url.search = "";
          found.add(url.href);
        }
      } catch {
        // Ignore references that are not valid URLs.
      }
    }
  }
  return found;
};

const localPathFor = (url) => {
  const decoded = decodeURIComponent(new URL(url).pathname);
  const segments = decoded.split("/").filter(Boolean);
  const relative = segments.length ? path.join(...segments) : "index.html";
  const destination = path.resolve(outputRoot, relative);
  const check = path.relative(outputRoot, destination);
  if (check.startsWith("..") || path.isAbsolute(check)) {
    throw new Error("A production resource resolved outside the backup directory.");
  }
  return destination;
};

await fs.mkdir(outputRoot, { recursive: true });

while (queue.length) {
  const url = queue.shift();
  if (visited.has(url)) continue;
  visited.add(url);

  const response = await fetch(url, { headers: { "cache-control": "no-cache" } });
  if (!response.ok) throw new Error(`Could not snapshot ${new URL(url).pathname} (${response.status}).`);
  if (new URL(response.url).origin !== baseUrl.origin) {
    throw new Error("The production site redirected a resource outside app.microcuotas.com.ar.");
  }
  const body = Buffer.from(await response.arrayBuffer());
  const destination = localPathFor(url);
  await fs.mkdir(path.dirname(destination), { recursive: true });
  await fs.writeFile(destination, body);

  resources.push({
    url,
    path: path.relative(outputRoot, destination).replaceAll(path.sep, "/"),
    contentType: response.headers.get("content-type") || "application/octet-stream",
    bytes: body.length,
    sha256: crypto.createHash("sha256").update(body).digest("hex"),
  });

  const contentType = response.headers.get("content-type") || "";
  if (/text\/|javascript|json|xml|svg/i.test(contentType)) {
    const text = body.toString("utf8");
    for (const assetUrl of localAssetReferences(text, contentType)) {
      if (!visited.has(assetUrl)) queue.push(assetUrl);
    }
  }
}

const manifest = {
  site: baseUrl.origin,
  capturedAt: capturedAt.toISOString(),
  resourceCount: resources.length,
  resources,
};
await fs.writeFile(path.join(outputRoot, "backup-manifest.json"), `${JSON.stringify(manifest, null, 2)}\n`);
console.log(JSON.stringify({ outputDirectory: outputRoot, resourceCount: resources.length, resources }, null, 2));
