import React from "react";
import type { CameraPreset, ToolMode } from "../types/molecule";
import {
  AngleIcon,
  CursorIcon,
  ResetIcon,
  RotateIcon,
  RulerIcon,
  TagIcon,
} from "./Icons";

interface BottomDockProps {
  toolMode: ToolMode;
  autoRotate: boolean;
  showHydrogens: boolean;
  showLabels: boolean;
  onToolModeChange: (mode: ToolMode) => void;
  onCameraPreset: (preset: CameraPreset) => void;
  onToggleAutoRotate: () => void;
  onToggleHydrogens: () => void;
  onToggleLabels: () => void;
}

const CAMERA_PRESETS: Array<{ id: CameraPreset; label: string }> = [
  { id: "default", label: "默认" },
  { id: "front", label: "正视" },
  { id: "top", label: "俯视" },
  { id: "side", label: "侧视" },
];

export const BottomDock: React.FC<BottomDockProps> = ({
  toolMode,
  autoRotate,
  showHydrogens,
  showLabels,
  onToolModeChange,
  onCameraPreset,
  onToggleAutoRotate,
  onToggleHydrogens,
  onToggleLabels,
}) => {
  return (
    <div className="bottom-dock" role="toolbar" aria-label="相机与交互工具栏">
      <div className="dock-section">
        <span className="dock-label">工具</span>
        <button
          type="button"
          className={`dock-btn ${toolMode === "inspect" ? "active cyan" : ""}`}
          data-testid="tool-inspect"
          aria-pressed={toolMode === "inspect"}
          onClick={() => onToolModeChange("inspect")}
        >
          <CursorIcon size={14} />
          <span>检视</span>
        </button>
        <button
          type="button"
          className={`dock-btn ${toolMode === "distance" ? "active amber" : ""}`}
          data-testid="tool-distance"
          aria-pressed={toolMode === "distance"}
          onClick={() => onToolModeChange("distance")}
        >
          <RulerIcon size={14} />
          <span>测距</span>
        </button>
        <button
          type="button"
          className={`dock-btn ${toolMode === "angle" ? "active emerald" : ""}`}
          data-testid="tool-angle"
          aria-pressed={toolMode === "angle"}
          onClick={() => onToolModeChange("angle")}
        >
          <AngleIcon size={14} />
          <span>测角</span>
        </button>
      </div>

      <div className="dock-divider" />

      <div className="dock-section">
        <span className="dock-label">视角</span>
        {CAMERA_PRESETS.map((p) => (
          <button
            key={p.id}
            type="button"
            className="dock-btn"
            data-testid={`cam-${p.id}`}
            onClick={() => onCameraPreset(p.id)}
          >
            {p.label}
          </button>
        ))}
        <button
          type="button"
          className="dock-btn"
          data-testid="cam-reset"
          onClick={() => onCameraPreset("default")}
          title="重置默认视角"
        >
          <ResetIcon size={14} />
        </button>
      </div>

      <div className="dock-divider" />

      <div className="dock-section">
        <button
          type="button"
          className={`dock-btn ${showHydrogens ? "active cyan" : ""}`}
          data-testid="toggle-hydrogens"
          aria-pressed={showHydrogens}
          onClick={onToggleHydrogens}
        >
          <span className="mono">H</span>
          <span>氢原子</span>
        </button>
        <button
          type="button"
          className={`dock-btn ${showLabels ? "active cyan" : ""}`}
          data-testid="toggle-labels"
          aria-pressed={showLabels}
          onClick={onToggleLabels}
        >
          <TagIcon size={14} />
          <span>编号</span>
        </button>
        <button
          type="button"
          className={`dock-btn ${autoRotate ? "active cyan" : ""}`}
          data-testid="toggle-autorotate"
          aria-pressed={autoRotate}
          onClick={onToggleAutoRotate}
        >
          <RotateIcon size={14} />
          <span>自转</span>
        </button>
      </div>
    </div>
  );
};
