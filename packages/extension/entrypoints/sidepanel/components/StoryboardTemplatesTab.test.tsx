// @vitest-environment happy-dom
import type { ComponentProps } from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_PROMPT_TEMPLATES,
  DEFAULT_TOOLS,
  PromptTemplate,
  TemplateBrief
} from '@workspace/shared';
import { StoryboardTemplatesTab } from './StoryboardTemplatesTab';

afterEach(() => {
  cleanup();
});

function createDefaultProps(
  overrides: Partial<ComponentProps<typeof StoryboardTemplatesTab>> = {}
): ComponentProps<typeof StoryboardTemplatesTab> {
  const brief: TemplateBrief = {
    topic: '',
    ...(overrides.templateBrief ?? {})
  };
  return {
    draft: '',
    templateBrief: brief,
    briefPresets: [],
    pinnedTemplateIds: [],
    storyboardItems: [],
    directPromptLang: 'zh',
    templates: DEFAULT_PROMPT_TEMPLATES.slice(0, 4),
    tools: DEFAULT_TOOLS,
    autoSubmitOnDispatch: false,
    isWorking: false,
    onDirectPromptLangChange: vi.fn(),
    onUpdateTemplateBrief: vi.fn(),
    onBriefBlur: vi.fn(),
    onResetBriefExtras: vi.fn(),
    onSaveBriefPreset: vi.fn(),
    onApplyBriefPreset: vi.fn(),
    onDeleteBriefPreset: vi.fn(),
    onTogglePinTemplate: vi.fn(),
    onCopyTemplateText: vi.fn(),
    onTranslateBriefWithGemini: vi.fn(),
    onExportTemplates: vi.fn(),
    onImportTemplates: vi.fn(),
    onWarnToast: vi.fn(),
    onSplitFromDraft: vi.fn(),
    onPolishQueueContinuity: vi.fn(),
    onGenerateBridgeShot: vi.fn(),
    onToggleStoryboardDone: vi.fn(),
    onUpdateStoryboardItem: vi.fn(),
    onMoveStoryboardItem: vi.fn(),
    onAddStoryboardItem: vi.fn(),
    onResetAllStoryboard: vi.fn(),
    onRemoveStoryboardItem: vi.fn(),
    onClearCompletedStoryboard: vi.fn(),
    onDispatchTextTo: vi.fn(),
    onApplyTemplateToDraft: vi.fn(),
    onAddTemplate: vi.fn(),
    onUpdateTemplate: vi.fn(),
    onDeleteTemplate: vi.fn(),
    onResetDefaultTemplates: vi.fn(),
    ...overrides
  };
}

