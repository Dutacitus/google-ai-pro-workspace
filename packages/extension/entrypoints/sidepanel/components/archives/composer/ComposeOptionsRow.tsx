import { AspectRatioOption, ComposeMode, TransitionOption } from '../media-helpers';
import type { ComposeSettings, SecondsPerImageMode } from './useComposeSettings';

interface ComposeOptionsRowProps {
  composeMode: ComposeMode;
  settings: ComposeSettings;
}

export function ComposeOptionsRow({ composeMode, settings }: ComposeOptionsRowProps) {
  const {
    transition,
    setTransition,
    crossfadeSec,
    setCrossfadeSec,
    aspectRatio,
    setAspectRatio,
    secondsPerImageMode,
    setSecondsPerImageMode,
    duckBgm,
    setDuckBgm
  } = settings;
  return (
    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5, marginBottom: 6 }}>
      <select
        className="sp-select"
        value={transition}
        onChange={(e) => setTransition(e.target.value as TransitionOption)}
        title="片段间转场效果"
        style={{ flex: 1, minWidth: 120, padding: '4px 6px', fontSize: 11 }}
      >
        <option value="fade">转场：柔和淡入淡出</option>
        <option value="fadeblack">转场：电影黑场过渡</option>
        <option value="dissolve">转场：叠化溶解</option>
        <option value="smoothleft">转场：丝滑平移推进</option>
        <option value="zoomin">转场：推镜缩放过渡</option>
        <option value="slideleft">转场：平滑左滑</option>
        <option value="wipeleft">转场：擦除切换</option>
        <option value="none">转场：硬切无转场</option>
      </select>
      {transition !== 'none' && (
        <select
          className="sp-select"
          value={String(crossfadeSec)}
          onChange={(e) => setCrossfadeSec(Number(e.target.value))}
          title="转场重叠时长（片段总长不足时自动降级避免报错）"
          style={{ width: 78, padding: '4px 6px', fontSize: 11 }}
        >
          <option value="0.4">0.4s 快切</option>
          <option value="0.6">0.6s 柔和</option>
          <option value="0.9">0.9s 慢溶</option>
        </select>
      )}
      <select
        className="sp-select"
        value={aspectRatio}
        onChange={(e) => setAspectRatio(e.target.value as AspectRatioOption)}
        title="导出画幅比例"
        style={{ width: 92, padding: '4px 6px', fontSize: 11 }}
      >
        <option value="original">原比例</option>
        <option value="16:9">横屏 16:9</option>
        <option value="9:16">竖屏 9:16</option>
        <option value="1:1">方形 1:1</option>
      </select>
      {composeMode === 'image' && (
        <select
          className="sp-select"
          value={secondsPerImageMode}
          onChange={(e) =>
            setSecondsPerImageMode(e.target.value as SecondsPerImageMode)
          }
          title="每张图片停留时长（选自动时优先按旁白/配乐总时长均分）"
          style={{ width: 92, padding: '4px 6px', fontSize: 11 }}
        >
          <option value="auto">时长:自动</option>
          <option value="3">3s/张</option>
          <option value="5">5s/张</option>
          <option value="8">8s/张</option>
        </select>
      )}
      {composeMode === 'video' && (
        <label
          className="batch-cfg-check"
          style={{ fontSize: 10, color: 'var(--text-muted)' }}
          title="检测到片段原声或配音时自动压低背景音乐音量（FFmpeg sidechaincompress）"
        >
          <input
            type="checkbox"
            checked={duckBgm}
            onChange={(e) => setDuckBgm(e.target.checked)}
          />
          <span>BGM 闪避</span>
        </label>
      )}
    </div>
  );
}
