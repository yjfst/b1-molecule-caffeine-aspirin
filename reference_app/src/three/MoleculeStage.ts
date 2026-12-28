import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { CPK_SPEC, MOLECULES } from "../data";
import type {
  AtomRef,
  CameraPreset,
  ExportedPngInfo,
  HoverInfo,
  MeasurementRecord,
  MolLabDebugState,
  MoleculeId,
  RenderMode,
  ScaleBarInfo,
  ToolMode,
  ViewMode,
} from "../types/molecule";
import { getAtomById } from "../utils/geometry";
import { disposeObject3DTree } from "./labelSprites";
import {
  buildMoleculeGroup,
  getAtomRenderRadius,
} from "./moleculeBuilder";
import { buildMeasurementOverlay } from "./measurementOverlay";

export interface StageStateSnapshot {
  viewMode: ViewMode;
  renderMode: RenderMode;
  toolMode: ToolMode;
  showHydrogens: boolean;
  showLabels: boolean;
  autoRotate: boolean;
  selectedAtom: AtomRef | null;
  highlightedGroup: { moleculeId: MoleculeId; groupId: string } | null;
  pendingMeasureAtoms: AtomRef[];
  measurements: MeasurementRecord[];
  leftPanelOpen: boolean;
  rightPanelOpen: boolean;
}

export interface StageCallbacks {
  onAtomClick: (ref: AtomRef) => void;
  onAtomHover: (info: HoverInfo | null) => void;
  onScaleBarChange: (info: ScaleBarInfo) => void;
}

interface CameraTween {
  startPos: THREE.Vector3;
  endPos: THREE.Vector3;
  startTarget: THREE.Vector3;
  endTarget: THREE.Vector3;
  startTime: number;
  durationMs: number;
}

const SIDE_BY_SIDE_OFFSET = 5.35;

export class MoleculeStage {
  private container: HTMLElement;
  private callbacks: StageCallbacks;
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private controls: OrbitControls;
  private pmremGenerator: THREE.PMREMGenerator;
  private envRenderTarget: THREE.WebGLRenderTarget;

  private rootGroup: THREE.Group;
  private moleculeGroups = new Map<MoleculeId, THREE.Group>();
  private atomMeshesByMol = new Map<MoleculeId, Map<string, THREE.Mesh>>();
  private raycastTargets: THREE.Mesh[] = [];
  private selectionHalos: THREE.Object3D[] = [];
  private visibleBondMeshCount = 0;

  private raycaster = new THREE.Raycaster();
  private pointerNdc = new THREE.Vector2();
  private pointerDownPos: { x: number; y: number } | null = null;
  private lastHoveredKey: string | null = null;

  private animFrameId = 0;
  private clock = new THREE.Clock();
  private cameraTween: CameraTween | null = null;
  private resizeObserver: ResizeObserver;
  private lastScaleBarPx = -1;
  private lastExportedPng: ExportedPngInfo | null = null;

  private state: StageStateSnapshot;

  constructor(
    container: HTMLElement,
    initialState: StageStateSnapshot,
    callbacks: StageCallbacks
  ) {
    this.container = container;
    this.state = initialState;
    this.callbacks = callbacks;

    const width = Math.max(1, container.clientWidth);
    const height = Math.max(1, container.clientHeight);

    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      alpha: true,
      preserveDrawingBuffer: true,
      powerPreference: "high-performance",
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setSize(width, height);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.14;
    container.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();

    this.pmremGenerator = new THREE.PMREMGenerator(this.renderer);
    this.pmremGenerator.compileEquirectangularShader();
    const roomEnv = new RoomEnvironment();
    this.envRenderTarget = this.pmremGenerator.fromScene(roomEnv, 0.04);
    this.scene.environment = this.envRenderTarget.texture;
    roomEnv.dispose();

    const hemiLight = new THREE.HemisphereLight(0xdbeafe, 0x0f172a, 0.58);
    this.scene.add(hemiLight);

    const keyLight = new THREE.DirectionalLight(0xffffff, 1.38);
    keyLight.position.set(10, 14, 16);
    this.scene.add(keyLight);

    const fillLight = new THREE.DirectionalLight(0x93c5fd, 0.68);
    fillLight.position.set(-14, 6, 10);
    this.scene.add(fillLight);

    const rimLight = new THREE.DirectionalLight(0x38bdf8, 0.74);
    rimLight.position.set(0, -10, -14);
    this.scene.add(rimLight);

    this.camera = new THREE.PerspectiveCamera(36, width / height, 0.1, 200);
    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.075;
    this.controls.minDistance = 4.0;
    this.controls.maxDistance = 72.0;
    this.controls.autoRotate = initialState.autoRotate;
    this.controls.autoRotateSpeed = 2.0;

    this.rootGroup = new THREE.Group();
    this.scene.add(this.rootGroup);

    this.rebuildScene();
    this.applyCameraPreset("default", false);

    this.renderer.domElement.addEventListener("pointerdown", this.handlePointerDown);
    this.renderer.domElement.addEventListener("pointerup", this.handlePointerUp);
    this.renderer.domElement.addEventListener("pointermove", this.handlePointerMove);
    this.renderer.domElement.addEventListener("pointerleave", this.handlePointerLeave);

    this.resizeObserver = new ResizeObserver(() => this.handleResize());
    this.resizeObserver.observe(this.container);

    this.registerDebugApi();
    this.startLoop();
  }

