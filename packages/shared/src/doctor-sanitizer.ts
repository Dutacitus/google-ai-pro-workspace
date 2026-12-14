import type { DoctorReport, PageCompatibilityReport } from './types';

const UNIX_HOME_RE = /(\/(?:Users|home))\/([^/\s"'`<>]+)/g;
const WINDOWS_HOME_RE = /([A-Za-z]:\\Users)\\([^\\\s"'`<>]+)/g;
const BEARER_RE = /\b(Bearer)\s+[A-Za-z0-9._~+/=-]{8,}/gi;
const AUTH_HEADER_RE = /\b(Cookie|Set-Cookie|Authorization|X-Api-Key)\s*:\s*[^\r\n]+/gi;
const GOOGLE_API_KEY_RE = /\bAIza[0-9A-Za-z_-]{20,}/g;
const GOOGLE_OAUTH_RE = /\bya29\.[0-9A-Za-z._-]{16,}/g;
const QUERY_SECRET_RE =
  /([?&;,\s]|^)(token|api_key|apikey|access_token|refresh_token|id_token|sid|hsid|ssid|apisid|sapisid|__Secure-[^=\s]+)=([^&\s;"']+)/gi;
const EMAIL_RE = /\b[A-Za-z0-9._%+-]+@([A-Za-z0-9.-]+\.[A-Za-z]{2,})\b/g;

/** 对诊断日志与报错文本执行严格脱敏，屏蔽用户名路径、Cookie、Token 与邮箱 */
export function sanitizeDiagnosticText(input: string): string {
  if (!input) return '';
  return input
    .replace(UNIX_HOME_RE, '$1/~')
    .replace(WINDOWS_HOME_RE, '$1\\~')
    .replace(BEARER_RE, '$1 [REDACTED]')
    .replace(AUTH_HEADER_RE, (_m, header: string) => `${header}: [REDACTED]`)
    .replace(GOOGLE_API_KEY_RE, '[REDACTED_KEY]')
    .replace(GOOGLE_OAUTH_RE, '[REDACTED_TOKEN]')
    .replace(
      QUERY_SECRET_RE,
      (_m, prefix: string, key: string) => `${prefix}${key}=[REDACTED]`
    )
    .replace(EMAIL_RE, (_m, domain: string) => `***@${domain}`);
}

/** 递归脱敏任意结构化诊断对象中的所有字符串字段 */
export function sanitizeDiagnosticValue<T>(value: T): T {
  if (typeof value === 'string') {
    return sanitizeDiagnosticText(value) as T;
  }
  if (Array.isArray(value)) {
    return value.map((item) => sanitizeDiagnosticValue(item)) as T;
  }
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) {
      out[k] = sanitizeDiagnosticValue(v);
    }
    return out as T;
  }
  return value;
}

export interface CombinedDoctorInput {
  extensionVersion: string;
  activeProject?: string;
  enabledToolsCount?: number;
  compatReport?: PageCompatibilityReport | null;
  nativeDoctor?: DoctorReport | null;
}

const STATUS_BADGE: Record<'ok' | 'warn' | 'error', string> = {
  ok: 'OK',
  warn: 'WARN',
  error: 'ERROR'
};

/** 合成浏览器扩展侧与本机 Native Host 侧的全链路脱敏 Markdown 体检报告 */
export function formatCombinedDoctorMarkdown(input: CombinedDoctorInput): string {
  const lines: string[] = [];
  const checkedAt = input.nativeDoctor?.checkedAt
    ? new Date(input.nativeDoctor.checkedAt * 1000).toISOString()
    : new Date().toISOString();

  lines.push('# Google AI Pro Workspace 脱敏体检报告');
  lines.push(`- 检测时间: ${checkedAt}`);
  lines.push(`- 扩展版本: ${sanitizeDiagnosticText(input.extensionVersion)}`);
  if (input.activeProject) {
    lines.push(`- 当前项目: ${sanitizeDiagnosticText(input.activeProject)}`);
  }
  if (typeof input.enabledToolsCount === 'number') {
    lines.push(`- 已启用工具数: ${input.enabledToolsCount}`);
  }
  if (input.nativeDoctor) {
    lines.push(
      `- 本机宿主: ${sanitizeDiagnosticText(input.nativeDoctor.nativeHostVersion)} (${input.nativeDoctor.os}/${input.nativeDoctor.arch})`
    );
    lines.push(`- 宿主路径: ${sanitizeDiagnosticText(input.nativeDoctor.nativeHostPath)}`);
  }

  lines.push('');
  lines.push('## 环境自检项');
  if (input.nativeDoctor && input.nativeDoctor.checks.length > 0) {
    for (const chk of input.nativeDoctor.checks) {
      lines.push(
        `- [${STATUS_BADGE[chk.status]}] **${sanitizeDiagnosticText(chk.label)}**: ${sanitizeDiagnosticText(chk.summary)}`
      );
      if (chk.fixHint) {
        lines.push(`  - 修复建议: ${sanitizeDiagnosticText(chk.fixHint)}`);
      }
    }
  } else {
    lines.push('- [WARN] Native Host 未返回体检结果（请确认桌面启动器已完成绑定）');
  }

  if (input.compatReport) {
    lines.push('');
    lines.push('## 当前活动标签页诊断');
    lines.push(`- 匹配工具: ${sanitizeDiagnosticText(input.compatReport.matchedToolName || '未匹配')}`);
    lines.push(`- 状态摘要: ${sanitizeDiagnosticText(input.compatReport.diagnosis)}`);
    lines.push(`- 页面 URL: ${sanitizeDiagnosticText(input.compatReport.url || '(无)')}`);
    if (input.compatReport.bestInputSummary) {
      lines.push(`- 输入框: ${sanitizeDiagnosticText(input.compatReport.bestInputSummary)}`);
    }
    if (input.compatReport.submitButtonSummary) {
      lines.push(`- 发送按钮: ${sanitizeDiagnosticText(input.compatReport.submitButtonSummary)}`);
    }
  }

  if (input.nativeDoctor && input.nativeDoctor.recentLogs.length > 0) {
    lines.push('');
    lines.push(`## 最近原生日志（已脱敏，共 ${input.nativeDoctor.recentLogs.length} 条）`);
    lines.push('```text');
    for (const logLine of input.nativeDoctor.recentLogs) {
      lines.push(sanitizeDiagnosticText(logLine));
    }
    lines.push('```');
  }

  return sanitizeDiagnosticText(lines.join('\n'));
}
