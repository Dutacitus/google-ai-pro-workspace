import { describe, expect, it } from 'vitest';
import type { PromptTemplate } from './types';
import exampleTemplatesPack from '../../../docs/templates-pack.example.json';
import {
  DEFAULT_PROMPT_TEMPLATES,
  DEFAULT_TOOLS,
  LEGACY_DEFAULT_TEMPLATE_CONTENTS,
  TEMPLATE_ASPECT_OPTIONS,
  TEMPLATE_AVOID_PRESETS,
  TEMPLATE_MOOD_PRESETS,
  TEMPLATE_MUSIC_AVOID_PRESETS,
  TEMPLATE_MUSIC_STYLE_PRESETS,
  TEMPLATE_STYLE_PRESETS
} from './default-rules';
import {
  applyCustomTools,
  buildBridgeShotPrompt,
  buildContinuityPolishPrompt,
  buildDefaultArchiveFilename,
  buildDownloadSubpath,
  buildGeminiTranslatePrompt,
  classifyNonCreationPageHint,
  evaluatePromptQuality,
  extractTemplatePlaceholders,
  formatBytes,
  formatDuration,
  hideProjectMedia,
  inferQueueTargetTool,
  inferTemplateMediaType,
  inferTemplateOutputLang,
  mergeDefaultTemplates,
  mergeImportedTemplates,
  parseNumericBalance,
  partitionVisibleProjectMedia,
  pushRecentPrompt,
  recordDailyUsage,
  renderTemplate,
  resolveTemplateVariant,
  restoreProjectMedia,
  sanitizeBriefByProject,
  sanitizeBriefPresets,
  sanitizeComposeExportPresets,
  sanitizeFilenamePreserveExt,
  sanitizeHiddenMediaByProject,
  sanitizeImportedBackup,
  sanitizeStandaloneTemplates,
  splitStoryboardPrompts,
  templateNeedsTopic
} from './utils';

describe('applyCustomTools', () => {
  it('hides, reorders, and appends custom tools', () => {
    const result = applyCustomTools(DEFAULT_TOOLS, {
      hiddenIds: ['notebooklm'],
      order: ['flowmusic', 'gemini'],
      customTools: [
        {
          id: 'custom-studio',
          name: 'AI Studio',
          urlPrefixes: ['https://aistudio.google.com'],
          defaultUrl: 'https://aistudio.google.com/',
          quotaRule: { fallbackText: '自定义在线' }
        }
      ]
    });

    expect(result[0].id).toBe('flowmusic');
    expect(result[1].id).toBe('gemini');
    expect(result.find((t) => t.id === 'notebooklm')?.enabled).toBe(false);
    const custom = result.find((t) => t.id === 'custom-studio');
    expect(custom?.isCustom).toBe(true);
    expect(custom?.enabled).toBe(true);
  });
});

describe('parseNumericBalance', () => {
  it('parses formatted integers and decimals safely', () => {
    expect(parseNumericBalance('1,250')).toBe(1250);
    expect(parseNumericBalance('剩余: 850.5 积分')).toBe(850.5);
    expect(parseNumericBalance('Pro 在线')).toBeUndefined();
  });
});

describe('splitStoryboardPrompts', () => {
  it('splits by --- dividers', () => {
    const input = '镜头A\n---\n镜头B\n---\n镜头C';
    expect(splitStoryboardPrompts(input)).toEqual(['镜头A', '镜头B', '镜头C']);
  });

  it('splits numbered Chinese and English shots', () => {
    const input = '1. 雨夜街头镜头\n2、霓虹倒影特写\nShot 3: 航拍拉远';
    expect(splitStoryboardPrompts(input)).toEqual([
      '雨夜街头镜头',
      '霓虹倒影特写',
      '航拍拉远'
    ]);
  });

  it('falls back to blank-line paragraphs', () => {
    const input = '第一段画面\n细节描述\n\n第二段画面';
    expect(splitStoryboardPrompts(input)).toEqual(['第一段画面\n细节描述', '第二段画面']);
  });

  it('strips Gemini intro/closing chatter and Markdown bold/heading wrappers', () => {
    const input = `好的，以下是为您设计的分镜：

**1. Shot 1:**
A wide shot of rain in Tokyo.

### 2. 镜头二
Close-up of neon sign reflecting in a puddle.

希望这些分镜对您有帮助！`;

    expect(splitStoryboardPrompts(input)).toEqual([
      'Shot 1:\nA wide shot of rain in Tokyo.',
      '镜头二\nClose-up of neon sign reflecting in a puddle.'
    ]);
  });

  it('splits numbered shots and trailing BGM section separated by ---', () => {
    const input = `1. Shot A
2. Shot B
---
Atmospheric synth BGM`;

    expect(splitStoryboardPrompts(input)).toEqual([
      'Shot A',
      'Shot B',
      'Atmospheric synth BGM'
    ]);
  });

  it('parses parenthesized and dashed shot prefixes without breaking inline hyphens', () => {
    const input = `Shot 1 (Establishing): A wide shot of misty mountains.
分镜 2（推进跟拍）：Camera tracks forward along the stone bridge.
Shot 3 - Warm lantern glow reveals the courtyard with a 3-second hold.`;

    expect(splitStoryboardPrompts(input)).toEqual([
      'A wide shot of misty mountains.',
      'Camera tracks forward along the stone bridge.',
      'Warm lantern glow reveals the courtyard with a 3-second hold.'
    ]);
  });
});

