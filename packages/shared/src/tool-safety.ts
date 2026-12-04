import { DEFAULT_TOOLS } from './default-tools';

/**
 * 内置工具允许指向的主机白名单（与扩展 manifest 的 host_permissions 对齐）。
 * 远程规则只能在这些主机之间调整内置工具地址，防止提示词被派发到第三方域名。
 */
export const TRUSTED_BUILTIN_HOSTS: ReadonlySet<string> = new Set([
  ...DEFAULT_TOOLS.flatMap((tool) => tool.urlPrefixes.map((p) => new URL(p).hostname)),
  'whisk.google'
]);

export const BUILTIN_TOOL_IDS: ReadonlySet<string> = new Set(DEFAULT_TOOLS.map((t) => t.id));

export function isTrustedBuiltinUrl(raw: string): boolean {
  try {
    const url = new URL(raw.trim());
    return (
      url.protocol === 'https:' &&
      !url.username &&
      !url.password &&
      !url.port &&
      TRUSTED_BUILTIN_HOSTS.has(url.hostname)
    );
  } catch {
    return false;
  }
}
