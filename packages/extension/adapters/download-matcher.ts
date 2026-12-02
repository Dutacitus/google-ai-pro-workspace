export type MediaToolId = 'flow' | 'flowmusic' | 'whisk' | 'aistudio' | 'notebooklm' | 'gemini';

export const FLOW_DOWNLOAD_PREFIXES = [
  'https://flow.google.com',
  'https://flow.google',
  'https://labs.google/fx/tools/flow'
];

export const FLOW_MUSIC_DOWNLOAD_PREFIXES = [
  'https://www.flowmusic.app',
  'https://flowmusic.app',
  'https://flowmusic.google',
  'https://flowmusic.google.com',
  'https://labs.google/fx/tools/music-fx'
];

export const WHISK_DOWNLOAD_PREFIXES = [
  'https://labs.google/fx/tools/whisk',
  'https://whisk.google'
];

export const AISTUDIO_DOWNLOAD_PREFIXES = [
  'https://aistudio.google.com',
  'https://makersuite.google.com'
];

export const NOTEBOOKLM_DOWNLOAD_PREFIXES = [
  'https://notebooklm.google.com',
  'https://notebook.google.com'
];

export const GEMINI_DOWNLOAD_PREFIXES = ['https://gemini.google.com'];

export const GOOGLE_STORAGE_RE =
  /^https:\/\/(?:storage\.googleapis\.com|storage\.cloud\.google\.com|[^/]+\.googleusercontent\.com)\//i;

export const MEDIA_EXT_RE =
  /\.(mp4|webm|mov|m4v|mp3|wav|m4a|ogg|aac|flac|png|jpe?g|webp|gif)$/i;

export const AUDIO_EXT_RE = /\.(mp3|wav|m4a|ogg|aac|flac)$/i;
export const IMAGE_EXT_RE = /\.(png|jpe?g|webp|gif)$/i;

export interface DownloadCandidate {
  url?: string;
  finalUrl?: string;
  referrer?: string;
  filename?: string;
  mime?: string;
}

export function isMediaDownloadItem(item: Pick<DownloadCandidate, 'filename' | 'mime'>): boolean {
  const filename = (item.filename || '').trim();
  if (filename && MEDIA_EXT_RE.test(filename)) {
    return true;
  }

  const mime = (item.mime || '').trim().toLowerCase();
  if (mime.startsWith('video/') || mime.startsWith('audio/') || mime.startsWith('image/')) {
    return true;
  }

  if (mime === 'application/octet-stream') {
    const base = filename.replace(/\\/g, '/').split('/').pop() || '';
    const hasExplicitExt = /\.[a-z0-9]{1,10}$/i.test(base);
    return !hasExplicitExt;
  }

  return false;
}

export function matchPrefixesByUrl(rawUrl: string): MediaToolId | null {
  const clean = rawUrl.replace(/^blob:/i, '');
  if (FLOW_DOWNLOAD_PREFIXES.some((p) => clean.startsWith(p))) return 'flow';
  if (FLOW_MUSIC_DOWNLOAD_PREFIXES.some((p) => clean.startsWith(p))) return 'flowmusic';
  if (WHISK_DOWNLOAD_PREFIXES.some((p) => clean.startsWith(p))) return 'whisk';
  if (AISTUDIO_DOWNLOAD_PREFIXES.some((p) => clean.startsWith(p))) return 'aistudio';
  if (NOTEBOOKLM_DOWNLOAD_PREFIXES.some((p) => clean.startsWith(p))) return 'notebooklm';
  if (GEMINI_DOWNLOAD_PREFIXES.some((p) => clean.startsWith(p))) return 'gemini';
  return null;
}

function isMediaMatchAllowed(tool: MediaToolId, item: DownloadCandidate): boolean {
  if (tool === 'flow' || tool === 'flowmusic') {
    return true;
  }
  return isMediaDownloadItem(item);
}

export function detectMediaDownloadSync(item: DownloadCandidate): MediaToolId | null {
  const candidates = [item.url, item.finalUrl, item.referrer].filter(Boolean) as string[];
  for (const candidate of candidates) {
    const matched = matchPrefixesByUrl(candidate);
    if (matched && isMediaMatchAllowed(matched, item)) {
      return matched;
    }
  }
  return null;
}

export function mayBeFlowSignedDownload(item: DownloadCandidate): boolean {
  if (!isMediaDownloadItem(item)) return false;
  const candidates = [item.url, item.finalUrl, item.referrer].filter(Boolean) as string[];
  return candidates.some((c) => GOOGLE_STORAGE_RE.test(c.replace(/^blob:/i, '')));
}

export function inferMediaToolFromTabs(
  item: Pick<DownloadCandidate, 'mime' | 'filename'>,
  activeTab: { url?: string } | undefined,
  allTabs: Array<{ url?: string }>
): MediaToolId | null {
  if (activeTab?.url) {
    const activeMatched = matchPrefixesByUrl(activeTab.url);
    if (
      activeMatched &&
      activeMatched !== 'gemini' &&
      isMediaMatchAllowed(activeMatched, item)
    ) {
      return activeMatched;
    }
  }

  const isAudio =
    Boolean(item.mime?.toLowerCase().startsWith('audio/')) ||
    AUDIO_EXT_RE.test(item.filename || '');
  const isImage =
    Boolean(item.mime?.toLowerCase().startsWith('image/')) ||
    IMAGE_EXT_RE.test(item.filename || '');

  const flowMusicTab = allTabs.find((t) => t.url && matchPrefixesByUrl(t.url) === 'flowmusic');
  const flowTab = allTabs.find((t) => t.url && matchPrefixesByUrl(t.url) === 'flow');
  const whiskTab = allTabs.find((t) => t.url && matchPrefixesByUrl(t.url) === 'whisk');
  const aistudioTab = allTabs.find((t) => t.url && matchPrefixesByUrl(t.url) === 'aistudio');
  const notebooklmTab = allTabs.find((t) => t.url && matchPrefixesByUrl(t.url) === 'notebooklm');
  const geminiTab = allTabs.find((t) => t.url && matchPrefixesByUrl(t.url) === 'gemini');

  if (isAudio) {
    if (flowMusicTab) return 'flowmusic';
    if (aistudioTab && isMediaDownloadItem(item)) return 'aistudio';
    if (notebooklmTab && isMediaDownloadItem(item)) return 'notebooklm';
    if (flowTab) return 'flow';
  }

  if (isImage) {
    if (whiskTab && isMediaDownloadItem(item)) return 'whisk';
    if (flowTab) return 'flow';
    if (geminiTab && isMediaDownloadItem(item)) return 'gemini';
  }

  if (flowTab) return 'flow';
  if (flowMusicTab) return 'flowmusic';
  if (whiskTab && isMediaDownloadItem(item)) return 'whisk';
  if (aistudioTab && isMediaDownloadItem(item)) return 'aistudio';
  if (notebooklmTab && isMediaDownloadItem(item)) return 'notebooklm';
  if (geminiTab && isMediaDownloadItem(item)) return 'gemini';
  return null;
}

export function extractProjectFromDownloadPath(filePath: string): string | undefined {
  const normalized = filePath.replace(/\\/g, '/');
  const marker = '/GoogleAIWorkspace/';
  const idx = normalized.indexOf(marker);
  if (idx < 0) return undefined;
  const rest = normalized.slice(idx + marker.length);
  const seg = rest.split('/')[0]?.trim();
  return seg || undefined;
}
