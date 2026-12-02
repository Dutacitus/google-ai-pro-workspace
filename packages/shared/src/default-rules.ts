import { PromptTemplate, TemplateAspectRatio, ToolConfig } from './types';

export interface TemplatePresetOption {
  label: string;
  zhHint: string;
  enPrompt: string;
}

export interface TemplateAvoidOption {
  label: string;
  enPrompt: string;
}

export interface TemplateAspectOption {
  value: TemplateAspectRatio;
  label: string;
  zhHint: string;
  enPrompt: string;
}

export const TEMPLATE_STYLE_PRESETS: TemplatePresetOption[] = [
  {
    label: '电影写实',
    zhHint: '35mm 电影摄影质感、自然胶片颗粒、方向性立体布光、克制调色',
    enPrompt: '35mm live-action cinema photorealism, subtle natural film grain, coherent directional key and rim lighting, filmic color grading'
  },
  {
    label: '赛博霓虹',
    zhHint: '霓虹青紫/琥珀撞色、潮湿地面镜面高光反射、雾气纵深、暗部高反差',
    enPrompt: 'cyberpunk wet neon atmosphere, teal-and-magenta contrast lighting, crisp wet-pavement specular reflections, misty depth, moody dark shadows'
  },
  {
    label: '胶片复古',
    zhHint: 'Kodak 2383 暖琥珀高光与青绿暗部、轻微柔焦光晕、80/90 年代怀旧颗粒',
    enPrompt: 'vintage analog 35mm film aesthetic, warm tungsten highlights with muted teal shadows, subtle halation, organic film grain'
  },
  {
    label: '日系清新',
    zhHint: '通透自然日光、低饱和清亮青白调、微风空气感、柔和漫反射柔光',
    enPrompt: 'airy Japanese daylight aesthetic, soft diffused sunlight, pastel cyan-white palette, crisp breeze motion, delicate highlights'
  },
  {
    label: '国风唯美',
    zhHint: '东方山水意境与写意留白、丝绸器物微光、水墨青绿雅致色调、飘逸动态',
    enPrompt: 'ethereal Chinese poetic visual aesthetic, traditional mineral cyan-gold palette, atmospheric ink mist depth, refined silk and natural textures'
  },
  {
    label: '极简商业',
    zhHint: '棚拍雕塑感轮廓光、干净纯净负空间背景、高级金属/玻璃肌理反光',
    enPrompt: 'minimalist high-end studio commercial look, sculpted rim lighting, clean negative space, crisp metallic and matte material reflections'
  },
  {
    label: '自然纪实',
    zhHint: '写实抓拍自然光、轻微有机手持呼吸感、真实环境肌理、无过度修饰色调',
    enPrompt: 'naturalistic documentary cinematography, authentic ambient lighting, subtle organic handheld breathing, true-to-life environmental textures'
  },
  {
    label: '动漫绘本',
    zhHint: '剧场版二维手绘动画、赛璐璐清晰轮廓线、水彩光斑背景（锁二维质感）',
    enPrompt: '2D hand-drawn theatrical anime style, crisp uniform ink linework, stylized cel shading, painterly background glow, strictly 2D illustration medium'
  }
];

export const TEMPLATE_MOOD_PRESETS: TemplatePresetOption[] = [
  {
    label: '治愈舒缓',
    zhHint: '舒缓松弛的呼吸感与温柔留白，运镜克制缓慢',
    enPrompt: 'gentle, soothing, meditative atmosphere with calm lingering pacing'
  },
  {
    label: '紧张悬疑',
    zhHint: '压迫渐进的悬念张力、明暗对比与紧盯焦点的逼近运镜',
    enPrompt: 'tense suspenseful atmosphere, sharp chiaroscuro shadows, restrained creeping tension'
  },
  {
    label: '燃向高能',
    zhHint: '强动势推进、干脆利落节奏切换、能量爆发的高光动作瞬间',
    enPrompt: 'high-energy exhilarating momentum, crisp dynamic tracking motion, dramatic impact lighting'
  },
  {
    label: '高级克制',
    zhHint: '冷静隽永的低调高级感，用微动作与构图传递力量',
    enPrompt: 'restrained understated elegance, composed minimal movement, poised architectural framing'
  },
  {
    label: '诗意孤独',
    zhHint: '空阔境遇下的微渺身影与细腻独处瞬间',
    enPrompt: 'poetic quiet solitude, vast evocative negative space, delicate introspective stillness'
  },
  {
    label: '轻松明快',
    zhHint: '轻盈愉悦的生活感节奏、明亮温暖互动与畅快运镜',
    enPrompt: 'upbeat breezy warmth, bright sunlit rhythm, playful effortless camera flow'
  }
];

export const TEMPLATE_MUSIC_STYLE_PRESETS: TemplatePresetOption[] = [
  {
    label: 'Lo-Fi 治愈',
    zhHint: '78 BPM 慵懒摇摆鼓点、Rhodes 电钢七和弦、温和黑胶磁带暖噪、夜间书房弛放感',
    enPrompt: 'lo-fi chillhop, 78 BPM swung boom-bap groove, warm Rhodes electric piano seventh chords, subtle vinyl tape crackle'
  },
  {
    label: 'City Pop 都市',
    zhHint: '114 BPM 放克贝斯律动、闪亮复古 FM 电钢与合成铜管、霓虹海岸夜景怀旧感',
    enPrompt: '80s Japanese City Pop, 114 BPM funky slap bass groove, glossy FM electric piano chords, retro synth brass accents, nostalgic night drive atmosphere'
  },
  {
    label: '史诗交响',
    zhHint: '电影级宏大弦乐齐奏、圆号与低音铜管群、太鼓推进节奏、音乐厅宽广自然混响',
    enPrompt: 'epic orchestral cinematic soundtrack, sweeping lush strings, heroic French horns, thunderous taiko percussion swells, expansive concert hall reverb'
  },
  {
    label: '国风新民乐',
    zhHint: '五声音阶古筝清脆拨弦、空灵竹笛/二胡主奏、轻盈现代鼓点、山水意境柔美混响',
    enPrompt: 'modern Chinese Guofeng fusion, expressive guzheng plucked arpeggios, airy bamboo dizi flute pentatonic melody, soft modern pulse, misty atmospheric reverb'
  },
  {
    label: '赛博 Synthwave',
    zhHint: '124 BPM 复古未来主义模拟合成器琶音、门限混响军鼓、脉动低音贝斯、霓虹夜行张力',
    enPrompt: 'retro-futuristic cyberpunk synthwave, 124 BPM driving arpeggiated analog bass, glowing sawtooth synth lead, punchy gated reverb snare'
  },
  {
    label: '电子舞曲 EDM',
    zhHint: '126 BPM 强力四四拍底鼓、侧链泵感低音、Riser 层层蓄力与明亮旋律 Drop 爆发',
    enPrompt: 'uplifting melodic house and EDM, 126 BPM punchy four-on-the-floor kick, sidechained sub-bass, shimmering synth riser into euphoric drop'
  },
  {
    label: '流行 R&B',
    zhHint: '102 BPM 现代丝滑流行 R&B 律动、利落军鼓拍点、温润电钢和声与电台级通透混音',
    enPrompt: 'modern smooth pop and R&B groove, 102 BPM tight crisp snare pocket, silky electric piano chords, warm deep bassline, polished radio-ready studio mix'
  },
  {
    label: '说唱 Trap',
    zhHint: '140 BPM 半速滚奏踩镲、饱满 808 超低音冲击、冷峻极简旋律动机、干净强节奏留白',
    enPrompt: 'modern hip-hop trap instrumental, 140 BPM half-time rolling hi-hats, deep booming 808 sub-bass, moody bell synth motif, crisp punchy snare'
  },
  {
    label: '原声民谣',
    zhHint: '94 BPM 清澈指弹钢弦木吉他、轻刷小鼓与沙锤、温暖贴耳的木质声场与自然呼吸感',
    enPrompt: 'warm organic acoustic indie folk, 94 BPM bright fingerpicked steel-string guitar, soft brushed snare and shaker, intimate close-mic room acoustics'
  },
  {
    label: '深夜爵士',
    zhHint: '88 BPM 轻刷爵士鼓、温暖行走原声贝斯、松弛爵士钢琴三连音与弱音萨克斯氛围',
    enPrompt: 'late-night coffeehouse jazz and bossa nova, 88 BPM soft brushed drums, warm walking upright bass, mellow piano voicings, muted tenor saxophone'
  }
];

export const TEMPLATE_AVOID_PRESETS: TemplateAvoidOption[] = [
  {
    label: '无文字水印',
    enPrompt: 'on-screen text, subtitles, logos, signs or watermarks'
  },
  {
    label: '防人脸变形',
    enPrompt: 'distorted facial features, asymmetrical eyes, extra fingers or morphing limbs'
  },
  {
    label: '无多余路人',
    enPrompt: 'crowded distracting background bystanders cluttering the frame'
  },
  {
    label: '运镜稳不乱晃',
    enPrompt: 'chaotic shaky handheld jitter, abrupt whip cuts or conflicting dual camera moves'
  },
  {
    label: '无背景人声杂音',
    enPrompt: 'unwanted spoken vocals, harsh background chatter or jarring audio clipping'
  }
];

export const TEMPLATE_MUSIC_AVOID_PRESETS: TemplateAvoidOption[] = [
  {
    label: '纯器乐无人声',
    enPrompt: 'any singing vocals, spoken lyrics, humming or choral voices, strictly pure instrumental'
  },
  {
    label: '无刺耳失真爆音',
    enPrompt: 'harsh digital clipping, muddy overcrowded low-end, piercing treble or abrupt cut-off ending'
  },
  {
    label: '无突兀变速跑调',
    enPrompt: 'jarring abrupt tempo shifts, off-key dissonance or chaotic broken rhythm'
  }
];

export const TEMPLATE_ASPECT_OPTIONS: TemplateAspectOption[] = [
  {
    value: '16:9',
    label: '16:9 横屏电影',
    zhHint: '16:9 横屏电影构图（适合叙事、B站/YouTube 横版，充分利用左右空间动线与环境纵深）',
    enPrompt: '16:9 widescreen cinema framing with balanced horizontal blocking and atmospheric environment depth'
  },
  {
    value: '9:16',
    label: '9:16 竖屏短视频',
    zhHint: '9:16 竖屏构图（适合抖音/Reels/Shorts，主体居中偏下留出上方字幕安全区，强化纵深推拉）',
    enPrompt: '9:16 vertical composition keeping the main subject centered with clean upper headroom and layered foreground-to-background depth'
  },
  {
    value: '1:1',
    label: '1:1 方形社媒',
    zhHint: '1:1 方形对称构图（适合小红书/Instagram，强化几何重心与主体微距细节）',
    enPrompt: '1:1 square centered balanced composition highlighting geometric symmetry and tactile details'
  },
  {
    value: '2.39:1',
    label: '2.39:1 宽银幕',
    zhHint: '2.39:1 变形宽银幕构图（强环境留白、水平拉丝光斑与电影感人物压边调度）',
    enPrompt: '2.39:1 anamorphic widescreen composition with horizontal lens flare and sweeping scenic blocking'
  }
];

export const DEFAULT_TOOLS: ToolConfig[] = [
  {
    id: 'gemini',
    name: 'Gemini',
    urlPrefixes: ['https://gemini.google.com'],
    defaultUrl: 'https://gemini.google.com/app',
    promptInputSelector: 'rich-textarea [contenteditable="true"], [role="textbox"]',
    responseSelectors: [
      'model-response .markdown',
      'message-content .markdown',
      'model-response',
      'message-content'
    ],
    quotaRule: {
      fallbackText: 'Pro 订阅在线'
    }
  },
  {
    id: 'notebooklm',
    name: 'NotebookLM',
    urlPrefixes: ['https://notebook.google.com', 'https://notebooklm.google.com'],
    defaultUrl: 'https://notebook.google.com/',
    promptInputSelector: 'textarea.query-box-input, textarea, [contenteditable="true"]',
    responseSelectors: [
      '.to-user-container .message-text-content',
      'chat-message .message-content',
      '[data-testid="response-text"]',
      '.chat-message-content'
    ],
    quotaRule: {
      fallbackText: 'Pro 订阅在线'
    }
  },
  {
    id: 'flow',
    name: 'Flow (图/视频)',
    urlPrefixes: [
      'https://flow.google.com',
      'https://flow.google',
      'https://labs.google/fx/tools/flow'
    ],
    defaultUrl: 'https://flow.google.com/',
    promptInputSelector:
      '[data-slate-editor="true"], [contenteditable="plaintext-only"], [contenteditable="true"], [contenteditable=""], [role="textbox"], textarea',
    quotaRule: {
      selectors: [
        '[data-testid="credits-balance"]',
        '[aria-label*="credit" i]',
        '[aria-label*="积分"]',
        '[title*="credit" i]',
        'header button',
        'header span'
      ],
      fallbackContainerSelectors: [
        'header',
        'nav',
        '[role="banner"]',
        '[role="toolbar"]',
        '[role="dialog"]',
        'aside'
      ],
      regex:
        '(?:(?:(?:AI\\s*)?credits?|积分|余额)\\s*[:：]?\\s*(\\d[\\d,]*)|(\\d[\\d,]*)\\s*(?:AI\\s*)?(?:credits?|积分))',
      format: '剩余: $1 积分',
      fallbackText: '等待同步积分'
    }
  },
  {
    id: 'flowmusic',
    name: 'Flow Music',
    urlPrefixes: [
      'https://www.flowmusic.app',
      'https://flowmusic.app',
      'https://flowmusic.google',
      'https://flowmusic.google.com',
      'https://labs.google/fx/tools/music-fx'
    ],
    defaultUrl: 'https://www.flowmusic.app/',
    promptInputSelector:
      'textarea, [contenteditable="plaintext-only"], [contenteditable="true"], [contenteditable=""], [role="textbox"], input[type="text"]',
    quotaRule: {
      selectors: [
        '[data-testid="credits-balance"]',
        '[aria-label*="credit" i]',
        '[aria-label*="积分"]',
        '[title*="credit" i]',
        'header button',
        'header span'
      ],
      fallbackContainerSelectors: [
        'header',
        'nav',
        '[role="banner"]',
        '[role="toolbar"]',
        '[role="dialog"]',
        'aside'
      ],
      regex:
        '(?:(?:(?:AI\\s*)?credits?|积分|余额)\\s*[:：]?\\s*(\\d[\\d,]*)|(\\d[\\d,]*)\\s*(?:AI\\s*)?(?:credits?|积分))',
      format: '剩余: $1 积分',
      fallbackText: '等待同步积分'
    }
  },
  {
    id: 'aistudio',
    name: 'AI Studio (配音)',
    urlPrefixes: ['https://aistudio.google.com', 'https://makersuite.google.com'],
    defaultUrl: 'https://aistudio.google.com/',
    promptInputSelector: 'textarea, [contenteditable="true"], [role="textbox"]',
    responseSelectors: [
      'ms-chat-turn .model-prompt-container',
      '.model-prompt-container',
      'ms-text-chunk'
    ],
    quotaRule: {
      fallbackText: '免费/配音在线'
    }
  },
  {
    id: 'colab',
    name: 'Colab (剪辑)',
    urlPrefixes: ['https://colab.research.google.com'],
    defaultUrl: 'https://colab.research.google.com/',
    supportsPromptDispatch: false,
    quotaRule: {
      fallbackText: '云端算力在线'
    }
  }
];

