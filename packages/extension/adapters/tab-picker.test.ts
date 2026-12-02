import { describe, expect, it } from 'vitest';
import { DEFAULT_TOOLS } from '@workspace/shared';
import { pickBestToolTab } from './tab-picker';

const flowTool = DEFAULT_TOOLS.find((t) => t.id === 'flow')!;

describe('pickBestToolTab', () => {
  it('prefers an open Flow /project/ tab over a Flow home tab even if home is earlier or active', () => {
    const homeActive = {
      id: 1,
      url: 'https://flow.google.com/',
      active: true,
      windowId: 10
    };
    const projectBg = {
      id: 2,
      url: 'https://flow.google.com/project/scene-42',
      active: false,
      windowId: 10
    };

    const chosen = pickBestToolTab(flowTool, [homeActive, projectBg], [homeActive, projectBg]);
    expect(chosen?.id).toBe(2);
  });

  it('prefers the active project tab when multiple Flow project tabs are open', () => {
    const projectBg = {
      id: 2,
      url: 'https://flow.google.com/project/old-1',
      active: false,
      windowId: 10
    };
    const projectActive = {
      id: 3,
      url: 'https://flow.google.com/project/new-2',
      active: true,
      windowId: 10
    };

    const chosen = pickBestToolTab(flowTool, [projectBg, projectActive], [projectBg, projectActive]);
    expect(chosen?.id).toBe(3);
  });

  it('falls back to Flow home tab when no project tab exists', () => {
    const homeTab = {
      id: 5,
      url: 'https://flow.google.com/',
      active: false,
      windowId: 20
    };
    const chosen = pickBestToolTab(flowTool, [], [homeTab]);
    expect(chosen?.id).toBe(5);
  });
});