  public syncState(nextState: StageStateSnapshot, recenterCamera = false): void {
    const viewChanged = nextState.viewMode !== this.state.viewMode;
    const cpkTransition =
      (nextState.renderMode === "space_filling") !==
      (this.state.renderMode === "space_filling");

    this.state = nextState;
    this.controls.autoRotate = nextState.autoRotate;

    this.rebuildScene();

    if (viewChanged || recenterCamera) {
      this.applyCameraPreset("default", false);
    } else if (cpkTransition) {
      // Smoothly adjust distance when entering/exiting CPK so larger vdW spheres never touch HUD
      this.applyCameraPreset("default", true);
    }
  }

  public applyCameraPreset(preset: CameraPreset, animate = true): void {
    const width = Math.max(1, this.container.clientWidth);
    const height = Math.max(1, this.container.clientHeight);
    const aspect = width / height;

    const leftInset = this.state.leftPanelOpen && width > 900 ? 286 : 24;
    const rightInset = this.state.rightPanelOpen && width > 900 ? 290 : 24;
    const topInset = 72;
    const bottomInset = 98;

    const clearWidthRatio = Math.max(0.42, (width - leftInset - rightInset) / width);
    const clearHeightRatio = Math.max(0.5, (height - topInset - bottomInset) / height);

    const isCompare = this.state.viewMode === "compare";
    const isCpk = this.state.renderMode === "space_filling";
    const halfW = isCompare ? (isCpk ? 11.2 : 9.8) : isCpk ? 5.9 : 4.5;
    const halfH = isCompare ? (isCpk ? 6.0 : 5.1) : isCpk ? 5.6 : 4.3;

    const halfFovRad = THREE.MathUtils.degToRad(this.camera.fov * 0.5);
    const tanHalfV = Math.tan(halfFovRad);
    const tanHalfH = tanHalfV * aspect;

    const distV = (halfH * 1.28) / (tanHalfV * clearHeightRatio);
    const distH = (halfW * 1.2) / (tanHalfH * clearWidthRatio);
    const dist = Math.max(distV, distH, isCompare ? 20 : isCpk ? 16.5 : 12.2);

    const dir = new THREE.Vector3();
    if (preset === "front") {
      dir.set(0, 0, 1);
    } else if (preset === "top") {
      dir.set(0, 0.996, 0.088).normalize();
    } else if (preset === "side") {
      dir.set(1, 0.06, 0).normalize();
    } else {
      dir.set(0.24, 0.22, 0.945).normalize();
    }

    const endTarget = new THREE.Vector3(0, 0, 0);
    const endPos = dir.multiplyScalar(dist);

    if (!animate) {
      this.cameraTween = null;
      this.camera.position.copy(endPos);
      this.controls.target.copy(endTarget);
      this.controls.update();
      this.updateScaleBar();
      return;
    }

    this.cameraTween = {
      startPos: this.camera.position.clone(),
      endPos,
      startTarget: this.controls.target.clone(),
      endTarget,
      startTime: performance.now(),
      durationMs: 420,
    };
  }

  public exportPng(): ExportedPngInfo {
    this.renderer.render(this.scene, this.camera);
    const dataUrl = this.renderer.domElement.toDataURL("image/png");
    const filename = `molecule-lab-${this.state.viewMode}-${this.state.renderMode}.png`;

    const link = document.createElement("a");
    link.href = dataUrl;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);

