import React from "react";
import type { RenderMode, ViewMode } from "../types/molecule";
import { AtomIcon, CameraIcon, PanelToggleIcon } from "./Icons";

interface TopBarProps {
  viewMode: ViewMode;
  renderMode: RenderMode;
  leftPanelOpen: boolean;
  rightPanelOpen: boolean;
  onViewModeChange: (mode: ViewMode) => void;
  onRenderModeChange: (mode: RenderMode) => void;
  onToggleLeftPanel: () => void;
  onToggleRightPanel: () => void;
  onExportPng: () => void;
}

const VIEW_OPTIONS: Array<{ id: ViewMode; label: string; sub: string }> = [
  { id: "caffeine", label: "咖啡因", sub: "C₈H₁₀N₄O₂" },
  { id: "aspirin", label: "阿司匹林", sub: "C₉H₈O₄" },
  { id: "compare", label: "双分子对比", sub: "Side-by-Side" },
];

const RENDER_OPTIONS: Array<{ id: RenderMode; label: string }> = [
  { id: "ball_and_stick", label: "球棍模式" },
  { id: "space_filling", label: "空间填充 CPK" },
  { id: "stick", label: "骨架模式" },
];

export const TopBar: React.FC<TopBarProps> = ({
  viewMode,
  renderMode,
  leftPanelOpen,
  rightPanelOpen,
  onViewModeChange,
  onRenderModeChange,
  onToggleLeftPanel,
  onToggleRightPanel,
  onExportPng,
}) => {
  return (
    <header className="top-bar" role="banner">
      <div className="top-bar-brand">
        <button
          type="button"
          className={`icon-btn ${leftPanelOpen ? "active" : ""}`}
          onClick={onToggleLeftPanel}
          title="展开/收起分子参数面板"
          aria-label="展开或收起分子参数面板"
        >
          <PanelToggleIcon />
        </button>
        <div className="brand-badge">
          <AtomIcon size={18} />
        </div>
        <div className="brand-text">
          <h1>3D 分子结构对比实验室</h1>
          <span className="brand-sub">Caffeine &amp; Aspirin · WebGL PBR</span>
        </div>
      </div>

      <nav className="segmented-group" aria-label="分子视图切换">
        {VIEW_OPTIONS.map((opt) => (
          <button
            key={opt.id}
            type="button"
            className={`seg-btn ${viewMode === opt.id ? "active" : ""}`}
            data-testid={`view-${opt.id}`}
            aria-pressed={viewMode === opt.id}
            onClick={() => onViewModeChange(opt.id)}
          >
            <span className="seg-main">{opt.label}</span>
            <span className="seg-sub">{opt.sub}</span>
          </button>
        ))}
      </nav>

      <div className="top-bar-right">
        <div className="segmented-group compact" role="group" aria-label="渲染模式切换">
          {RENDER_OPTIONS.map((opt) => (
            <button
              key={opt.id}
              type="button"
              className={`seg-btn ${renderMode === opt.id ? "active" : ""}`}
              data-testid={`mode-${opt.id}`}
              aria-pressed={renderMode === opt.id}
              onClick={() => onRenderModeChange(opt.id)}
            >
              {opt.label}
            </button>
          ))}
        </div>

        <button
          type="button"
          className="action-btn primary"
          data-testid="btn-export-png"
          onClick={onExportPng}
          title="导出当前 3D 视口高清 PNG 截图"
        >
          <CameraIcon size={15} />
          <span>导出 PNG</span>
        </button>

        <button
          type="button"
          className={`icon-btn ${rightPanelOpen ? "active" : ""}`}
          onClick={onToggleRightPanel}
          title="展开/收起原子检视与测量面板"
          aria-label="展开或收起原子检视与测量面板"
        >
          <PanelToggleIcon />
        </button>
      </div>
    </header>
  );
};