describe('renderTemplate', () => {
  it('replaces {{主题}} / {{topic}} and {{风格}} / {{style}} placeholders', () => {
    expect(renderTemplate('生成 {{主题}} 与 {{topic}}', '雨夜赛博')).toBe(
      '生成 雨夜赛博 与 雨夜赛博'
    );
    expect(renderTemplate('生成 {{主题}}', '  ')).toBe('生成 未命名主题');
    expect(renderTemplate('主题={{主题}}，风格={{风格}} / {{style}}', '海边日落', '王家卫胶片')).toBe(
      '主题=海边日落，风格=王家卫胶片 / 王家卫胶片'
    );
    expect(renderTemplate('风格={{风格}}', '街头')).toContain('电影写实质感');
  });

  it('supports TemplateBrief conditional blocks cleanly in both minimal and rich modes', () => {
    const tpl =
      'Theme={{主题}}{{#主体}}, subject={{主体}}{{/主体}}{{#场景}}, scene={{场景}}{{/场景}}{{#画幅}}, ratio={{画幅}}{{/画幅}}{{#镜头数}}, shots={{镜头数}}{{/镜头数}}{{#避坑}}, avoid={{避坑}}{{/避坑}}.';

    const minimal = renderTemplate(tpl, { topic: 'Rainy neon alley' }, undefined, {
      locale: 'en'
    });
    expect(minimal).toBe('Theme=Rainy neon alley.');
    expect(minimal).not.toMatch(/\{\{[^}]+\}\}/);

    const rich = renderTemplate(
      tpl,
      {
        topic: 'Rainy neon alley',
        style: '赛博霓虹',
        subject: 'coat-wearing courier',
        scene: 'wet asphalt intersection',
        mood: '紧张悬疑',
        aspectRatio: '2.39:1',
        shotCount: 6,
        avoid: '无文字水印、防人脸变形'
      },
      undefined,
      { locale: 'en' }
    );
    expect(rich).toContain('Theme=Rainy neon alley');
    expect(rich).toContain('subject=coat-wearing courier');
    expect(rich).toContain('scene=wet asphalt intersection');
    expect(rich).toContain('ratio=2.39:1 anamorphic widescreen');
    expect(rich).toContain('shots=6');
    expect(rich).toContain('on-screen text');
    expect(rich).not.toMatch(/[\u4e00-\u9fff]/);
  });

  it('translates Chinese presets to rich zhHints or idiomatic English based on locale', () => {
    const zhOut = renderTemplate(
      '主题={{主题}} 风格={{风格}} 情绪={{情绪}} 画幅={{画幅}} 避坑={{避坑}}',
      {
        topic: '雨夜归人',
        style: '王家卫胶片',
        mood: '治愈舒缓',
        aspectRatio: '9:16',
        avoid: '无文字水印'
      },
      undefined,
      { locale: 'zh' }
    );
    expect(zhOut).toContain('王家卫胶片');
    expect(zhOut).toContain('9:16');
    expect(zhOut).toContain('无文字水印');

    const enOut = renderTemplate(
      'Prompt: {{主题}} | {{风格}} | {{情绪}} | {{画幅}} | {{避坑}}',
      {
        topic: 'Rainy night walker',
        style: '赛博霓虹',
        mood: '燃向高能',
        aspectRatio: '16:9',
        avoid: '无文字水印、防人脸变形'
      },
      undefined,
      { locale: 'en' }
    );
    expect(enOut).not.toMatch(/[\u4e00-\u9fff]/);
    expect(enOut.toLowerCase()).toContain('cyberpunk');
    expect(enOut.toLowerCase()).toContain('16:9');
  });

  it('detects topic placeholders and extracts ordered placeholder names', () => {
    expect(templateNeedsTopic('请创作 {{主题}} 的分镜{{#风格}}，风格 {{风格}}{{/风格}}')).toBe(true);
    expect(templateNeedsTopic('Draft {{topic}} with {{风格}}')).toBe(true);
    expect(templateNeedsTopic('固定提示词：不要文字和水印')).toBe(false);
    expect(
      extractTemplatePlaceholders('{{主题}} {{主体}} {{#场景}}{{场景}}{{/场景}} {{主题}}')
    ).toEqual(['主题', '主体', '场景']);
  });
});