    const base64Part = dataUrl.split(",")[1] ?? "";
    const byteLength = Math.floor((base64Part.length * 3) / 4);
    const info: ExportedPngInfo = {
      filename,
      width: this.renderer.domElement.width,
      height: this.renderer.domElement.height,
      byteLength,
      timestamp: Date.now(),
    };
    this.lastExportedPng = info;
    return info;
  }

  private rebuildScene(): void {
    disposeObject3DTree(this.rootGroup);
    this.rootGroup.clear();
    this.moleculeGroups.clear();
    this.atomMeshesByMol.clear();
    this.raycastTargets = [];
    this.selectionHalos = [];
    this.visibleBondMeshCount = 0;

    const activeMolIds: MoleculeId[] =
      this.state.viewMode === "compare"
        ? ["caffeine", "aspirin"]
        : [this.state.viewMode];

    const isCompare = activeMolIds.length === 2;

    for (const molId of activeMolIds) {
      const molecule = MOLECULES[molId];
      const selectedAtomId =
        this.state.selectedAtom?.moleculeId === molId
          ? this.state.selectedAtom.atomId
          : null;
      const highlightedGroupId =
        this.state.highlightedGroup?.moleculeId === molId
          ? this.state.highlightedGroup.groupId
          : null;
      const pendingIds = this.state.pendingMeasureAtoms
        .filter((a) => a.moleculeId === molId)
        .map((a) => a.atomId);

      const built = buildMoleculeGroup(molecule, CPK_SPEC, {
        renderMode: this.state.renderMode,
        showHydrogens: this.state.showHydrogens,
        showLabels: this.state.showLabels,
        selectedAtomId,
        highlightedGroupId,
        pendingAtomIds: pendingIds,
        showTitleBanner: isCompare,
      });

      if (isCompare) {
        built.group.position.x =
          molId === "caffeine" ? -SIDE_BY_SIDE_OFFSET : SIDE_BY_SIDE_OFFSET;
      }

      const measureGroup = buildMeasurementOverlay(
        molecule,
        this.state.measurements
      );
      built.group.add(measureGroup);

      this.rootGroup.add(built.group);
      this.moleculeGroups.set(molId, built.group);
      this.atomMeshesByMol.set(molId, built.atomMeshes);
      this.raycastTargets.push(...built.visibleAtomMeshes);
      this.visibleBondMeshCount += built.bondMeshCount;
      if (built.selectionHalo) {
        this.selectionHalos.push(built.selectionHalo);
      }
    }

    this.scene.updateMatrixWorld(true);
    this.renderer.render(this.scene, this.camera);
  }

  private getPointerHit(clientX: number, clientY: number): AtomRef | null {
    const rect = this.renderer.domElement.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;

    this.pointerNdc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
    this.pointerNdc.y = -((clientY - rect.top) / rect.height) * 2 + 1;

    this.raycaster.setFromCamera(this.pointerNdc, this.camera);
    const hits = this.raycaster.intersectObjects(this.raycastTargets, false);
    if (hits.length > 0) {
      const ud = hits[0].object.userData as {
        moleculeId?: MoleculeId;
        atomId?: string;
      };
      if (ud.moleculeId && ud.atomId) {
        return { moleculeId: ud.moleculeId, atomId: ud.atomId };
      }
    }

    // 骨架模式下节点球较细小，增加屏幕空间 <= 16px 的近邻兜底拾取，避免点击落空
    if (this.state.renderMode === "stick") {
      const maxDistPx = 16;
      let bestDistPx = maxDistPx;
      let bestHit: AtomRef | null = null;
      const worldPos = new THREE.Vector3();

      this.scene.updateMatrixWorld(true);
      this.camera.updateMatrixWorld(true);

      for (const mesh of this.raycastTargets) {
        const ud = mesh.userData as {
          moleculeId?: MoleculeId;
          atomId?: string;
        };
        if (!ud.moleculeId || !ud.atomId) continue;

        mesh.getWorldPosition(worldPos);
        const projected = worldPos.project(this.camera);
        if (projected.z < -1 || projected.z > 1) continue;

        const screenX = rect.left + (projected.x * 0.5 + 0.5) * rect.width;
        const screenY = rect.top + (-projected.y * 0.5 + 0.5) * rect.height;
        const distPx = Math.hypot(clientX - screenX, clientY - screenY);

        if (distPx <= bestDistPx) {
          bestDistPx = distPx;
          bestHit = { moleculeId: ud.moleculeId, atomId: ud.atomId };
        }
      }

      if (bestHit) return bestHit;
    }

    return null;
  }

  private handlePointerDown = (e: PointerEvent): void => {
    this.cameraTween = null;
    this.pointerDownPos = { x: e.clientX, y: e.clientY };
  };

  private handlePointerUp = (e: PointerEvent): void => {
    if (!this.pointerDownPos) return;
    const dx = e.clientX - this.pointerDownPos.x;
    const dy = e.clientY - this.pointerDownPos.y;
    this.pointerDownPos = null;

    if (Math.hypot(dx, dy) > 5) return;

    const hit = this.getPointerHit(e.clientX, e.clientY);
    if (hit) {
      this.callbacks.onAtomClick(hit);
    }
  };

  private handlePointerMove = (e: PointerEvent): void => {
    const hit = this.getPointerHit(e.clientX, e.clientY);
    if (!hit) {
      if (this.lastHoveredKey !== null) {
        this.lastHoveredKey = null;
        this.renderer.domElement.style.cursor = "grab";
        this.callbacks.onAtomHover(null);
      }
      return;
    }

    const key = `${hit.moleculeId}:${hit.atomId}`;
    this.renderer.domElement.style.cursor = "pointer";
    const atom = getAtomById(MOLECULES[hit.moleculeId], hit.atomId);
    if (atom) {
      this.lastHoveredKey = key;
      this.callbacks.onAtomHover({
        moleculeId: hit.moleculeId,
        atom,
        screenX: e.clientX,
        screenY: e.clientY,
      });
    }
  };

  private handlePointerLeave = (): void => {
    if (this.lastHoveredKey !== null) {
      this.lastHoveredKey = null;
      this.renderer.domElement.style.cursor = "grab";
      this.callbacks.onAtomHover(null);
    }
  };

  private handleResize(): void {
    const width = Math.max(1, this.container.clientWidth);
    const height = Math.max(1, this.container.clientHeight);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(width, height);
    this.updateScaleBar();
  }

  private updateScaleBar(): void {
    const width = this.container.clientWidth;
    const height = this.container.clientHeight;
    if (width <= 0 || height <= 0) return;

    const target = this.controls.target;
    const dist = this.camera.position.distanceTo(target);
    const vFovRad = THREE.MathUtils.degToRad(this.camera.fov);
    const worldHeightAtTarget = 2 * Math.tan(vFovRad / 2) * dist;
    const pixelsPerAngstrom = height / worldHeightAtTarget;

    let angstroms = 1;
    if (pixelsPerAngstrom < 26) {
      angstroms = 2;
    } else if (pixelsPerAngstrom > 140) {
      angstroms = 0.5;
    }
    const pixelWidth = Math.round(pixelsPerAngstrom * angstroms);
    if (Math.abs(pixelWidth - this.lastScaleBarPx) >= 2) {
      this.lastScaleBarPx = pixelWidth;
      this.callbacks.onScaleBarChange({ angstroms, pixelWidth });
    }
  }

  private startLoop(): void {
    const tick = () => {
      this.animFrameId = requestAnimationFrame(tick);
      const elapsed = this.clock.getElapsedTime();

      if (this.cameraTween) {
        const t = Math.min(
          1,
          (performance.now() - this.cameraTween.startTime) /
            this.cameraTween.durationMs
        );
        const eased = 1 - Math.pow(1 - t, 3);
        this.camera.position.lerpVectors(
          this.cameraTween.startPos,
          this.cameraTween.endPos,
          eased
        );
        this.controls.target.lerpVectors(
          this.cameraTween.startTarget,
          this.cameraTween.endTarget,
          eased
        );
        if (t >= 1) {
          this.cameraTween = null;
        }
      }

      if (this.selectionHalos.length > 0) {
        const isCpk = this.state.renderMode === "space_filling";
        const pulse = isCpk
          ? 1 + 0.018 * Math.sin(elapsed * 3.8)
          : 1 + 0.055 * Math.sin(elapsed * 4.2);
        for (const halo of this.selectionHalos) {
          halo.scale.setScalar(pulse);
          if (!isCpk) {
            halo.rotation.y = elapsed * 0.85;
          }
        }
      }

      this.controls.update();
      this.updateScaleBar();
      this.renderer.render(this.scene, this.camera);
    };
    tick();
  }

  private registerDebugApi(): void {
    window.__MOL_LAB_DEBUG__ = {
      getState: (): MolLabDebugState => ({
        viewMode: this.state.viewMode,
        renderMode: this.state.renderMode,
        toolMode: this.state.toolMode,
        showHydrogens: this.state.showHydrogens,
        showLabels: this.state.showLabels,
        autoRotate: this.state.autoRotate,
        selectedAtom: this.state.selectedAtom,
        highlightedGroup: this.state.highlightedGroup,
        pendingMeasureAtoms: this.state.pendingMeasureAtoms,
        measurements: this.state.measurements,
        visibleAtomCount: this.raycastTargets.length,
        visibleBondMeshCount: this.visibleBondMeshCount,
        lastExportedPng: this.lastExportedPng,
      }),

      getCameraPosition: () => ({
        x: this.camera.position.x,
        y: this.camera.position.y,
        z: this.camera.position.z,
      }),

      getAtomScreenPosition: (moleculeId, atomId) => {
        const mesh = this.atomMeshesByMol.get(moleculeId)?.get(atomId);
        if (!mesh) return null;
        this.scene.updateMatrixWorld(true);
        this.camera.updateMatrixWorld(true);
        const worldPos = new THREE.Vector3();
        mesh.getWorldPosition(worldPos);
        const projected = worldPos.project(this.camera);
        const rect = this.renderer.domElement.getBoundingClientRect();
        const x = rect.left + (projected.x * 0.5 + 0.5) * rect.width;
        const y = rect.top + (-projected.y * 0.5 + 0.5) * rect.height;
        const visible =
          projected.z >= -1 &&
          projected.z <= 1 &&
          x >= rect.left &&
          x <= rect.right &&
          y >= rect.top &&
          y <= rect.bottom;
        return { x, y, visible };
      },

      getCanvasBounds: () => {
        const r = this.renderer.domElement.getBoundingClientRect();
        return { x: r.left, y: r.top, width: r.width, height: r.height };
      },

      getMoleculeScreenBounds: (moleculeId) => {
        const atomMap = this.atomMeshesByMol.get(moleculeId);
        if (!atomMap || atomMap.size === 0) return null;
        this.scene.updateMatrixWorld(true);
        this.camera.updateMatrixWorld(true);
        const rect = this.renderer.domElement.getBoundingClientRect();
        const mol = MOLECULES[moleculeId];

        let minX = Infinity;
        let maxX = -Infinity;
        let minY = Infinity;
        let maxY = -Infinity;

        for (const [atomId, mesh] of atomMap.entries()) {
          const atom = getAtomById(mol, atomId);
          const radius = atom
            ? getAtomRenderRadius(atom.element, this.state.renderMode, CPK_SPEC)
            : 0.3;
          const worldPos = new THREE.Vector3();
          mesh.getWorldPosition(worldPos);
          const projected = worldPos.project(this.camera);
          const sx = rect.left + (projected.x * 0.5 + 0.5) * rect.width;
          const sy = rect.top + (-projected.y * 0.5 + 0.5) * rect.height;
          const dist = this.camera.position.distanceTo(
            mesh.getWorldPosition(new THREE.Vector3())
          );
          const pxPerUnit =
            rect.height /
            (2 * Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2)) * dist);
          const sr = radius * pxPerUnit;

          if (sx - sr < minX) minX = sx - sr;
          if (sx + sr > maxX) maxX = sx + sr;
          if (sy - sr < minY) minY = sy - sr;
          if (sy + sr > maxY) maxY = sy + sr;
        }
        return { minX, maxX, minY, maxY };
      },
    };
  }

  public dispose(): void {
    cancelAnimationFrame(this.animFrameId);
    this.resizeObserver.disconnect();
    this.renderer.domElement.removeEventListener("pointerdown", this.handlePointerDown);
    this.renderer.domElement.removeEventListener("pointerup", this.handlePointerUp);
    this.renderer.domElement.removeEventListener("pointermove", this.handlePointerMove);
    this.renderer.domElement.removeEventListener("pointerleave", this.handlePointerLeave);

    disposeObject3DTree(this.rootGroup);
    this.controls.dispose();
    this.envRenderTarget.dispose();
    this.pmremGenerator.dispose();
    this.renderer.dispose();
    if (this.renderer.domElement.parentElement === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
    delete window.__MOL_LAB_DEBUG__;
  }
}
