import { StoryboardItem, ToolId } from './types';

const LINK_WINDOW_MS = 24 * 60 * 60 * 1000;
const FLOW_MEDIA_RE = /\.(mp4|webm|mov|m4v|png|jpe?g|webp|gif)$/i;
const MUSIC_MEDIA_RE = /\.(mp3|wav|m4a|ogg|aac|flac)$/i;

/** 回到未发送状态，只保留内容本身 */
export function resetStoryboardItem({ id, text, kind }: StoryboardItem): StoryboardItem {
  return { id, text, done: false, ...(kind ? { kind } : {}) };
}

export function markStoryboardSent(
  item: StoryboardItem,
  toolId: ToolId | undefined,
  now = Date.now()
): StoryboardItem {
  return {
    ...resetStoryboardItem(item),
    done: true,
    sentAt: now,
    ...(toolId ? { sentTool: toolId } : {})
  };
}

/** 队列里的显示名：画面分镜与配乐分开编号 */
export function storyboardItemLabels(items: StoryboardItem[]): string[] {
  const musicTotal = items.filter((s) => s.kind === 'music').length;
  let shot = 0;
  let music = 0;
  return items.map((item) => {
    if (item.kind !== 'music') return `分镜 #${++shot}`;
    music += 1;
    return musicTotal > 1 ? `配乐 #${music}` : '配乐';
  });
}

const nameWords = (filename: string) =>
  filename
    .toLowerCase()
    .replace(/\.[a-z0-9]+$/, '')
    .split(/[^a-z一-鿿]+/)
    .filter((w) => w.length >= 4 && !/^(?:flow|flowmusic|final)$/.test(w));

/**
 * 把刚归集的生成结果关联到发出它的分镜：优先文件名与提示词的词语重合，
 * 否则按发送先后。没有可关联的条目时返回 null。
 */
export function linkDownloadToStoryboard(
  items: StoryboardItem[],
  download: { toolId: string; filename: string; at: number }
): { items: StoryboardItem[]; index: number } | null {
  const pattern =
    download.toolId === 'flow' ? FLOW_MEDIA_RE : download.toolId === 'flowmusic' ? MUSIC_MEDIA_RE : null;
  if (!pattern?.test(download.filename)) return null;
  if (items.some((s) => s.downloadedFile === download.filename)) return null;
  const words = nameWords(download.filename);
  const ranked = items
    .map((item, index) => ({ item, index }))
    .filter(
      ({ item }) =>
        item.done &&
        !item.downloadedFile &&
        item.sentTool === download.toolId &&
        item.sentAt !== undefined &&
        download.at - item.sentAt < LINK_WINDOW_MS
    )
    .map((entry) => {
      const text = entry.item.text.toLowerCase();
      return { ...entry, score: words.filter((w) => text.includes(w)).length };
    })
    .sort((a, b) => b.score - a.score || a.item.sentAt! - b.item.sentAt!);
  const best = ranked[0];
  if (!best) return null;
  const next = items.map((s, i) =>
    i === best.index ? { ...s, downloadedFile: download.filename, downloadedAt: download.at } : s
  );
  return { items: next, index: best.index };
}