describe('DEFAULT_PROMPT_TEMPLATES and mergeDefaultTemplates', () => {
  it('maintains unique IDs, all legacy IDs, domain breakdown, presets, and valid categories/descriptions', () => {
    const ids = DEFAULT_PROMPT_TEMPLATES.map((t) => t.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids.length).toBe(42);

    for (const legacyId of Object.keys(LEGACY_DEFAULT_TEMPLATE_CONTENTS)) {
      expect(ids).toContain(legacyId);
    }

    expect(TEMPLATE_STYLE_PRESETS.length).toBeGreaterThanOrEqual(8);
    expect(TEMPLATE_MUSIC_STYLE_PRESETS.length).toBeGreaterThanOrEqual(10);
    expect(TEMPLATE_MOOD_PRESETS.length).toBeGreaterThanOrEqual(6);
    expect(TEMPLATE_AVOID_PRESETS.length).toBeGreaterThanOrEqual(5);
    expect(TEMPLATE_MUSIC_AVOID_PRESETS.length).toBeGreaterThanOrEqual(3);
    expect(TEMPLATE_ASPECT_OPTIONS.length).toBeGreaterThanOrEqual(4);

    const allowedCategories = new Set([
      'storyboard',
      'continuity',
      'flow',
      'image-prompt',
      'image',
      'music-prompt',
      'music-direct',
      'audio',
      'research'
    ]);
    const domainCounts = { video: 0, music: 0, image: 0, text: 0 };
    let bilingualCount = 0;
    for (const tpl of DEFAULT_PROMPT_TEMPLATES) {
      expect(tpl.id.startsWith('tpl-')).toBe(true);
      expect(tpl.mediaType && tpl.mediaType in domainCounts).toBe(true);
      domainCounts[tpl.mediaType!] += 1;
      expect(tpl.category && allowedCategories.has(tpl.category)).toBe(true);
      expect((tpl.description ?? '').trim().length).toBeGreaterThan(0);
      expect(tpl.outputLang).toBe('zh');
      if (tpl.enContent?.trim()) bilingualCount += 1;
      expect(tpl.name).not.toMatch(/\{\{[^}]+\}\}/);
      expect(tpl.description).not.toMatch(/\{\{[^}]+\}\}/);
    }
    expect(domainCounts).toEqual({ video: 21, music: 14, image: 5, text: 2 });
    expect(bilingualCount).toBe(14);
  });

  it('audits all 42 built-in templates in Chinese default and 14 bilingual variants in English mode', () => {
    for (const tpl of DEFAULT_PROMPT_TEMPLATES) {
      const zhVariant = resolveTemplateVariant(tpl, 'zh');
      expect(zhVariant.lang).toBe('zh');
      const isMusic = tpl.mediaType === 'music';

      const minimalZh = renderTemplate(
        zhVariant.content,
        { topic: '雾松林里的独行旅人' },
        undefined,
        { locale: 'zh', mediaType: tpl.mediaType }
      );
      expect(minimalZh).not.toMatch(/\{\{[^}]+\}\}/);
      expect(minimalZh).not.toMatch(/\{\{#[^}]+\}\}/);
      expect(minimalZh).not.toMatch(/\{\{\/[^}]+\}\}/);
      expect(minimalZh).not.toContain(',,');
      expect(minimalZh).not.toContain('，，');
      expect(minimalZh).not.toContain('Opening beat:');
      expect(minimalZh).not.toContain('Starting frame:');
      expect(minimalZh).not.toContain('Exit bridge cue:');

      const richZh = renderTemplate(
        zhVariant.content,
        {
          topic: '霓虹雨夜穿行的信使',
          style: isMusic ? 'Lo-Fi 治愈' : '赛博霓虹',
          subject: isMusic ? '温暖电钢旋律与松弛鼓点' : '穿哑光雨衣的湿漉信使',
          scene: '窄巷积水倒影',
          mood: '紧张悬疑',
          aspectRatio: '16:9',
          shotCount: 6,
          avoid: isMusic ? '纯器乐无人声、无刺耳失真爆音' : '无文字水印、防人脸变形'
        },
        undefined,
        { locale: 'zh', mediaType: tpl.mediaType }
      );
      expect(richZh).not.toMatch(/\{\{[^}]+\}\}/);
      expect(richZh).not.toContain(',,');
      expect(richZh).not.toContain('，，');
      if (zhVariant.isBilingual) {
        expect(evaluatePromptQuality(minimalZh, 'zh').score).toBeGreaterThanOrEqual(80);
        expect(evaluatePromptQuality(richZh, 'zh').score).toBeGreaterThanOrEqual(80);

        const enVariant = resolveTemplateVariant(tpl, 'en');
        expect(enVariant.lang).toBe('en');
        const minimalEn = renderTemplate(
          enVariant.content,
          { topic: 'Solo explorer in misty pine forest' },
          undefined,
          { locale: 'en', mediaType: tpl.mediaType }
        );
        expect(minimalEn).not.toMatch(/\{\{[^}]+\}\}/);
        expect(minimalEn).not.toMatch(/[\u4e00-\u9fff]/);
        expect(minimalEn).not.toContain(',,');

        const richEn = renderTemplate(
          enVariant.content,
          {
            topic: 'Neon midnight rain over quiet alley',
            style: isMusic ? 'Lo-Fi 治愈' : '赛博霓虹',
            subject: isMusic
              ? 'warm Rhodes piano and crisp brushed snare'
              : 'drenched courier in matte raincoat',
            scene: 'narrow back-alley puddle reflections',
            mood: '紧张悬疑',
            aspectRatio: '16:9',
            shotCount: 6,
            avoid: isMusic ? '纯器乐无人声、无刺耳失真爆音' : '无文字水印、防人脸变形'
          },
          undefined,
          { locale: 'en', mediaType: tpl.mediaType }
        );
        expect(richEn).not.toMatch(/\{\{[^}]+\}\}/);
        expect(richEn).not.toContain(',,');
        expect(richEn).not.toMatch(/[\u4e00-\u9fff]/);
        expect(evaluatePromptQuality(richEn, 'en').score).toBeGreaterThanOrEqual(80);
      }
    }
  });

  it('auto-upgrades unmodified v1/v2/v4 legacy templates to default Chinese with enContent and preserves user edits', () => {
    const v1Content = LEGACY_DEFAULT_TEMPLATE_CONTENTS['tpl-gemini-storyboard'][0];
    const v4FlowList = LEGACY_DEFAULT_TEMPLATE_CONTENTS['tpl-flow-cinematic'];
    const v4FlowContent = v4FlowList[v4FlowList.length - 1];
    const v4LofiContent = LEGACY_DEFAULT_TEMPLATE_CONTENTS['tpl-flowmusic-lofi-chill'][0];
    const merged = mergeDefaultTemplates(
      [
        {
          id: 'tpl-gemini-storyboard',
          name: 'Old Name',
          content: v1Content,
          targetToolId: 'gemini'
        },
        {
          id: 'tpl-flow-cinematic',
          name: 'V4 EN Flow',
          content: v4FlowContent,
          targetToolId: 'flow',
          outputLang: 'en'
        },
        {
          id: 'tpl-flowmusic-lofi-chill',
          name: 'V4 EN LoFi',
          content: v4LofiContent,
          targetToolId: 'flowmusic',
          outputLang: 'en'
        },
        {
          id: 'tpl-flow-transition-clip',
          name: 'My Custom Continuity',
          content: 'User customized continuity prompt {{主题}}',
          targetToolId: 'flow',
          outputLang: 'en'
        }
      ],
      DEFAULT_PROMPT_TEMPLATES,
      LEGACY_DEFAULT_TEMPLATE_CONTENTS
    );

    expect(merged.migrated).toBe(true);
    expect(merged.templates.length).toBeGreaterThanOrEqual(39);

    const upgradedV1 = merged.templates.find((t) => t.id === 'tpl-gemini-storyboard');
    const latestV1 = DEFAULT_PROMPT_TEMPLATES.find((t) => t.id === 'tpl-gemini-storyboard');
    expect(upgradedV1?.content).toBe(latestV1?.content);
    expect(upgradedV1?.outputLang).toBe('zh');

    const upgradedFlow = merged.templates.find((t) => t.id === 'tpl-flow-cinematic');
    const latestFlow = DEFAULT_PROMPT_TEMPLATES.find((t) => t.id === 'tpl-flow-cinematic');
    expect(upgradedFlow?.content).toBe(latestFlow?.content);
    expect(upgradedFlow?.enContent).toBe(v4FlowContent);
    expect(upgradedFlow?.outputLang).toBe('zh');

    const upgradedLofi = merged.templates.find((t) => t.id === 'tpl-flowmusic-lofi-chill');
    expect(upgradedLofi?.outputLang).toBe('zh');
    expect(upgradedLofi?.enContent).toBe(v4LofiContent);

    const custom = merged.templates.find((t) => t.id === 'tpl-flow-transition-clip');
    expect(custom?.content).toBe('User customized continuity prompt {{主题}}');
    expect(custom?.outputLang).toBe('en');
  });

  it('upgrades untouched legacy templates, appends new built-ins, preserves user edits & custom templates', () => {
    const empty = mergeDefaultTemplates(undefined, DEFAULT_PROMPT_TEMPLATES, LEGACY_DEFAULT_TEMPLATE_CONTENTS);
    expect(empty.migrated).toBe(false);
    expect(empty.templates).toHaveLength(DEFAULT_PROMPT_TEMPLATES.length);

    const oldStored: PromptTemplate[] = [
      {
        id: 'tpl-gemini-storyboard',
        name: 'Gemini 分镜拆分（适配 Flow）',
        targetToolId: 'gemini',
        content: LEGACY_DEFAULT_TEMPLATE_CONTENTS['tpl-gemini-storyboard'][0]
      },
      {
        id: 'tpl-flow-cinematic',
        name: '我的魔改运镜',
        targetToolId: 'flow',
        content: 'My hand-edited custom Flow prompt for {{主题}}'
      },
      {
        id: 'custom-tpl-123',
        name: '我的个人模板',
        targetToolId: 'flow',
        content: 'Personal template {{主题}}'
      }
    ];

    const merged = mergeDefaultTemplates(
      oldStored,
      DEFAULT_PROMPT_TEMPLATES,
      LEGACY_DEFAULT_TEMPLATE_CONTENTS
    );
    expect(merged.migrated).toBe(true);
    expect(merged.templates).toHaveLength(DEFAULT_PROMPT_TEMPLATES.length + 1);

    // 未魔改的旧内置模板应自动升级为新版内容与名称
    const upgradedStoryboard = merged.templates.find((t) => t.id === 'tpl-gemini-storyboard');
    expect(upgradedStoryboard?.content).toBe(
      DEFAULT_PROMPT_TEMPLATES.find((t) => t.id === 'tpl-gemini-storyboard')?.content
    );

    // 用户手动改写过的内置模板应保留用户文案与标题，同时补全分类/描述元数据
    const editedFlow = merged.templates.find((t) => t.id === 'tpl-flow-cinematic');
    expect(editedFlow?.name).toBe('我的魔改运镜');
    expect(editedFlow?.content).toBe('My hand-edited custom Flow prompt for {{主题}}');
    expect(editedFlow?.category).toBe('flow');
    expect(editedFlow?.description).toBeTruthy();

    // 自定义模板保持保留在末尾
    expect(merged.templates[merged.templates.length - 1]).toEqual(oldStored[2]);

    // 再次合并应幂等且 migrated === false
    const secondPass = mergeDefaultTemplates(
      merged.templates,
      DEFAULT_PROMPT_TEMPLATES,
      LEGACY_DEFAULT_TEMPLATE_CONTENTS
    );
    expect(secondPass.migrated).toBe(false);
  });

  it('infers mediaType accurately and migrates untouched keyframe/bgm templates to image/music', () => {
    expect(inferTemplateMediaType({ mediaType: 'music', category: 'storyboard' })).toBe('music');
    expect(inferTemplateMediaType({ category: 'music-prompt' })).toBe('music');
    expect(inferTemplateMediaType({ category: 'music-direct' })).toBe('music');
    expect(inferTemplateMediaType({ category: 'image-prompt' })).toBe('image');
    expect(inferTemplateMediaType({ category: 'image' })).toBe('image');
    expect(inferTemplateMediaType({ category: 'audio', targetToolId: 'flowmusic' })).toBe('music');
    expect(inferTemplateMediaType({ category: 'audio', targetToolId: 'gemini' })).toBe('text');
    expect(inferTemplateMediaType({ category: 'research' })).toBe('text');
    expect(inferTemplateMediaType({ targetToolId: 'flowmusic' })).toBe('music');
    expect(inferTemplateMediaType({ targetToolId: 'flow' })).toBe('video');

    const preV4Keyframe = DEFAULT_PROMPT_TEMPLATES.find((t) => t.id === 'tpl-flow-image-keyframe')!;
    const preV4Bgm = DEFAULT_PROMPT_TEMPLATES.find((t) => t.id === 'tpl-flowmusic-bgm')!;

    const merged = mergeDefaultTemplates(
      [
        {
          id: 'tpl-flow-image-keyframe',
          name: preV4Keyframe.name,
          content: preV4Keyframe.content,
          category: 'flow',
          targetToolId: 'flow',
          outputLang: 'en'
        },
        {
          id: 'tpl-flowmusic-bgm',
          name: preV4Bgm.name,
          content: preV4Bgm.content,
          category: 'audio',
          targetToolId: 'flowmusic',
          outputLang: 'en'
        }
      ],
      DEFAULT_PROMPT_TEMPLATES,
      LEGACY_DEFAULT_TEMPLATE_CONTENTS
    );

    expect(merged.migrated).toBe(true);
    const upgradedImg = merged.templates.find((t) => t.id === 'tpl-flow-image-keyframe');
    const upgradedBgm = merged.templates.find((t) => t.id === 'tpl-flowmusic-bgm');
    expect(upgradedImg?.mediaType).toBe('image');
    expect(upgradedImg?.category).toBe('image');
    expect(upgradedBgm?.mediaType).toBe('music');
    expect(upgradedBgm?.category).toBe('music-direct');
  });
});

