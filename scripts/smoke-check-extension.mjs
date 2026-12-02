import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const rootDir = resolve(__dirname, '..');
const extOutDir = join(rootDir, 'packages/extension/.output/chrome-mv3');

function fail(msg) {
  console.error(`❌ Extension smoke check failed: ${msg}`);
  process.exit(1);
}

if (!existsSync(extOutDir)) {
  fail(`Build output directory not found: ${extOutDir}`);
}

const manifestPath = join(extOutDir, 'manifest.json');
if (!existsSync(manifestPath)) {
  fail('Missing manifest.json');
}

const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
if (manifest.manifest_version !== 3) {
  fail(`Expected manifest_version 3, got ${manifest.manifest_version}`);
}
if (!manifest.name || !manifest.version) {
  fail('Missing manifest name or version');
}
if (!manifest.background?.service_worker) {
  fail('Missing manifest background.service_worker');
}
if (!manifest.side_panel?.default_path) {
  fail('Missing manifest side_panel.default_path');
}
if (!Array.isArray(manifest.content_scripts) || manifest.content_scripts.length === 0) {
  fail('Missing manifest content_scripts');
}

const requiredPerms = ['alarms', 'nativeMessaging', 'storage', 'sidePanel'];
for (const perm of requiredPerms) {
  if (!Array.isArray(manifest.permissions) || !manifest.permissions.includes(perm)) {
    fail(`Missing required permission "${perm}" in manifest.json`);
  }
}

for (const iconRel of Object.values(manifest.icons ?? {})) {
  const iconAbs = join(extOutDir, String(iconRel));
  if (!existsSync(iconAbs)) {
    fail(`Missing icon referenced by manifest: ${iconRel}`);
  }
}

const requiredFiles = [
  manifest.background.service_worker,
  manifest.side_panel.default_path,
  ...manifest.content_scripts.flatMap((cs) => cs.js ?? [])
];

for (const rel of requiredFiles) {
  const abs = join(extOutDir, rel);
  if (!existsSync(abs) || statSync(abs).size === 0) {
    fail(`Missing or empty entry asset: ${rel}`);
  }
}

const chunksDir = join(extOutDir, 'chunks');
if (!existsSync(chunksDir)) {
  fail('Expected chunks/ directory for React.lazy sidepanel code-splitting');
}

const chunkFiles = readdirSync(chunksDir).filter((name) => name.endsWith('.js'));
if (chunkFiles.length < 3) {
  fail(
    `Expected at least 3 JS chunks in chunks/ (initial + lazy tabs), found ${chunkFiles.length}: ${chunkFiles.join(', ')}`
  );
}

console.log(`✓ Extension manifest v${manifest.version} (${manifest.version_name ?? manifest.version})`);
console.log('✓ Core entry assets verified:', requiredFiles.join(', '));
console.log('✓ JS chunks breakdown:');
for (const file of chunkFiles.sort()) {
  const sizeKb = (statSync(join(chunksDir, file)).size / 1024).toFixed(1);
  console.log(`  - chunks/${file}: ${sizeKb} KB`);
}