export interface QuickPresetTool {
  id: string;
  name: string;
  defaultUrl: string;
  urlPrefixes: string[];
  supportsPromptDispatch?: boolean;
}

export const DEFAULT_QUICK_PRESET_TOOLS: QuickPresetTool[] = [
  {
    id: 'preset-whisk',
    name: 'Whisk (角色定妆)',
    defaultUrl: 'https://labs.google/fx/tools/whisk',
    urlPrefixes: ['https://labs.google/fx/tools/whisk', 'https://whisk.google']
  },
  {
    id: 'preset-vids',
    name: 'Google Vids',
    defaultUrl: 'https://docs.google.com/videos/',
    urlPrefixes: ['https://docs.google.com/videos', 'https://vids.new'],
    supportsPromptDispatch: false
  },
  {
    id: 'preset-drive',
    name: 'Google Drive',
    defaultUrl: 'https://drive.google.com/',
    urlPrefixes: ['https://drive.google.com'],
    supportsPromptDispatch: false
  },
  {
    id: 'preset-chatgpt',
    name: 'ChatGPT',
    defaultUrl: 'https://chatgpt.com/',
    urlPrefixes: ['https://chatgpt.com', 'https://chat.openai.com']
  },
  {
    id: 'preset-claude',
    name: 'Claude',
    defaultUrl: 'https://claude.ai/',
    urlPrefixes: ['https://claude.ai']
  }
];