describe('continuity prompt builders', () => {
  it('builds structured polish and bridge-shot prompts', () => {
    const polish = buildContinuityPolishPrompt(
      [
        { id: 's1', text: 'Wide street in rain', done: false },
        { id: 's2', text: 'Girl opens umbrella', done: false }
      ],
      '王家卫霓虹胶片'
    );
    expect(polish).toContain('共 2 个镜头');
    expect(polish).toContain('王家卫霓虹胶片');
    expect(polish).toContain('1. Wide street in rain');
    expect(polish).toContain('2. Girl opens umbrella');

    const bridge = buildBridgeShotPrompt('Car drives past neon diner', 'Coffee cup on table');
    expect(bridge).toContain('Car drives past neon diner');
    expect(bridge).toContain('Coffee cup on table');
    expect(bridge).toContain('3 个不同方案');
  });

  it('supports TemplateBrief constraints in continuity and bridge shot builders', () => {
    const polish = buildContinuityPolishPrompt(
      [
        { id: 's1', text: 'Shot A', done: false },
        { id: 's2', text: 'Shot B', done: false }
      ],
      {
        topic: '雨夜重逢',
        style: '王家卫胶片',
        subject: '穿风衣的旅人',
        aspectRatio: '2.39:1',
        avoid: '无文字水印'
      }
    );
    expect(polish).toContain('穿风衣的旅人');
    expect(polish).toContain('2.39:1');
    expect(polish).toContain('无文字水印');

    const bridge = buildBridgeShotPrompt('Shot A', 'Shot B', {
      topic: '雨夜重逢',
      style: '赛博霓虹',
      mood: '悬疑紧张',
      aspectRatio: '16:9'
    });
    expect(bridge).toContain('16:9');
    expect(bridge).toContain('3 个不同方案');
  });
});

