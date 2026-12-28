import * as THREE from "three";
import type {
  AtomData,
  BondData,
  CpkSpec,
  ElementSymbol,
  MoleculeData,
  RenderMode,
} from "../types/molecule";
import { createPillSprite } from "./labelSprites";

export interface BuildMoleculeOptions {
  renderMode: RenderMode;
  showHydrogens: boolean;
  showLabels: boolean;
  selectedAtomId: string | null;
  highlightedGroupId: string | null;
  pendingAtomIds: string[];
  showTitleBanner: boolean;
}

export interface BuiltMoleculeResult {
  group: THREE.Group;
  atomMeshes: Map<string, THREE.Mesh>;
  visibleAtomMeshes: THREE.Mesh[];
  bondMeshCount: number;
  selectionHalo: THREE.Object3D | null;
}

const UP_AXIS = new THREE.Vector3(0, 1, 0);

export function getAtomRenderRadius(
  element: ElementSymbol,
  renderMode: RenderMode,
  cpk: CpkSpec
): number {
  const elSpec = cpk.elements[element];
  if (renderMode === "space_filling") {
    return elSpec.vdwRadius * cpk.renderModes.space_filling.atomRadiusScale;
  }
  if (renderMode === "stick") {
    return cpk.renderModes.stick.jointRadius * 1.18;
  }
  const preset = cpk.renderModes.ball_and_stick;
  return Math.max(
    preset.minAtomRadius,
    elSpec.covalentRadius * preset.atomRadiusScale
  );
}

function createAtomMaterial(
  element: ElementSymbol,
  cpk: CpkSpec,
  renderMode: RenderMode,
  dimmed: boolean,
  glowColor: string | null,
  emissiveIntensity = 0.32
): THREE.MeshStandardMaterial {
  const elSpec = cpk.elements[element];
  const baseColor = new THREE.Color(elSpec.color);

  // Lift graphite carbon & skeleton brightness in Stick mode for crisp legibility on dark canvas
  if (renderMode === "stick" && element === "C") {
    baseColor.lerp(new THREE.Color("#94A3B8"), 0.34);
  }
  if (dimmed) {
    baseColor.multiplyScalar(0.38);
  }

  const emissive = glowColor
    ? new THREE.Color(glowColor)
    : renderMode === "stick" && !dimmed
      ? baseColor.clone().multiplyScalar(0.14)
      : new THREE.Color(0x000000);

  return new THREE.MeshStandardMaterial({
    color: baseColor,
    roughness: dimmed ? 0.58 : elSpec.roughness,
    metalness: dimmed ? 0.06 : elSpec.metalness,
    emissive,
    emissiveIntensity: glowColor ? emissiveIntensity : renderMode === "stick" && !dimmed ? 0.25 : 0.0,
    envMapIntensity: dimmed ? 0.45 : 1.18,
  });
}

function createCylinderSegment(
  start: THREE.Vector3,
  end: THREE.Vector3,
  radius: number,
  material: THREE.Material,
  radialSegments = 18
): THREE.Mesh {
  const dir = new THREE.Vector3().subVectors(end, start);
  const length = dir.length();
  const geometry = new THREE.CylinderGeometry(
    radius,
    radius,
    length,
    radialSegments,
    1,
    false
  );
  const mesh = new THREE.Mesh(geometry, material);
  const mid = new THREE.Vector3().addVectors(start, end).multiplyScalar(0.5);
  mesh.position.copy(mid);
  const unitDir = dir.clone().normalize();
  if (Math.abs(unitDir.dot(UP_AXIS)) > 0.9999) {
    if (unitDir.y < 0) {
      mesh.quaternion.setFromAxisAngle(new THREE.Vector3(1, 0, 0), Math.PI);
    }
  } else {
    mesh.quaternion.setFromUnitVectors(UP_AXIS, unitDir);
  }
  return mesh;
}

/**
 * Compute in-plane double-bond offset vector:
 * u_offset = normalize(n_local x b)
 */
