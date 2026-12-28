import React, { useCallback, useEffect, useRef, useState } from "react";
import { MOLECULES } from "./data";
import type {
  AtomRef,
  CameraPreset,
  HoverInfo,
  MeasurementRecord,
  MoleculeId,
  RenderMode,
  ScaleBarInfo,
  ToolMode,
  ViewMode,
} from "./types/molecule";
import {
  computeAngleDeg,
  computeDistance,
  findBondBetween,
  getAtomById,
} from "./utils/geometry";
import { MoleculeStage } from "./three/MoleculeStage";
import { TopBar } from "./components/TopBar";
import { LeftPanel } from "./components/LeftPanel";
import { RightPanel } from "./components/RightPanel";
import { BottomDock } from "./components/BottomDock";

export const App: React.FC = () => {
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const stageRef = useRef<MoleculeStage | null>(null);

  const [viewMode, setViewMode] = useState<ViewMode>("caffeine");
  const [renderMode, setRenderMode] = useState<RenderMode>("ball_and_stick");
  const [toolMode, setToolMode] = useState<ToolMode>("inspect");
  const [showHydrogens, setShowHydrogens] = useState<boolean>(true);
  const [showLabels, setShowLabels] = useState<boolean>(false);
  const [autoRotate, setAutoRotate] = useState<boolean>(false);
  const [leftPanelOpen, setLeftPanelOpen] = useState<boolean>(true);
  const [rightPanelOpen, setRightPanelOpen] = useState<boolean>(true);

  const [selectedAtom, setSelectedAtom] = useState<AtomRef | null>({
    moleculeId: "caffeine",
    atomId: "C2",
  });
  const [highlightedGroup, setHighlightedGroup] = useState<{
    moleculeId: MoleculeId;
    groupId: string;
  } | null>(null);
  const [pendingMeasureAtoms, setPendingMeasureAtoms] = useState<AtomRef[]>([]);
  const [measurements, setMeasurements] = useState<MeasurementRecord[]>([]);
  const [hoverInfo, setHoverInfo] = useState<HoverInfo | null>(null);
  const [scaleBar, setScaleBar] = useState<ScaleBarInfo>({
    angstroms: 1,
    pixelWidth: 64,
  });
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [toastText, setToastText] = useState<string | null>(null);

  const toolModeRef = useRef<ToolMode>(toolMode);
  const pendingRef = useRef<AtomRef[]>(pendingMeasureAtoms);
  toolModeRef.current = toolMode;
  pendingRef.current = pendingMeasureAtoms;

  const showToast = useCallback((msg: string) => {
    setToastText(msg);
    window.setTimeout(() => {
      setToastText((prev) => (prev === msg ? null : prev));
    }, 2600);
  }, []);

  const handleAtomInteraction = useCallback((ref: AtomRef) => {
    setSelectedAtom(ref);
    const activeTool = toolModeRef.current;

    if (activeTool === "inspect") {
      setStatusMessage(null);
      return;
    }

    const currentPending = pendingRef.current;

    if (
      currentPending.length > 0 &&
      currentPending[0].moleculeId !== ref.moleculeId
    ) {
      setPendingMeasureAtoms([ref]);
      setStatusMessage(
        "跨分子测距/测角无化学意义，已以新选分子的原子重新作为起点。"
      );
      return;
    }

    if (
      currentPending.length > 0 &&
      currentPending[currentPending.length - 1].atomId === ref.atomId
    ) {
      setStatusMessage("请选择不同的原子以完成几何测量。");
      return;
    }

    setStatusMessage(null);
    const nextPending = [...currentPending, ref];

    if (activeTool === "distance" && nextPending.length === 2) {
      const mol = MOLECULES[ref.moleculeId];
      const a1 = getAtomById(mol, nextPending[0].atomId);
      const a2 = getAtomById(mol, nextPending[1].atomId);
      if (a1 && a2) {
        const dist = computeDistance(a1, a2);
        const bond = findBondBetween(mol, a1.id, a2.id);
        const record: MeasurementRecord = {
          id: `dist-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          type: "distance",
          moleculeId: ref.moleculeId,
          atomIds: [a1.id, a2.id],
          value: dist,
          unit: "Å",
          isBonded: Boolean(bond),
          bondOrder: bond?.order,
        };
        setMeasurements((prev) => [record, ...prev].slice(0, 8));
      }
      setPendingMeasureAtoms([]);
      return;
    }

    if (activeTool === "angle" && nextPending.length === 3) {
      const [p0, p1, p2] = nextPending;
      if (p0.atomId === p2.atomId) {
        setStatusMessage("三点测角需要 3 个互不相同的原子，请重新选择第 3 个原子。");
        return;
      }
      const mol = MOLECULES[ref.moleculeId];
      const a1 = getAtomById(mol, p0.atomId);
      const a2 = getAtomById(mol, p1.atomId);
      const a3 = getAtomById(mol, p2.atomId);
      if (a1 && a2 && a3) {
        const deg = computeAngleDeg(a1, a2, a3);
        const record: MeasurementRecord = {
          id: `ang-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          type: "angle",
          moleculeId: ref.moleculeId,
          atomIds: [a1.id, a2.id, a3.id],
          value: deg,
          unit: "°",
        };
        setMeasurements((prev) => [record, ...prev].slice(0, 8));
      }
      setPendingMeasureAtoms([]);
      return;
    }

    setPendingMeasureAtoms(nextPending);
  }, []);

  useEffect(() => {
    const el = viewportRef.current;
    if (!el) return;

    const stage = new MoleculeStage(
      el,
      {
        viewMode,
        renderMode,
        toolMode,
        showHydrogens,
        showLabels,
        autoRotate,
        selectedAtom,
        highlightedGroup,
        pendingMeasureAtoms,
        measurements,
        leftPanelOpen,
        rightPanelOpen,
      },
      {
        onAtomClick: handleAtomInteraction,
        onAtomHover: setHoverInfo,
        onScaleBarChange: setScaleBar,
      }
    );
    stageRef.current = stage;

    return () => {
      stage.dispose();
      stageRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    stageRef.current?.syncState({
      viewMode,
      renderMode,
      toolMode,
      showHydrogens,
      showLabels,
      autoRotate,
      selectedAtom,
      highlightedGroup,
      pendingMeasureAtoms,
      measurements,
      leftPanelOpen,
      rightPanelOpen,
    });
  }, [
    viewMode,
    renderMode,
    toolMode,
    showHydrogens,
    showLabels,
    autoRotate,
    selectedAtom,
    highlightedGroup,
    pendingMeasureAtoms,
    measurements,
    leftPanelOpen,
    rightPanelOpen,
  ]);

  const handleViewModeChange = (nextView: ViewMode) => {
    setViewMode(nextView);
    setPendingMeasureAtoms([]);
    setStatusMessage(null);
    if (nextView === "caffeine") {
      setSelectedAtom({ moleculeId: "caffeine", atomId: "C2" });
      if (highlightedGroup?.moleculeId === "aspirin") setHighlightedGroup(null);
    } else if (nextView === "aspirin") {
      setSelectedAtom({ moleculeId: "aspirin", atomId: "C3" });
      if (highlightedGroup?.moleculeId === "caffeine") setHighlightedGroup(null);
    } else {
      // Clear selection on entering Side-by-Side so both molecules keep balanced visual focus
      setSelectedAtom(null);
    }
  };

  const handleToolModeChange = (nextTool: ToolMode) => {
    setToolMode(nextTool);
    setPendingMeasureAtoms([]);
    setStatusMessage(null);
    if (nextTool !== "inspect") {
      setHoverInfo(null);
    }
  };

  const handleToggleHydrogens = () => {
    setShowHydrogens((prev) => {
      const next = !prev;
      if (!next) {
        if (selectedAtom) {
          const atom = getAtomById(
            MOLECULES[selectedAtom.moleculeId],
            selectedAtom.atomId
          );
          if (atom?.element === "H") setSelectedAtom(null);
        }
        setPendingMeasureAtoms((p) =>
          p.filter((ref) => {
            const atom = getAtomById(MOLECULES[ref.moleculeId], ref.atomId);
            return atom?.element !== "H";
          })
        );
      }
      return next;
    });
  };

  const handleToggleFunctionalGroup = (
    moleculeId: MoleculeId,
    groupId: string
  ) => {
    setHighlightedGroup((prev) =>
      prev && prev.moleculeId === moleculeId && prev.groupId === groupId
        ? null
        : { moleculeId, groupId }
    );
  };

  const handleCameraPreset = (preset: CameraPreset) => {
    stageRef.current?.applyCameraPreset(preset, true);
  };

  const handleExportPng = () => {
    const info = stageRef.current?.exportPng();
    if (info) {
      showToast(`已导出高清截图：${info.filename} (${info.width}×${info.height})`);
    }
  };

  return (
    <div className="app-shell">
      <div
        className="viewport-canvas"
        ref={viewportRef}
        data-testid="webgl-viewport"
      />

      <TopBar
        viewMode={viewMode}
        renderMode={renderMode}
        leftPanelOpen={leftPanelOpen}
        rightPanelOpen={rightPanelOpen}
        onViewModeChange={handleViewModeChange}
        onRenderModeChange={setRenderMode}
        onToggleLeftPanel={() => setLeftPanelOpen((v) => !v)}
        onToggleRightPanel={() => setRightPanelOpen((v) => !v)}
        onExportPng={handleExportPng}
      />

      <LeftPanel
        open={leftPanelOpen}
        viewMode={viewMode}
        highlightedGroup={highlightedGroup}
        onToggleFunctionalGroup={handleToggleFunctionalGroup}
      />

      <RightPanel
        open={rightPanelOpen}
        viewMode={viewMode}
        renderMode={renderMode}
        toolMode={toolMode}
        showHydrogens={showHydrogens}
        selectedAtom={selectedAtom}
        pendingMeasureAtoms={pendingMeasureAtoms}
        measurements={measurements}
        statusMessage={statusMessage}
        onSelectAtom={handleAtomInteraction}
        onClearSelection={() => setSelectedAtom(null)}
        onClearMeasurements={() => {
          setMeasurements([]);
          setPendingMeasureAtoms([]);
          setStatusMessage(null);
        }}
        onRemoveMeasurement={(id) =>
          setMeasurements((prev) => prev.filter((m) => m.id !== id))
        }
        onSwitchToBallAndStick={() => setRenderMode("ball_and_stick")}
      />

      <BottomDock
        toolMode={toolMode}
        autoRotate={autoRotate}
        showHydrogens={showHydrogens}
        showLabels={showLabels}
        onToolModeChange={handleToolModeChange}
        onCameraPreset={handleCameraPreset}
        onToggleAutoRotate={() => setAutoRotate((v) => !v)}
        onToggleHydrogens={handleToggleHydrogens}
        onToggleLabels={() => setShowLabels((v) => !v)}
      />

      <div
        className="scale-bar-hud"
        style={{ left: leftPanelOpen ? 298 : 20 }}
        aria-label="三维空间比例尺"
      >
        <div
          className="scale-bar-line"
          style={{ width: Math.max(24, Math.min(180, scaleBar.pixelWidth)) }}
        />
        <span className="mono">{scaleBar.angstroms} Å</span>
        <span className="scale-hint">左键旋转 · 右键平移 · 滚轮缩放</span>
      </div>

      {/* Hide floating hover tooltip during active distance/angle measurement so 3D numeric pills stay 100% unobstructed */}
      {hoverInfo && toolMode === "inspect" && (
        <div
          className="hover-tooltip"
          style={{
            left: Math.min(window.innerWidth - 210, hoverInfo.screenX + 14),
            top: Math.max(66, hoverInfo.screenY - 46),
          }}
        >
          <div className="hover-head">
            <strong className="mono">{hoverInfo.atom.id}</strong>
            <span>
              {MOLECULES[hoverInfo.moleculeId].nameZh} · {hoverInfo.atom.nameZh}
            </span>
          </div>
          <div className="hover-sub">{hoverInfo.atom.functionalGroup}</div>
        </div>
      )}

      {toastText && (
        <div className="toast-banner" role="status" data-testid="export-toast">
          {toastText}
        </div>
      )}
    </div>
  );
};

export default App;
