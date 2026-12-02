import { matchToolByUrl, ToolConfig } from '@workspace/shared';

export interface TabLike {
  id?: number;
  url?: string;
  active?: boolean;
  windowId?: number;
}

/** 评估标签页匹配工具工作区的优先级，优先选择已进入创作项目的标签页而非首页 */
export function scoreToolTab(
  target: ToolConfig,
  tab: TabLike,
  inCurrentWindow: boolean
): number {
  let score = 0;

  if (tab.url) {
    try {
      const pathname = new URL(tab.url).pathname || '/';
      if (target.id === 'flow' && pathname.includes('/project/')) {
        score += 100;
      } else if (target.id === 'notebooklm' && pathname.includes('/notebook/')) {
        score += 100;
      } else if (
        target.id === 'aistudio' &&
        (pathname.includes('/prompts/') ||
          pathname.includes('/generate-speech') ||
          pathname.includes('/app/'))
      ) {
        score += 50;
      } else if (target.id === 'gemini') {
        if (/^\/app\/.+/.test(pathname)) {
          score += 20;
        } else if (pathname.startsWith('/app')) {
          score += 10;
        }
      } else if (pathname.length > 1) {
        score += 10;
      }
    } catch {
      // 忽略异常 URL 解析
    }
  }

  if (tab.active && inCurrentWindow) {
    score += 50;
  } else if (inCurrentWindow) {
    score += 20;
  }

  return score;
}

/** 从当前窗口与全部窗口标签页中选出最合适的已打开工具标签页 */
export function pickBestToolTab<T extends TabLike>(
  target: ToolConfig,
  currentTabs: T[],
  allTabs: T[]
): T | undefined {
  const candidates: Array<{ tab: T; score: number }> = [];
  const seenIds = new Set<number>();
  const seenRefs = new Set<T>();

  const consider = (tab: T, inCurrentWindow: boolean) => {
    if (tab.id !== undefined) {
      if (seenIds.has(tab.id)) return;
      seenIds.add(tab.id);
    } else {
      if (seenRefs.has(tab)) return;
      seenRefs.add(tab);
    }

    if (!matchToolByUrl([target], tab.url)) return;
    candidates.push({
      tab,
      score: scoreToolTab(target, tab, inCurrentWindow)
    });
  };

  for (const tab of currentTabs) consider(tab, true);
  for (const tab of allTabs) consider(tab, false);

  if (candidates.length === 0) return undefined;

  let best = candidates[0];
  for (let i = 1; i < candidates.length; i++) {
    if (candidates[i].score > best.score) {
      best = candidates[i];
    }
  }
  return best.tab;
}
