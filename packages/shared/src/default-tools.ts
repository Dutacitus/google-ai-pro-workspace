import { ToolConfig } from './types';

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

