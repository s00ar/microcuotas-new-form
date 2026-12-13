import fs from 'node:fs';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';

const read = file => fs.readFileSync(file, 'utf8');
const {version} = JSON.parse(read('package.json'));
const assets = JSON.parse(read('build/asset-manifest.json'));
const index = read('build/index.html');
const files = [];
const sha = process.env.GITHUB_SHA;
const run = Number(process.env.GITHUB_RUN_ID);
assert.match(sha, /^[a-f0-9]{40}$/);
assert(Number.isSafeInteger(run) && run > 0);
assert.match(version, /^\d+\.\d+\.\d+$/);
const main = read('build/' + assets.files['main.js']);
for (const value of ['microcuotas-dev.firebaseapp.com','https://us-central1-microcuotas-dev.cloudfunctions.net/bcraProxy','v'+version]) {
  assert(main.includes(value), 'Missing expected production setting: '+value);
}
assert(!/microcuotas-e86ba|formulario-reactjs-f7217|BEGIN PRIVATE KEY/.test(main));
for (const entry of ['main.js','main.css']) {
  assert(assets.files[entry] && index.includes('"'+assets.files[entry]+'"'));
}
const paths = new Set(['index.html','asset-manifest.json','404.html','robots.txt','manifest.json','favicon.ico','logo-blanco.png']);
for (const path of Object.values(assets.files)) {
  if (path === '/index.html' || path.endsWith('.map')) continue;
  assert.match(path, /^\/static\/(?:css|js|media)\/[\w.-]+\.[a-f0-9]{8,}(?:\.chunk)?\.(?:css|js|png|svg|jpg|webp|woff2?)$/);
  paths.add(path.slice(1));
  if (path.endsWith('.js') && fs.existsSync('build'+path+'.LICENSE.txt')) paths.add(path.slice(1)+'.LICENSE.txt');
}
fs.mkdirSync('dist-hostinger');
for (const path of paths) {
  const src = 'build/'+path;
  assert(fs.lstatSync(src).isFile());
  const bytes = fs.readFileSync(src);
  assert(bytes.length && bytes.length < 10000000);
  files.push({path, bytes: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex')});
  fs.mkdirSync('dist-hostinger/'+path.substring(0,path.lastIndexOf('/')+1),{recursive:true});
  fs.writeFileSync('dist-hostinger/'+path,bytes);
}
const release = {version,gitHead:sha,run,files,firebaseProjectId:'microcuotas-dev',frontend:'https://app.microcuotas.com.ar'};
fs.writeFileSync('dist-hostinger/release.json', JSON.stringify(release,null,2)+'\n');
console.log(version,sha,run,files.length);