describe('recordDailyUsage', () => {
  it('increments today count and prunes entries older than 7 days', () => {
    const now = new Date(2026, 10, 30, 12, 0, 0);
    const seed = {
      todayDate: '2026-11-29',
      todayCount: 2,
      weekCount: 5,
      dailyCounts: {
        '2026-11-20': 3,
        '2026-11-29': 2
      }
    };
    const next = recordDailyUsage(seed, now);
    expect(next.todayDate).toBe('2026-11-30');
    expect(next.todayCount).toBe(1);
    expect(next.weekCount).toBe(3);
    expect(next.dailyCounts['2026-11-20']).toBeUndefined();
  });
});

describe('buildDownloadSubpath', () => {
  it('builds safe project download paths and strips traversal', () => {
    const fixedDate = new Date(2026, 10, 30, 20, 5, 9);
    const subpath = buildDownloadSubpath('../../短片A', 'flow', '../../clip:01.mp4', fixedDate);
    expect(subpath).toBe('GoogleAIWorkspace/短片A/flow-20261130-200509-clip_01.mp4');
  });
});

describe('sanitizeFilenamePreserveExt', () => {
  it('preserves file extensions when truncating overly long Flow filenames', () => {
    const longFlowName = `${'Cyberpunk_neon_rain_camera_dolly_'.repeat(5)}1080p.mp4`;
    const result = sanitizeFilenamePreserveExt(longFlowName, 'output.bin', 110);
    expect(result.length).toBeLessThanOrEqual(110);
    expect(result.endsWith('.mp4')).toBe(true);
  });

  it('preserves Chinese filenames and strips directory traversal', () => {
    expect(sanitizeFilenamePreserveExt('../../分镜脚本-第一幕.md')).toBe('分镜脚本-第一幕.md');
    expect(sanitizeFilenamePreserveExt('....', 'fallback.mp4')).toBe('fallback.mp4');
  });
});

describe('formatBytes', () => {
  it('formats byte sizes cleanly across units', () => {
    expect(formatBytes(512)).toBe('512 B');
    expect(formatBytes(2048)).toBe('2.0 KB');
    expect(formatBytes(5 * 1024 * 1024)).toBe('5.0 MB');
  });
});

describe('formatDuration', () => {
  it('formats seconds and mm:ss cleanly', () => {
    expect(formatDuration(4.5)).toBe('4.5s');
    expect(formatDuration(75)).toBe('1:15');
    expect(formatDuration(undefined)).toBe('');
    expect(formatDuration(0)).toBe('');
  });
});

describe('pushRecentPrompt', () => {
  it('prepends, deduplicates by trimmed text, caps length, and ignores blank input', () => {
    const seed = [
      { id: 'rp-1', text: 'first prompt', targetToolId: 'gemini' as const, sentAt: 1000 },
      { id: 'rp-2', text: 'second prompt', targetToolId: 'flow' as const, sentAt: 2000 }
    ];

    expect(pushRecentPrompt(seed, '   ', 'gemini', 10, 3000)).toEqual(seed);

    const updated = pushRecentPrompt(seed, '  first prompt  ', 'flowmusic', 2, 3000);
    expect(updated).toEqual([
      { id: 'rp-3000', text: 'first prompt', targetToolId: 'flowmusic', sentAt: 3000 },
      { id: 'rp-2', text: 'second prompt', targetToolId: 'flow', sentAt: 2000 }
    ]);

    const capped = pushRecentPrompt(updated, 'third prompt', 'notebooklm', 2, 4000);
    expect(capped).toHaveLength(2);
    expect(capped[0].text).toBe('third prompt');
    expect(capped[1].text).toBe('first prompt');
  });
});

