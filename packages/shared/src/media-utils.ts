import { ProjectMediaEntry, ToolId } from './types';

/** 清洗项目名或文件名片段，防止路径穿越与非法字符 */
export function sanitizePathSegment(raw: string, fallback = 'default'): string {
  const base = raw
    .replace(/\\/g, '/')
    .split('/')
    .filter(Boolean)
    .pop() ?? '';
  const cleaned = base
    .replace(/[\p{Cc}<>:"/\\|?*]/gu, '_')
    .replace(/^[.\s]+|[.\s]+$/g, '');
  if (!cleaned || cleaned === '.' || cleaned === '..') return fallback;
  return cleaned.slice(0, 80);
}

/** 清洗文件名并保留扩展名（截断超长文件名时不切掉 .mp4 / .md 等后缀） */
export function sanitizeFilenamePreserveExt(
  raw: string,
  fallback = 'output.bin',
  maxLen = 120
): string {
  const base = raw
    .replace(/\\/g, '/')
    .split('/')
    .filter(Boolean)
    .pop() ?? '';
  const cleaned = base
    .replace(/[\p{Cc}<>:"/\\|?*]/gu, '_')
    .replace(/^[.\s]+|[.\s]+$/g, '');
  if (!cleaned || cleaned === '.' || cleaned === '..') return fallback;
  if (cleaned.length <= maxLen) return cleaned;

  const lastDot = cleaned.lastIndexOf('.');
  if (lastDot > 0) {
    const ext = cleaned.slice(lastDot + 1);
    if (/^[A-Za-z0-9]{1,10}$/.test(ext)) {
      const extWithDot = `.${ext}`;
      if (maxLen > extWithDot.length) {
        const rawStem = cleaned.slice(0, lastDot).replace(/[.\s]+$/g, '');
        const maxStemLen = maxLen - extWithDot.length;
        const safeStem = rawStem.slice(0, maxStemLen).replace(/[.\s]+$/g, '');
        if (safeStem) {
          return `${safeStem}${extWithDot}`;
        }
      }
    }
  }

  const truncated = cleaned.slice(0, maxLen).replace(/[.\s]+$/g, '');
  return truncated || fallback;
}

/** 将字节数格式化为人类可读体积 */
export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return '0 B';
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

/** 将秒数格式化为紧凑时长标签（如 4.5s、1:15） */
export function formatDuration(sec?: number): string {
  if (sec === undefined || !Number.isFinite(sec) || sec <= 0) return '';
  if (sec < 60) return `${sec.toFixed(1)}s`;
  const totalSec = Math.round(sec);
  const mins = Math.floor(totalSec / 60);
  const rem = totalSec % 60;
  return `${mins}:${String(rem).padStart(2, '0')}`;
}

/** 生成 Flow / Flow Music 下载自动归类相对路径（位于浏览器默认下载目录下） */
export function buildDownloadSubpath(
  project: string,
  toolId: string,
  originalFilename: string,
  now: Date = new Date()
): string {
  const safeProject = sanitizePathSegment(project, '默认项目');
  const safeTool = sanitizePathSegment(toolId, 'ai-tool');
  const safeFile = sanitizeFilenamePreserveExt(originalFilename, 'output.bin', 110);

  const pad = (n: number) => String(n).padStart(2, '0');
  const stamp = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(
    now.getHours()
  )}${pad(now.getMinutes())}${pad(now.getSeconds())}`;

  return `GoogleAIWorkspace/${safeProject}/${safeTool}-${stamp}-${safeFile}`;
}

/** 根据草稿首行语义自动生成默认归档文件名 */
export function buildDefaultArchiveFilename(
  draft: string,
  activeToolId?: ToolId | null,
  now: Date = new Date()
): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  const timeStamp = `${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
  const fullStamp = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(
    now.getDate()
  )}-${timeStamp}`;

  const firstLine =
    draft
      .split(/\r?\n/)
      .map((l) => l.trim())
      .find(Boolean) ?? '';
  const stripped = firstLine.replace(/^[#>*\-\s\d.、]+/, '').slice(0, 24);
  const safeSnippet = sanitizePathSegment(stripped, '__EMPTY__');

  if (safeSnippet !== '__EMPTY__' && /[\p{L}\p{N}]/u.test(safeSnippet)) {
    return `${safeSnippet}-${timeStamp}.md`;
  }

  const safeTool = sanitizePathSegment(activeToolId || 'prompt', 'prompt');
  return `${safeTool}-${fullStamp}.md`;
}

/** 从指定项目的素材列表中移出条目（不删除磁盘文件，去重并保持顺序） */
export function hideProjectMedia(
  map: Record<string, string[]>,
  project: string,
  filename: string
): Record<string, string[]> {
  const cleanProject = project.trim();
  const cleanName = filename.trim();
  if (!cleanProject || !cleanName) return map;
  const prev = Array.isArray(map[cleanProject]) ? map[cleanProject] : [];
  if (prev.includes(cleanName)) return map;
  return {
    ...map,
    [cleanProject]: [...prev, cleanName]
  };
}

/** 恢复指定项目被移出列表的单个或全部素材 */
export function restoreProjectMedia(
  map: Record<string, string[]>,
  project: string,
  filename?: string
): Record<string, string[]> {
  const cleanProject = project.trim();
  if (!cleanProject || !(cleanProject in map)) return map;
  const prev = Array.isArray(map[cleanProject]) ? map[cleanProject] : [];
  if (filename === undefined) {
    const next = { ...map };
    delete next[cleanProject];
    return next;
  }
  const cleanName = filename.trim();
  if (!cleanName || !prev.includes(cleanName)) return map;
  const filtered = prev.filter((name) => name !== cleanName);
  const next = { ...map };
  if (filtered.length === 0) {
    delete next[cleanProject];
  } else {
    next[cleanProject] = filtered;
  }
  return next;
}

/** 按项目隐藏清单将媒体列表拆分为当前可见与已移出两部分（自动忽略磁盘上已不存在的历史条目） */
export function partitionVisibleProjectMedia(
  media: ProjectMediaEntry[],
  hiddenFilenames?: string[]
): { visible: ProjectMediaEntry[]; hidden: ProjectMediaEntry[] } {
  if (!Array.isArray(hiddenFilenames) || hiddenFilenames.length === 0) {
    return { visible: media, hidden: [] };
  }
  const hiddenSet = new Set(hiddenFilenames);
  const visible: ProjectMediaEntry[] = [];
  const hidden: ProjectMediaEntry[] = [];
  for (const entry of media) {
    if (hiddenSet.has(entry.filename)) {
      hidden.push(entry);
    } else {
      visible.push(entry);
    }
  }
  return { visible, hidden };
}
