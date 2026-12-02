import { execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '..');
const nativeHostDir = path.join(repoRoot, 'packages/desktop-launcher/native-host');
const tauriDir = path.join(repoRoot, 'packages/desktop-launcher/src-tauri');
const isRelease = process.argv.includes('--release');

// 1. 获取当前平台 Rust target triple
const rustcInfo = execSync('rustc -vV', { encoding: 'utf8' });
const match = rustcInfo.match(/^host:\s+(.+)$/m);
if (!match) {
  throw new Error('无法通过 rustc -vV 获取当前平台 target triple');
}
const targetTriple = match[1].trim();
const isWin = process.platform === 'win32';
const ext = isWin ? '.exe' : '';

// 2. 编译独立 native_host crate 二进制
const buildCmd = `cargo build${isRelease ? ' --release' : ''}`;
console.log(`[prepare-sidecar] 正在编译: ${buildCmd}`);
execSync(buildCmd, { cwd: nativeHostDir, stdio: 'inherit' });

// 3. 复制到 src-tauri/binaries/native_host-<target>[.exe]
const profileDir = isRelease ? 'release' : 'debug';
const srcBin = path.join(nativeHostDir, 'target', profileDir, `native_host${ext}`);
const outDir = path.join(tauriDir, 'binaries');
fs.mkdirSync(outDir, { recursive: true });
const destBin = path.join(outDir, `native_host-${targetTriple}${ext}`);

fs.copyFileSync(srcBin, destBin);
if (!isWin) {
  fs.chmodSync(destBin, 0o755);
}
console.log(`[prepare-sidecar] 已就绪: ${destBin}`);