describe('buildDefaultArchiveFilename', () => {
  it('extracts semantic Chinese title snippet and strips markdown prefixes', () => {
    const fixedDate = new Date(2026, 10, 30, 9, 5, 3);
    const name = buildDefaultArchiveFilename('\n# 1. 赛博朋克雨夜霓虹分镜脚本文案\n第二行', 'flow', fixedDate);
    expect(name).toBe('赛博朋克雨夜霓虹分镜脚本文案-090503.md');
  });

  it('falls back to activeToolId and full timestamp when draft has only symbols', () => {
    const fixedDate = new Date(2026, 10, 30, 9, 5, 3);
    expect(buildDefaultArchiveFilename('--- *** ::: ...', 'gemini', fixedDate)).toBe(
      'gemini-20261130-090503.md'
    );
    expect(buildDefaultArchiveFilename('   ', null, fixedDate)).toBe('prompt-20261130-090503.md');
  });
});

describe('sanitizeImportedBackup', () => {
  it('filters malformed tools/protocols while preserving valid backup fields', () => {
    expect(sanitizeImportedBackup(null)).toBeNull();
    expect(sanitizeImportedBackup(['bad'])).toBeNull();

    const sanitized = sanitizeImportedBackup({
      templates: [
        {
          id: 't1',
          name: 'Valid',
          content: '你好世界',
          enContent: 'Hello',
          targetToolId: 'flow',
          category: 'continuity',
          description: 'Smooth transition prompt',
          tags: ['衔接', '  ', '转场'],
          outputLang: 'zh'
        },
        {
          id: 't3',
          name: 'BadMeta',
          content: 'Keep content',
          category: 'unknown-cat',
          tags: [123, 'valid-tag'],
          outputLang: 'fr'
        },
        { id: '', name: 'Bad', content: 'Missing id' },
        { id: 't2', name: 'Missing content' }
      ],
      customToolsState: {
        hiddenIds: ['whisk', ''],
        order: ['gemini', 'flow'],
        customTools: [
          {
            id: 'ok-tool',
            name: 'Valid Tool',
            defaultUrl: 'https://example.com/app',
            urlPrefixes: ['https://example.com']
          },
          {
            id: 'evil-tool',
            name: 'Evil',
            defaultUrl: 'javascript:alert(1)'
          }
        ]
      },
      lowCreditThreshold: -50,
      autoOrganizeDownloads: true,
      autoSubmitOnDispatch: false,
      floatingDockEnabled: false,
      directPromptLang: 'en',
      remoteUrl: 'http://insecure.example.com/rules.json'
    });

    expect(sanitized).not.toBeNull();
    expect(sanitized?.promptTemplates).toEqual([
      {
        id: 't1',
        name: 'Valid',
        content: '你好世界',
        enContent: 'Hello',
        targetToolId: 'flow',
        category: 'continuity',
        description: 'Smooth transition prompt',
        tags: ['衔接', '转场'],
        outputLang: 'zh'
      },
      {
        id: 't3',
        name: 'BadMeta',
        content: 'Keep content',
        tags: ['valid-tag']
      }
    ]);
    expect(sanitized?.customToolsState?.hiddenIds).toEqual(['whisk']);
    expect(sanitized?.customToolsState?.customTools?.map((t) => t.id)).toEqual(['ok-tool']);
    expect(sanitized?.lowCreditThreshold).toBe(0);
    expect(sanitized?.autoOrganizeDownloads).toBe(true);
    expect(sanitized?.autoSubmitOnDispatch).toBe(false);
    expect(sanitized?.floatingDockEnabled).toBe(false);
    expect(sanitized?.directPromptLang).toBe('en');
    expect(sanitized?.remoteRulesUrl).toBeUndefined();

    const badDirectLang = sanitizeImportedBackup({ directPromptLang: 'jp' });
    expect(badDirectLang?.directPromptLang).toBeUndefined();
  });
});

describe('project media list hide and restore helpers', () => {
  it('hides filenames per project without duplicates and restores single or all items', () => {
    let hidden: Record<string, string[]> = {};
    hidden = hideProjectMedia(hidden, '短片A', 'clip1.mp4');
    hidden = hideProjectMedia(hidden, '短片A', 'clip2.mp4');
    hidden = hideProjectMedia(hidden, '短片A', 'clip1.mp4');
    hidden = hideProjectMedia(hidden, '短片B', 'other.mp4');

    expect(hidden).toEqual({
      短片A: ['clip1.mp4', 'clip2.mp4'],
      短片B: ['other.mp4']
    });

    hidden = restoreProjectMedia(hidden, '短片A', 'clip1.mp4');
    expect(hidden).toEqual({
      短片A: ['clip2.mp4'],
      短片B: ['other.mp4']
    });

    hidden = restoreProjectMedia(hidden, '短片A', 'clip2.mp4');
    expect(hidden).toEqual({
      短片B: ['other.mp4']
    });

    hidden = restoreProjectMedia(hidden, '短片B');
    expect(hidden).toEqual({});
  });

  it('partitions visible and hidden media and ignores stale hidden filenames', () => {
    const entries = [
      {
        filename: 'shot1.mp4',
        kind: 'video' as const,
        path: '/tmp/shot1.mp4',
        sizeBytes: 1000,
        updatedAt: 1,
        source: 'workspace' as const
      },
      {
        filename: 'shot2.mp4',
        kind: 'video' as const,
        path: '/tmp/shot2.mp4',
        sizeBytes: 2000,
        updatedAt: 2,
        source: 'workspace' as const
      },
      {
        filename: 'bgm.mp3',
        kind: 'audio' as const,
        path: '/tmp/bgm.mp3',
        sizeBytes: 500,
        updatedAt: 3,
        source: 'workspace' as const
      }
    ];

    const partitioned = partitionVisibleProjectMedia(entries, ['shot2.mp4', 'deleted-on-disk.mp4']);
    expect(partitioned.visible.map((m) => m.filename)).toEqual(['shot1.mp4', 'bgm.mp3']);
    expect(partitioned.hidden.map((m) => m.filename)).toEqual(['shot2.mp4']);
  });
});