function computeInPlaneDoubleBondOffset(
  bond: BondData,
  a1: AtomData,
  a2: AtomData,
  molecule: MoleculeData,
  adjacency: Map<string, AtomData[]>
): THREE.Vector3 {
  const p1 = new THREE.Vector3(a1.x, a1.y, a1.z);
  const p2 = new THREE.Vector3(a2.x, a2.y, a2.z);
  const bondDir = new THREE.Vector3().subVectors(p2, p1).normalize();

  let localNormal: THREE.Vector3 | null = null;
  if (bond.ringIds.length > 0) {
    const ring = molecule.rings.find((r) => bond.ringIds.includes(r.id));
    if (ring) {
      localNormal = new THREE.Vector3(
        ring.normal[0],
        ring.normal[1],
        ring.normal[2]
      ).normalize();
    }
  }

  if (!localNormal) {
    const candidates: Array<{ center: AtomData; other: AtomData }> = [
      { center: a1, other: a2 },
      { center: a2, other: a1 },
    ];
    for (const { center, other } of candidates) {
      const otherNbrs = (adjacency.get(center.id) ?? []).filter(
        (n) => n.id !== other.id
      );
      if (otherNbrs.length >= 2) {
        const cPos = new THREE.Vector3(center.x, center.y, center.z);
        const v1 = new THREE.Vector3(
          otherNbrs[0].x,
          otherNbrs[0].y,
          otherNbrs[0].z
        ).sub(cPos);
        const v2 = new THREE.Vector3(
          otherNbrs[1].x,
          otherNbrs[1].y,
          otherNbrs[1].z
        ).sub(cPos);
        const cross = new THREE.Vector3().crossVectors(v1, v2);
        if (cross.lengthSq() > 1e-6) {
          localNormal = cross.normalize();
          break;
        }
      }
    }
  }

  if (!localNormal) {
    localNormal = new THREE.Vector3(0, 0, 1);
  }

  const inPlaneOffset = new THREE.Vector3().crossVectors(localNormal, bondDir);
  if (inPlaneOffset.lengthSq() < 1e-6) {
    const fallbackAxis =
      Math.abs(bondDir.z) < 0.9
        ? new THREE.Vector3(0, 0, 1)
        : new THREE.Vector3(0, 1, 0);
    inPlaneOffset.crossVectors(fallbackAxis, bondDir);
  }
  return inPlaneOffset.normalize();
}

function computeInwardRingOffset(
  bond: BondData,
  p1: THREE.Vector3,
  p2: THREE.Vector3,
  molecule: MoleculeData
): THREE.Vector3 {
  const bondDir = new THREE.Vector3().subVectors(p2, p1).normalize();
  const mid = new THREE.Vector3().addVectors(p1, p2).multiplyScalar(0.5);
  const ring =
    molecule.rings.find(
      (r) => bond.ringIds.includes(r.id) && r.isAromatic
    ) ?? molecule.rings.find((r) => bond.ringIds.includes(r.id));

  if (!ring) {
    const fallback = new THREE.Vector3(0, 0, 1).cross(bondDir);
    return fallback.lengthSq() > 1e-6
      ? fallback.normalize()
      : new THREE.Vector3(1, 0, 0);
  }

  const centroid = new THREE.Vector3(
    ring.centroid[0],
    ring.centroid[1],
    ring.centroid[2]
  );
  const toCenter = new THREE.Vector3().subVectors(centroid, mid);
  toCenter.addScaledVector(bondDir, -toCenter.dot(bondDir));
  if (toCenter.lengthSq() < 1e-6) {
    return new THREE.Vector3(0, 0, 1).cross(bondDir).normalize();
  }
  return toCenter.normalize();
}

/**
 * Mode-adaptive selection highlight:
 * - In CPK Space-Filling mode: uses a smooth BackSide outer silhouette shell (1.055 * R_vdw)
 *   plus depth-tested fine outline glow so it NEVER clips harshly across adjacent vdW spheres.
 * - In Ball-and-Stick / Stick mode: uses a slim dual-ring orbital halo.
 */
function createSelectionHalo(
  radius: number,
  renderMode: RenderMode,
  colorHex: string
): THREE.Group {
  const haloGroup = new THREE.Group();

  if (renderMode === "space_filling") {
    const outlineGeo = new THREE.SphereGeometry(radius * 1.055, 36, 28);
    const outlineMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(colorHex),
      transparent: true,
      opacity: 0.72,
      side: THREE.BackSide,
      depthTest: true,
      depthWrite: false,
    });
    haloGroup.add(new THREE.Mesh(outlineGeo, outlineMat));

    const auraGeo = new THREE.SphereGeometry(radius * 1.09, 32, 24);
    const auraMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(colorHex),
      transparent: true,
      opacity: 0.16,
      side: THREE.BackSide,
      depthTest: true,
      depthWrite: false,
    });
    haloGroup.add(new THREE.Mesh(auraGeo, auraMat));
    return haloGroup;
  }

  const outerGeo = new THREE.SphereGeometry(radius * 1.28, 28, 20);
  const outerMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(colorHex),
    transparent: true,
    opacity: 0.22,
    depthWrite: false,
    side: THREE.BackSide,
  });
  haloGroup.add(new THREE.Mesh(outerGeo, outerMat));

  const ringRadius = Math.max(radius * 1.38, 0.28);
  const tubeRadius = Math.min(0.024, Math.max(0.014, radius * 0.055));
  const ringGeo = new THREE.TorusGeometry(ringRadius, tubeRadius, 14, 48);
  const ringMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(colorHex),
    transparent: true,
    opacity: 0.9,
    depthTest: true,
    depthWrite: false,
  });
  const ring1 = new THREE.Mesh(ringGeo, ringMat);
  haloGroup.add(ring1);

  const ring2 = new THREE.Mesh(ringGeo.clone(), ringMat.clone());
  ring2.rotation.x = Math.PI / 2;
  haloGroup.add(ring2);

  return haloGroup;
}