describe('StoryboardTemplatesTab UI', () => {
  it('blocks direct dispatch on topic-requiring template when topic is empty', () => {
    const flowTpl: PromptTemplate = {
      id: 'tpl-flow-cinematic',
      name: 'Flow 测试运镜模板',
      content: 'Cinematic shot of {{主题}}',
      targetToolId: 'flow',
      category: 'flow',
      outputLang: 'en'
    };
    const onDispatchTextTo = vi.fn();
    const onWarnToast = vi.fn();

    render(
      <StoryboardTemplatesTab
        {...createDefaultProps({
          templates: [flowTpl],
          templateBrief: { topic: '   ' },
          onDispatchTextTo,
          onWarnToast
        })}
      />
    );

    const dispatchBtn = screen.getByRole('button', {
      name: '直发模板 Flow 测试运镜模板 到 Flow (图/视频)'
    });
    fireEvent.click(dispatchBtn);

    expect(onDispatchTextTo).not.toHaveBeenCalled();
    expect(onWarnToast).toHaveBeenCalledWith(expect.stringContaining('主题'));
  });

  it('toggles pin button aria-pressed and sorts pinned templates first', () => {
    const t1: PromptTemplate = {
      id: 'tpl-a',
      name: '模板 Alpha',
      content: 'Alpha {{主题}}',
      targetToolId: 'gemini'
    };
    const t2: PromptTemplate = {
      id: 'tpl-b',
      name: '模板 Beta',
      content: 'Beta {{主题}}',
      targetToolId: 'flow'
    };
    const onTogglePinTemplate = vi.fn();

    render(
      <StoryboardTemplatesTab
        {...createDefaultProps({
          templates: [t1, t2],
          pinnedTemplateIds: ['tpl-b'],
          onTogglePinTemplate
        })}
      />
    );

    const unpinBtn = screen.getByRole('button', { name: '取消收藏置顶模板 模板 Beta' });
    const pinBtn = screen.getByRole('button', { name: '收藏并置顶模板 模板 Alpha' });
    expect(unpinBtn.getAttribute('aria-pressed')).toBe('true');
    expect(pinBtn.getAttribute('aria-pressed')).toBe('false');

    // Sorted order: Beta (pinned) should appear before Alpha in DOM
    const pinButtons = screen.getAllByRole('button', {
      name: /(?:取消收藏置顶|收藏并置顶)模板/
    });
    expect(pinButtons).toHaveLength(2);
    expect(pinButtons[0].getAttribute('aria-label')).toContain('模板 Beta');

    fireEvent.click(pinBtn);
    expect(onTogglePinTemplate).toHaveBeenCalledWith('tpl-a');
  });

  it('supports multi-select avoid chips in the expanded brief drawer', () => {
    const onUpdateTemplateBrief = vi.fn();
    render(
      <StoryboardTemplatesTab
        {...createDefaultProps({
          templateBrief: { topic: '雨夜旅人', avoid: '无文字水印' },
          onUpdateTemplateBrief
        })}
      />
    );

    const drawerBtn = screen.getByRole('button', { name: /精准创作细化/ });
    fireEvent.click(drawerBtn);

    const noTextChip = screen.getByRole('button', { name: '无文字水印' });
    const noDeformChip = screen.getByRole('button', { name: '防人脸变形' });
    expect(noTextChip.getAttribute('aria-pressed')).toBe('true');
    expect(noDeformChip.getAttribute('aria-pressed')).toBe('false');

    fireEvent.click(noDeformChip);
    expect(onUpdateTemplateBrief).toHaveBeenCalledWith({
      avoid: '无文字水印、防人脸变形'
    });
  });

  it('inserts placeholders into custom template content textarea', () => {
    render(<StoryboardTemplatesTab {...createDefaultProps()} />);

    fireEvent.click(screen.getByRole('button', { name: '打开新增模板表单' }));
    const textarea = screen.getByLabelText('模板正文') as HTMLTextAreaElement;
    fireEvent.change(textarea, { target: { value: 'Prefix ' } });

    fireEvent.click(screen.getByRole('button', { name: '插入占位符 {{主题}}' }));
    expect(textarea.value).toContain('{{主题}}');

    fireEvent.click(
      screen.getByRole('button', { name: '插入占位符 {{#画幅}}，画幅 {{画幅}}{{/画幅}}' })
    );
    expect(textarea.value).toContain('{{#画幅}}');
  });

  it('defaults direct templates to pure Chinese with zero warning, and switches cleanly to EN mode', () => {
    const onDirectPromptLangChange = vi.fn();
    const keyframeTpl = DEFAULT_PROMPT_TEMPLATES.find((t) => t.id === 'tpl-flow-image-keyframe')!;
    const flowMusicCustom: PromptTemplate = {
      id: 'custom-tpl-music-1',
      name: '自建 Flow Music 配乐',
      content: '纯器乐配乐，主题「{{主题}}」，风格 {{风格}}',
      enContent: 'Instrumental soundtrack for {{主题}}, style {{风格}}',
      targetToolId: 'flowmusic'
    };
    const onTranslateBriefWithGemini = vi.fn();

    const { rerender } = render(
      <StoryboardTemplatesTab
        {...createDefaultProps({
          directPromptLang: 'zh',
          templates: [keyframeTpl, flowMusicCustom],
          templateBrief: { topic: '中式天宫场景', style: '电影写实' },
          onDirectPromptLangChange,
          onTranslateBriefWithGemini
        })}
      />
    );

    // Default Chinese mode: no EN badge on cards and no mixed-language warning box
    expect(screen.queryByText('EN', { selector: 'span.tpl-lang-badge' })).toBeNull();
    expect(screen.queryByRole('button', { name: '用 Gemini 将当前中文构想润色翻译为英文' })).toBeNull();
    expect(screen.getByText(/电影级高精度定妆关键帧静帧/)).toBeTruthy();

    // Switching top-bar toggle to EN calls callback
    fireEvent.click(screen.getByRole('radio', { name: 'EN' }));
    expect(onDirectPromptLangChange).toHaveBeenCalledWith('en');

    // Re-render in EN mode: switches both bilingual templates to EN, shows warning & 1-click Gemini EN button
    rerender(
      <StoryboardTemplatesTab
        {...createDefaultProps({
          directPromptLang: 'en',
          templates: [keyframeTpl, flowMusicCustom],
          templateBrief: { topic: '雨夜孤独快递员', style: '赛博霓虹' },
          onDirectPromptLangChange,
          onTranslateBriefWithGemini
        })}
      />
    );

    expect(screen.getAllByText('EN', { selector: 'span.tpl-lang-badge' })).toHaveLength(2);
    expect(screen.getByText(/Ultra-detailed cinematic reference keyframe still/)).toBeTruthy();
    expect(screen.getAllByText(/(高密度|良好|待补充)\s+\d+/).length).toBeGreaterThanOrEqual(2);

    const translateBtns = screen.getAllByRole('button', {
      name: '用 Gemini 将当前中文构想润色翻译为英文'
    });
    fireEvent.click(translateBtns[1]);
    expect(onTranslateBriefWithGemini).toHaveBeenCalledTimes(1);
    expect(onTranslateBriefWithGemini.mock.calls[0][0].id).toBe('custom-tpl-music-1');
  });

  it('saves, applies, and deletes named brief presets', () => {
    const onSaveBriefPreset = vi.fn();
    const onApplyBriefPreset = vi.fn();
    const onDeleteBriefPreset = vi.fn();

    render(
      <StoryboardTemplatesTab
        {...createDefaultProps({
          templateBrief: { topic: '赛博高架修车', style: '赛博霓虹' },
          briefPresets: [
            {
              id: 'preset-1',
              name: '赛博快递员',
              brief: { topic: '赛博快递员雨夜疾驰', style: '赛博霓虹' },
              updatedAt: 100
            }
          ],
          onSaveBriefPreset,
          onApplyBriefPreset,
          onDeleteBriefPreset
        })}
      />
    );

    fireEvent.click(screen.getByRole('button', { name: '套用简报方案 赛博快递员' }));
    expect(onApplyBriefPreset).toHaveBeenCalledWith('preset-1');

    fireEvent.click(screen.getByRole('button', { name: '删除简报方案 赛博快递员' }));
    expect(onDeleteBriefPreset).toHaveBeenCalledWith('preset-1');

    fireEvent.click(screen.getByRole('button', { name: '将当前创作简报存为命名方案' }));
    const presetInput = screen.getByLabelText('简报预设名称');
    fireEvent.change(presetInput, { target: { value: '我的新方案' } });
    fireEvent.click(screen.getByRole('button', { name: '保存简报预设' }));
    expect(onSaveBriefPreset).toHaveBeenCalledWith('我的新方案');
  });

  it('filters templates by media domain and sub-categories while switching music brief presets', () => {
    const onUpdateTemplateBrief = vi.fn();
    const onAddTemplate = vi.fn();

    render(
      <StoryboardTemplatesTab
        {...createDefaultProps({
          templates: DEFAULT_PROMPT_TEMPLATES,
          onUpdateTemplateBrief,
          onAddTemplate
        })}
      />
    );

    const domainGroup = screen.getByRole('group', { name: '按媒体领域筛选模板' });
    expect(domainGroup.textContent).toContain('🎬 视频 (21)');
    expect(domainGroup.textContent).toContain('🎵 音乐 (14)');
    expect(domainGroup.textContent).toContain('🖼 图片 (5)');
    expect(domainGroup.textContent).toContain('📝 文案资料 (2)');

    // Switch to Music domain
    fireEvent.click(screen.getByRole('button', { name: /🎵 音乐 \(14\)/ }));
    expect(screen.getByText(/音乐工作流：/)).toBeTruthy();

    // Music style preset chips should replace visual presets
    const lofiChip = screen.getByRole('button', { name: 'Lo-Fi 治愈' });
    fireEvent.click(lofiChip);
    expect(onUpdateTemplateBrief).toHaveBeenCalledWith({ style: 'Lo-Fi 治愈' });

    // Sub-filter in Music domain: Gemini vs Flow Music
    fireEvent.click(screen.getByRole('button', { name: /🎵 Flow Music 直出 \(7\)/ }));
    expect(screen.getByText('Flow Music Lo-Fi / Chillhop 学习助眠节拍')).toBeTruthy();
    expect(screen.queryByText('全能 AI 音乐制作人（Gemini → Flow Music 词）')).toBeNull();

    // Switch to Image domain
    fireEvent.click(screen.getByRole('button', { name: /🖼 图片 \(5\)/ }));
    expect(screen.getByText('Flow 角色三视图 / 人物一致性定妆卡')).toBeTruthy();
    expect(screen.queryByText('Flow Music Lo-Fi / Chillhop 学习助眠节拍')).toBeNull();

    // Opening "+ 新增模板" while in Image domain prefills mediaType='image' and allows switching domain
    fireEvent.click(screen.getByRole('button', { name: '打开新增模板表单' }));
    const domainSelect = screen.getByLabelText('所属领域') as HTMLSelectElement;
    expect(domainSelect.value).toBe('image');

    fireEvent.change(domainSelect, { target: { value: 'music' } });
    fireEvent.change(screen.getByLabelText('模板名称'), { target: { value: '我的赛博配乐' } });
    fireEvent.change(screen.getByLabelText('模板正文'), {
      target: { value: 'Synthwave pulse for {{主题}}' }
    });
    fireEvent.click(screen.getByRole('button', { name: '保存模板' }));

    expect(onAddTemplate).toHaveBeenCalledWith(
      '我的赛博配乐',
      'Synthwave pulse for {{主题}}',
      'flowmusic',
      'music-direct',
      undefined,
      undefined,
      'music'
    );
  });

  it('renders batch runner controls and triggers start and inbox pull callbacks', () => {
    const start = vi.fn();
    const onPullStoryboardInbox = vi.fn();
    const onCycleStoryboardRepeat = vi.fn();
    render(
      <StoryboardTemplatesTab
        {...createDefaultProps({
          storyboardItems: [{ id: 's1', text: 'First shot', done: false }],
          onPullStoryboardInbox,
          onCycleStoryboardRepeat,
          batchRunner: {
            status: 'idle',
            config: {
              baseDelaySec: 8,
              jitterSec: 4,
              waitForDownload: false,
              downloadTimeoutSec: 90,
              autoSubmit: true
            },
            currentItemId: null,
            currentIndex: 0,
            currentAttempt: 0,
            currentTotalAttempts: 1,
            completedInRun: 0,
            countdownSec: 0,
            pauseReason: null,
            lastAlert: null,
            start,
            resume: vi.fn(),
            pause: vi.fn(),
            stop: vi.fn(),
            skipCurrent: vi.fn(),
            advanceNow: vi.fn(),
            updateConfig: vi.fn()
          }
        })}
      />
    );

    fireEvent.click(screen.getByRole('button', { name: '↻ 收件箱' }));
    expect(onPullStoryboardInbox).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole('button', { name: '▶ 自动批量' }));
    expect(start).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole('button', { name: '切换分镜 #1多抽次数' }));
    expect(onCycleStoryboardRepeat).toHaveBeenCalledWith('s1');
  });
});
