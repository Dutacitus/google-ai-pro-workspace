import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

if (process.platform !== 'darwin') {
  console.error('[install-local-app] 此脚本仅支持在 macOS 上同步本地 .app 与扩展目录');
  process.exit(1);
}

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '..');

const srcApp = path.join(
  repoRoot,
  'packages/desktop-launcher/src-tauri/target/release/bundle/macos/Google AI Workspace.app'
);
const dstApp = '/Applications/Google AI Workspace.app';
const srcExt = path.join(repoRoot, 'packages/extension/.output/chrome-mv3');
const appSupportDir = path.join(os.homedir(), 'Library/Application Support/ai.workspace.launcher');
const dstExt = path.join(appSupportDir, 'extension-dist');

if (!fs.existsSync(srcApp)) {
  throw new Error(`未找到打包产物：${srcApp}，请先运行 pnpm build:desktop`);
}
if (!fs.existsSync(srcExt)) {
  throw new Error(`未找到扩展构建目录：${srcExt}，请先运行 pnpm build:ext`);
}

// 1. 替换 /Applications/Google AI Workspace.app（不动运行中的 Chrome 进程）
fs.rmSync(dstApp, { recursive: true, force: true });
execFileSync('ditto', [srcApp, dstApp], { stdio: 'inherit' });
console.log(`[install-local-app] 已更新应用: ${dstApp}`);

// 2. 同步 ~/Library/Application Support/ai.workspace.launcher/extension-dist
fs.mkdirSync(path.dirname(dstExt), { recursive: true });
fs.rmSync(dstExt, { recursive: true, force: true });
execFileSync('ditto', [srcExt, dstExt], { stdio: 'inherit' });
console.log(`[install-local-app] 已同步运行扩展目录: ${dstExt}`);

// 3. 原子同步 ~/Library/Application Support/ai.workspace.launcher/bin/native_host
const srcHostBin = path.join(srcApp, 'Contents/MacOS/native_host');
const installedHostBin = path.join(dstApp, 'Contents/MacOS/native_host');
const dstHostBin = path.join(appSupportDir, 'bin/native_host');
if (!fs.existsSync(installedHostBin)) {
  throw new Error(`未找到应用内置宿主程序：${installedHostBin}`);
}
fs.mkdirSync(path.dirname(dstHostBin), { recursive: true });
const tmpHostBin = `${dstHostBin}.tmp.${process.pid}`;
fs.copyFileSync(installedHostBin, tmpHostBin);
fs.chmodSync(tmpHostBin, 0o755);
fs.renameSync(tmpHostBin, dstHostBin);

const hostSrcMd5 = crypto.createHash('md5').update(fs.readFileSync(srcHostBin)).digest('hex').slice(0, 12);
const hostAppMd5 = crypto.createHash('md5').update(fs.readFileSync(installedHostBin)).digest('hex').slice(0, 12);
const hostRunMd5 = crypto.createHash('md5').update(fs.readFileSync(dstHostBin)).digest('hex').slice(0, 12);
if (hostSrcMd5 !== hostAppMd5 || hostSrcMd5 !== hostRunMd5) {
  throw new Error(`native_host 校验不一致: src=${hostSrcMd5}, app=${hostAppMd5}, run=${hostRunMd5}`);
}
console.log(`[install-local-app] 已原子同步 native_host (${hostRunMd5}): ${dstHostBin}`);

// 4. 校验四处扩展构建版本与 content.js 哈希完全一致
const locations = {
  repoBuild: srcExt,
  bundleBuild: path.join(srcApp, 'Contents/Resources/extension-dist'),
  appsInstalled: path.join(dstApp, 'Contents/Resources/extension-dist'),
  appDataExtDist: dstExt
};

function inspectExt(dir) {
  const manifest = JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8'));
  const contentJs = fs.readFileSync(path.join(dir, 'content-scripts/content.js'));
  const md5 = crypto.createHash('md5').update(contentJs).digest('hex').slice(0, 12);
  return {
    version: manifest.version_name || manifest.version,
    hasKey: Boolean(manifest.key),
    md5,
    bytes: contentJs.length
  };
}

const summary = Object.fromEntries(
  Object.entries(locations).map(([name, dir]) => [name, inspectExt(dir)])
);
console.log('[install-local-app] 扩展同步校验:');
console.table(summary);

const values = Object.values(summary);
const base = values[0];
const allMatch = values.every(
  (v) => v.md5 === base.md5 && v.version === base.version && v.hasKey
);
if (!allMatch) {
  throw new Error('同步后扩展版本或哈希校验不一致！');
}
console.log(`[install-local-app] 全部 4 处扩展完全一致：${base.version} (md5=${base.md5})`);

// 5. 注销并移除构建目录里的临时 .app，避免 Spotlight / LaunchServices 搜出两个同名程序
const lsregisterBin =
  '/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister';
const runLsregister = (args) => {
  if (!fs.existsSync(lsregisterBin)) return;
  try {
    execFileSync(lsregisterBin, args, { stdio: 'ignore' });
  } catch {
    // 忽略 LaunchServices 返回非零状态
  }
};
runLsregister(['-u', srcApp]);
fs.rmSync(srcApp, { recursive: true, force: true });
runLsregister(['-f', dstApp]);
console.log(`[install-local-app] 已清理临时构建 .app 副本：${srcApp}`);
