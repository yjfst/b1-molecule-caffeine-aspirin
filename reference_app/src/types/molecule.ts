export type ElementSymbol = "C" | "H" | "N" | "O";
export type HybridizationType = "sp2" | "sp3" | "sp" | "1s";
export type BondType = "single" | "double" | "aromatic";
export type MoleculeId = "caffeine" | "aspirin";
export type ViewMode = "caffeine" | "aspirin" | "compare";
export type RenderMode = "ball_and_stick" | "space_filling" | "stick";
export type ToolMode = "inspect" | "distance" | "angle";
export type CameraPreset = "default" | "front" | "top" | "side";

export interface AtomData {
  id: string;
  index: number;
  element: ElementSymbol;
  nameZh: string;
  nameEn: string;
  atomicNumber: number;
  atomicMass: number;
  hybridization: HybridizationType;
  formalCharge: number;
  inRing: boolean;
  isAromatic: boolean;
  functionalGroupId: string;
  functionalGroup: string;
  x: number;
  y: number;
  z: number;
}

export interface BondData {
  id: string;
  from: string;
  to: string;
  fromIndex: number;
  toIndex: number;
  order: 1 | 2 | 3;
  bondType: BondType;
  isAromatic: boolean;
  inRing: boolean;
  ringIds: string[];
  length: number;
}

export interface RingData {
  id: string;
  nameZh: string;
  size: number;
  isAromatic: boolean;
  atomIds: string[];
  atomIndices: number[];
  centroid: [number, number, number];
  normal: [number, number, number];
}

export interface FunctionalGroupData {
  id: string;
  nameZh: string;
  nameEn: string;
  description: string;
  color: string;
  atomIds: string[];
  bondIds: string[];
}

export interface MoleculeDescriptors {
  formula: string;
  formulaUnicode: string;
  molecularWeight: number;
  exactMass: number;
  atomCount: number;
  heavyAtomCount: number;
  hydrogenCount: number;
  bondCount: number;
  ringCount: number;
  rotatableBonds: number;
  hBondDonors: number;
  hBondAcceptors: number;
  hBondAcceptorsLipinski: number;
  tpsa: number;
  logP: number;
  mmff94EnergyKcalMol: number;
  methodology: Record<string, string>;
}

export interface MoleculeData {
  schemaVersion: string;
  id: MoleculeId;
  nameZh: string;
  nameEn: string;
  iupacName: string;
  casNumber: string;
  categoryZh: string;
  summaryZh: string;
  smiles: string;
  descriptors: MoleculeDescriptors;
  rings: RingData[];
  functionalGroups: FunctionalGroupData[];
  atoms: AtomData[];
  bonds: BondData[];
}

export interface CpkElementSpec {
  symbol: ElementSymbol;
  nameZh: string;
  nameEn: string;
  atomicNumber: number;
  atomicMass: number;
  covalentRadius: number;
  vdwRadius: number;
  valence: number;
  color: string;
  classicCpkHex: string;
  highlightColor: string;
  roughness: number;
  metalness: number;
  colorNote: string;
}

export interface CpkSpec {
  schemaVersion: string;
  description: string;
  units: Record<string, string>;
  elements: Record<ElementSymbol, CpkElementSpec>;
  hybridizationInfo: Record<
    string,
    { label: string; geometryZh: string; geometryEn: string }
  >;
  renderModes: {
    ball_and_stick: {
      id: string;
      nameZh: string;
      nameEn: string;
      atomRadiusScale: number;
      minAtomRadius: number;
      singleBondRadius: number;
      doubleBondRadius: number;
      doubleBondOffset: number;
      aromaticInnerRadius: number;
      aromaticInnerOffset: number;
      aromaticDashCount: number;
      splitColorBonds: boolean;
      showBonds: boolean;
    };
    space_filling: {
      id: string;
      nameZh: string;
      nameEn: string;
      atomRadiusScale: number;
      minAtomRadius: number;
      splitColorBonds: boolean;
      showBonds: boolean;
    };
    stick: {
      id: string;
      nameZh: string;
      nameEn: string;
      jointRadius: number;
      singleBondRadius: number;
      doubleBondRadius: number;
      doubleBondOffset: number;
      aromaticInnerRadius: number;
      aromaticInnerOffset: number;
      aromaticDashCount: number;
      splitColorBonds: boolean;
      showBonds: boolean;
    };
  };
  uiPalette: Record<string, string>;
}

export interface AtomRef {
  moleculeId: MoleculeId;
  atomId: string;
}

export interface MeasurementRecord {
  id: string;
  type: "distance" | "angle";
  moleculeId: MoleculeId;
  atomIds: string[];
  value: number;
  unit: "Å" | "°";
  isBonded?: boolean;
  bondOrder?: number;
}

export interface HoverInfo {
  moleculeId: MoleculeId;
  atom: AtomData;
  screenX: number;
  screenY: number;
}

export interface ScaleBarInfo {
  angstroms: number;
  pixelWidth: number;
}

export interface ExportedPngInfo {
  filename: string;
  width: number;
  height: number;
  byteLength: number;
  timestamp: number;
}

export interface MolLabDebugState {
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
  visibleAtomCount: number;
  visibleBondMeshCount: number;
  lastExportedPng: ExportedPngInfo | null;
}

export interface MolLabDebugAPI {
  getState: () => MolLabDebugState;
  getCameraPosition: () => { x: number; y: number; z: number };
  getAtomScreenPosition: (
    moleculeId: MoleculeId,
    atomId: string
  ) => { x: number; y: number; visible: boolean } | null;
  getCanvasBounds: () => {
    x: number;
    y: number;
    width: number;
    height: number;
  } | null;
  getMoleculeScreenBounds: (moleculeId: MoleculeId) => {
    minX: number;
    maxX: number;
    minY: number;
    maxY: number;
  } | null;
}

declare global {
  interface Window {
    __MOL_LAB_DEBUG__?: MolLabDebugAPI;
  }
}
