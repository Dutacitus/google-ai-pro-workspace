import { describe, expect, it } from 'vitest';
import {
  detectMediaDownloadSync,
  extractProjectFromDownloadPath,
  inferMediaToolFromTabs,
  mayBeFlowSignedDownload
} from './download-matcher';

describe('download-matcher', () => {
  it('matches direct Flow and Flow Music URLs including blob URLs', () => {
    expect(
      detectMediaDownloadSync({
        url: 'blob:https://flow.google.com/1234-5678'
      })
    ).toBe('flow');

    expect(
      detectMediaDownloadSync({
        url: 'https://cdn.example.com/file.mp3',
        referrer: 'https://www.flowmusic.app/'
      })
    ).toBe('flowmusic');
  });

  it('infers Flow for signed storage.googleapis.com video when user switched to Gemini', () => {
    const item = {
      url: 'https://storage.googleapis.com/flow-media/clip_1080p.mp4?X-Goog-Signature=abc',
      filename: 'clip_1080p.mp4',
      mime: 'video/mp4'
    };
    expect(mayBeFlowSignedDownload(item)).toBe(true);

    const tool = inferMediaToolFromTabs(
      item,
      { url: 'https://gemini.google.com/app' },
      [{ url: 'https://gemini.google.com/app' }, { url: 'https://flow.google.com/' }]
    );
    expect(tool).toBe('flow');
  });

  it('prefers Flow Music for audio downloads when both Flow and Flow Music tabs are open', () => {
    const item = {
      url: 'https://storage.googleapis.com/music-fx/track.mp3',
      filename: 'track.mp3',
      mime: 'audio/mpeg'
    };
    expect(mayBeFlowSignedDownload(item)).toBe(true);

    const tool = inferMediaToolFromTabs(
      item,
      { url: 'https://gemini.google.com/app' },
      [
        { url: 'https://flow.google.com/' },
        { url: 'https://www.flowmusic.app/' }
      ]
    );
    expect(tool).toBe('flowmusic');
  });

  it('never intercepts non-media Google usercontent downloads such as pdf, ipynb, or zip', () => {
    expect(
      mayBeFlowSignedDownload({
        url: 'https://doc-00-docs.googleusercontent.com/docs/securesc/report.pdf',
        filename: 'report.pdf',
        mime: 'application/pdf'
      })
    ).toBe(false);

    expect(
      mayBeFlowSignedDownload({
        url: 'https://doc-00-docs.googleusercontent.com/download/Composer.ipynb',
        filename: 'Composer.ipynb',
        mime: 'application/octet-stream'
      })
    ).toBe(false);

    expect(
      mayBeFlowSignedDownload({
        url: 'https://storage.googleapis.com/archive/bundle.zip',
        filename: 'bundle.zip',
        mime: 'application/zip'
      })
    ).toBe(false);
  });

  it('extracts project folder name from both macOS and Windows download paths', () => {
    expect(
      extractProjectFromDownloadPath(
        '/Users/demo/Downloads/GoogleAIWorkspace/短片A/flow-20261130-clip.mp4'
      )
    ).toBe('短片A');
    expect(
      extractProjectFromDownloadPath(
        'C:\\Users\\demo\\Downloads\\GoogleAIWorkspace\\Cyberpunk\\flowmusic-track.mp3'
      )
    ).toBe('Cyberpunk');
    expect(extractProjectFromDownloadPath('/Users/demo/Downloads/random.mp4')).toBeUndefined();
  });

  it('captures media from AI Studio, NotebookLM, and Whisk while ignoring non-media files', () => {
    expect(
      detectMediaDownloadSync({
        url: 'blob:https://aistudio.google.com/tts-output',
        filename: 'narration.wav',
        mime: 'audio/wav'
      })
    ).toBe('aistudio');

    expect(
      detectMediaDownloadSync({
        url: 'https://notebook.google.com/api/audio/overview.wav',
        filename: 'overview.wav',
        mime: 'audio/wav'
      })
    ).toBe('notebooklm');

    expect(
      detectMediaDownloadSync({
        url: 'https://labs.google/fx/tools/whisk/export/image.png',
        filename: 'image.png',
        mime: 'image/png'
      })
    ).toBe('whisk');

    expect(
      detectMediaDownloadSync({
        url: 'https://whisk.google/export/character.png',
        filename: 'character.png',
        mime: 'image/png'
      })
    ).toBe('whisk');

    // Non-media exports (code/prompts/documents) from AI Studio or NotebookLM must NOT be auto-archived
    expect(
      detectMediaDownloadSync({
        url: 'https://aistudio.google.com/export/prompt.json',
        filename: 'prompt.json',
        mime: 'application/json'
      })
    ).toBeNull();

    expect(
      detectMediaDownloadSync({
        url: 'https://aistudio.google.com/export/script.py',
        filename: 'script.py',
        mime: 'text/x-python'
      })
    ).toBeNull();
  });
});