/**
 * Compute radial outward offset for atom ID sprite labels so methyl hydrogens
 * fan outward from their parent carbon instead of stacking vertically on top of each other.
 */
function computeLabelOffset(
  atom: AtomData,
  radius: number,
  adjacency: Map<string, AtomData[]>
): THREE.Vector3 {
  const pos = new THREE.Vector3(atom.x, atom.y, atom.z);
  const nbrs = adjacency.get(atom.id) ?? [];

  if (atom.element === "H" && nbrs.length === 1) {
    const parent = new THREE.Vector3(nbrs[0].x, nbrs[0].y, nbrs[0].z);
    const radial = new THREE.Vector3().subVectors(pos, parent);
    if (radial.lengthSq() > 1e-6) {
      radial.normalize();
      return radial.multiplyScalar(radius + 0.34);
    }
  }

  // For heavy atoms, push gently outward away from average neighbor direction (with slight +Y/+Z lift)
  if (nbrs.length > 0) {
    const avgNbr = new THREE.Vector3();
    for (const n of nbrs) avgNbr.add(new THREE.Vector3(n.x, n.y, n.z));
    avgNbr.divideScalar(nbrs.length);
    const away = new THREE.Vector3().subVectors(pos, avgNbr);
    away.z += 0.25;
    if (away.lengthSq() > 1e-5) {
      away.normalize();
      return away.multiplyScalar(radius + 0.28);
    }
  }

  return new THREE.Vector3(0, radius + 0.26, 0.14);
}

