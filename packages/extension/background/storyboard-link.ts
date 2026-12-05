import { linkDownloadToStoryboard, StoryboardItem, storyboardItemLabels } from '@workspace/shared';

/** 生成结果归集完成后，回填到发出它的分镜上；返回该分镜的显示名 */
export function createStoryboardDownloadLinker(
  enqueueStorageOp: (task: () => Promise<void>) => Promise<void>
) {
  return async (download: {
    project: string;
    toolId: string;
    filename: string;
  }): Promise<string | undefined> => {
    let label: string | undefined;
    await enqueueStorageOp(async () => {
      const res = await chrome.storage.local.get(['storyboardByProject', 'currentProject']);
      const byProject =
        (res?.storyboardByProject as Record<string, StoryboardItem[]> | undefined) ?? {};
      const items = byProject[download.project];
      if (!Array.isArray(items)) return;
      const linked = linkDownloadToStoryboard(items, { ...download, at: Date.now() });
      if (!linked) return;
      label = storyboardItemLabels(linked.items)[linked.index];
      await chrome.storage.local.set({
        storyboardByProject: { ...byProject, [download.project]: linked.items },
        ...(res.currentProject === download.project ? { storyboardItems: linked.items } : {})
      });
    });
    return label;
  };
}