export const LEGACY_DEFAULT_TEMPLATE_CONTENTS: Record<string, string[]> = {
  'tpl-gemini-storyboard': [
    '请围绕主题「{{主题}}」设计 4 个连贯的短视频分镜脚本。每个分镜用编号 1. 2. 3. 4. 单独成段，直接输出可直接用于 AI 视频生成的英文画面描述（含主体、景别、运镜、光线与氛围）。',
    '请围绕主题「{{主题}}」与统一视觉风格「{{风格}}」，创作 4 个可直接单条派发给 Google Flow 生成视频的连贯英文分镜。请严格遵守以下电影衔接规范：\n' +
      '1. 先在脑中锁定同一套「视觉圣经」（主角外貌/服饰/材质、环境配色、主光源方向与时间、35mm 胶片质感与景深）。因为 Flow 逐段独立生成，严禁使用 "same person / previous shot / as before" 等指代词，必须在 4 条中各自完整复述关键外观与光影锚点。\n' +
      '2. 景别递进：1. 远景建立环境与人物动势 → 2. 中景顺向跟拍主体推进 → 3. 近景/特写聚焦情绪或核心动作高潮 → 4. 缓拉回望或光影余韵收尾。\n' +
      '3. 动势与轴线衔接：保持同一运动方向与 180° 空间轴线，上一镜结尾定格的位置、视线或光线流向，必须自然承接为下一镜开头第 0.5 秒的起始状态（如上一镜结尾向左伸手推门，下一镜开头门缝光线自左侧涌入）。\n' +
      '4. 输出格式限制：不要开场白、结束语、标题或 Markdown 加粗；直接按 1. 2. 3. 4. 输出 4 段纯英文画面提示词（每段包含 Opening beat, Main action, Camera movement, Lighting/Style, Closing transition beat）。'
  ],
  'tpl-gemini-matchcut-storyboard': [
    '请围绕主题「{{主题}}」与视觉风格「{{风格}}」，设计 4 个专门为「丝滑转场（Match Cut / Foreground Wipe）」优化的 Google Flow 英文视频分镜：\n' +
      '1. 每条提示词都必须自包含完整的外观、材质、色调与光源描述，禁止使用 "continues from above" 等指代。\n' +
      '2. 转场桥接设计：1→2 镜采用「前景遮挡横扫」（第 1 镜结尾让前景剪影或物体顺着运动方向划过满屏，第 2 镜开头从同方向前景移开揭示新景别）；2→3 镜采用「形状或动态匹配」（运动轨迹、圆形光源或视线方向对齐）；3→4 镜采用「光色渐变或同向拉镜」收束。\n' +
      '3. 控制每段末尾约 0.5 秒镜头保持稳态或干净遮挡，方便本地合成做 0.5s 叠化或平滑推进。\n' +
      '4. 不要标题、加粗或多余解释，直接输出 1. 2. 3. 4. 四段纯英文 Flow 提示词（每段末尾注明 Exit bridge cue 方便核对）。'
  ],
  'tpl-gemini-keyframes-chain': [
    '请围绕主题「{{主题}}」与视觉风格「{{风格}}」，生成 4 个适用于 Google Flow「首尾帧接力 / 帧生视频（Frames to Video）」工作流的连续英文视频分镜：\n' +
      '1. 强连续帧约束：第 N 镜必须明确描写「Starting frame（起始静止/起势瞬间）」与「Ending frame（结尾定格构图）」，且第 N+1 镜的 Starting frame 必须与第 N 镜的 Ending frame 保持一致的主体位置、姿态朝向、焦段与光线。\n' +
      '2. 每段都要重复锁定主角细节、服饰质感、色温与环境光影，避免跨镜人脸或场景漂移。\n' +
      '3. 运镜连续不跳轴（例如：Push-in → Orbital arc → Close-up lock → Slow pull-back），避免突然 180 度反切。\n' +
      '4. 不要开场白或 Markdown 加粗，直接用 1. 2. 3. 4. 输出 4 段紧凑纯英文提示词，便于直接拆分派发。'
  ],
  'tpl-gemini-full-package': [
    '请围绕主题「{{主题}}」生成一套可直接生产的短视频提示词方案：\n1. 先输出 4 个连贯的 Flow 英文视频分镜，使用 1. 2. 3. 4. 单独编号成段（含主体、景别、运镜与光线）。\n2. 另起一行输出 --- 分隔符，随后给出 1 段匹配该画面氛围的 Flow Music 英文配乐提示词（含乐器、情绪与 BPM）。',
    '请围绕主题「{{主题}}」与视觉风格「{{风格}}」，生成一套可直接批量生产的短视频完整方案：\n' +
      '1. 先输出 5 个严格衔接的 Google Flow 英文视频分镜（按 1. Hook 开场吸睛 → 2. 环境展开 → 3. 动作推进 → 4. 情绪/视觉高潮 → 5. 留白收尾 编排）。每条必须各自重复完整的主体特征、服装、光源与色调圣经，严禁使用指代词；每条开头承接上一镜末尾动作或光线走向，并保持 180° 轴线一致。不要写标题或加粗。\n' +
      '2. 另起一行输出 --- 分隔符。\n' +
      '3. 在分隔符后仅输出 1 段适配 Flow Music 的英文配乐提示词：包含乐器编制、BPM、前奏呼吸感、在分镜转折处逐层推升的鼓点/和声推进，以及干净可淡出的结尾余韵（不要写编号）。'
  ],
  'tpl-gemini-narrative-short': [
    '请围绕主题「{{主题}}」与视觉风格「{{风格}}」，设计 6 个连贯的叙事微电影 Google Flow 英文分镜（起 1-2 / 承 3-4 / 转 5 / 合 6）：\n' +
      '1. 在每条中完整复述同一主角的固定特征（年龄、发型、服饰、随身道具）、同一时段光线方向与胶片色调，禁止写 "the same character" 等偷懒指代。\n' +
      '2. 使用「动作顺接（Action Cut）」与「视线匹配（Eyeline Match）」：如主角看向画外右侧，下一镜即揭示右侧目标并与之同一视线高度。\n' +
      '3. 景别在全景、中景、过肩、特写之间自然轮换，单段运镜克制稳定，末尾预留 0.5 秒流畅过渡。\n' +
      '4. 不要开场白、标题或加粗，直接按 1. 2. 3. 4. 5. 6. 输出 6 段纯英文提示词。'
  ],
  'tpl-gemini-product-commercial': [
    '请围绕产品/品牌主题「{{主题}}」与视觉风格「{{风格}}」，策划 5 个高转化商业广告级 Google Flow 英文分镜：\n' +
      '结构依次为：1. 暗调/光影轮廓悬念切入 → 2. 微距慢推展现核心材质、工艺或流体质感 → 3. 顺滑环绕展开产品全貌与结构亮点 → 4. 真实使用场景中景（延续同一主色调与光线方向）→ 5. 居中干净构图与高级轮廓光定格（Hero Packshot，方便结尾叠加字幕）。\n' +
      '要求：每段独立写全产品外观参数、配色、台面材质与布光方式（禁止指代前文），相邻镜头用相似运动速率（smooth slow glide）或高光扫过实现无缝剪辑。不要标题和客套话，直接输出 1. 2. 3. 4. 5. 五段纯英文提示词。'
  ],
  'tpl-gemini-documentary-vlog': [
    '请围绕主题「{{主题}}」与视觉风格「{{风格}}」，撰写 5 个空间过渡极度自然的旅拍/人文纪实风格 Google Flow 英文分镜：\n' +
      '路线设计：1. 街景/外景缓步推进 → 2. 穿过门框/树影或前景虚焦遮挡进入内部空间 → 3. 手持微距捕捉声音来源、器物肌理或光斑细节 → 4. 抬头平视记录真实人物神态或动作瞬间（视线方向一致）→ 5. 退后半步给出环境全景与氛围留白。\n' +
      '要求：每段独立描述相同的时段光线、空气感、35mm 自然手持微晃与胶片色彩曲线；上下镜在空间动线与景深虚化上首尾呼应。不要标题或加粗，直接输出 1. 2. 3. 4. 5. 纯英文段落。'
  ],
  'tpl-gemini-anime-stylized': [
    '请围绕主题「{{主题}}」与美术风格「{{风格}}」，编写 4 个高度风格统一的动画/国风 Google Flow 英文分镜：\n' +
      '1. 防风格漂移核心：必须在 4 条的每一条中都明确写出相同的美术媒介与渲染规范（例如 2D hand-drawn theatrical anime / stylized cel shading / painterly ink-wash textures, consistent line weight, flat-lit volumetric atmosphere），严禁混用矛盾的写实摄影词或省略画风词。\n' +
      '2. 每条完整复述角色的发型、发色、服饰纹样与场景色彩主题，不用 "same character" 指代。\n' +
      '3. 相邻镜之间利用风势、衣袂/粒子飘散方向、构图重心转移做动势衔接。\n' +
      '4. 不要开场白或加粗标题，直接输出 1. 2. 3. 4. 四段纯英文提示词。'
  ],
  'tpl-gemini-continuity-rewrite': [
    '下面是我现有的分镜脚本草稿（目前镜头之间偏割裂），请结合统一视觉风格「{{风格}}」帮我整体重写润色，使各镜头在 Google Flow 独立生成后拼接依然丝滑连贯：\n\n' +
      '【原始分镜】\n{{主题}}\n\n' +
      '请严格按以下原则精修：\n' +
      '1. 统一视觉圣经：提炼同一套人物外观、服饰、场景环境、光源色温与胶片景深参数，并完整写进每一条分镜中（彻底删除 "same / previous" 等跨镜指代）。\n' +
      '2. 修正头尾衔接：为每一镜补充清晰的「开场承接状态（Opening beat）」与「结尾过渡动势（Closing exit beat）」，确保第 N 镜末尾的主体动势、运镜方向或光线视觉焦点自然滑入第 N+1 镜。\n' +
      '3. 保留原有镜头数量与故事顺序，不要加开场白、说明文字或 Markdown 加粗，直接按 1. 2. 3. ... 输出纯英文 Flow 提示词列表，方便我一键拆分覆盖原队列。'
  ],
  'tpl-gemini-bridge-shot': [
    '我在剪辑中发现前后两个镜头直接拼接过于生硬：\n\n【前后镜头描述】\n{{主题}}\n\n' +
      '统一视觉风格约束：「{{风格}}」。\n' +
      '请为这两个镜头之间设计 3 个不同思路的「3 秒过渡桥接镜头（Bridge / Transition Shot）」英文 Flow 提示词供我挑选：\n' +
      '1. 细节过场切镜（Detail Cutaway：提取前镜元素或手部/局部微距过渡到后镜环境）\n' +
      '2. 前景遮挡/动势匹配（Foreground Wipe / Motion Match：利用与两镜吻合的运动方向与前景扫屏无缝转换视角）\n' +
      '3. 光影氛围缓冲（Atmospheric Echo：利用同色系光线变化、倒影或散焦光斑完成时空情绪软着陆）\n' +
      '要求每条自带完整画风与光源锚点，不要写中文解释和加粗，直接按 1. 2. 3. 输出 3 段纯英文提示词。'
  ],
  'tpl-gemini-polish-flow': [
    '请将画面构想「{{主题}}」润色并改写为 1 段可直接粘贴到 Google Flow 生成视频的英文提示词。请直接输出最终英文段落（包含主体动作、景别、运镜方式、光线色彩与氛围质感），不要附加解释说明。',
    '请将画面构想「{{主题}}」结合视觉风格「{{风格}}」，润色并改写为 1 段可直接粘贴到 Google Flow 生成视频的电影级英文提示词。要求包含：\n' +
      '- 平稳干净的起幅画面（Opening composition）；\n' +
      '- 具体的主体动作与单一可控的稳定运镜（避免过多互相打架的镜头指令）；\n' +
      '- 明确的光源方向、色彩基调、焦段景深与微细节材质；\n' +
      '- 结尾 0.5 秒自然的动势延续或聚焦定格（便于后接转场）。\n' +
      '请直接输出最终英文段落，不要附加解释、引号或标题。'
  ],
  'tpl-flow-image-keyframe': [
    'Ultra-detailed cinematic keyframe still of {{主题}}, dramatic volumetric lighting, 35mm lens, crisp textures, rich color grading, balanced composition, photorealistic, 8k film still.',
    'Ultra-detailed cinematic reference keyframe still of {{主题}}, rendered in {{风格}}, consistent facial features and wardrobe textures, clear directional key and rim lighting, balanced 35mm medium-wide framing with clean negative space for motion, rich color grading, natural film grain, 8k film still.',
    'Ultra-detailed cinematic reference keyframe still{{#画幅}} framed in {{画幅}}{{/画幅}} of {{主题}}{{#主体}}, exact subject anchor: {{主体}}{{/主体}}{{#场景}}, set in {{场景}}{{/场景}}, visual aesthetic: {{风格}}{{#情绪}}, {{情绪}}{{/情绪}}, clear directional key and rim lighting, crisp skin and fabric textures, balanced composition with clean breathing room for motion, 8k film still{{#避坑}}, strictly avoid {{避坑}}{{/避坑}}.'
  ],
  'tpl-flow-image-character-sheet': [
    'Clean character turnaround reference sheet{{#画幅}} framed in {{画幅}}{{/画幅}} of {{主题}}{{#主体}}, locked character design: {{主体}}{{/主体}}{{#场景}}, neutral softly lit backdrop echoing {{场景}}{{/场景}}, visual style: {{风格}}{{#情绪}}, subtle {{情绪}} expression{{/情绪}}, showing full-body front view, three-quarter view, and side profile with consistent facial proportions, hairstyle, outfit seams and tactile fabric textures, even diffused studio lighting, sharp focus{{#避坑}}, strictly avoiding {{避坑}}{{/避坑}}.'
  ],
  'tpl-flow-image-poster': [
    'Striking editorial movie poster key art{{#画幅}} composed in {{画幅}}{{/画幅}} for {{主题}}{{#主体}}, spotlighting {{主体}}{{/主体}}{{#场景}}, atmospheric backdrop of {{场景}}{{/场景}}, visual style: {{风格}}{{#情绪}}, charged with {{情绪}}{{/情绪}}, bold dramatic key and rim lighting, strong rule-of-thirds silhouette with generous clean uncluttered negative space reserved for title typography, rich filmic color grading, strictly no embedded text, no garbled letters, no watermarks{{#避坑}}, avoid {{避坑}}{{/避坑}}.'
  ],
  'tpl-flow-image-product-still': [
    'High-end commercial studio still life photograph{{#画幅}} in {{画幅}}{{/画幅}} of {{主题}}{{#主体}}, product craft details: {{主体}}{{/主体}}{{#场景}}, placed on clean minimalist pedestal within {{场景}}{{/场景}}, aesthetic finish: {{风格}}{{#情绪}}, mood: {{情绪}}{{/情绪}}, 85mm macro lens with creamy shallow depth of field, sculpted rim highlights accentuating matte, brushed metal and glass reflections, soft atmospheric light falloff, crisp surface micro-texture{{#避坑}}, strictly avoid {{避坑}}{{/避坑}}.'
  ],
  'tpl-flow-cinematic': [
    'Cinematic 4K shot of {{主题}}, smooth dolly-in camera movement, golden hour rim lighting, shallow depth of field, natural film grain, photorealistic motion.',
    'Cinematic 4K continuous shot of {{主题}}, aesthetic style: {{风格}}, smooth stabilized dolly-in tracking camera movement, coherent directional lighting and rich rim highlights, shallow depth of field, subtle natural film grain, steady opening beat into fluid midpoint motion and clean composed ending settle.',
    'Cinematic 4K continuous shot{{#画幅}} framed in {{画幅}}{{/画幅}} of {{主题}}{{#主体}}, featuring {{主体}}{{/主体}}{{#场景}}, set in {{场景}}{{/场景}}, aesthetic style: {{风格}}{{#情绪}}, expressing {{情绪}}{{/情绪}}, single coherent physical action paired with one smooth stabilized dolly-in tracking movement, consistent directional key lighting and rich rim highlights, shallow depth of field, subtle organic film grain, steady opening beat settling cleanly at the end{{#避坑}}, strictly avoiding {{避坑}}{{/避坑}}.'
  ],
  'tpl-flow-transition-clip': [
    'Smooth 4-second cinematic transition B-roll shot inspired by {{主题}}, visual style: {{风格}}, soft out-of-focus foreground silhouette sweeping smoothly left-to-right across lens to reveal drifting atmospheric light beams and subtle texture in background, shallow depth of field, seamless motion curve, natural film look.',
    'Smooth 4-second cinematic transition B-roll shot{{#画幅}} in {{画幅}}{{/画幅}} inspired by {{主题}}{{#场景}}, within {{场景}}{{/场景}}, visual style: {{风格}}{{#情绪}}, carrying {{情绪}}{{/情绪}}, soft out-of-focus foreground silhouette sweeping smoothly across the lens to reveal drifting atmospheric light beams and crisp environmental texture, shallow depth of field, seamless fluid motion curve, natural film look{{#避坑}}, avoiding {{避坑}}{{/避坑}}.'
  ],
  'tpl-flowmusic-bgm': [
    'Atmospheric instrumental soundtrack for {{主题}}, warm analog synth pads, subtle acoustic piano, crisp percussion, building emotional climax, 96 BPM, studio mix.',
    'Cohesive cinematic instrumental soundtrack for {{主题}}, matching visual mood of {{风格}}, gentle atmospheric intro pad breathing smoothly, steady warm pulse entering at 96 BPM to glue scene cuts, subtle riser swells bridging visual transitions into an emotional melodic lift, clean warm resolving outro tail ready for fade-out, studio mix.',
    'Cohesive cinematic instrumental soundtrack tailored for {{主题}}{{#场景}} ({{场景}}){{/场景}}, matching visual mood of {{风格}}{{#情绪}}, {{情绪}}{{/情绪}}, gentle atmospheric intro pad breathing smoothly, steady warm pulse entering at 96 BPM to glue scene transitions, subtle melodic lift and tactile percussion swells bridging visual cuts, clean warm resolving outro tail ready for smooth fade-out, studio mix{{#避坑}}, avoiding {{避坑}}{{/避坑}}.'
  ],
  'tpl-flowmusic-lofi-chill': [
    'Warm lo-fi chillhop instrumental beat inspired by {{主题}}{{#场景}}, atmosphere of {{场景}}{{/场景}}, genre and texture: {{风格}}{{#情绪}}, {{情绪}}{{/情绪}}{{#主体}}, spotlighting {{主体}}{{/主体}}, 78 BPM swung boom-bap drum pocket with soft dusty snare and mellow bassline, lush Rhodes electric piano seventh chords, gentle analog tape saturation and subtle vinyl warmth, relaxed cohesive arrangement with a smooth clean fade-out ending, strictly instrumental studio mix{{#避坑}}, avoiding {{避坑}}{{/避坑}}.'
  ],
  'tpl-flowmusic-citypop-pop': [
    'Polished upbeat pop and 80s City Pop groove built around {{主题}}{{#场景}} set in {{场景}}{{/场景}}, sonic style: {{风格}}{{#情绪}}, expressing {{情绪}}{{/情绪}}{{#主体}}, highlighting {{主体}}{{/主体}}, 114 BPM tight crisp drums and funky slap bassline, sparkling FM electric piano chords, bright clean rhythm guitar chops, uplifting chorus hook with lush retro synth brass accents and wide radio-ready mix ending in a crisp clean outro{{#避坑}}, avoiding {{避坑}}{{/避坑}}.'
  ],
  'tpl-flowmusic-cinematic-epic': [
    'Dramatic cinematic orchestral soundtrack for {{主题}}{{#场景}}, evoking {{场景}}{{/场景}}, stylistic direction: {{风格}}{{#情绪}}, {{情绪}}{{/情绪}}{{#主体}}, anchored by {{主体}}{{/主体}}, 100 BPM opening with delicate felt piano and atmospheric low strings, steadily building with driving cello ostinato and thunderous taiko percussion swells into a heroic French horn and sweeping full-strings climax, expansive concert hall reverb and clean resolving outro tail ready for fade-out{{#避坑}}, strictly avoiding {{避坑}}{{/避坑}}.'
  ],
  'tpl-flowmusic-synthwave-edm': [
    'High-energy electronic synthwave and melodic house track for {{主题}}{{#场景}} ({{场景}}){{/场景}}, aesthetic blend: {{风格}}{{#情绪}}, {{情绪}}{{/情绪}}{{#主体}}, featuring {{主体}}{{/主体}}, 124 BPM punchy four-on-the-floor kick, crisp gated reverb snare, driving analog arpeggiated bassline, glowing sawtooth synth lead, shimmering tension riser dropping into a euphoric wide stereo climax, clean modern studio master with tight outro{{#避坑}}, strictly avoiding {{避坑}}{{/避坑}}.'
  ],
  'tpl-flowmusic-guofeng': [
    'Poetic modern Chinese Guofeng instrumental piece inspired by {{主题}}{{#场景}} in {{场景}}{{/场景}}, musical style: {{风格}}{{#情绪}}, conveying {{情绪}}{{/情绪}}{{#主体}}, led by {{主体}}{{/主体}}, 86 BPM expressive pentatonic guzheng plucked arpeggios and airy bamboo dizi flute melody layered over warm subtle string pads and soft wooden frame drum pulse, spacious misty reverb and graceful breathing pauses ending on a serene natural decay{{#避坑}}, strictly avoiding {{避坑}}{{/避坑}}.'
  ],
  'tpl-flowmusic-acoustic-indie': [
    'Warm organic acoustic indie folk soundtrack tailored for {{主题}}{{#场景}} ({{场景}}){{/场景}}, acoustic aesthetic: {{风格}}{{#情绪}}, {{情绪}}{{/情绪}}{{#主体}}, centered on {{主体}}{{/主体}}, 94 BPM bright fingerpicked steel-string acoustic guitar, gentle brushed snare, soft shaker and mellow upright bass groove, intimate close-mic natural wood resonance, uplifting melodic progression closing with a clean warm chord fade-out{{#避坑}}, strictly avoiding {{避坑}}{{/避坑}}.'
  ],
  'tpl-aistudio-voiceover': [
    '请围绕主题「{{主题}}」撰写一段适合 25–35 秒短视频的中文口播旁白稿。要求：\n1. 口语自然有感染力，每句独立成行，每行不超过 18 个汉字，不要加编号或旁白提示词。\n2. 方便直接粘贴进 AI Studio Speech Generation 生成配音，同时可直接作为字幕逐行烧录进成片。',
    '请围绕主题「{{主题}}」与整体基调「{{风格}}」，撰写一段适合 25–35 秒短视频（约 4–5 个分镜节奏）的中文口播旁白稿。要求：\n' +
      '1. 口语自然克制有画面感，开篇第 1 句抓取注意力，中段随画面推进递进，末句留有余味。\n' +
      '2. 每句独立成行，每行严格不超过 18 个汉字，语句间留自然气口停顿；不要加编号、时间码、括号舞台提示或解释文字。\n' +
      '3. 生成后可直接粘贴进 AI Studio Speech Generation 配音，并原样复制进「合成成片 → 字幕烧录」。'
  ],
  'tpl-notebooklm-brief': [
    '请基于当前笔记本资料，围绕「{{主题}}」提炼 5 个核心观点、3 个可验证数据论据，并给出一段适合做成视频旁白的口播摘要。',
    '请基于当前笔记本资料，围绕「{{主题}}」（期望内容气质：{{风格}}）完成以下梳理：\n' +
      '1. 提炼 5 个最具视觉画面感的叙事切入点或核心观点；\n' +
      '2. 列出 3 个可验证的关键事实或数据论据（标明出处线索）；\n' +
      '3. 最后给出一版 150 字左右、适合作为短视频起承转合骨架的口播与画面情绪摘要。'
  ]
};

