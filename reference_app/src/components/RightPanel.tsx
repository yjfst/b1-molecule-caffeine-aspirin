import React, { useState } from "react";
import { CPK_SPEC, MOLECULES } from "../data";
import type {
  AtomRef,
  MeasurementRecord,
  MoleculeId,
  RenderMode,
  ToolMode,
  ViewMode,
} from "../types/molecule";
import {
  formatCoord,
  getAtomById,
  getConnectedBonds,
} from "../utils/geometry";
import { TrashIcon } from "./Icons";

interface RightPanelProps {
  open: boolean;
  viewMode: ViewMode;
  renderMode: RenderMode;
  toolMode: ToolMode;
  showHydrogens: boolean;
  selectedAtom: AtomRef | null;
  pendingMeasureAtoms: AtomRef[];
  measurements: MeasurementRecord[];
  statusMessage: string | null;
  onSelectAtom: (ref: AtomRef) => void;
  onClearSelection: () => void;
  onClearMeasurements: () => void;
  onRemoveMeasurement: (id: string) => void;
  onSwitchToBallAndStick: () => void;
}

export const RightPanel: React.FC<RightPanelProps> = ({
  open,
  viewMode,
  renderMode,
  toolMode,
  showHydrogens,
  selectedAtom,
  pendingMeasureAtoms,
  measurements,
  statusMessage,
  onSelectAtom,
  onClearSelection,
  onClearMeasurements,
  onRemoveMeasurement,
  onSwitchToBallAndStick,
}) => {
  const [pickerExpanded, setPickerExpanded] = useState(false);

  if (!open) return null;

  const activeMolecule = selectedAtom
    ? MOLECULES[selectedAtom.moleculeId]
    : null;
  const activeAtom =
    activeMolecule && selectedAtom
      ? getAtomById(activeMolecule, selectedAtom.atomId) ?? null
      : null;
  const connected =
    activeMolecule && activeAtom
      ? getConnectedBonds(activeMolecule, activeAtom.id)
      : [];
  const hybInfo = activeAtom
    ? CPK_SPEC.hybridizationInfo[activeAtom.hybridization]
    : null;

  const pickerMolIds: MoleculeId[] =
    viewMode === "compare" ? ["caffeine", "aspirin"] : [viewMode];

  const getToolPrompt = (): string => {
    if (toolMode === "inspect") {
      return "点击 3D 画布中任意原子可检视其化学属性、坐标与共价键。";
    }
    if (toolMode === "distance") {
      if (pendingMeasureAtoms.length === 0) {
        return "测距模式：请依次点击同分子内 2 个原子计算精确键长/间距 (Å)。";
      }
      const p0 = pendingMeasureAtoms[0];
      return `已选第 1 点：${MOLECULES[p0.moleculeId].nameZh} · ${p0.atomId}，请选择同分子第 2 个原子。`;
    }
    if (pendingMeasureAtoms.length === 0) {
      return "测角模式：请依次点击同分子内 3 个原子 (A → 顶点B → C) 计算夹角 (°)。";
    }
    if (pendingMeasureAtoms.length === 1) {
      const p0 = pendingMeasureAtoms[0];
      return `已选点 A：${MOLECULES[p0.moleculeId].nameZh} · ${p0.atomId}，请选择顶点原子 B。`;
    }
    const p0 = pendingMeasureAtoms[0];
    const p1 = pendingMeasureAtoms[1];
    return `已选 ${p0.atomId} → 顶点 ${p1.atomId}，请选择第 3 个原子 C。`;
  };

  return (
    <aside className="side-panel right-panel" aria-label="原子检视与几何测量">
      <section className="panel-card" data-testid="atom-inspector-card">
        <div className="card-header">
          <h2>原子属性检视</h2>
          {activeMolecule && activeAtom && (
            <div className="header-actions">
              <span className={`mol-pill ${activeMolecule.id}`}>
                {activeMolecule.nameZh}
              </span>
              <button
                type="button"
                className="link-btn"
                onClick={onClearSelection}
                title="取消当前原子选中高亮"
              >
                取消
              </button>
            </div>
          )}
        </div>

        {activeMolecule && activeAtom ? (
          <div className="atom-details">
            <div className="atom-hero">
              <span
                className="atom-orb"
                style={{
                  backgroundColor: CPK_SPEC.elements[activeAtom.element].color,
                }}
              >
                {activeAtom.element}
              </span>
              <div className="atom-hero-info">
                <div className="atom-title-row">
                  <strong className="mono" data-testid="selected-atom-id">
                    {activeAtom.id}
                  </strong>
                  <span>
                    {activeAtom.nameZh} · {activeAtom.nameEn}
                  </span>
                </div>
                <div className="atom-sub-row">
                  原子序数 #{activeAtom.atomicNumber} · 原子量{" "}
                  {activeAtom.atomicMass.toFixed(3)} g/mol
                </div>
              </div>
            </div>

            <div className="prop-rows">
              <div className="prop-row">
                <span className="prop-k">杂化轨道</span>
                <span className="prop-v">
                  <strong className="mono">
                    {hybInfo?.label ?? activeAtom.hybridization}
                  </strong>{" "}
                  <small>{hybInfo?.geometryZh}</small>
                </span>
              </div>
              <div className="prop-row">
                <span className="prop-k">所属官能团</span>
                <span className="prop-v">{activeAtom.functionalGroup}</span>
              </div>
              <div className="prop-row">
                <span className="prop-k">3D 坐标 (Å)</span>
                <span className="prop-v mono coords-text">
                  ({formatCoord(activeAtom.x)}, {formatCoord(activeAtom.y)},{" "}
                  {formatCoord(activeAtom.z)})
                </span>
              </div>
            </div>

            <div className="bonds-section">
              <div className="bonds-heading">
                相连化学键 ({connected.length})
              </div>
              <div className="bond-list">
                {connected.map(({ bond, neighbor }) => (
                  <button
                    key={bond.id}
                    type="button"
                    className="bond-row"
                    onClick={() =>
                      onSelectAtom({
                        moleculeId: activeMolecule.id,
                        atomId: neighbor.id,
                      })
                    }
                    title={`点击跳转到原子 ${neighbor.id}`}
                  >
                    <span className="bond-pair mono">
                      {activeAtom.id}
                      {bond.isAromatic
                        ? " ⋯ "
                        : bond.order === 2
                          ? " = "
                          : " — "}
                      {neighbor.id}
                    </span>
                    <span className="bond-type-tag">
                      {bond.isAromatic
                        ? "芳香共轭"
                        : bond.order === 2
                          ? "双键"
                          : "单键"}
                    </span>
                    <span className="bond-len mono">
                      {bond.length.toFixed(2)} Å
                    </span>
                  </button>
                ))}
              </div>
            </div>
          </div>
        ) : (
          <div className="empty-state">
            点击 3D 画布中的任意原子，即可查看其元素属性、杂化方式、官能团归属与三维精确坐标。
          </div>
        )}
      </section>

      <section className="panel-card" data-testid="measurement-panel">
        <div className="card-header">
          <h3>实时几何测量</h3>
          {measurements.length > 0 && (
            <button
              type="button"
              className="link-btn danger"
              data-testid="btn-clear-measurements"
              onClick={onClearMeasurements}
            >
              <TrashIcon size={13} />
              <span>清空</span>
            </button>
          )}
        </div>

        <div className={`tool-banner ${toolMode}`}>{getToolPrompt()}</div>

        {toolMode !== "inspect" && renderMode !== "ball_and_stick" && (
          <div className="mode-hint-banner" data-testid="measure-mode-hint">
            <span>
              {renderMode === "space_filling"
                ? "当前为空间填充 (CPK) 模式，范德华球体可能遮挡内层原子，建议切至球棍模式或展开下方「原子索引快速点选」精准选点。"
                : "当前为骨架模式，原子节点较小，建议切至球棍模式或展开下方「原子索引快速点选」进行精准测量。"}
            </span>
            <button
              type="button"
              className="hint-switch-btn"
              data-testid="btn-switch-ball-and-stick"
              onClick={onSwitchToBallAndStick}
            >
              切至球棍模式
            </button>
          </div>
        )}

        {statusMessage && (
          <div className="notice-banner" role="status">
            {statusMessage}
          </div>
        )}

        {measurements.length > 0 ? (
          <div className="measure-list" data-testid="measurement-list">
            {measurements.map((m) => (
              <div key={m.id} className={`measure-item ${m.type}`}>
                <div className="measure-left">
                  <span className="measure-badge">
                    {m.type === "distance" ? "键长" : "键角"}
                  </span>
                  <div className="measure-atoms">
                    <span className="mono">{m.atomIds.join(" – ")}</span>
                    <small>
                      {MOLECULES[m.moleculeId].nameZh}
                      {m.type === "distance"
                        ? m.isBonded
                          ? " · 共价键"
                          : " · 非键间距"
                        : " · 三点夹角"}
                    </small>
                  </div>
                </div>
                <div className="measure-right">
                  <strong className="mono" data-testid={`measure-val-${m.id}`}>
                    {m.type === "distance"
                      ? `${m.value.toFixed(2)} Å`
                      : `${m.value.toFixed(1)}°`}
                  </strong>
                  <button
                    type="button"
                    className="mini-x"
                    onClick={() => onRemoveMeasurement(m.id)}
                    aria-label="删除该条测量记录"
                  >
                    ×
                  </button>
                </div>
              </div>
            ))}
          </div>
        ) : (
          <div className="empty-state compact">
            暂无测量记录。在底部工具栏切换「测距」或「测角」后点击原子即可测量。
          </div>
        )}
      </section>

      <section className="panel-card">
        <button
          type="button"
          className="collapsible-header"
          onClick={() => setPickerExpanded((v) => !v)}
          aria-expanded={pickerExpanded}
        >
          <span>原子索引快速点选</span>
          <span className="muted-inline">
            {pickerExpanded ? "收起 ▲" : "展开 ▼"}
          </span>
        </button>

        {pickerExpanded && (
          <div className="atom-picker-body">
            {pickerMolIds.map((molId) => {
              const mol = MOLECULES[molId];
              const atoms = mol.atoms.filter(
                (a) => showHydrogens || a.element !== "H"
              );
              return (
                <div key={molId} className="picker-group">
                  {viewMode === "compare" && (
                    <div className="picker-mol-label">{mol.nameZh}</div>
                  )}
                  <div className="picker-pills">
                    {atoms.map((a) => {
                      const isSel =
                        selectedAtom?.moleculeId === molId &&
                        selectedAtom?.atomId === a.id;
                      return (
                        <button
                          key={a.id}
                          type="button"
                          className={`atom-pill ${isSel ? "active" : ""}`}
                          onClick={() =>
                            onSelectAtom({ moleculeId: molId, atomId: a.id })
                          }
                        >
                          <span
                            className="tiny-dot"
                            style={{
                              backgroundColor: CPK_SPEC.elements[a.element].color,
                            }}
                          />
                          <span className="mono">{a.id}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </aside>
  );
};
