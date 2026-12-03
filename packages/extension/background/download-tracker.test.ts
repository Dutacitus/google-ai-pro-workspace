import { afterEach, describe, expect, it, vi } from 'vitest';
import { registerDownloadListeners } from './download-tracker';
import { NATIVE_HOST_NAME } from './native-bridge';

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('download-tracker', () => {
  it('organizes Flow downloads into project subfolder and syncs completed file via native host', async () => {
    let determiningCb:
      | ((
          item: chrome.downloads.DownloadItem,
          suggest: (suggestion?: chrome.downloads.FilenameSuggestion) => void
        ) => boolean | void)
      | undefined;
    let changedCb: ((delta: chrome.downloads.DownloadDelta) => void) | undefined;

    const localStore: Record<string, unknown> = {
      currentProject: '赛博短片',
      autoOrganizeDownloads: true
    };
    const sessionStore: Record<string, unknown> = {};
    const sendNativeMessage = vi.fn(
      (
        _host: string,
        _msg: unknown,
        cb: (resp: { ok: boolean; message: string; data?: { filename?: string } }) => void
      ) => {
        cb({ ok: true, message: '已同步素材', data: { filename: 'shot1.mp4' } });
      }
    );

    vi.stubGlobal('chrome', {
      runtime: {
        lastError: undefined,
        sendNativeMessage
      },
      tabs: {
        query: vi.fn().mockResolvedValue([])
      },
      storage: {
        local: {
          get: vi.fn(async (keys: string[]) => {
            const out: Record<string, unknown> = {};
            for (const k of keys) out[k] = localStore[k];
            return out;
          }),
          set: vi.fn((items: Record<string, unknown>) => {
            Object.assign(localStore, items);
          })
        },
        session: {
          get: vi.fn(async (key: string) => ({ [key]: sessionStore[key] })),
          set: vi.fn(async (items: Record<string, unknown>) => {
            Object.assign(sessionStore, items);
          })
        }
      },
      downloads: {
        onDeterminingFilename: {
          addListener: vi.fn((fn) => {
            determiningCb = fn;
          })
        },
        onChanged: {
          addListener: vi.fn((fn) => {
            changedCb = fn;
          })
        },
        search: vi.fn(async () => [
          {
            id: 77,
            filename: '/Users/demo/Downloads/GoogleAIWorkspace/赛博短片/flow/shot1.mp4'
          }
        ])
      }
    });

    const flashBadge = vi.fn();
    registerDownloadListeners(flashBadge);

    expect(determiningCb).toBeDefined();
    expect(changedCb).toBeDefined();

    const suggestPromise = new Promise<chrome.downloads.FilenameSuggestion | undefined>(
      (resolve) => {
        const handled = determiningCb!(
          {
            id: 77,
            url: 'https://flow.google.com/media/shot1.mp4',
            finalUrl: 'https://flow.google.com/media/shot1.mp4',
            referrer: 'https://flow.google.com/project/1',
            filename: 'shot1.mp4',
            mime: 'video/mp4'
          } as chrome.downloads.DownloadItem,
          (suggestion) => resolve(suggestion)
        );
        expect(handled).toBe(true);
      }
    );

    const suggestion = await suggestPromise;
    expect(suggestion?.conflictAction).toBe('uniquify');
    expect(suggestion?.filename).toMatch(
      /^GoogleAIWorkspace\/赛博短片\/flow-\d{8}-\d{6}-shot1\.mp4$/
    );

    changedCb!({
      id: 77,
      state: { current: 'complete', previous: 'in_progress' }
    } as chrome.downloads.DownloadDelta);

    await vi.waitFor(() => {
      expect(sendNativeMessage).toHaveBeenCalledTimes(1);
    });

    expect(sendNativeMessage).toHaveBeenCalledWith(
      NATIVE_HOST_NAME,
      {
        action: 'SYNC_MEDIA_FILE',
        payload: {
          sourcePath: '/Users/demo/Downloads/GoogleAIWorkspace/赛博短片/flow/shot1.mp4',
          project: '赛博短片'
        }
      },
      expect.any(Function)
    );
    expect(flashBadge).toHaveBeenCalledWith('✓', '#34a853');
    expect((localStore.lastMediaSync as { ok: boolean; project: string }).project).toBe('赛博短片');
  });
});
