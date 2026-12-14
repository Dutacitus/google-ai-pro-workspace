import { existsSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = resolve(__dirname, '..');
const HOST_CRATE_DIR = join(REPO_ROOT, 'packages', 'desktop-launcher', 'native-host');
const IS_WIN = process.platform === 'win32';
const BIN_NAME = IS_WIN ? 'native_host.exe' : 'native_host';

function latestMtimeMs(dir) {
  let latest = 0;
  if (!existsSync(dir)) return latest;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      const sub = latestMtimeMs(full);
      if (sub > latest) latest = sub;
    } else if (entry.isFile()) {
      const mt = statSync(full).mtimeMs;
      if (mt > latest) latest = mt;
    }
  }
  return latest;
}

function newestSourceMtimeMs() {
  const cargoToml = join(HOST_CRATE_DIR, 'Cargo.toml');
  const tomlMt = existsSync(cargoToml) ? statSync(cargoToml).mtimeMs : 0;
  return Math.max(tomlMt, latestMtimeMs(join(HOST_CRATE_DIR, 'src')));
}

function resolveFreshBinary(srcMtimeMs) {
  const candidates = [
    join(HOST_CRATE_DIR, 'target', 'release', BIN_NAME),
    join(HOST_CRATE_DIR, 'target', 'debug', BIN_NAME)
  ];
  let best = null;
  let bestMt = -1;
  for (const p of candidates) {
    if (!existsSync(p)) continue;
    const mt = statSync(p).mtimeMs;
    if (mt >= srcMtimeMs && mt > bestMt) {
      best = p;
      bestMt = mt;
    }
  }
  return best;
}

function ensureNativeHostBinary() {
  const srcMtimeMs = newestSourceMtimeMs();
  const existing = resolveFreshBinary(srcMtimeMs);
  if (existing) return existing;

  // 注意：MCP 模式下 stdout 必须严格保留给 JSON-RPC，所有构建日志输出到 stderr
  console.error('[native-host] 正在编译最新 native_host...');
  const build = spawnSync('cargo', ['build'], {
    cwd: HOST_CRATE_DIR,
    stdio: ['ignore', 'ignore', 'inherit']
  });
  if (build.status !== 0) {
    process.exit(build.status ?? 1);
  }
  const built = join(HOST_CRATE_DIR, 'target', 'debug', BIN_NAME);
  if (!existsSync(built)) {
    console.error('[native-host] 编译完成但未找到 native_host 可执行文件');
    process.exit(1);
  }
  return built;
}

const bin = ensureNativeHostBinary();
const res = spawnSync(bin, process.argv.slice(2), {
  stdio: 'inherit'
});

if (res.error) {
  console.error('[native-host] 启动失败:', res.error.message);
  process.exit(1);
}
process.exit(res.status ?? 0);
