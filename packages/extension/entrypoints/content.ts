import { startContentScript } from '../content/start';

export default defineContentScript({
  matches: [
    'https://gemini.google.com/*',
    'https://notebook.google.com/*',
    'https://notebooklm.google.com/*',
    'https://flow.google.com/*',
    'https://flow.google/*',
    'https://www.flowmusic.app/*',
    'https://flowmusic.app/*',
    'https://flowmusic.google/*',
    'https://flowmusic.google.com/*',
    'https://labs.google/*',
    'https://colab.research.google.com/*',
    'https://aistudio.google.com/*',
    'https://makersuite.google.com/*',
    'https://whisk.google/*'
  ],
  runAt: 'document_idle',
  async main() {
    await startContentScript();
  }
});
