import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';

const site = 'https://app.microcuotas.com.ar';
const origin = 'https://raw.githubusercontent.com/s00ar/microcuotas-new-form/hostinger-dist/';
async function load(url) {
  const response = await fetch(url, {redirect:'error', signal:AbortSignal.timeout(30000)});
  assert.equal(response.status, 200, url);
  return Buffer.from(await response.arrayBuffer());
}
const manifest = JSON.parse(await load(origin+'release.json'));
assert.equal(manifest.frontend, site);
assert.equal(manifest.firebaseProjectId, 'microcuotas-dev');
assert.match(manifest.gitHead, /^[a-f0-9]{40}$/);
if (process.argv[2]) assert.equal(manifest.gitHead, process.argv[2], 'Distribution has not reached the expected revision');
const files = new Map(manifest.files.map(f=>[f.path, f.sha256]));
const html = files.get('index.html');
assert(html && files.has('asset-manifest.json'));
for (const path of ['', 'login', 'report']) files.set(path,html);
const checks = await Promise.all([...files].map(async ([path, hash]) => {
  assert(/^[a-zA-Z0-9_./-]*$/.test(path) && !path.includes('..'));
  const bytes = await load(site+'/'+path);
  if (createHash('sha256').update(bytes).digest('hex')===hash) return true;
  if (path.endsWith('.png') && bytes.subarray(0,8).toString('hex')==='89504e470d0a1a0a') {
    console.warn('Check PNG encoding and pixels separately:', path);
    return false;
  }
  throw Error('Public hash mismatch: /'+path);
}));
console.log('Version',manifest.version,'source',manifest.gitHead,'run',manifest.run);
console.log('Exact SHA-256:',checks.filter(Boolean).length,'/',checks.length);
if (checks.includes(false)) process.exitCode = 2;