export const DEFAULT_PROMPT_TEMPLATES: PromptTemplate[] = [
  // ======================== 1. 视频领域（video，18 套） ========================
  // 1a. 连贯分镜（storyboard，10 套）
  {
    id: 'tpl-gemini-storyboard',
    name: '电影连贯分镜（统一画风 + 动势衔接）',
    mediaType: 'video',
    category: 'storyboard',
    outputLang: 'zh',
    description: '支持主体/场景/情绪/画幅/镜头数精准约束，每镜独立复述视觉圣经、情感动作化、零标签纯英文直出。',
    tags: ['连贯分镜', '视觉圣经', '情绪动作化'],
    targetToolId: 'gemini',
    content:
      '请围绕核心主题「{{主题}}」，融合视觉风格「{{风格}}」{{#情绪}}（情绪基调：{{情绪}}）{{/情绪}}{{#画幅}}，按 {{画幅}} 设计调度{{/画幅}}，创作 {{镜头数}} 个可直接逐条派发给 Google Flow 生成视频的连贯英文分镜。' +
      '{{#主体}}\n【锁定主体/主角特征】{{主体}}{{/主体}}' +
      '{{#场景}}\n【锁定场景与时间光影】{{场景}}{{/场景}}' +
      '{{#避坑}}\n【画面避坑约束】请在提示词构图与调度中主动规避：{{避坑}}{{/避坑}}\n\n' +
      '请严格遵守以下电影级 AI 视频提示词规范：\n' +
      '1. 每条独立携带视觉圣经：Flow 逐段独立渲染，严禁使用 "same person / previous shot / continues from above" 等跨镜指代词；必须在 {{镜头数}} 条的每一条内各自完整写出核心主体外观、服饰材质、主光源方向与色调质感。\n' +
      '2. 情绪动作化（Show, Don\'t Tell）：禁止写抽象心理词（如 "feels lonely / looks excited"），必须具体化为可拍摄的肢体动作、视线停留、微表情或光影明暗变化。\n' +
      '3. 单镜纯度与流畅衔接：坚持「每镜 1 个核心物理动作 + 1 个克制稳定运镜」以防 AI 变形；保持 180° 空间轴线与运动方向一致，上一镜末尾 0.5 秒的位置、视线或光流自然承接为下一镜开篇第 0.5 秒的起始状态。\n' +
      '4. 纯净可派发输出格式：不要写开场白、结束语、标题、中文说明或 Markdown 加粗，也不要出现任何结构标签前缀；直接按 1. 2. 3. ... 格式输出 {{镜头数}} 段流畅自然的纯英文摄像机描写段落。'
  },
  {
    id: 'tpl-gemini-matchcut-storyboard',
    name: '丝滑转场分镜（匹配剪辑 / 遮挡拉镜）',
    mediaType: 'video',
    category: 'storyboard',
    outputLang: 'zh',
    description: '用前景遮挡横扫、几何形状对齐与运动速度匹配连接各镜，本地剪辑拼接顺滑无硬切感。',
    tags: ['Match Cut', '遮挡转场', '丝滑剪辑'],
    targetToolId: 'gemini',
    content:
      '请围绕核心主题「{{主题}}」，结合视觉风格「{{风格}}」{{#情绪}}（整体氛围：{{情绪}}）{{/情绪}}{{#画幅}}与 {{画幅}} 构图{{/画幅}}，设计 {{镜头数}} 个专门为「无痕转场（Match Cut / Foreground Wipe）」优化的 Google Flow 英文视频分镜。' +
      '{{#主体}}\n【锁定主体外观】{{主体}}{{/主体}}' +
      '{{#场景}}\n【锁定场景与光影】{{场景}}{{/场景}}' +
      '{{#避坑}}\n【规避事项】{{避坑}}{{/避坑}}\n\n' +
      '创作规范：\n' +
      '1. 自包含视觉锚点：每条分镜都完整复述主体服饰质感、色彩与主光源，禁止使用回指代词；情绪全部通过实体动作与光影反射表达。\n' +
      '2. 相邻转场设计：前几镜结尾设计虚焦前景物体顺势划过镜头或与核心动作速度匹配的几何/光线呼应，下一镜开篇顺同一运动矢量从遮挡后或相同视觉几何中心自然展开；每段片尾保留约 0.5 秒平稳运动便于叠化或平滑推进。\n' +
      '3. 纯净格式：严禁输出标题、加粗、中文解释或标签前缀，直接用 1. 2. 3. ... 输出 {{镜头数}} 段地道自然的纯英文 Flow 提示词。'
  },
  {
    id: 'tpl-gemini-keyframes-chain',
    name: '首尾帧接力分镜（Flow 帧生视频专用）',
    mediaType: 'video',
    category: 'storyboard',
    outputLang: 'zh',
    description: '专为 Flow Frames-to-Video 首尾帧续写打造，锁定上镜落幅姿态作为下镜起势锚点。',
    tags: ['首尾帧', '关键帧接力', '一镜到底感'],
    targetToolId: 'gemini',
    content:
      '请围绕主题「{{主题}}」与视觉风格「{{风格}}」{{#情绪}}（情绪节奏：{{情绪}}）{{/情绪}}{{#画幅}}，适配 {{画幅}} 构图{{/画幅}}，生成 {{镜头数}} 个适用于 Google Flow「首尾帧接力（Frames to Video）」工作流的连续英文视频分镜。' +
      '{{#主体}}\n【锁定主体外观】{{主体}}{{/主体}}' +
      '{{#场景}}\n【锁定场景空间】{{场景}}{{/场景}}' +
      '{{#避坑}}\n【画面避坑】{{避坑}}{{/避坑}}\n\n' +
      '规范要求：\n' +
      '1. 强首尾构图衔接：在每段英文描写开头自然界定画面起势位置与焦段，末尾自然收束到一个清晰的稳定姿态或景别构图，使第 N+1 镜的起势构图、朝向、手部/目光位置与光线承接上一镜结尾定格。\n' +
      '2. 坚持每条独立复述人物外观/服饰/光源细节，不用指代词；每镜仅安排单一连贯运镜，避免 180° 跳轴或过多运动指令冲突。\n' +
      '3. 不要标题、加粗、中文解释或结构标签前缀，直接按 1. 2. 3. ... 输出 {{镜头数}} 段紧凑纯英文画面提示词。'
  },
  {
    id: 'tpl-gemini-full-package',
    name: '全流程连贯企划（多镜脚本 + 匹配配乐）',
    mediaType: 'video',
    category: 'storyboard',
    outputLang: 'zh',
    description: '一次生成起承转合英文分镜队列 + --- 分隔后的同步 Flow Music 配乐指令，拆完即用。',
    tags: ['全流程', '分镜+配乐', '自动卡点'],
    targetToolId: 'gemini',
    content:
      '请围绕核心主题「{{主题}}」，融合视觉风格「{{风格}}」{{#情绪}}（核心氛围：{{情绪}}）{{/情绪}}{{#画幅}}与 {{画幅}} 构图{{/画幅}}，生成一套可直接批量生产的短视频完整方案。' +
      '{{#主体}}\n【锁定主角/主体】{{主体}}{{/主体}}' +
      '{{#场景}}\n【锁定场景时段】{{场景}}{{/场景}}' +
      '{{#避坑}}\n【避坑约束】{{避坑}}{{/避坑}}\n\n' +
      '请按以下两段格式严格输出：\n' +
      '1. 先输出 {{镜头数}} 个严格衔接的 Google Flow 英文视频分镜（开篇吸睛 → 环境展开 → 动作递进 → 视觉情绪高潮 → 留白收束）。每条均需完整复述主体外观、服装材质、主光与色调，禁止跨镜指代，将情绪具象为可拍动作与微表情，单镜只做 1 个主导物理动作与 1 个稳健运镜，并用片尾 0.5 秒动势/光线承接下一镜。不要标题、加粗或英文标签前缀。\n' +
      '2. 另起一行输出 --- 分隔符。\n' +
      '3. 在分隔符后仅输出 1 段适配 Flow Music 的英文配乐提示词（不要写编号或标题）：包含乐器编制、BPM、前奏呼吸感、随分镜推进的鼓点与和声层层推升，以及干净可淡出的片尾余韵。'
  },
  {
    id: 'tpl-gemini-narrative-short',
    name: '叙事微电影分镜（起承转合 6 镜）',
    mediaType: 'video',
    category: 'storyboard',
    outputLang: 'zh',
    description: '完整戏剧弧线，强约束动作顺接、视线匹配与昼夜光线连续，适合剧情短片。',
    tags: ['微电影', '剧情向', '视线匹配'],
    targetToolId: 'gemini',
    content:
      '请围绕故事核心「{{主题}}」，采用视觉风格「{{风格}}」{{#情绪}}（戏剧基调：{{情绪}}）{{/情绪}}{{#画幅}}并按 {{画幅}} 构图{{/画幅}}，设计 6 个连贯的叙事微电影 Google Flow 英文分镜（起 1-2 / 承 3-4 / 转 5 / 合 6）{{#镜头数}}（若已特别指定则顺滑调整为 {{镜头数}} 个节奏点）{{/镜头数}}。' +
      '{{#主体}}\n【人物角色固定特征】{{主体}}{{/主体}}' +
      '{{#场景}}\n【场景时空与光源】{{场景}}{{/场景}}' +
      '{{#避坑}}\n【规避项】{{避坑}}{{/避坑}}\n\n' +
      '导演规范：\n' +
      '1. 每条完整复述角色核心外貌（年龄感、发型、服饰与关键随身物件）、同一时段光线方向与胶片色调，禁止使用 "the same character / as before" 等指代。\n' +
      '2. 人物情绪必须通过细微物理动作、眼神停顿、触碰细节与光线变化展现；相邻镜利用动作顺接与视线匹配（人物看向一侧画外，下一镜揭示视线目标并保持视线轴线一致）。\n' +
      '3. 远景、中景、过肩与特写自然交替，每镜仅保留清晰稳定的单一运镜。\n' +
      '4. 不要开场白、标题、加粗或任何结构标签前缀，直接用 1. 2. 3. ... 编号输出纯英文分镜段落。'
  },
  {
    id: 'tpl-gemini-product-commercial',
    name: '商业产品大片（5 镜质感广告）',
    mediaType: 'video',
    category: 'storyboard',
    outputLang: 'zh',
    description: '悬念轮廓→微距肌理→环绕亮相→场景使用→干净留白定格，统一棚拍主光与材质反光。',
    tags: ['产品广告', '商业质感', '微距'],
    targetToolId: 'gemini',
    content:
      '请围绕产品/品牌主题「{{主题}}」，融合视觉风格「{{风格}}」{{#情绪}}（品牌调性：{{情绪}}）{{/情绪}}{{#画幅}}与 {{画幅}} 构图{{/画幅}}，策划 5 个商业广告级 Google Flow 英文分镜{{#镜头数}}（或精简/扩展为 {{镜头数}} 个阶段）{{/镜头数}}：悬念轮廓切入 → 微距材质与工艺质感 → 稳健环绕展现全貌 → 真实使用场景中景 → 干净居中与轮廓光定格（方便结尾叠加文案）。' +
      '{{#主体}}\n【产品外观与材质参数】{{主体}}{{/主体}}' +
      '{{#场景}}\n【布景台面与布光】{{场景}}{{/场景}}' +
      '{{#避坑}}\n【画面避坑】{{避坑}}{{/避坑}}\n\n' +
      '要求：\n' +
      '1. 每段完整复述产品造型、核心材质、主配色与棚拍主光/轮廓光方向（严禁使用跨镜指代或出现变形乱码文字）。\n' +
      '2. 相邻镜头保持一致的慢速优雅运镜与同向高光扫掠，使剪辑拼接丝滑高级。\n' +
      '3. 不要标题、加粗、中文解说或标签前缀，直接用 1. 2. 3. ... 输出纯英文 Flow 提示词。'
  },
  {
    id: 'tpl-gemini-documentary-vlog',
    name: '旅拍 / 人文纪实（5 镜空间漫游）',
    mediaType: 'video',
    category: 'storyboard',
    outputLang: 'zh',
    description: '外部抵达→穿过门廊→器物声色→人物瞬间→环境呼吸，空间动线与自然光影高度统一。',
    tags: ['旅拍Vlog', '人文纪实', '空间推进'],
    targetToolId: 'gemini',
    content:
      '请围绕主题「{{主题}}」，采用视觉风格「{{风格}}」{{#情绪}}（情绪感受：{{情绪}}）{{/情绪}}{{#画幅}}与 {{画幅}} 构图{{/画幅}}，撰写 5 个空间过渡极度自然的旅拍/人文纪实风格 Google Flow 英文分镜{{#镜头数}}（或按 {{镜头数}} 镜空间顺序展开）{{/镜头数}}：街景/外景缓步推进 → 穿过门框或前景虚焦进入内部 → 器物肌理与光影微距 → 真实人物神态与自然手部动作 → 退后半步给出环境全景呼吸留白。' +
      '{{#主体}}\n【焦点人物/风物】{{主体}}{{/主体}}' +
      '{{#场景}}\n【地点氛围与自然光时段】{{场景}}{{/场景}}' +
      '{{#避坑}}\n【规避项】{{避坑}}{{/避坑}}\n\n' +
      '要求：每段独立写入统一时段自然光、35mm 有机微晃质感与胶片色彩，以实体细节代替抽象抒情，上下镜动线、景深虚化与目光方向首尾衔接；不要标题或加粗，直接用 1. 2. 3. ... 输出纯英文段落。'
  },
  {
    id: 'tpl-gemini-anime-stylized',
    name: '国风 / 动漫分镜（锁画风防漂移）',
    mediaType: 'video',
    category: 'storyboard',
    outputLang: 'zh',
    description: '每一镜死锁二维线稿/赛璐璐/水墨等媒介词，彻底杜绝切换镜头时画面突变 3D 或写实摄影。',
    tags: ['国风动漫', '锁画风', '防3D漂移'],
    targetToolId: 'gemini',
    content:
      '请围绕主题「{{主题}}」，基于美术风格「{{风格}}」{{#情绪}}（氛围张力：{{情绪}}）{{/情绪}}{{#画幅}}与 {{画幅}} 构图{{/画幅}}，编写 {{镜头数}} 个画风严格锁定的动画/国风 Google Flow 英文分镜。' +
      '{{#主体}}\n【角色设定（发型/服饰/配色）】{{主体}}{{/主体}}' +
      '{{#场景}}\n【世界观场景与光色】{{场景}}{{/场景}}' +
      '{{#避坑}}\n【避坑限制】{{避坑}}{{/避坑}}\n\n' +
      '核心规范：\n' +
      '1. 防漂移死锁：必须在 {{镜头数}} 条的每一条中都原样写全同一美术媒介、线条粗细与上色风格关键词（如 2D hand-drawn anime, stylized cel shading / painterly ink-wash textures, consistent line weight），严禁混用矛盾的写实摄影术语。\n' +
      '2. 每条完整复述角色发型、服饰纹样与场景光色，不用跨镜指代；人物情绪用发丝飘动、衣袂动作与光影切换表现；利用风势与构图重心转移连接下一镜。\n' +
      '3. 不要开场白或加粗标题，直接输出 1. 2. 3. ... 共 {{镜头数}} 段纯英文提示词。'
  },
  {
    id: 'tpl-gemini-explainer-visual',
    name: '知识科普 / 干货视觉化分镜（抽象转画面）',
    mediaType: 'video',
    category: 'storyboard',
    outputLang: 'zh',
    description: '把抽象概念或原理拆成可拍摄的物理隐喻、微缩模型与光线流动画面，拒绝呆板幻灯片。',
    tags: ['科普视觉化', '物理隐喻', '无乱码文字'],
    targetToolId: 'gemini',
    content:
      '请将抽象主题/核心概念「{{主题}}」转化为直观震撼的视觉隐喻，结合视觉风格「{{风格}}」{{#情绪}}（叙事节奏：{{情绪}}）{{/情绪}}{{#画幅}}与 {{画幅}} 构图{{/画幅}}，设计 {{镜头数}} 个 Google Flow 英文分镜。' +
      '{{#主体}}\n【核心隐喻物体/演示主体】{{主体}}{{/主体}}' +
      '{{#场景}}\n【空间实验台/宏大场景】{{场景}}{{/场景}}' +
      '{{#避坑}}\n【严禁事项】{{避坑}}{{/避坑}}\n\n' +
      '视觉化要求：\n' +
      '1. 抽象转实拍意象：严禁生成需要屏幕大段文字、PPT 图表或说话人头像的画面（AI 视频文字易乱码），必须转化为实体物件运转、微缩模型、光束传导、水波/颗粒演化或宏观尺度对比。\n' +
      '2. 逻辑逐镜递进：从日常误区触发 → 内部机制微观拆解 → 临界转换视觉高潮 → 落地回归直观图景展开，每段完整复述统一材质与色调，上一镜末端焦点自然放大或穿过进入下一镜。\n' +
      '3. 纯净格式：不要标题、加粗、中文解释或标签前缀，直接用 1. 2. 3. ... 输出 {{镜头数}} 段纯英文提示词。'
  },
  {
    id: 'tpl-gemini-sensory-asmr',
    name: '美食 / 手作 ASMR 感官分镜（微距质感）',
    mediaType: 'video',
    category: 'storyboard',
    outputLang: 'zh',
    description: '放大刀锋切面、热气升腾、流体倾倒与指尖触感等物理微细节，极易拍出高级治愈感。',
    tags: ['美食手作', 'ASMR微距', '物理质感'],
    targetToolId: 'gemini',
    content:
      '请围绕美食或手作主题「{{主题}}」，使用视觉风格「{{风格}}」{{#情绪}}（感官节奏：{{情绪}}）{{/情绪}}{{#画幅}}与 {{画幅}} 构图{{/画幅}}，创作 {{镜头数}} 个富有沉浸感与物理细节的 Google Flow 英文分镜。' +
      '{{#主体}}\n【核心食材/器物细节】{{主体}}{{/主体}}' +
      '{{#场景}}\n【工作台面与侧逆光】{{场景}}{{/场景}}' +
      '{{#避坑}}\n【规避项】{{避坑}}{{/避坑}}\n\n' +
      '拍摄规范：\n' +
      '1. 放大微观物理细节：聚焦纹理肌理、水滴/油脂光泽、升腾热气、酥脆裂纹或流体慢速倾倒的顺滑物理轨迹，只描写手部与器物交互的单个清晰动作。\n' +
      '2. 每条独立锁定相同的桌面材质（如深色原木/粗陶/拉丝不锈钢）、侧逆光角度与微距浅景深；相邻镜头利用切割落刀、蒸汽消散或勺子移出完成流畅过渡。\n' +
      '3. 不要标题、加粗或多余解释，直接输出 1. 2. 3. ... 共 {{镜头数}} 段纯英文摄影机提示词。'
  },

  // 1b. 衔接润色与精准打磨（continuity，6 套）
  {
    id: 'tpl-gemini-brief-clarify',
    name: '模糊灵感 → 精准导演简报（先校准再出分镜）',
    mediaType: 'video',
    category: 'continuity',
    outputLang: 'zh',
    description: '想法还比较模糊时先发给 Gemini 扩展成角色、光影、节奏和 3 个确认问题，避免直接生成跑偏。',
    tags: ['想法扩展', '防跑偏', '前期定调'],
    targetToolId: 'gemini',
    content:
      '我有一个初步的视频创意：「{{主题}}」\n' +
      '初步视觉风格倾向：「{{风格}}」' +
      '{{#主体}}\n已设定主角/主体：{{主体}}{{/主体}}' +
      '{{#场景}}\n已设定场景/光影：{{场景}}{{/场景}}' +
      '{{#情绪}}\n期望情绪节奏：{{情绪}}{{/情绪}}' +
      '{{#画幅}}\n目标画幅：{{画幅}}{{/画幅}}' +
      '{{#避坑}}\n明确避坑项：{{避坑}}{{/避坑}}\n\n' +
      '请先不要急着写出完整分镜，而是用中文先帮我把模糊想法结构化落定为一份「可执行导演简报」：\n' +
      '1. 【补全主角/主体锚点卡】：给出一段可直接填回「主体」框的中英双语精准外貌/服饰/材质定妆描述（约 60 字英文）。\n' +
      '2. 【补全场景与光影基调】：给出可直接填回「场景」框的时间段、主光源方向、色彩搭配与环境细节。\n' +
      '3. 【{{镜头数}} 镜视觉故事弧线】：用一句话概括每一镜的核心画面动作与镜头推进逻辑。\n' +
      '4. 【3 个关键确认选择题】：向我提出最影响成片效果的 3 个决策问题（例如景别侧重、节奏快慢、核心转折），方便我确认后直接拆出精准分镜。'
  },
  {
    id: 'tpl-gemini-visual-bible',
    name: '锁定「角色 / 场景视觉圣经」锚点卡',
    mediaType: 'video',
    category: 'continuity',
    outputLang: 'zh',
    description: '将简短概念扩写为可复制复用的一整套英文人物 DNA 与场景光照规范，锁死系列一致性。',
    tags: ['角色一致性', '视觉DNA', '系列复用'],
    targetToolId: 'gemini',
    content:
      '请根据我的设定主题「{{主题}}」与风格倾向「{{风格}}」' +
      '{{#主体}}（核心主体参考：{{主体}}）{{/主体}}' +
      '{{#场景}}（核心场景参考：{{场景}}）{{/场景}}' +
      '{{#情绪}}（气质情绪：{{情绪}}）{{/情绪}}，为我在 Google Flow 制作系列连贯视频提炼一套可直接复制复用的英文「视觉圣经锚点卡」：\n\n' +
      '1. 【Subject DNA 英文锚点】：用约 35-55 个具体英文词死锁主体年龄、面部轮廓、发型发色、服装层次面料、配色与标志性细节（不含变化中的动作词，方便在所有分镜与定妆图里原样粘贴）。\n' +
      '2. 【Environment & Lighting 英文锚点】：用约 35-50 个具体英文词死锁地点建筑特征、材质氛围、精确时间段、主光/轮廓光方向、色温与空气雾气。\n' +
      '3. 【Camera & Style 英文后缀】：一句可直接加在每条 Flow 提示词末尾的画幅、焦段景深、色彩风格与质感约束{{#画幅}}（适配 {{画幅}}）{{/画幅}}{{#避坑}}（规避：{{避坑}}）{{/避坑}}。\n' +
      '请把以上 3 部分清晰分隔列出，方便我直接复制填回侧边栏上方「主体 / 场景 / 风格」长期复用。'
  },
  {
    id: 'tpl-gemini-targeted-refine',
    name: '局部精准微调（保留主体，只改指定细节）',
    mediaType: 'video',
    category: 'continuity',
    outputLang: 'zh',
    description: '在主题框写明「原提示词 + 修改要求」，冻结原有画风主体只改指定局部。',
    tags: ['精准微调', '不推翻重来', '局部改动'],
    targetToolId: 'gemini',
    content:
      '下面是一条已经接近理想的提示词及我的修改要求：\n\n' +
      '【原提示词与修改诉求】\n{{主题}}\n\n' +
      '{{#主体}}需要严格冻结的主体特征：{{主体}}\n{{/主体}}' +
      '{{#场景}}需要保持的场景光影：{{场景}}\n{{/场景}}' +
      '{{#风格}}视觉风格参考：{{风格}}\n{{/风格}}' +
      '{{#避坑}}避坑底线：{{避坑}}\n{{/避坑}}' +
      '请在不破坏原有主体身份、核心服饰、构图基调与连贯性的前提下，精准落实上述局部改动，直接输出修改后的 1 段完整纯英文 Google Flow 提示词（不要解释改了哪里、不要引号或标题，方便我直接覆盖原分镜）。'
  },
  {
    id: 'tpl-gemini-continuity-rewrite',
    name: '已有分镜「丝滑衔接」精修器',
    mediaType: 'video',
    category: 'continuity',
    outputLang: 'zh',
    description: '把零散草稿粘贴到「主题」框，自动补全视觉圣经、清零指代并重写头尾动作承接。',
    tags: ['老稿精修', '消跳脱', '衔接改造'],
    targetToolId: 'gemini',
    content:
      '下面是我现有的分镜脚本草稿（目前镜头之间偏割裂或表述还不够贴近 Google Flow 拍摄规范），请结合视觉风格「{{风格}}」{{#情绪}}（氛围：{{情绪}}）{{/情绪}}{{#画幅}}与 {{画幅}} 构图{{/画幅}}帮我整体精修重构：' +
      '{{#主体}}\n【锁定主体特征】{{主体}}{{/主体}}' +
      '{{#场景}}\n【锁定场景光影】{{场景}}{{/场景}}' +
      '{{#避坑}}\n【避坑限制】{{避坑}}{{/避坑}}\n\n' +
      '【原始分镜】\n{{主题}}\n\n' +
      '重构要求：\n' +
      '1. 统一视觉圣经：把一致的人物外貌、服饰材质、光源方向与色调完整写入每一条分镜（彻底删除 "same / previous" 等跨镜指代）。\n' +
      '2. 动作化与单一运镜：把抽象心理情绪改为可拍物理动作，每条只保留 1 个清晰核心动作与 1 个平稳运镜。\n' +
      '3. 修正头尾衔接：保证 180° 轴线一致，第 N 镜片尾 0.5 秒的动作矢量或光流自然滑入第 N+1 镜开篇。\n' +
      '4. 保持原有镜头数量与故事顺序，不要开场白、说明文字、加粗或英文标签前缀，直接按 1. 2. 3. ... 输出纯英文 Flow 提示词列表，方便一键拆分覆盖队列。'
  },
  {
    id: 'tpl-gemini-bridge-shot',
    name: '两镜头间生成「过渡桥接镜头」',
    mediaType: 'video',
    category: 'continuity',
    outputLang: 'zh',
    description: '在主题框填写前后两段硬切镜头，生成 3 个可选 B-roll / 遮挡 / 光影过渡空镜。',
    tags: ['补桥接镜', '救硬切', '过渡B-roll'],
    targetToolId: 'gemini',
    content:
      '我在剪辑中发现前后两个镜头直接拼接过于生硬：\n\n【前后镜头描述】\n{{主题}}\n\n' +
      '统一视觉风格约束：「{{风格}}」{{#画幅}}，画幅 {{画幅}}{{/画幅}}{{#情绪}}，情绪基调 {{情绪}}{{/情绪}}。' +
      '{{#场景}}\n共享环境背景参考：{{场景}}{{/场景}}' +
      '{{#避坑}}\n严格避坑：{{避坑}}{{/避坑}}\n' +
      '请为这两个镜头之间设计 3 个不同思路的 3 秒过渡桥接镜头英文 Google Flow 提示词供我择一插入：\n' +
      '1. 细节过场缓冲（提取共有材质、局部手部动作或环境物件微距衔接两镜）\n' +
      '2. 前景遮挡/动势匹配（与前后镜头同向运动的虚焦前景划过或顺势摇镜揭示）\n' +
      '3. 光影氛围呼吸（利用同色系光线变化、倒影或散焦光斑完成情绪软着陆）\n' +
      '要求每条自带完整画风与光源锚点，片尾保持 0.5 秒稳定出点；不要写中文解释、加粗或标签前缀，直接按 1. 2. 3. 输出 3 段纯英文提示词。'
  },
  {
    id: 'tpl-gemini-polish-flow',
    name: '中文构想转 Flow 电影级英文（含运镜与光影）',
    mediaType: 'video',
    category: 'continuity',
    outputLang: 'zh',
    description: '将单句中文创意扩展为起落平稳、仅含清晰主动作与电影光影的纯英文单镜提示词。',
    tags: ['单镜润色', '中译英', '起落留白'],
    targetToolId: 'gemini',
    content:
      '请将画面构想「{{主题}}」结合视觉风格「{{风格}}」{{#情绪}}与氛围「{{情绪}}」{{/情绪}}{{#画幅}}（适配 {{画幅}} 构图）{{/画幅}}，润色并改写为 1 段可直接粘贴到 Google Flow 生成视频的电影级英文提示词。' +
      '{{#主体}}\n【指定主体细节】{{主体}}{{/主体}}' +
      '{{#场景}}\n【指定场景时间光影】{{场景}}{{/场景}}' +
      '{{#避坑}}\n【画面避坑】{{避坑}}{{/避坑}}\n\n' +
      '要求：\n' +
      '- 把主观抽象形容词转化为可拍摄的具体姿态、材质与光线对比；\n' +
      '- 严格控制为「1 个清晰主体物理动作 + 1 个稳健可控运镜」，起幅干净、结尾自然延伸半秒便于剪辑接续；\n' +
      '- 写清主光源方向、色彩基调、焦段景深与微细节。\n' +
      '请直接输出最终英文段落，不要附加中文解释、引号、标题或标签前缀。'
  },

  // 1c. Flow 单镜直发（flow，2 套，默认纯中文直发，支持一键切英文）
  {
    id: 'tpl-flow-cinematic',
    name: 'Flow 电影级一镜到底运镜',
    mediaType: 'video',
    category: 'flow',
    outputLang: 'zh',
    description: '单动作 + 单稳健推进跟拍模板，默认纯中文直发 Flow，可在上方一键切换纯英文版。',
    tags: ['一镜到底', '稳健运镜', '中英双语'],
    targetToolId: 'flow',
    content:
      '电影级 4K 一镜到底画面{{#画幅}}（采用{{画幅}}）{{/画幅}}，表现「{{主题}}」{{#主体}}，聚焦核心主体：{{主体}}{{/主体}}{{#场景}}，置身{{场景}}{{/场景}}，视觉风格：{{风格}}{{#情绪}}，情绪氛围：{{情绪}}{{/情绪}}。全片保持单一连贯的实体动作与平稳推进跟拍运镜，明确一致的主光源与轮廓光层次、浅景深焦段质感与自然胶片颗粒，起幅稳妥、结尾自然留白干净定格{{#避坑}}，严格避免{{避坑}}{{/避坑}}。',
    enContent:
      'Cinematic 4K continuous shot{{#画幅}} framed in {{画幅}}{{/画幅}} of {{主题}}{{#主体}}, featuring {{主体}}{{/主体}}{{#场景}}, set in {{场景}}{{/场景}}, aesthetic style: {{风格}}{{#情绪}}, expressing {{情绪}}{{/情绪}}, single coherent physical action paired with one smooth stabilized dolly-in tracking movement, consistent directional key lighting and rich rim highlights, shallow depth of field, subtle organic film grain, steady opening beat settling cleanly at the end{{#避坑}}, strictly avoiding {{避坑}}{{/避坑}}.'
  },
  {
    id: 'tpl-flow-transition-clip',
    name: 'Flow 遮挡 / 光影转场空镜',
    mediaType: 'video',
    category: 'flow',
    outputLang: 'zh',
    description: '专为剪辑过渡准备的 4 秒前景掠过 / 光影流转空镜素材，默认中文直发 Flow。',
    tags: ['转场空镜', '前景掠过', '中英双语'],
    targetToolId: 'flow',
    content:
      '4 秒丝滑电影感转场过渡空镜{{#画幅}}（采用{{画幅}}）{{/画幅}}，围绕「{{主题}}」延伸过渡画面{{#场景}}，背景环境为{{场景}}{{/场景}}，视觉风格：{{风格}}{{#情绪}}，情绪基调：{{情绪}}{{/情绪}}。利用虚化前景剪影顺滑掠过镜头，引出流转的光影光束与清晰环境材质细节，浅景深自然胶片质感，运动轨迹平滑流畅、结尾保持画面干净稳定{{#避坑}}，避免{{避坑}}{{/避坑}}。',
    enContent:
      'Smooth 4-second cinematic transition B-roll shot{{#画幅}} in {{画幅}}{{/画幅}} inspired by {{主题}}{{#场景}}, within {{场景}}{{/场景}}, visual style: {{风格}}{{#情绪}}, carrying {{情绪}}{{/情绪}}, soft out-of-focus foreground silhouette sweeping smoothly across the lens to reveal drifting atmospheric light beams and crisp environmental texture, shallow depth of field, seamless fluid motion curve, natural film look{{#避坑}}, avoiding {{避坑}}{{/避坑}}.'
  },

  // ======================== 2. 音乐领域（music，14 套） ========================
  // 2a. Gemini 生成 Flow Music 英文提示词（music-prompt，7 套）
  {
    id: 'tpl-gemini-music-producer',
    name: '全能 AI 音乐制作人（Gemini → Flow Music 词）',
    mediaType: 'music',
    category: 'music-prompt',
    outputLang: 'zh',
    description: '参考 Suno/Udio/Lyria 编曲词规范，让 Gemini 输出可直接粘贴 Flow Music 的纯英文音乐提示词。',
    tags: ['Gemini写乐词', '全能制作人', 'FlowMusic规范'],
    targetToolId: 'gemini',
    content:
      '请作为资深 AI 音乐制作人（熟悉 Suno / Udio / Google Flow Music 提示词工程），围绕音乐主题「{{主题}}」与目标曲风/风格「{{风格}}」' +
      '{{#情绪}}，结合情绪弧线「{{情绪}}」{{/情绪}}' +
      '{{#主体}}，核心配器或声线设定「{{主体}}」{{/主体}}' +
      '{{#场景}}，对应画面或听觉场景「{{场景}}」{{/场景}}' +
      '{{#避坑}}，严格规避：{{避坑}}{{/避坑}}，编写 1 段可直接粘贴进 Google Flow Music 制作音乐的纯英文提示词。\n\n' +
      '请完整融合以下专业维度到一段流畅自然的英文描述中：\n' +
      '1. 流派与子曲风（Genre / Subgenre & Era vibe）及明确的人声或纯器乐定位；\n' +
      '2. 速度与律动（BPM / Tempo、拍号与鼓组律动特征，如 swung groove / four-on-the-floor）；\n' +
      '3. 和声色彩与核心配器分层（主奏旋律乐器、铺底音色、贝斯线与打击乐质感）；\n' +
      '4. 动态段落推进（Intro 呼吸入场 → Verse/Build 铺陈 → Chorus/Climax 情绪高潮 → Clean Outro 干净淡出收尾）；\n' +
      '5. 混音与声场质感（Stereo width, analog warmth / crisp modern studio mix, hall/room reverb）。\n' +
      '严格格式要求：直接输出最终 1 段纯英文 Flow Music 提示词，不要任何中文解释、标签前缀、引号、标题或编号。'
  },
  {
    id: 'tpl-gemini-music-pop-citypop',
    name: '流行 / City Pop / R&B 旋律编曲词（Gemini）',
    mediaType: 'music',
    category: 'music-prompt',
    outputLang: 'zh',
    description: '打造高记忆点流行歌/都市复古律动提示词，支持人声质感或纯伴奏，写完即发 Flow Music。',
    tags: ['流行歌', 'CityPop', 'R&B律动'],
    targetToolId: 'gemini',
    content:
      '请为 Google Flow Music 创作 1 段流行 / City Pop / 现代 R&B 风格的纯英文编曲提示词，围绕歌曲主题「{{主题}}」与曲风参考「{{风格}}」' +
      '{{#情绪}}，传递情绪「{{情绪}}」{{/情绪}}' +
      '{{#主体}}，人声/主奏特色：{{主体}}{{/主体}}' +
      '{{#场景}}，画面氛围：{{场景}}{{/场景}}' +
      '{{#避坑}}，并规避：{{避坑}}{{/避坑}}。\n\n' +
      '编曲规范：\n' +
      '- 设定合适律动速度（102–118 BPM 区间，写清 slap bass 或 warm sub-bass 律动与紧实 crisp snare 拍点）；\n' +
      '- 突出洗脑抓耳的副歌和弦进行、光泽感 FM 电钢 / 模拟合成铜管 / 清亮吉他泛音拨弦；\n' +
      '- 若未指定纯器乐，可写明柔润富有呼吸感的人声或和声点缀；若用户要求纯器乐则写明 hooky lead melody 代替人声；\n' +
      '- 体现 Intro → Pre-Chorus 抬升 → Catchy Chorus 绽放 → Clean Outro 流畅收尾，以及电台级通透混音。\n' +
      '直接输出最终 1 段纯英文提示词，不要中文、标题、引号或编号。'
  },
  {
    id: 'tpl-gemini-music-cinematic-ost',
    name: '电影配乐 / 史诗交响 / 预告片张力（Gemini）',
    mediaType: 'music',
    category: 'music-prompt',
    outputLang: 'zh',
    description: '紧贴分镜情绪曲线设计弦乐/圆号/打击乐推进，为剪辑成片打造可直接淡出的电影级 OST。',
    tags: ['电影配乐', '史诗交响', '分镜卡点'],
    targetToolId: 'gemini',
    content:
      '请作为好莱坞电影配乐作曲家，为主题「{{主题}}」与风格基调「{{风格}}」' +
      '{{#镜头数}}（匹配约 {{镜头数}} 个镜头节奏的起承转合）{{/镜头数}}' +
      '{{#情绪}}，情绪推进：{{情绪}}{{/情绪}}' +
      '{{#主体}}，主奏编制重点：{{主体}}{{/主体}}' +
      '{{#场景}}，画面情境：{{场景}}{{/场景}}' +
      '{{#避坑}}，严格规避：{{避坑}}{{/避坑}}，生成 1 段用于 Google Flow Music 的纯英文电影配乐提示词。\n\n' +
      '配乐设计要求：\n' +
      '1. 从留白呼吸的前奏（如 solo felt piano / soft atmospheric strings / subtle synth pulse）稳步切入，给开头画面和旁白留出空间；\n' +
      '2. 中段通过弦乐固定音型（cello/viola ostinato）、低频脉冲与渐强镲片/太鼓推高悬念或戏剧张力；\n' +
      '3. 在后半段迎来宏大高潮或情感释放（soaring violins, heroic French horns & cinematic impacts），最后留出干净、温暖且自然延长衰减的尾音（clean resolving outro tail ready for fade-out）；\n' +
      '4. 写明音乐厅自然空间混响（wide orchestral hall reverb）与宽广动态。直接输出纯英文段落，不要任何中文、标题或引号。'
  },
  {
    id: 'tpl-gemini-music-electronic-edm',
    name: '电子舞曲 / Synthwave / 赛博鼓点（Gemini）',
    mediaType: 'music',
    category: 'music-prompt',
    outputLang: 'zh',
    description: '精准控制模拟合成器音色、118–132 BPM 鼓机、侧链脉冲与 Riser/Drop 结构，适配 Flow Music。',
    tags: ['电子舞曲', 'Synthwave', '赛博节拍'],
    targetToolId: 'gemini',
    content:
      '请为 Google Flow Music 撰写 1 段电子音乐 / Synthwave / EDM 风格的纯英文提示词，围绕主题「{{主题}}」与声音审美「{{风格}}」' +
      '{{#情绪}}，氛围能量：{{情绪}}{{/情绪}}' +
      '{{#主体}}，核心音色元素：{{主体}}{{/主体}}' +
      '{{#场景}}，灵感场景：{{场景}}{{/场景}}' +
      '{{#避坑}}，规避项：{{避坑}}{{/避坑}}。\n\n' +
      '制作要点：\n' +
      '- 精确写出 BPM（如 120–128 BPM）与鼓组质感（punchy four-on-the-floor kick / gated 80s snare / crisp hi-hats）；\n' +
      '- 描述标志性合成器音色（warm analog Juno pads, driving arpeggiated saw bass, shimmering lead, sidechain compression）；\n' +
      '- 设计清晰的能量曲线：filtered intro → tension riser & snare roll build-up → euphoric melodic drop → tight clean outro；\n' +
      '- 强调现代清晰高频、饱满可控超低频与宽广立体声像（clean modern master, no muddy low-end）。\n' +
      '严禁中文说明、标题、加粗或引号，直接输出 1 段纯英文 Flow Music 提示词。'
  },
  {
    id: 'tpl-gemini-music-guofeng-folk',
    name: '国风新民乐 / 治愈原声民谣（Gemini）',
    mediaType: 'music',
    category: 'music-prompt',
    outputLang: 'zh',
    description: '精准描摹古筝/竹笛/二胡五声音阶留白或木吉他指弹颗粒感，告别电子味与乐器喧宾夺主。',
    tags: ['国风民乐', '原声民谣', '东方留白'],
    targetToolId: 'gemini',
    content:
      '请为 Google Flow Music 打造 1 段东方国风新民乐或治愈原声木器乐风格的纯英文提示词，主题：「{{主题}}」，风格方向：「{{风格}}」' +
      '{{#情绪}}，意境情绪：{{情绪}}{{/情绪}}' +
      '{{#主体}}，指定主奏乐器：{{主体}}{{/主体}}' +
      '{{#场景}}，画面情境：{{场景}}{{/场景}}' +
      '{{#避坑}}，严格规避：{{避坑}}{{/避坑}}。\n\n' +
      '写词规范：\n' +
      '1. 若偏向国风，突出五声音阶（pentatonic scale）、古筝清脆拨弦琶音（guzheng plucked arpeggios）、空灵竹笛（bamboo dizi flute）或深情二胡线条与轻柔现代鼓点融合，保留山水画般的留白呼吸感；\n' +
      '2. 若偏向原声民谣，突出贴耳自然的钢弦木吉他指弹（intimate fingerpicked acoustic guitar）、轻刷小鼓（brushed snare）与温暖原声贝斯；\n' +
      '3. 控制声部精简清澈（最多 3-4 件核心乐器分工明确），写明温润自然声场与柔和渐弱收尾。\n' +
      '直接输出 1 段纯英文 Flow Music 提示词，不要任何中文、标题或引号。'
  },
  {
    id: 'tpl-gemini-music-hiphop-lofi',
    name: 'Lo-Fi 助眠 / 深夜爵士 / Trap 节拍（Gemini）',
    mediaType: 'music',
    category: 'music-prompt',
    outputLang: 'zh',
    description: '适合学习/Vlog/咖啡馆背景或街头说唱伴奏，按 Suno/Beatmaker 规范写出摆动律动与采样质感。',
    tags: ['Lo-Fi节拍', '深夜爵士', 'Trap伴奏'],
    targetToolId: 'gemini',
    content:
      '请围绕主题「{{主题}}」与曲风质感「{{风格}}」' +
      '{{#情绪}}（氛围：{{情绪}}）{{/情绪}}' +
      '{{#主体}}（重点音色/采样：{{主体}}）{{/主体}}' +
      '{{#场景}}（空间场景：{{场景}}）{{/场景}}' +
      '{{#避坑}}（避坑约束：{{避坑}}）{{/避坑}}，为 Google Flow Music 编写 1 段 Beatmaker 级的纯英文编曲提示词（适配 Lo-Fi Hip-Hop / 深夜爵士 / Modern Trap 伴奏方向）。\n\n' +
      '请体现：\n' +
      '- 精确的速度与鼓组拍感（Lo-Fi/爵士约 74–90 BPM 慵懒 swung pocket；Trap 约 135–145 BPM half-time 滚奏踩镲 + 饱满 808 低音）；\n' +
      '- 和声与采样质地（warm Rhodes jazz seventh chords, muted trumpet/sax texture, tape saturation, subtle vinyl/rain ambience 或 dark bell motif）；\n' +
      '- 清晰干净的混音留白（clean low-mid separation）与自然循环友好的平稳收尾。\n' +
      '直接输出 1 段纯英文 Flow Music 提示词，禁止出现中文、标签前缀或引号。'
  },
  {
    id: 'tpl-gemini-music-3-variations',
    name: '一主题 3 风格音乐对比（拆队列逐条发 Flow Music）',
    mediaType: 'music',
    category: 'music-prompt',
    outputLang: 'zh',
    description: '同一创意让 Gemini 一次输出 3 种风格 Flow Music 英文提示词，拆分后逐条试听挑选最佳 BGM。',
    tags: ['3方案对比', '队列试听', '快速挑歌'],
    targetToolId: 'gemini',
    content:
      '请围绕同一个创作主题「{{主题}}」{{#风格}}（核心风格基调参考：{{风格}}）{{/风格}}' +
      '{{#情绪}}（基础情绪：{{情绪}}）{{/情绪}}' +
      '{{#场景}}（应用画面场景：{{场景}}）{{/场景}}' +
      '{{#避坑}}（统一避坑要求：{{避坑}}）{{/避坑}}，为我设计 3 套气质迥异、可直接逐条粘贴到 Google Flow Music 制作对比的纯英文音乐提示词方案：\n\n' +
      '1. 【治愈/松弛氛围方向】（如 Lo-Fi、原声吉他/钢琴或轻量 Ambient，强调呼吸感与伴随性）；\n' +
      '2. 【现代律动/流行方向】（如 City Pop、Indie Pop、现代 R&B 或轻快电子，强调记忆点与明快推进）；\n' +
      '3. 【电影张力/情绪高能方向】（如电影配乐弦乐/合成器融合、Synthwave 或史诗脉冲，强调戏剧冲突与高潮释放）。\n\n' +
      '严格格式要求：每条必须自包含流派、BPM、核心乐器编制、段落演变、混音质感与干净尾音；不要写任何中文说明、标题、分类标签或 Markdown 加粗，直接按 1. 2. 3. 输出 3 段纯英文 Flow Music 提示词，方便我一键拆分进队列逐条发送。'
  },

  // 2b. Flow Music 风格直发模板（music-direct，7 套，默认纯中文渲染直发，可一键切换英文版）
  {
    id: 'tpl-flowmusic-bgm',
    name: 'Flow Music 分段情绪配乐（贴合转场节奏）',
    mediaType: 'music',
    category: 'music-direct',
    outputLang: 'zh',
    description: '动态配乐提示词，按主题与情绪自动匹配律动和呼吸感，默认中文直发 Flow Music（可一键切英文）。',
    tags: ['氛围粘合', '转场鼓点', '中英双语'],
    targetToolId: 'flowmusic',
    content:
      '电影感纯器乐动态配乐，围绕「{{主题}}」{{#场景}}（场景：{{场景}}）{{/场景}}定制。音乐风格：{{风格}}{{#情绪}}，传递{{情绪}}氛围{{/情绪}}。柔和大气音垫前奏营造自然呼吸感，约 96 BPM 稳健暖色脉动进入并粘合镜头转场，中段叠加旋律爬升与细腻打击乐推起段落张力，专业录音室混音质感、纯器乐无人声、以温暖干净的尾奏自然淡出收尾{{#避坑}}，严格避免{{避坑}}{{/避坑}}。',
    enContent:
      'Cohesive cinematic instrumental soundtrack tailored for {{主题}}{{#场景}} ({{场景}}){{/场景}}, matching visual mood of {{风格}}{{#情绪}}, {{情绪}}{{/情绪}}, gentle atmospheric intro pad breathing smoothly, steady warm pulse entering at 96 BPM to glue scene transitions, subtle melodic lift and tactile percussion swells bridging visual cuts, clean warm resolving outro tail ready for smooth fade-out, studio mix{{#避坑}}, avoiding {{避坑}}{{/避坑}}.'
  },
  {
    id: 'tpl-flowmusic-lofi-chill',
    name: 'Flow Music Lo-Fi / Chillhop 学习助眠节拍',
    mediaType: 'music',
    category: 'music-direct',
    outputLang: 'zh',
    description: '78 BPM 慵懒摇摆鼓点 + Rhodes 电钢爵士和弦 + 黑胶暖噪，适合学习、Vlog 与深夜陪伴。',
    tags: ['Lo-Fi', 'Chillhop', '中英双语'],
    targetToolId: 'flowmusic',
    content:
      '温暖慵懒的 Lo-Fi / Chillhop 纯器乐节拍，灵感来自「{{主题}}」{{#场景}}，描绘{{场景}}的静谧氛围{{/场景}}。曲风质感：{{风格}}{{#情绪}}，情绪氛围：{{情绪}}{{/情绪}}{{#主体}}，突出{{主体}}{{/主体}}。78 BPM 轻柔摇摆鼓点配合松弛低音线条与 Rhodes 电钢爵士七和弦前奏，搭配柔和模拟磁带饱和与细腻黑胶暖噪质感，段落层次清澈稳定、纯器乐无人声、尾奏自然干净淡出收尾{{#避坑}}，避免{{避坑}}{{/避坑}}。',
    enContent:
      'Warm lo-fi chillhop instrumental beat inspired by {{主题}}{{#场景}}, atmosphere of {{场景}}{{/场景}}, genre and texture: {{风格}}{{#情绪}}, {{情绪}}{{/情绪}}{{#主体}}, spotlighting {{主体}}{{/主体}}, 78 BPM swung boom-bap drum pocket with soft dusty snare and mellow bassline, lush Rhodes electric piano seventh chords, gentle analog tape saturation and subtle vinyl warmth, relaxed cohesive arrangement with a smooth clean fade-out ending, strictly instrumental studio mix{{#避坑}}, avoiding {{避坑}}{{/避坑}}.'
  },
  {
    id: 'tpl-flowmusic-citypop-pop',
    name: 'Flow Music 城市流行 City Pop / 轻快流行',
    mediaType: 'music',
    category: 'music-direct',
    outputLang: 'zh',
    description: '114 BPM 放克贝斯律动 + 复古闪亮 FM 电钢与合成器铜管，适合都市街拍与时尚片。',
    tags: ['CityPop', '流行律动', '中英双语'],
    targetToolId: 'flowmusic',
    content:
      '精致明快的城市流行 City Pop 律动配乐，围绕「{{主题}}」创作{{#场景}}，呈现{{场景}}景象{{/场景}}。声音风格：{{风格}}{{#情绪}}，传递{{情绪}}情绪{{/情绪}}{{#主体}}，主奏突出{{主体}}{{/主体}}。114 BPM 紧实清脆鼓点与律动放克贝斯打底，闪亮 FM 电钢和弦与干净节奏吉他切音推进前奏至高光副歌段落，点缀复古合成器铜管音色，开阔通透的专业混音质感、纯器乐无人声、尾奏利落干净收束{{#避坑}}，避免{{避坑}}{{/避坑}}。',
    enContent:
      'Polished upbeat pop and 80s City Pop groove built around {{主题}}{{#场景}} set in {{场景}}{{/场景}}, sonic style: {{风格}}{{#情绪}}, expressing {{情绪}}{{/情绪}}{{#主体}}, highlighting {{主体}}{{/主体}}, 114 BPM tight crisp drums and funky slap bassline, sparkling FM electric piano chords, bright clean rhythm guitar chops, uplifting chorus hook with lush retro synth brass accents and wide radio-ready mix ending in a crisp clean outro{{#避坑}}, avoiding {{避坑}}{{/避坑}}.'
  },
  {
    id: 'tpl-flowmusic-cinematic-epic',
    name: 'Flow Music 史诗电影交响 / 预告片高燃',
    mediaType: 'music',
    category: 'music-direct',
    outputLang: 'zh',
    description: '静谧钢琴前奏 → 大提琴固定音型蓄力 → 铜管太鼓高潮 → 宽广音乐厅余韵收尾。',
    tags: ['史诗配乐', '预告片', '中英双语'],
    targetToolId: 'flowmusic',
    content:
      '极具张力的史诗电影交响配乐，为「{{主题}}」打造{{#场景}}，呼应{{场景}}宏大场面{{/场景}}。编曲方向：{{风格}}{{#情绪}}，渲染{{情绪}}张力{{/情绪}}{{#主体}}，核心音色围绕{{主体}}{{/主体}}。100 BPM 由细腻毡锤钢琴与低沉弦乐前奏铺底起势，随大提琴固定音型与厚重太鼓滚奏逐层蓄力，冲入圆号与全景弦乐高燃段落，宽广音乐厅自然混响质感、纯器乐无人声、落回干净稳定的余韵尾奏收束{{#避坑}}，严格避免{{避坑}}{{/避坑}}。',
    enContent:
      'Dramatic cinematic orchestral soundtrack for {{主题}}{{#场景}}, evoking {{场景}}{{/场景}}, stylistic direction: {{风格}}{{#情绪}}, {{情绪}}{{/情绪}}{{#主体}}, anchored by {{主体}}{{/主体}}, 100 BPM opening with delicate felt piano and atmospheric low strings, steadily building with driving cello ostinato and thunderous taiko percussion swells into a heroic French horn and sweeping full-strings climax, expansive concert hall reverb and clean resolving outro tail ready for fade-out{{#避坑}}, strictly avoiding {{避坑}}{{/避坑}}.'
  },
  {
    id: 'tpl-flowmusic-synthwave-edm',
    name: 'Flow Music 赛博 Synthwave / 电子舞曲',
    mediaType: 'music',
    category: 'music-direct',
    outputLang: 'zh',
    description: '124 BPM 模拟合成器琶音 + 门限军鼓 + 蓄力 Drop 高潮，适合科技产品与赛博夜色大片。',
    tags: ['Synthwave', 'EDM高能', '中英双语'],
    targetToolId: 'flowmusic',
    content:
      '高能赛博 Synthwave 与旋律电子纯器乐配乐，为「{{主题}}」定制{{#场景}}（场景：{{场景}}）{{/场景}}。曲风融合：{{风格}}{{#情绪}}，表现{{情绪}}张力{{/情绪}}{{#主体}}，主音色突出{{主体}}{{/主体}}。124 BPM 扎实四四拍底鼓与门限混响军鼓驱动，模拟合成器琶音贝斯推进前奏至高能副歌爆发段落，晶莹锯齿波主音旋律搭配宽广立体声细节，现代清澈混音质感、纯器乐无人声、尾奏干净利落收束{{#避坑}}，严格避免{{避坑}}{{/避坑}}。',
    enContent:
      'High-energy electronic synthwave and melodic house track for {{主题}}{{#场景}} ({{场景}}){{/场景}}, aesthetic blend: {{风格}}{{#情绪}}, {{情绪}}{{/情绪}}{{#主体}}, featuring {{主体}}{{/主体}}, 124 BPM punchy four-on-the-floor kick, crisp gated reverb snare, driving analog arpeggiated bassline, glowing sawtooth synth lead, shimmering tension riser dropping into a euphoric wide stereo climax, clean modern studio master with tight outro{{#避坑}}, strictly avoiding {{避坑}}{{/避坑}}.'
  },
  {
    id: 'tpl-flowmusic-guofeng',
    name: 'Flow Music 东方国风 / 水墨器乐意境',
    mediaType: 'music',
    category: 'music-direct',
    outputLang: 'zh',
    description: '86 BPM 五声音阶古筝拨弦 + 空灵竹笛旋律 + 山岚弦乐铺底，适合国风、茶道与文旅。',
    tags: ['国风器乐', '古筝竹笛', '中英双语'],
    targetToolId: 'flowmusic',
    content:
      '诗意东方现代国风纯器乐作品，灵感源于「{{主题}}」{{#场景}}，描绘{{场景}}画卷{{/场景}}。曲风意境：{{风格}}{{#情绪}}，传达{{情绪}}氛围{{/情绪}}{{#主体}}，主奏采用{{主体}}{{/主体}}。86 BPM 五声音阶古筝清透拨弦与空灵竹笛主旋律交织，搭配温润含蓄的弦乐铺底与轻柔手鼓前奏及段落点缀，疏朗空灵的山岚混响质感，纯器乐无人声、尾奏自然呼吸留白收尾{{#避坑}}，严格避免{{避坑}}{{/避坑}}。',
    enContent:
      'Poetic modern Chinese Guofeng instrumental piece inspired by {{主题}}{{#场景}} in {{场景}}{{/场景}}, musical style: {{风格}}{{#情绪}}, conveying {{情绪}}{{/情绪}}{{#主体}}, led by {{主体}}{{/主体}}, 86 BPM expressive pentatonic guzheng plucked arpeggios and airy bamboo dizi flute melody layered over warm subtle string pads and soft wooden frame drum pulse, spacious misty reverb and graceful breathing pauses ending on a serene natural decay{{#避坑}}, strictly avoiding {{避坑}}{{/避坑}}.'
  },
  {
    id: 'tpl-flowmusic-acoustic-indie',
    name: 'Flow Music 原声木吉他 / 治愈民谣 Vlog',
    mediaType: 'music',
    category: 'music-direct',
    outputLang: 'zh',
    description: '94 BPM 清澈指弹木吉他 + 轻刷爵士小鼓 + 原声贝斯，温暖贴耳适合日常纪实与美食片。',
    tags: ['原声民谣', '木吉他', '中英双语'],
    targetToolId: 'flowmusic',
    content:
      '温暖自然的原声木吉他民谣配乐，为「{{主题}}」定制{{#场景}}（场景：{{场景}}）{{/场景}}。声音质感：{{风格}}{{#情绪}}，传达{{情绪}}氛围{{/情绪}}{{#主体}}，聚焦{{主体}}{{/主体}}。94 BPM 清澈钢弦指弹木吉他旋律与轻刷爵士小鼓节奏推进前奏与主副歌段落，贴耳原声贝斯与自然木质共鸣音色细节，温暖干净的录音室混音、纯器乐无人声、尾奏以柔和和弦自然淡出收尾{{#避坑}}，严格避免{{避坑}}{{/避坑}}。',
    enContent:
      'Warm organic acoustic indie folk soundtrack tailored for {{主题}}{{#场景}} ({{场景}}){{/场景}}, acoustic aesthetic: {{风格}}{{#情绪}}, {{情绪}}{{/情绪}}{{#主体}}, centered on {{主体}}{{/主体}}, 94 BPM bright fingerpicked steel-string acoustic guitar, gentle brushed snare, soft shaker and mellow upright bass groove, intimate close-mic natural wood resonance, uplifting melodic progression closing with a clean warm chord fade-out{{#避坑}}, strictly avoiding {{避坑}}{{/避坑}}.'
  },

  // ======================== 3. 图片领域（image，5 套） ========================
  {
    id: 'tpl-gemini-image-prompt',
    name: 'Gemini 写高清生图提示词（构图/光影/镜头质感）',
    mediaType: 'image',
    category: 'image-prompt',
    outputLang: 'zh',
    description: '将中文画面构想扩写为可直发 Flow / Whisk 的电影摄影或插画级纯英文静态生图提示词。',
    tags: ['Gemini写图词', '生图扩写', '构图布光'],
    targetToolId: 'gemini',
    content:
      '请把下面的静帧/图片创意转化为 1 段可直接粘贴到 Google Flow 或 Whisk 生成高质量图片的纯英文提示词：\n\n' +
      '- 核心画面主题：{{主题}}\n' +
      '- 美术/摄影风格：{{风格}}\n' +
      '{{#主体}}- 主体外观与材质定妆：{{主体}}\n{{/主体}}' +
      '{{#场景}}- 场景陈设与光源环境：{{场景}}\n{{/场景}}' +
      '{{#情绪}}- 画面情绪与色调气氛：{{情绪}}\n{{/情绪}}' +
      '{{#画幅}}- 目标构图画幅：{{画幅}}\n{{/画幅}}' +
      '{{#避坑}}- 严格规避元素：{{避坑}}\n{{/避坑}}\n' +
      '写词要求：明确写清景别构图（前景/中景/背景层次）、镜头焦段与景深、主光/逆光方向、真实皮肤/织物/金属微细节质感以及色彩基调；禁止抽象空洞词汇与乱码文字。直接输出最终 1 段纯英文生图提示词，不要任何中文解释、标题或引号。'
  },
  {
    id: 'tpl-flow-image-keyframe',
    name: 'Flow 关键帧定妆图（统一角色与场景锚点）',
    mediaType: 'image',
    category: 'image',
    outputLang: 'zh',
    description: '先出定妆关键帧图再接续帧生视频；默认纯中文直发 Flow，可在上方一键切换英文版。',
    tags: ['关键帧', '定妆锚点', '中英双语'],
    targetToolId: 'flow',
    content:
      '电影级高精度定妆关键帧静帧{{#画幅}}（采用{{画幅}}构图）{{/画幅}}，表现「{{主题}}」{{#主体}}，严格锁定主体特征：{{主体}}{{/主体}}{{#场景}}，位于{{场景}}{{/场景}}。视觉风格：{{风格}}{{#情绪}}，呈现{{情绪}}氛围{{/情绪}}。采用明确的主光源方向与轮廓光高光层次，细腻呈现皮肤肌理与织物金属材质质感，景别均衡并预留充足运动呼吸留白，电影级 8K 实拍质感、无文字水印与变形伪影{{#避坑}}，严格避免{{避坑}}{{/避坑}}。',
    enContent:
      'Ultra-detailed cinematic reference keyframe still{{#画幅}} framed in {{画幅}}{{/画幅}} of {{主题}}{{#主体}}, exact subject anchor: {{主体}}{{/主体}}{{#场景}}, set in {{场景}}{{/场景}}, visual aesthetic: {{风格}}{{#情绪}}, {{情绪}}{{/情绪}}, clear directional key and rim lighting, crisp skin and fabric textures, balanced composition with clean breathing room for motion, 8k film still{{#避坑}}, strictly avoid {{避坑}}{{/避坑}}.'
  },
  {
    id: 'tpl-flow-image-character-sheet',
    name: 'Flow 角色三视图 / 人物一致性定妆卡',
    mediaType: 'image',
    category: 'image',
    outputLang: 'zh',
    description: '生成正面/四分之三/侧面角色造型设定参考图，方便后续视频全流程锁死人物外貌。',
    tags: ['角色三视图', '人物设定', '中英双语'],
    targetToolId: 'flow',
    content:
      '干净清晰的角色造型三视图定妆设定图{{#画幅}}（采用{{画幅}}构图）{{/画幅}}，主体为「{{主题}}」{{#主体}}，精确锁定人物设定：{{主体}}{{/主体}}{{#场景}}，柔和中性背景呼应{{场景}}{{/场景}}。视觉画风：{{风格}}{{#情绪}}，展现克制的{{情绪}}神态与姿态{{/情绪}}。同屏完整呈现全身正面、四分之三侧面与正侧面三个视角，五官比例、发型、服装接缝与面料肌理高度一致，柔和均匀棚拍光影、焦点清晰锐利、画面干净无文字水印{{#避坑}}，严格避免{{避坑}}{{/避坑}}。',
    enContent:
      'Clean character turnaround reference sheet{{#画幅}} framed in {{画幅}}{{/画幅}} of {{主题}}{{#主体}}, locked character design: {{主体}}{{/主体}}{{#场景}}, neutral softly lit backdrop echoing {{场景}}{{/场景}}, visual style: {{风格}}{{#情绪}}, subtle {{情绪}} expression{{/情绪}}, showing full-body front view, three-quarter view, and side profile with consistent facial proportions, hairstyle, outfit seams and tactile fabric textures, even diffused studio lighting, sharp focus{{#避坑}}, strictly avoiding {{避坑}}{{/避坑}}.'
  },
  {
    id: 'tpl-flow-image-poster',
    name: 'Flow 电影海报 / 视频封面视觉图（留白排版）',
    mediaType: 'image',
    category: 'image',
    outputLang: 'zh',
    description: '强戏剧视觉冲击 + 刻意预留顶部/侧边干净负空间方便后期加中文大字，严禁 AI 乱码字。',
    tags: ['封面海报', '标题留白', '中英双语'],
    targetToolId: 'flow',
    content:
      '高戏剧张力的电影海报视觉主图{{#画幅}}（采用{{画幅}}构图）{{/画幅}}，表现「{{主题}}」{{#主体}}，视觉焦点突出{{主体}}{{/主体}}{{#场景}}，氛围背景为{{场景}}{{/场景}}。视觉风格：{{风格}}{{#情绪}}，渲染强烈{{情绪}}氛围{{/情绪}}。富有层次的主光与边缘轮廓光勾勒人物或主体剪影，采用三分法黄金构图并在顶部/侧边刻意保留大片干净负空间留白，电影级色彩分级与细节质感，严禁出现任何内置文字、乱码字符或水印{{#避坑}}，避免{{避坑}}{{/避坑}}。',
    enContent:
      'Striking editorial movie poster key art{{#画幅}} composed in {{画幅}}{{/画幅}} for {{主题}}{{#主体}}, spotlighting {{主体}}{{/主体}}{{#场景}}, atmospheric backdrop of {{场景}}{{/场景}}, visual style: {{风格}}{{#情绪}}, charged with {{情绪}}{{/情绪}}, bold dramatic key and rim lighting, strong rule-of-thirds silhouette with generous clean uncluttered negative space reserved for title typography, rich filmic color grading, strictly no embedded text, no garbled letters, no watermarks{{#避坑}}, avoid {{避坑}}{{/避坑}}.'
  },
  {
    id: 'tpl-flow-image-product-still',
    name: 'Flow 商业产品静物棚拍图（高级材质布光）',
    mediaType: 'image',
    category: 'image',
    outputLang: 'zh',
    description: '商业广告级静物特写摄影：雕刻感轮廓高光、通透玻璃/拉丝金属肌理与极简展台纵深。',
    tags: ['产品静物', '商业棚拍', '中英双语'],
    targetToolId: 'flow',
    content:
      '高端商业广告产品静物棚拍图{{#画幅}}（采用{{画幅}}构图）{{/画幅}}，聚焦「{{主题}}」{{#主体}}，展示产品材质与工艺细节：{{主体}}{{/主体}}{{#场景}}，置于{{场景}}极简展台之上{{/场景}}。美学质感：{{风格}}{{#情绪}}，传递{{情绪}}调性{{/情绪}}。采用 85mm 微距镜头与柔和浅景深，雕刻感边缘轮廓光清晰勾勒哑光表面、拉丝金属与通透玻璃材质反光细节，光线过渡柔和自然，画面高级干净无文字水印{{#避坑}}，严格避免{{避坑}}{{/避坑}}。',
    enContent:
      'High-end commercial studio still life photograph{{#画幅}} in {{画幅}}{{/画幅}} of {{主题}}{{#主体}}, product craft details: {{主体}}{{/主体}}{{#场景}}, placed on clean minimalist pedestal within {{场景}}{{/场景}}, aesthetic finish: {{风格}}{{#情绪}}, mood: {{情绪}}{{/情绪}}, 85mm macro lens with creamy shallow depth of field, sculpted rim highlights accentuating matte, brushed metal and glass reflections, soft atmospheric light falloff, crisp surface micro-texture{{#避坑}}, strictly avoid {{避坑}}{{/避坑}}.'
  },

  // ======================== 4. 文案与资料（text，2 套） ========================
  {
    id: 'tpl-aistudio-voiceover',
    name: '口播旁白稿（卡点分镜 + 适配配音字幕）',
    mediaType: 'text',
    category: 'audio',
    outputLang: 'zh',
    description: '按镜头数控制断句节奏，每行 ≤18 汉字，可直接用于 AI Studio 配音及自动字幕烧录。',
    tags: ['卡点旁白', '适配配音', '自动字幕'],
    targetToolId: 'gemini',
    content:
      '请围绕主题「{{主题}}」与风格气质「{{风格}}」{{#情绪}}（旁白情绪：{{情绪}}）{{/情绪}}，撰写一段适配 {{镜头数}} 个镜头节奏（约 25–35 秒）的中文口播旁白稿。' +
      '{{#主体}}\n核心讲述对象：{{主体}}{{/主体}}' +
      '{{#场景}}\n对应画面背景：{{场景}}{{/场景}}' +
      '{{#避坑}}\n表达禁忌：{{避坑}}{{/避坑}}\n\n' +
      '撰写要求：\n' +
      '1. 口语自然克制、有画面感，开篇第 1 句抓住注意力，中段紧贴镜头转换逐层推进，末句留有余味，避免空洞鸡汤。\n' +
      '2. 每句独立成行，每行严格不超过 18 个汉字，语句间留自然气口停顿；不要加编号、时间码、括号舞台提示或解释文字。\n' +
      '3. 生成后可直接粘贴进 AI Studio Speech Generation 配音，并原样复制进「合成成片 → 字幕烧录」。'
  },
  {
    id: 'tpl-notebooklm-brief',
    name: 'NotebookLM 资料提炼（脚本观点 + 口播摘要）',
    mediaType: 'text',
    category: 'research',
    outputLang: 'zh',
    description: '从笔记本真实资料抽取出能直接拍成画面隐喻的论据与分镜线索，拒绝空泛总结。',
    tags: ['资料提炼', '脚本大纲', '视觉论据'],
    targetToolId: 'notebooklm',
    content:
      '请基于当前笔记本资料，围绕主题「{{主题}}」（目标画风与气质：{{风格}}{{#情绪}}，情绪：{{情绪}}{{/情绪}}）{{#主体}}，聚焦核心对象「{{主体}}」{{/主体}}完成以下梳理：' +
      '{{#避坑}}\n注意规避内容倾向：{{避坑}}{{/避坑}}\n\n' +
      '1. 提炼 5 个最具视觉画面感的叙事切入点，并附上一句对应的实拍画面意象建议（适合后续拆成 {{镜头数}} 个视频镜头）；\n' +
      '2. 列出 3 个可验证的关键事实或数据论据（标明原始资料出处线索）；\n' +
      '3. 给出一版 150 字左右、适合作为短视频起承转合骨架的口播与画面情绪摘要。'
  }
];