describe('inferTemplateOutputLang and buildGeminiTranslatePrompt', () => {
  it('defaults to zh and only infers en for flow/flowmusic when global directPromptLang is en', () => {
    expect(inferTemplateOutputLang('flow')).toBe('zh');
    expect(inferTemplateOutputLang('flowmusic')).toBe('zh');
    expect(inferTemplateOutputLang('gemini')).toBe('zh');
    expect(inferTemplateOutputLang('notebooklm')).toBe('zh');
    expect(inferTemplateOutputLang(undefined)).toBe('zh');

    expect(inferTemplateOutputLang('flow', 'en')).toBe('en');
    expect(inferTemplateOutputLang('flowmusic', 'en')).toBe('en');
    expect(inferTemplateOutputLang('gemini', 'en')).toBe('zh');
    expect(inferTemplateOutputLang('notebooklm', 'en')).toBe('zh');
  });

  it('builds idiomatic Gemini translation prompts tailored to Flow and Flow Music', () => {
    const flowPrompt = buildGeminiTranslatePrompt(
      {
        topic: '失眠快递员在雨夜修车',
        style: '赛博霓虹',
        subject: '穿湿透风衣的青年',
        scene: '霓虹高架桥下积水街道',
        aspectRatio: '16:9',
        avoid: '无文字水印'
      },
      'flow',
      'Ultra-detailed still of 失眠快递员在雨夜修车'
    );
    expect(flowPrompt).toContain('Google Flow');
    expect(flowPrompt).toContain('Theme / Idea: 失眠快递员在雨夜修车');
    expect(flowPrompt).toContain('Subject / Focus: 穿湿透风衣的青年');
    expect(flowPrompt).toContain('Strictly Avoid:');
    expect(flowPrompt).toContain('Ultra-detailed still');

    const musicPrompt = buildGeminiTranslatePrompt(
      { topic: '雨夜孤独城市氛围感', style: '胶片复古', mood: '诗意孤独' },
      'flowmusic'
    );
    expect(musicPrompt).toContain('Google Flow Music');
    expect(musicPrompt).toContain('BPM');
  });
});

describe('evaluatePromptQuality', () => {
  it('scores sparse prompts low and detailed bilingual prompts high with accurate missing hints', () => {
    const empty = evaluatePromptQuality('   ', 'zh');
    expect(empty.score).toBe(0);
    expect(empty.level).toBe('low');
    expect(empty.missingHints).toHaveLength(5);

    const sparse = evaluatePromptQuality('拍一只猫', 'zh');
    expect(sparse.score).toBeLessThan(50);
    expect(sparse.level).toBe('low');

    const richEn = evaluatePromptQuality(
      'Cinematic 4K 35mm continuous shot framed in 16:9 of drenched courier in matte raincoat walking along a wet alley puddle reflection, smooth dolly-in tracking movement, teal-and-magenta neon rim lighting, shallow depth of field, clean settle ending, strictly avoiding on-screen text.',
      'en'
    );
    expect(richEn.score).toBe(100);
    expect(richEn.level).toBe('high');
    expect(richEn.missingHints).toEqual([]);

    const richZh = evaluatePromptQuality(
      '穿风衣的旅人在潮湿雨夜街道慢步回头，35mm 中景平滑推进跟拍，冷青霓虹轮廓光照明与胶片颗粒质感，严格避免文字水印与人脸变形，结尾自然留白半秒。',
      'zh'
    );
    expect(richZh.score).toBe(100);
    expect(richZh.level).toBe('high');
  });
});

describe('classifyNonCreationPageHint', () => {
  it('detects Google sign-in and non-creation landing pages accurately', () => {
    expect(classifyNonCreationPageHint('flow', 'https://accounts.google.com/v3/signin')).toContain(
      '登录页'
    );
    expect(classifyNonCreationPageHint('notebooklm', 'https://notebook.google.com/')).toContain(
      '首页列表'
    );
    expect(
      classifyNonCreationPageHint('notebooklm', 'https://notebooklm.google.com/notebook/abc-123')
    ).toBeNull();
    expect(classifyNonCreationPageHint('flow', 'https://flow.google.com/')).toContain('项目首页');
    expect(
      classifyNonCreationPageHint('flow', 'https://flow.google.com/project/xyz')
    ).toBeNull();
    expect(
      classifyNonCreationPageHint('flowmusic', 'https://www.flowmusic.app/pricing')
    ).toContain('创作界面');
    expect(classifyNonCreationPageHint('flowmusic', 'https://www.flowmusic.app/')).toBeNull();
  });
});