export function buildMoleculeGroup(
  molecule: MoleculeData,
  cpk: CpkSpec,
  options: BuildMoleculeOptions
): BuiltMoleculeResult {
  const {
    renderMode,
    showHydrogens,
    showLabels,
    selectedAtomId,
    highlightedGroupId,
    pendingAtomIds,
    showTitleBanner,
  } = options;

  const group = new THREE.Group();
  group.name = `molecule_${molecule.id}`;

  const atomById = new Map(molecule.atoms.map((a) => [a.id, a]));
  const adjacency = new Map<string, AtomData[]>();
  for (const a of molecule.atoms) adjacency.set(a.id, []);
  for (const b of molecule.bonds) {
    const a1 = atomById.get(b.from);
    const a2 = atomById.get(b.to);
    if (a1 && a2) {
      adjacency.get(a1.id)?.push(a2);
      adjacency.get(a2.id)?.push(a1);
    }
  }

  const activeGroup = highlightedGroupId
    ? molecule.functionalGroups.find((g) => g.id === highlightedGroupId) ?? null
    : null;
  const highlightAtomSet = activeGroup ? new Set(activeGroup.atomIds) : null;
  const highlightBondSet = activeGroup ? new Set(activeGroup.bondIds) : null;
  const pendingSet = new Set(pendingAtomIds);

  const atomMeshes = new Map<string, THREE.Mesh>();
  const visibleAtomMeshes: THREE.Mesh[] = [];
  let selectionHalo: THREE.Object3D | null = null;
  let bondMeshCount = 0;

  const sphereSegs =
    renderMode === "space_filling" ? 36 : renderMode === "stick" ? 18 : 28;

  for (const atom of molecule.atoms) {
    if (!showHydrogens && atom.element === "H") continue;

    const radius = getAtomRenderRadius(atom.element, renderMode, cpk);
    const isSelected = selectedAtomId === atom.id;
    const isPending = pendingSet.has(atom.id);
    const isDimmed = Boolean(highlightAtomSet && !highlightAtomSet.has(atom.id));

    let glowColor: string | null = null;
    let glowIntensity = 0.32;
    if (activeGroup && highlightAtomSet?.has(atom.id)) {
      glowColor = activeGroup.color;
    } else if (isSelected && renderMode === "space_filling") {
      glowColor = cpk.uiPalette.selectionGlow || "#22D3EE";
      glowIntensity = 0.36;
    } else if (isPending && renderMode === "space_filling") {
      glowColor = cpk.uiPalette.measureDistance || "#F59E0B";
      glowIntensity = 0.4;
    }

    const geo = new THREE.SphereGeometry(radius, sphereSegs, sphereSegs);
    const mat = createAtomMaterial(
      atom.element,
      cpk,
      renderMode,
      isDimmed,
      glowColor,
      glowIntensity
    );
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(atom.x, atom.y, atom.z);
    mesh.userData = {
      moleculeId: molecule.id,
      atomId: atom.id,
      element: atom.element,
    };

    group.add(mesh);
    atomMeshes.set(atom.id, mesh);
    visibleAtomMeshes.push(mesh);

    if (isSelected) {
      const halo = createSelectionHalo(
        radius,
        renderMode,
        cpk.uiPalette.selectionGlow || "#22D3EE"
      );
      halo.position.set(atom.x, atom.y, atom.z);
      group.add(halo);
      selectionHalo = halo;
    } else if (isPending) {
      const marker = createSelectionHalo(
        radius,
        renderMode,
        cpk.uiPalette.measureDistance || "#F59E0B"
      );
      marker.position.set(atom.x, atom.y, atom.z);
      group.add(marker);
    }

    if (showLabels) {
      const isH = atom.element === "H";
      const sprite = createPillSprite({
        text: atom.id,
        bgColor: isH ? "rgba(10, 16, 30, 0.78)" : "rgba(10, 16, 30, 0.88)",
        borderColor: isSelected
          ? "rgba(34, 211, 238, 0.95)"
          : isH
            ? "rgba(148, 163, 184, 0.36)"
            : "rgba(148, 163, 184, 0.56)",
        textColor: isH ? "#CBD5E1" : "#F8FAFC",
        fontSizePx: isH ? 18 : 21,
        worldHeight: isH ? 0.25 : 0.31,
        renderOrder: isH ? 904 : 912,
        depthTest: false,
      });
      const offset = computeLabelOffset(atom, radius, adjacency);
      sprite.position.set(
        atom.x + offset.x,
        atom.y + offset.y,
        atom.z + offset.z
      );
      group.add(sprite);
    }
  }

  if (renderMode !== "space_filling") {
    const modeSpec =
      renderMode === "stick"
        ? cpk.renderModes.stick
        : cpk.renderModes.ball_and_stick;
    const stickBoost = renderMode === "stick" ? 1.18 : 1.0;

    const addSplitBondCylinder = (
      start: THREE.Vector3,
      end: THREE.Vector3,
      radius: number,
      el1: ElementSymbol,
      el2: ElementSymbol,
      dimmed: boolean,
      glowColor: string | null
    ) => {
      const mid = new THREE.Vector3().addVectors(start, end).multiplyScalar(0.5);
      const mat1 = createAtomMaterial(el1, cpk, renderMode, dimmed, glowColor);
      const mat2 = createAtomMaterial(el2, cpk, renderMode, dimmed, glowColor);
      group.add(createCylinderSegment(start, mid, radius, mat1, 16));
      group.add(createCylinderSegment(mid, end, radius, mat2, 16));
      bondMeshCount += 2;
    };

    for (const bond of molecule.bonds) {
      const a1 = atomById.get(bond.from);
      const a2 = atomById.get(bond.to);
      if (!a1 || !a2) continue;
      if (!showHydrogens && (a1.element === "H" || a2.element === "H")) continue;

      const p1 = new THREE.Vector3(a1.x, a1.y, a1.z);
      const p2 = new THREE.Vector3(a2.x, a2.y, a2.z);
      const isDimmed = Boolean(
        highlightBondSet && !highlightBondSet.has(bond.id)
      );
      const glowColor =
        activeGroup && highlightBondSet?.has(bond.id) ? activeGroup.color : null;

      if (bond.isAromatic) {
        addSplitBondCylinder(
          p1,
          p2,
          modeSpec.singleBondRadius * stickBoost,
          a1.element,
          a2.element,
          isDimmed,
          glowColor
        );

        const inward = computeInwardRingOffset(bond, p1, p2, molecule);
        const innerP1 = p1
          .clone()
          .addScaledVector(inward, modeSpec.aromaticInnerOffset);
        const innerP2 = p2
          .clone()
          .addScaledVector(inward, modeSpec.aromaticInnerOffset);
        const dashCount = modeSpec.aromaticDashCount;
        const marginT = 0.14;
        const spanT = 1 - marginT * 2;
        const stepT = spanT / dashCount;
        const dashMat = new THREE.MeshStandardMaterial({
          color: new THREE.Color(glowColor ?? "#38BDF8"),
          emissive: new THREE.Color(glowColor ?? "#0EA5E9"),
          emissiveIntensity: isDimmed ? 0.08 : 0.45,
          roughness: 0.35,
          metalness: 0.15,
          transparent: isDimmed,
          opacity: isDimmed ? 0.35 : 0.95,
        });

        for (let k = 0; k < dashCount; k += 1) {
          const t0 = marginT + k * stepT + stepT * 0.15;
          const t1 = marginT + (k + 1) * stepT - stepT * 0.15;
          const dStart = new THREE.Vector3().lerpVectors(innerP1, innerP2, t0);
          const dEnd = new THREE.Vector3().lerpVectors(innerP1, innerP2, t1);
          group.add(
            createCylinderSegment(
              dStart,
              dEnd,
              modeSpec.aromaticInnerRadius * stickBoost,
              dashMat.clone(),
              12
            )
          );
          bondMeshCount += 1;
        }
        dashMat.dispose();
      } else if (bond.order === 2) {
        const offsetDir = computeInPlaneDoubleBondOffset(
          bond,
          a1,
          a2,
          molecule,
          adjacency
        );
        const shift = offsetDir.multiplyScalar(
          modeSpec.doubleBondOffset * (renderMode === "stick" ? 1.12 : 1.0)
        );

        addSplitBondCylinder(
          p1.clone().add(shift),
          p2.clone().add(shift),
          modeSpec.doubleBondRadius * stickBoost,
          a1.element,
          a2.element,
          isDimmed,
          glowColor
        );
        addSplitBondCylinder(
          p1.clone().sub(shift),
          p2.clone().sub(shift),
          modeSpec.doubleBondRadius * stickBoost,
          a1.element,
          a2.element,
          isDimmed,
          glowColor
        );
      } else {
        addSplitBondCylinder(
          p1,
          p2,
          modeSpec.singleBondRadius * stickBoost,
          a1.element,
          a2.element,
          isDimmed,
          glowColor
        );
      }
    }
  }

  if (renderMode === "stick") {
    for (const ring of molecule.rings) {
      const pts = ring.atomIds
        .map((id) => atomById.get(id))
        .filter((a): a is AtomData => Boolean(a))
        .map((a) => new THREE.Vector3(a.x, a.y, a.z));
      if (pts.length >= 3) {
        const center = new THREE.Vector3(
          ring.centroid[0],
          ring.centroid[1],
          ring.centroid[2]
        );
        const positions: number[] = [];
        for (let i = 0; i < pts.length; i += 1) {
          const pA = pts[i];
          const pB = pts[(i + 1) % pts.length];
          positions.push(
            center.x,
            center.y,
            center.z,
            pA.x,
            pA.y,
            pA.z,
            pB.x,
            pB.y,
            pB.z
          );
        }
        const planeGeo = new THREE.BufferGeometry();
        planeGeo.setAttribute(
          "position",
          new THREE.Float32BufferAttribute(positions, 3)
        );
        planeGeo.computeVertexNormals();
        const planeMat = new THREE.MeshBasicMaterial({
          color: new THREE.Color(ring.isAromatic ? "#38BDF8" : "#818CF8"),
          transparent: true,
          opacity: 0.16,
          side: THREE.DoubleSide,
          depthWrite: false,
        });
        group.add(new THREE.Mesh(planeGeo, planeMat));
      }
    }
  }

  if (showTitleBanner) {
    let minY = Infinity;
    for (const a of molecule.atoms) {
      if (!showHydrogens && a.element === "H") continue;
      const r = getAtomRenderRadius(a.element, renderMode, cpk);
      if (a.y - r < minY) minY = a.y - r;
    }
    const banner = createPillSprite({
      text: `${molecule.nameZh} · ${molecule.descriptors.formulaUnicode}`,
      bgColor: "rgba(15, 23, 42, 0.88)",
      borderColor:
        molecule.id === "caffeine"
          ? "rgba(56, 189, 248, 0.72)"
          : "rgba(167, 139, 250, 0.72)",
      textColor: "#F8FAFC",
      fontSizePx: 26,
      worldHeight: 0.54,
      renderOrder: 905,
      depthTest: false,
    });
    banner.position.set(0, minY - 0.9, 0);
    group.add(banner);
  }

  return {
    group,
    atomMeshes,
    visibleAtomMeshes,
    bondMeshCount,
    selectionHalo,
  };
}
