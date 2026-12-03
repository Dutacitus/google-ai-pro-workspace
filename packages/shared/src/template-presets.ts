import { TemplateAspectRatio } from './types';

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

