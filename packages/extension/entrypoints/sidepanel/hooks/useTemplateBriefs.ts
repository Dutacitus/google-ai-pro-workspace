import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  BriefPreset,
  buildGeminiTranslatePrompt,
  DirectPromptLang,
  inferTemplateMediaType,
  inferTemplateOutputLang,
  mergeDefaultTemplates,
  mergeImportedTemplates,
  PromptTemplate,
  sanitizeBriefByProject,
  sanitizeBriefPresets,
  sanitizeStandaloneTemplates,
  sanitizeTemplateBrief,
  sanitizeTemplateBriefExtras,
  SanitizedBackupUpdates,
  TemplateBrief,
  TemplateBriefExtras,
  TemplateCategory,
  TemplateMediaType,
  ToolId
} from '@workspace/shared';

type TemplatesCatalogModule = typeof import('@workspace/shared/templates');
type TemplatesCatalogLoader = () => Promise<TemplatesCatalogModule>;

let catalogLoader: TemplatesCatalogLoader = () => import('@workspace/shared/templates');
let cachedTemplatesCatalogPromise: Promise<TemplatesCatalogModule> | null = null;

function loadDefaultTemplatesCatalog(): Promise<TemplatesCatalogModule> {
  if (!cachedTemplatesCatalogPromise) {
    cachedTemplatesCatalogPromise = catalogLoader().catch((err) => {
      cachedTemplatesCatalogPromise = null;
      throw err;
    });
  }
  return cachedTemplatesCatalogPromise;
}

/** 仅用于单元测试注入/重置模板库延迟加载器 */
export function __setTemplatesCatalogLoaderForTest(loader?: TemplatesCatalogLoader): void {
  catalogLoader = loader ?? (() => import('@workspace/shared/templates'));
  cachedTemplatesCatalogPromise = null;
}

function extractBriefExtras(brief: TemplateBrief): TemplateBriefExtras {
  const extras: TemplateBriefExtras = {};
  if (brief.subject?.trim()) extras.subject = brief.subject;
  if (brief.scene?.trim()) extras.scene = brief.scene;
  if (brief.mood?.trim()) extras.mood = brief.mood;
  if (brief.avoid?.trim()) extras.avoid = brief.avoid;
  if (brief.aspectRatio) extras.aspectRatio = brief.aspectRatio;
  if (typeof brief.shotCount === 'number' && brief.shotCount >= 2) {
    extras.shotCount = brief.shotCount;
  }
  return extras;
}