describe('backup v2, brief presets, per-project briefs, and standalone template pack', () => {
  it('sanitizes v2 backup fields while keeping v1 compatibility', () => {
    const v2 = sanitizeImportedBackup({
      version: 2,
      pinnedTemplateIds: ['tpl-flow-cinematic', 'tpl-flow-cinematic', ''],
      templateTopic: '雨夜归人',
      templateStyle: '王家卫胶片',
      templateBriefExtras: {
        subject: '短发女摄影师',
        scene: '潮湿石板路',
        aspectRatio: '2.39:1',
        shotCount: 99,
        avoid: '无文字水印'
      },
      briefByProject: {
        短片A: { topic: '赛博信使', style: '赛博霓虹', shotCount: 6 },
        '': { topic: 'ignored' }
      },
      briefPresets: [
        {
          id: 'preset-1',
          name: '赛博快递员',
          brief: { topic: '霓虹高架修车', style: '赛博霓虹', aspectRatio: '16:9' },
          updatedAt: 1000
        },
        { id: '', name: 'bad', brief: { topic: 'x' } }
      ],
      hiddenMediaByProject: {
        短片A: ['take1.mp4', 'take1.mp4', '  ']
      }
    });

    expect(v2?.pinnedTemplateIds).toEqual(['tpl-flow-cinematic']);
    expect(v2?.templateTopic).toBe('雨夜归人');
    expect(v2?.templateStyle).toBe('王家卫胶片');
    expect(v2?.templateBriefExtras).toEqual({
      subject: '短发女摄影师',
      scene: '潮湿石板路',
      aspectRatio: '2.39:1',
      shotCount: 20,
      avoid: '无文字水印'
    });
    expect(v2?.briefByProject).toEqual({
      短片A: { topic: '赛博信使', style: '赛博霓虹', shotCount: 6 }
    });
    expect(v2?.briefPresets).toHaveLength(1);
    expect(v2?.briefPresets?.[0].name).toBe('赛博快递员');
    expect(v2?.hiddenMediaByProject).toEqual({ 短片A: ['take1.mp4'] });

    expect(sanitizeBriefPresets('invalid')).toEqual([]);
    expect(sanitizeBriefByProject(null)).toEqual({});
    expect(sanitizeHiddenMediaByProject({ proj: ['', '  '] })).toEqual({});
  });

  it('validates and merges standalone exported templates without wiping existing ones', () => {
    expect(sanitizeStandaloneTemplates({ invalid: true })).toBeNull();
    const parsed = sanitizeStandaloneTemplates({
      kind: 'gaw-templates',
      templates: [
        {
          id: 'custom-tpl-1',
          name: 'Updated Custom',
          content: 'New body {{主题}}',
          targetToolId: 'flowmusic',
          mediaType: 'music',
          category: 'music-direct',
          outputLang: 'en'
        },
        {
          id: 'custom-tpl-2',
          name: 'Brand New',
          content: 'Hello {{主题}}',
          targetToolId: 'gemini',
          mediaType: 'image',
          category: 'image-prompt'
        }
      ]
    });
    expect(parsed).toHaveLength(2);
    expect(parsed?.[0].mediaType).toBe('music');
    expect(parsed?.[0].category).toBe('music-direct');
    expect(parsed?.[1].mediaType).toBe('image');
    expect(parsed?.[1].category).toBe('image-prompt');

    const existing = [
      { id: 'tpl-base', name: 'Built-in', content: 'Keep {{主题}}', targetToolId: 'gemini' as const },
      { id: 'custom-tpl-1', name: 'Old Custom', content: 'Old', targetToolId: 'gemini' as const }
    ];
    const merged = mergeImportedTemplates(existing, parsed!);
    expect(merged.updated).toBe(1);
    expect(merged.added).toBe(1);
    expect(merged.templates.map((t) => t.id)).toEqual([
      'tpl-base',
      'custom-tpl-1',
      'custom-tpl-2'
    ]);
    expect(merged.templates[1].name).toBe('Updated Custom');
  });

  it('infers queue target tool from music vs video cues, validates themeMode in backups, and validates docs/templates-pack.example.json', () => {
    expect(inferQueueTargetTool([])).toBe('flow');
    expect(
      inferQueueTargetTool([
        '92 BPM lo-fi beats, warm electric piano chords, verse-chorus arrangement, no vocals',
        '120 BPM upbeat city pop groove with synth bassline'
      ])
    ).toBe('flowmusic');
    expect(
      inferQueueTargetTool([
        'Wide tracking shot 35mm camera pan across rain-slicked neon street',
        'Close-up handheld dolly zoom onto wet visor reflection'
      ])
    ).toBe('flow');

    const backupWithTheme = sanitizeImportedBackup({
      version: 2,
      themeMode: 'light'
    });
    expect(backupWithTheme?.themeMode).toBe('light');

    const backupBadTheme = sanitizeImportedBackup({
      version: 2,
      themeMode: 'neon-pink'
    });
    expect(backupBadTheme?.themeMode).toBeUndefined();

    const backupCustomTools = sanitizeImportedBackup({
      version: 2,
      composeExportPresets: [
        {
          id: 'preset-a',
          name: '  电影横屏超长预设名称需要截断超过三十个字符的部分测试  ',
          aspectRatio: 'invalid-ratio',
          transition: 'invalid-transition',
          crossfadeSec: 99,
          bgmVolumePct: 5
        },
        {
          id: 'preset-a',
          name: 'Duplicate ID should be deduped',
          aspectRatio: '16:9'
        },
        {
          id: '',
          name: 'Empty ID should be dropped'
        }
      ],
      customToolsState: {
        customTools: [
          {
            id: 'custom-https',
            name: 'Perplexity',
            defaultUrl: 'https://www.perplexity.ai/',
            urlPrefixes: ['https://www.perplexity.ai'],
            quotaRule: { fallbackText: '自定义在线' }
          },
          {
            id: 'custom-http-insecure',
            name: 'Insecure Tool',
            defaultUrl: 'http://example.com/',
            urlPrefixes: ['http://example.com'],
            quotaRule: { fallbackText: '自定义在线' }
          }
        ]
      }
    });
    expect(backupCustomTools?.customToolsState?.customTools).toHaveLength(1);
    expect(backupCustomTools?.customToolsState?.customTools?.[0]?.id).toBe('custom-https');
    expect(backupCustomTools?.composeExportPresets).toHaveLength(1);
    expect(backupCustomTools?.composeExportPresets?.[0]).toMatchObject({
      id: 'preset-a',
      aspectRatio: 'original',
      transition: 'fade',
      crossfadeSec: 2,
      bgmVolumePct: 10,
      isCustom: true
    });
    expect(backupCustomTools?.composeExportPresets?.[0]?.name.length).toBeLessThanOrEqual(30);
    expect(sanitizeComposeExportPresets('not-an-array')).toEqual([]);

    const parsedPack = sanitizeStandaloneTemplates(exampleTemplatesPack);
    expect(parsedPack).not.toBeNull();
    expect(parsedPack?.length).toBeGreaterThanOrEqual(4);
    for (const tpl of parsedPack ?? []) {
      expect(tpl.content).not.toContain('{{^');
      const rendered = renderTemplate(
        tpl.content,
        { topic: 'Neon Rain', style: '赛博霓虹', shotCount: 6, avoid: 'watermark' },
        undefined,
        { locale: tpl.outputLang ?? 'zh', mediaType: tpl.mediaType }
      );
      expect(rendered.length).toBeGreaterThan(20);
    }
  });
});
