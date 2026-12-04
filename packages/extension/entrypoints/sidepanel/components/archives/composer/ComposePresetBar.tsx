import { useState } from 'react';
import type { ComposeSettings } from './useComposeSettings';
import type { ComposePresets } from './useComposePresets';

interface ComposePresetBarProps {
  settings: ComposeSettings;
  presets: ComposePresets;
}

export function ComposePresetBar({ settings, presets }: ComposePresetBarProps) {
  const [showSavePreset, setShowSavePreset] = useState(false);
  const [presetNameDraft, setPresetNameDraft] = useState('');

  const handleSaveCustomPreset = () => {
    if (!presets.saveCustomPreset(presetNameDraft, settings)) return;
    setPresetNameDraft('');
    setShowSavePreset(false);
  };

  return (
    <>
      {/* 导出预设条（一键切换比例、转场与混音音量） */}
      <div className="compose-preset-row" aria-label="导出预设">
        {presets.allComposePresets.map((preset) => {
          const isActive =
            settings.aspectRatio === preset.aspectRatio &&
            settings.transition === preset.transition &&
            (preset.transition === 'none' || Math.abs(settings.crossfadeSec - preset.crossfadeSec) < 0.05) &&
            settings.bgmVolumePct === preset.bgmVolumePct;
          return (
            <span
              key={preset.id}
              className={`compose-preset-chip${isActive ? ' is-active' : ''}`}
            >
              <button
                type="button"
                onClick={() => settings.applyExportPreset(preset)}
                className="compose-preset-apply"
                title={`套用：${preset.aspectRatio} · ${preset.transition} · 音量 ${preset.bgmVolumePct}%`}
              >
                {preset.name}
              </button>
              {preset.isCustom && (
                <button
                  type="button"
                  aria-label={`删除导出预设 ${preset.name}`}
                  onClick={() => presets.deleteCustomPreset(preset.id)}
                  className="compose-preset-del"
                >
                  ×
                </button>
              )}
            </span>
          );
        })}
        <button
          type="button"
          onClick={() => setShowSavePreset((v) => !v)}
          className="sp-btn sp-btn-ghost sp-btn-icon"
          title="将当前画幅、转场与音量参数保存为常用导出预设"
        >
          {showSavePreset ? '收起' : '+ 存为预设'}
        </button>
      </div>

      {showSavePreset && (
        <div style={{ display: 'flex', gap: 5, marginBottom: 6 }}>
          <input
            className="sp-input"
            aria-label="导出预设名称"
            value={presetNameDraft}
            onChange={(e) => setPresetNameDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') handleSaveCustomPreset();
              if (e.key === 'Escape') {
                setShowSavePreset(false);
                setPresetNameDraft('');
              }
            }}
            placeholder="输入预设名称（如：抖音竖屏口播）"
            style={{ flex: 1, padding: '4px 6px', fontSize: 11 }}
          />
          <button type="button" onClick={handleSaveCustomPreset} className="sp-btn sp-btn-solid">
            保存
          </button>
        </div>
      )}
    </>
  );
}