function downloadJsonFile(filename: string, payload: unknown): void {
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

interface UseTemplateBriefsOptions {
  currentProject: string;
  currentProjectRef: React.MutableRefObject<string>;
  directPromptLang: DirectPromptLang;
  setDraft: (text: string) => void;
  setActiveTab: (tab: 'workspace' | 'storyboard' | 'archives' | 'settings') => void;
  dispatchTextTo: (
    targetToolId: ToolId,
    text: string,
    opts?: { markStoryboardId?: string; autoSubmit?: boolean }
  ) => Promise<unknown>;
  showToast: (msg: string, isError?: boolean, action?: { label: string; onClick: () => void }) => void;
}

export function useTemplateBriefs({
  currentProject,
  currentProjectRef,
  directPromptLang,
  setDraft,
  setActiveTab,
  dispatchTextTo,
  showToast
}: UseTemplateBriefsOptions) {
  const directPromptLangRef = useRef(directPromptLang);
  directPromptLangRef.current = directPromptLang;
  const [templates, setTemplates] = useState<PromptTemplate[]>([]);
  const [isLoadingTemplates, setIsLoadingTemplates] = useState(false);
  const [pinnedTemplateIds, setPinnedTemplateIds] = useState<string[]>([]);
  const [briefByProject, setBriefByProject] = useState<Record<string, TemplateBrief>>({});
  const [briefPresets, setBriefPresets] = useState<BriefPreset[]>([]);

  const isMountedRef = useRef(true);
  const hydrateSeqRef = useRef(0);
  const hasLocalTemplatesMutationRef = useRef(false);
  const templatesRef = useRef(templates);
  templatesRef.current = templates;
  const pinnedRef = useRef(pinnedTemplateIds);
  pinnedRef.current = pinnedTemplateIds;
  const briefByProjectRef = useRef(briefByProject);
  briefByProjectRef.current = briefByProject;
  const briefPresetsRef = useRef(briefPresets);
  briefPresetsRef.current = briefPresets;

  const briefDirtyRef = useRef(false);
  const briefSaveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const templateBrief = useMemo<TemplateBrief>(
    () => briefByProject[currentProject] ?? { topic: '' },
    [briefByProject, currentProject]
  );
  const templateBriefRef = useRef(templateBrief);
  templateBriefRef.current = templateBrief;

  const persistBriefSnapshot = useCallback((project: string, map: Record<string, TemplateBrief>) => {
    const active = map[project] ?? { topic: '' };
    try {
      chrome.storage.local.set({
        briefByProject: map,
        templateTopic: active.topic,
        templateStyle: active.style ?? '',
        templateBriefExtras: extractBriefExtras(active)
      });
    } catch {
      // 忽略退出期间存储写入失败
    }
  }, []);

  const flushTemplateBriefNow = useCallback(() => {
    if (briefSaveTimerRef.current) {
      clearTimeout(briefSaveTimerRef.current);
      briefSaveTimerRef.current = null;
    }
    if (!briefDirtyRef.current) return;
    briefDirtyRef.current = false;
    persistBriefSnapshot(currentProjectRef.current, briefByProjectRef.current);
  }, [currentProjectRef, persistBriefSnapshot]);

  useEffect(() => {
    isMountedRef.current = true;
    const onVisibilityChange = () => {
      if (document.visibilityState === 'hidden') flushTemplateBriefNow();
    };
    window.addEventListener('pagehide', flushTemplateBriefNow);
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      isMountedRef.current = false;
      window.removeEventListener('pagehide', flushTemplateBriefNow);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      flushTemplateBriefNow();
    };
  }, [flushTemplateBriefNow]);

  const hydrateTemplatesAndBriefs = useCallback(
    (res: Record<string, unknown>, resolvedProject: string) => {
      const storedTemplates = Array.isArray(res.promptTemplates)
        ? (res.promptTemplates as PromptTemplate[])
        : undefined;
      hasLocalTemplatesMutationRef.current = false;
      if (storedTemplates) {
        templatesRef.current = storedTemplates;
        setTemplates(storedTemplates);
      }
      const seq = ++hydrateSeqRef.current;
      setIsLoadingTemplates(true);
      void loadDefaultTemplatesCatalog()
        .then(({ DEFAULT_PROMPT_TEMPLATES, LEGACY_DEFAULT_TEMPLATE_CONTENTS }) => {
          if (!isMountedRef.current || hydrateSeqRef.current !== seq) return;
          const latestStored = hasLocalTemplatesMutationRef.current
            ? templatesRef.current
            : templatesRef.current.length > 0
            ? templatesRef.current
            : storedTemplates;
          const mergedTpls = mergeDefaultTemplates(
            latestStored,
            DEFAULT_PROMPT_TEMPLATES,
            LEGACY_DEFAULT_TEMPLATE_CONTENTS
          );
          templatesRef.current = mergedTpls.templates;
          setTemplates(mergedTpls.templates);
          setIsLoadingTemplates(false);
          if (mergedTpls.migrated) {
            chrome.storage.local.set({ promptTemplates: mergedTpls.templates });
          }
        })
        .catch(() => {
          if (!isMountedRef.current || hydrateSeqRef.current !== seq) return;
          setIsLoadingTemplates(false);
          showToast('内置模板加载失败，可点击「恢复默认」重试', true);
        });

      if (Array.isArray(res.pinnedTemplateIds)) {
        const cleanPinned = Array.from(
          new Set(
            res.pinnedTemplateIds
              .filter((id): id is string => typeof id === 'string' && id.trim().length > 0)
              .map((id) => id.trim())
          )
        );
        pinnedRef.current = cleanPinned;
        setPinnedTemplateIds(cleanPinned);
      }

      const nextByProject = sanitizeBriefByProject(res.briefByProject);
      const legacyTopic = typeof res.templateTopic === 'string' ? res.templateTopic : '';
      const legacyStyle = typeof res.templateStyle === 'string' ? res.templateStyle : '';
      const legacyExtras = sanitizeTemplateBriefExtras(res.templateBriefExtras);
      const hasLegacyData = Boolean(
        legacyTopic || legacyStyle.trim() || Object.keys(legacyExtras).length > 0
      );

      if (!nextByProject[resolvedProject] && hasLegacyData) {
        nextByProject[resolvedProject] = {
          topic: legacyTopic,
          ...(legacyStyle.trim() ? { style: legacyStyle } : {}),
          ...legacyExtras
        };
        chrome.storage.local.set({ briefByProject: nextByProject });
      }

      briefByProjectRef.current = nextByProject;
      setBriefByProject(nextByProject);

      const presets = sanitizeBriefPresets(res.briefPresets);
      briefPresetsRef.current = presets;
      setBriefPresets(presets);
    },
    [showToast]
  );

  useEffect(() => {
    const onStorageChange = (
      changes: Record<string, chrome.storage.StorageChange>,
      areaName?: string
    ) => {
      if (areaName && areaName !== 'local') return;
      if (Array.isArray(changes.promptTemplates?.newValue)) {
        hasLocalTemplatesMutationRef.current = true;
        const next = changes.promptTemplates.newValue as PromptTemplate[];
        templatesRef.current = next;
        setTemplates(next);
      }
      if (Array.isArray(changes.pinnedTemplateIds?.newValue)) {
        const clean = Array.from(
          new Set(
            changes.pinnedTemplateIds.newValue
              .filter((id): id is string => typeof id === 'string' && id.trim().length > 0)
              .map((id) => id.trim())
          )
        );
        pinnedRef.current = clean;
        setPinnedTemplateIds(clean);
      }
      if (Array.isArray(changes.briefPresets?.newValue)) {
        const clean = sanitizeBriefPresets(changes.briefPresets.newValue);
        briefPresetsRef.current = clean;
        setBriefPresets(clean);
      }
      if (!briefDirtyRef.current) {
        if (changes.briefByProject?.newValue) {
          const nextMap = sanitizeBriefByProject(changes.briefByProject.newValue);
          briefByProjectRef.current = nextMap;
          setBriefByProject(nextMap);
        } else if (
          changes.templateTopic ||
          changes.templateStyle ||
          changes.templateBriefExtras
        ) {
          const proj = currentProjectRef.current;
          const prev = briefByProjectRef.current[proj] ?? { topic: '' };
          const nextTopic =
            typeof changes.templateTopic?.newValue === 'string'
              ? changes.templateTopic.newValue
              : prev.topic;
          const nextStyleRaw =
            typeof changes.templateStyle?.newValue === 'string'
              ? changes.templateStyle.newValue
              : prev.style;
          const nextExtras = changes.templateBriefExtras
            ? sanitizeTemplateBriefExtras(changes.templateBriefExtras.newValue)
            : extractBriefExtras(prev);
          const nextBrief: TemplateBrief = {
            topic: nextTopic,
            ...(nextStyleRaw?.trim() ? { style: nextStyleRaw } : {}),
            ...nextExtras
          };
          const nextMap = { ...briefByProjectRef.current, [proj]: nextBrief };
          briefByProjectRef.current = nextMap;
          setBriefByProject(nextMap);
        }
      }
    };
    chrome.storage.onChanged.addListener(onStorageChange);
    return () => chrome.storage.onChanged.removeListener(onStorageChange);
  }, [currentProjectRef]);

  const handleUpdateTemplateBrief = useCallback(
    (patch: Partial<TemplateBrief>) => {
      const proj = currentProjectRef.current;
      const cur = briefByProjectRef.current[proj] ?? { topic: '' };
      const next: TemplateBrief = { ...cur };

      if ('topic' in patch && typeof patch.topic === 'string') {
        next.topic = patch.topic;
      }
      if ('style' in patch) {
        if (patch.style?.trim()) next.style = patch.style;
        else delete next.style;
      }
      if ('subject' in patch) {
        if (patch.subject?.trim()) next.subject = patch.subject;
        else delete next.subject;
      }
      if ('scene' in patch) {
        if (patch.scene?.trim()) next.scene = patch.scene;
        else delete next.scene;
      }
      if ('mood' in patch) {
        if (patch.mood?.trim()) next.mood = patch.mood;
        else delete next.mood;
      }
      if ('avoid' in patch) {
        if (patch.avoid?.trim()) next.avoid = patch.avoid;
        else delete next.avoid;
      }
      if ('aspectRatio' in patch) {
        if (patch.aspectRatio) next.aspectRatio = patch.aspectRatio;
        else delete next.aspectRatio;
      }
      if ('shotCount' in patch) {
        if (
          typeof patch.shotCount === 'number' &&
          Number.isFinite(patch.shotCount) &&
          patch.shotCount >= 2
        ) {
          next.shotCount = Math.min(20, Math.round(patch.shotCount));
        } else {
          delete next.shotCount;
        }
      }

      const nextMap = { ...briefByProjectRef.current, [proj]: next };
      briefByProjectRef.current = nextMap;
      setBriefByProject(nextMap);

      briefDirtyRef.current = true;
      if (briefSaveTimerRef.current) clearTimeout(briefSaveTimerRef.current);
      briefSaveTimerRef.current = setTimeout(() => {
        briefDirtyRef.current = false;
        briefSaveTimerRef.current = null;
        persistBriefSnapshot(currentProjectRef.current, briefByProjectRef.current);
      }, 300);
    },
    [currentProjectRef, persistBriefSnapshot]
  );

  const handleResetBriefExtras = useCallback(() => {
    const proj = currentProjectRef.current;
    const cur = briefByProjectRef.current[proj] ?? { topic: '' };
    const next: TemplateBrief = {
      topic: cur.topic,
      ...(cur.style?.trim() ? { style: cur.style } : {})
    };
    const nextMap = { ...briefByProjectRef.current, [proj]: next };
    briefByProjectRef.current = nextMap;
    setBriefByProject(nextMap);
    if (briefSaveTimerRef.current) {
      clearTimeout(briefSaveTimerRef.current);
      briefSaveTimerRef.current = null;
    }
    briefDirtyRef.current = false;
    persistBriefSnapshot(proj, nextMap);
    showToast('已重置创作细化参数');
  }, [currentProjectRef, persistBriefSnapshot, showToast]);

  const handleSaveBriefPreset = useCallback(
    (rawName: string) => {
      flushTemplateBriefNow();
      const name = rawName.trim().slice(0, 60);
      if (!name) {
        showToast('请输入简报方案名称', true);
        return;
      }
      const proj = currentProjectRef.current;
      const curBrief = briefByProjectRef.current[proj] ?? { topic: '' };
      const cleanBrief = sanitizeTemplateBrief(curBrief) ?? { topic: '' };
      const existing = briefPresetsRef.current.find((p) => p.name === name);
      const nextPreset: BriefPreset = {
        id: existing?.id ?? `preset-${Date.now()}`,
        name,
        brief: cleanBrief,
        updatedAt: Date.now()
      };
      const rest = briefPresetsRef.current.filter((p) => p.id !== nextPreset.id);
      const next = [nextPreset, ...rest].slice(0, 50);
      briefPresetsRef.current = next;
      setBriefPresets(next);
      chrome.storage.local.set({ briefPresets: next });
      showToast(`已保存简报方案「${name}」`);
    },
    [currentProjectRef, flushTemplateBriefNow, showToast]
  );

  const handleApplyBriefPreset = useCallback(
    (presetId: string) => {
      const found = briefPresetsRef.current.find((p) => p.id === presetId);
      if (!found) return;
      const proj = currentProjectRef.current;
      const applied = sanitizeTemplateBrief(found.brief) ?? { topic: '' };
      const nextMap = { ...briefByProjectRef.current, [proj]: applied };
      briefByProjectRef.current = nextMap;
      setBriefByProject(nextMap);
      if (briefSaveTimerRef.current) {
        clearTimeout(briefSaveTimerRef.current);
        briefSaveTimerRef.current = null;
      }
      briefDirtyRef.current = false;
      persistBriefSnapshot(proj, nextMap);
      showToast(`已套用简报方案「${found.name}」`);
    },
    [currentProjectRef, persistBriefSnapshot, showToast]
  );

  const handleDeleteBriefPreset = useCallback(
    (presetId: string) => {
      const next = briefPresetsRef.current.filter((p) => p.id !== presetId);
      briefPresetsRef.current = next;
      setBriefPresets(next);
      chrome.storage.local.set({ briefPresets: next });
      showToast('已删除简报方案');
    },
    [showToast]
  );

  const syncBriefOnProjectSwitch = useCallback(
    (oldProject: string, nextProject: string) => {
      if (oldProject !== nextProject) {
        flushTemplateBriefNow();
      }
      persistBriefSnapshot(nextProject, briefByProjectRef.current);
    },
    [flushTemplateBriefNow, persistBriefSnapshot]
  );

  const handleApplyTemplateToDraft = useCallback(
    (renderedText: string) => {
      setDraft(renderedText);
      chrome.storage.local.set({ draftPrompt: renderedText });
      setActiveTab('workspace');
      showToast('已填入中转站');
    },
    [setDraft, setActiveTab, showToast]
  );

  const handleAddTemplate = useCallback(
    (
      name: string,
      content: string,
      targetToolId?: ToolId,
      category?: TemplateCategory,
      description?: string,
      outputLang?: 'zh' | 'en',
      mediaType?: TemplateMediaType
    ) => {
      const cleanDesc = description?.trim();
      const resolvedOutputLang =
        outputLang ?? inferTemplateOutputLang(targetToolId, directPromptLangRef.current);
      const resolvedMediaType =
        mediaType ?? inferTemplateMediaType({ category, targetToolId });
      const next: PromptTemplate[] = [
        ...templatesRef.current,
        {
          id: `custom-tpl-${Date.now()}`,
          name,
          content,
          targetToolId,
          mediaType: resolvedMediaType,
          outputLang: resolvedOutputLang,
          ...(category ? { category } : {}),
          ...(cleanDesc ? { description: cleanDesc } : {})
        }
      ];
      hasLocalTemplatesMutationRef.current = true;
      templatesRef.current = next;
      setTemplates(next);
      chrome.storage.local.set({ promptTemplates: next });
      showToast('模板已保存');
    },
    [showToast]
  );

  const handleUpdateTemplate = useCallback(
    (
      id: string,
      name: string,
      content: string,
      targetToolId?: ToolId,
      category?: TemplateCategory,
      description?: string,
      outputLang?: 'zh' | 'en',
      mediaType?: TemplateMediaType,
      enContent?: string
    ) => {
      const cleanDesc = description?.trim();
      const cleanEnContent = enContent?.trim();
      const resolvedOutputLang =
        outputLang ?? inferTemplateOutputLang(targetToolId, directPromptLangRef.current);
      const resolvedMediaType =
        mediaType ?? inferTemplateMediaType({ category, targetToolId });
      const next = templatesRef.current.map((t) =>
        t.id === id
          ? {
              ...t,
              name,
              content,
              ...(cleanEnContent ? { enContent: cleanEnContent } : {}),
              targetToolId,
              mediaType: resolvedMediaType,
              category,
              outputLang: resolvedOutputLang,
              description: cleanDesc || undefined
            }
          : t
      );
      hasLocalTemplatesMutationRef.current = true;
      templatesRef.current = next;
      setTemplates(next);
      chrome.storage.local.set({ promptTemplates: next });
      showToast('模板已更新');
    },
    [showToast]
  );

  const handleDeleteTemplate = useCallback((id: string) => {
    const next = templatesRef.current.filter((t) => t.id !== id);
    hasLocalTemplatesMutationRef.current = true;
    templatesRef.current = next;
    setTemplates(next);
    const nextPinned = pinnedRef.current.filter((pid) => pid !== id);
    if (nextPinned.length !== pinnedRef.current.length) {
      pinnedRef.current = nextPinned;
      setPinnedTemplateIds(nextPinned);
      chrome.storage.local.set({ promptTemplates: next, pinnedTemplateIds: nextPinned });
    } else {
      chrome.storage.local.set({ promptTemplates: next });
    }
  }, []);

  const handleResetDefaultTemplates = useCallback(async () => {
    try {
      const { DEFAULT_PROMPT_TEMPLATES } = await loadDefaultTemplatesCatalog();
      if (!isMountedRef.current) return;
      hasLocalTemplatesMutationRef.current = true;
      hydrateSeqRef.current += 1;
      setIsLoadingTemplates(false);
      const customOnly = templatesRef.current.filter((t) => !t.id.startsWith('tpl-'));
      const next = [...DEFAULT_PROMPT_TEMPLATES, ...customOnly];
      templatesRef.current = next;
      setTemplates(next);
      chrome.storage.local.set({ promptTemplates: next });
      showToast('已恢复内置默认模板');
    } catch {
      if (!isMountedRef.current) return;
      showToast('恢复内置默认模板失败，请重试', true);
    }
  }, [showToast]);

  const handleTogglePinTemplate = useCallback((id: string) => {
    const exists = pinnedRef.current.includes(id);
    const next = exists
      ? pinnedRef.current.filter((pid) => pid !== id)
      : [id, ...pinnedRef.current];
    pinnedRef.current = next;
    setPinnedTemplateIds(next);
    chrome.storage.local.set({ pinnedTemplateIds: next });
  }, []);

  const handleCopyTemplateText = useCallback(
    async (text: string) => {
      if (!text.trim()) return;
      try {
        await navigator.clipboard.writeText(text);
        showToast('已复制提示词');
      } catch {
        showToast('剪贴板写入失败，请手动复制', true);
      }
    },
    [showToast]
  );

  const handleTranslateBriefWithGemini = useCallback(
    (tpl: PromptTemplate, renderedText: string, autoSubmit?: boolean) => {
      flushTemplateBriefNow();
      const activeBrief = briefByProjectRef.current[currentProjectRef.current] ?? { topic: '' };
      const prompt = buildGeminiTranslatePrompt(
        activeBrief,
        tpl.targetToolId,
        renderedText,
        inferTemplateMediaType(tpl)
      );
      setDraft(prompt);
      chrome.storage.local.set({ draftPrompt: prompt });
      void dispatchTextTo('gemini', prompt, { autoSubmit });
    },
    [currentProjectRef, dispatchTextTo, flushTemplateBriefNow, setDraft]
  );

  const handleExportTemplates = useCallback(() => {
    const customOnly = templatesRef.current.filter((t) => !t.id.startsWith('tpl-'));
    const targetList = customOnly.length > 0 ? customOnly : templatesRef.current;
    downloadJsonFile(
      `google-ai-workspace-templates-${new Date().toISOString().slice(0, 10)}.json`,
      {
        kind: 'gaw-templates',
        version: 1,
        exportedAt: new Date().toISOString(),
        templates: targetList
      }
    );
    showToast(
      customOnly.length > 0
        ? `已导出 ${customOnly.length} 个自定义模板 JSON`
        : `暂无自建模板，已导出全部 ${targetList.length} 个模板 JSON`
    );
  }, [showToast]);

  const handleImportTemplates = useCallback(
    (jsonText: string) => {
      try {
        const parsed = JSON.parse(jsonText) as unknown;
        const imported = sanitizeStandaloneTemplates(parsed);
        if (!imported) {
          showToast('模板 JSON 格式无效（需包含有效模板数组）', true);
          return;
        }
        const merged = mergeImportedTemplates(templatesRef.current, imported);
        hasLocalTemplatesMutationRef.current = true;
        templatesRef.current = merged.templates;
        setTemplates(merged.templates);
        Promise.resolve(chrome.storage.local.set({ promptTemplates: merged.templates })).catch(() => {
          showToast('模板写入本地存储失败（可能超出 10MB 配额）', true);
        });
        showToast(`已导入模板：新增 ${merged.added} 个，更新 ${merged.updated} 个`);
      } catch {
        showToast('解析模板 JSON 失败，请检查文件内容', true);
      }
    },
    [showToast]
  );

  const applyBackupTemplateUpdates = useCallback(
    (updates: SanitizedBackupUpdates) => {
      if (updates.promptTemplates) {
        hasLocalTemplatesMutationRef.current = true;
        templatesRef.current = updates.promptTemplates;
        setTemplates(updates.promptTemplates);
      }
      if (updates.pinnedTemplateIds) {
        pinnedRef.current = updates.pinnedTemplateIds;
        setPinnedTemplateIds(updates.pinnedTemplateIds);
      }
      if (updates.briefPresets) {
        briefPresetsRef.current = updates.briefPresets;
        setBriefPresets(updates.briefPresets);
      }

      const proj = currentProjectRef.current;
      let nextByProject = updates.briefByProject
        ? { ...updates.briefByProject }
        : { ...briefByProjectRef.current };

      if (
        updates.templateTopic !== undefined ||
        updates.templateStyle !== undefined ||
        updates.templateBriefExtras !== undefined
      ) {
        const prevProjBrief = nextByProject[proj] ?? { topic: '' };
        nextByProject = {
          ...nextByProject,
          [proj]: {
            topic: updates.templateTopic ?? prevProjBrief.topic,
            ...((updates.templateStyle ?? prevProjBrief.style)?.trim()
              ? { style: updates.templateStyle ?? prevProjBrief.style }
              : {}),
            ...(updates.templateBriefExtras ?? extractBriefExtras(prevProjBrief))
          }
        };
      }
      if (
        updates.briefByProject ||
        updates.templateTopic !== undefined ||
        updates.templateStyle !== undefined ||
        updates.templateBriefExtras !== undefined
      ) {
        if (briefSaveTimerRef.current) {
          clearTimeout(briefSaveTimerRef.current);
          briefSaveTimerRef.current = null;
        }
        briefDirtyRef.current = false;
        briefByProjectRef.current = nextByProject;
        setBriefByProject(nextByProject);
        updates.briefByProject = nextByProject;
      }
    },
    [currentProjectRef]
  );

  const getExportTemplateState = useCallback(() => {
    flushTemplateBriefNow();
    const active = briefByProjectRef.current[currentProjectRef.current] ?? { topic: '' };
    return {
      templates: templatesRef.current,
      pinnedTemplateIds: pinnedRef.current,
      templateTopic: active.topic,
      templateStyle: active.style ?? '',
      templateBriefExtras: extractBriefExtras(active),
      briefByProject: briefByProjectRef.current,
      briefPresets: briefPresetsRef.current
    };
  }, [currentProjectRef, flushTemplateBriefNow]);

  return {
    templates,
    isLoadingTemplates,
    pinnedTemplateIds,
    briefByProject,
    briefPresets,
    templateBrief,
    templateBriefRef,
    hydrateTemplatesAndBriefs,
    flushTemplateBriefNow,
    syncBriefOnProjectSwitch,
    handleUpdateTemplateBrief,
    handleResetBriefExtras,
    handleSaveBriefPreset,
    handleApplyBriefPreset,
    handleDeleteBriefPreset,
    handleApplyTemplateToDraft,
    handleAddTemplate,
    handleUpdateTemplate,
    handleDeleteTemplate,
    handleResetDefaultTemplates,
    handleTogglePinTemplate,
    handleCopyTemplateText,
    handleTranslateBriefWithGemini,
    handleExportTemplates,
    handleImportTemplates,
    applyBackupTemplateUpdates,
    getExportTemplateState
  };
}
