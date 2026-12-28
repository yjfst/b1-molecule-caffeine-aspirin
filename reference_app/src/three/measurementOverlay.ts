import * as THREE from "three";
import type { MeasurementRecord, MoleculeData } from "../types/molecule";
import { getAtomById } from "../utils/geometry";
import { createPillSprite } from "./labelSprites";

function createDashedLine(
  p1: THREE.Vector3,
  p2: THREE.Vector3,
  colorHex: string,
  dashSize = 0.16,
  gapSize = 0.1
): THREE.Line {
  const geo = new THREE.BufferGeometry().setFromPoints([p1, p2]);
  const mat = new THREE.LineDashedMaterial({
    color: new THREE.Color(colorHex),
    dashSize,
    gapSize,
    transparent: true,
    opacity: 0.96,
    depthTest: false,
    depthWrite: false,
  });
  const line = new THREE.Line(geo, mat);
  line.computeLineDistances();
  line.renderOrder = 920;
  return line;
}

function createBeaconSphere(pos: THREE.Vector3, colorHex: string): THREE.Mesh {
  const geo = new THREE.SphereGeometry(0.11, 16, 12);
  const mat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(colorHex),
    transparent: true,
    opacity: 0.95,
    depthTest: false,
    depthWrite: false,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.copy(pos);
  mesh.renderOrder = 925;
  return mesh;
}

export function buildMeasurementOverlay(
  molecule: MoleculeData,
  measurements: MeasurementRecord[]
): THREE.Group {
  const overlay = new THREE.Group();
  overlay.name = `measurements_${molecule.id}`;

  const molMeasurements = measurements.filter(
    (m) => m.moleculeId === molecule.id
  );

  for (const m of molMeasurements) {
    if (m.type === "distance" && m.atomIds.length === 2) {
      const a1 = getAtomById(molecule, m.atomIds[0]);
      const a2 = getAtomById(molecule, m.atomIds[1]);
      if (!a1 || !a2) continue;

      const p1 = new THREE.Vector3(a1.x, a1.y, a1.z);
      const p2 = new THREE.Vector3(a2.x, a2.y, a2.z);

      overlay.add(createDashedLine(p1, p2, "#F59E0B", 0.15, 0.09));
      overlay.add(createBeaconSphere(p1, "#F59E0B"));
      overlay.add(createBeaconSphere(p2, "#F59E0B"));

      const mid = new THREE.Vector3().addVectors(p1, p2).multiplyScalar(0.5);
      // Offset label slightly perpendicular to line for uncluttered legibility
      const dir = new THREE.Vector3().subVectors(p2, p1).normalize();
      const perp = new THREE.Vector3(0, 0, 1).cross(dir);
      if (perp.lengthSq() < 1e-4) perp.set(0, 1, 0);
      perp.normalize();
      mid.addScaledVector(perp, 0.36);

      const label = createPillSprite({
        text: `${m.value.toFixed(2)} Å`,
        bgColor: "rgba(120, 53, 15, 0.92)",
        borderColor: "rgba(251, 191, 36, 0.95)",
        textColor: "#FEF3C7",
        fontSizePx: 26,
        worldHeight: 0.44,
        renderOrder: 960,
        depthTest: false,
      });
      label.position.copy(mid);
      overlay.add(label);
    } else if (m.type === "angle" && m.atomIds.length === 3) {
      const a1 = getAtomById(molecule, m.atomIds[0]);
      const a2 = getAtomById(molecule, m.atomIds[1]);
      const a3 = getAtomById(molecule, m.atomIds[2]);
      if (!a1 || !a2 || !a3) continue;

      const p1 = new THREE.Vector3(a1.x, a1.y, a1.z);
      const pV = new THREE.Vector3(a2.x, a2.y, a2.z);
      const p3 = new THREE.Vector3(a3.x, a3.y, a3.z);

      overlay.add(createDashedLine(pV, p1, "#10B981", 0.14, 0.08));
      overlay.add(createDashedLine(pV, p3, "#10B981", 0.14, 0.08));
      overlay.add(createBeaconSphere(p1, "#34D399"));
      overlay.add(createBeaconSphere(pV, "#10B981"));
      overlay.add(createBeaconSphere(p3, "#34D399"));

      const v1 = new THREE.Vector3().subVectors(p1, pV);
      const v2 = new THREE.Vector3().subVectors(p3, pV);
      const len1 = v1.length();
      const len2 = v2.length();
      if (len1 > 1e-5 && len2 > 1e-5) {
        const u1 = v1.clone().normalize();
        const u2 = v2.clone().normalize();
        const angleRad = Math.acos(Math.max(-1, Math.min(1, u1.dot(u2))));
        const arcRadius = Math.min(0.68, Math.min(len1, len2) * 0.52);

        const normal = new THREE.Vector3().crossVectors(u1, u2);
        if (normal.lengthSq() < 1e-6) {
          normal.set(0, 0, 1);
        } else {
          normal.normalize();
        }

        const segments = 28;
        const arcPoints: THREE.Vector3[] = [];
        const fanPositions: number[] = [];

        for (let i = 0; i <= segments; i += 1) {
          const theta = (angleRad * i) / segments;
          const dir = u1.clone().applyAxisAngle(normal, theta);
          arcPoints.push(pV.clone().addScaledVector(dir, arcRadius));
        }

        for (let i = 0; i < segments; i += 1) {
          const ptA = arcPoints[i];
          const ptB = arcPoints[i + 1];
          fanPositions.push(
            pV.x,
            pV.y,
            pV.z,
            ptA.x,
            ptA.y,
            ptA.z,
            ptB.x,
            ptB.y,
            ptB.z
          );
        }

        // Translucent angle sector fill
        const fanGeo = new THREE.BufferGeometry();
        fanGeo.setAttribute(
          "position",
          new THREE.Float32BufferAttribute(fanPositions, 3)
        );
        const fanMat = new THREE.MeshBasicMaterial({
          color: new THREE.Color("#10B981"),
          transparent: true,
          opacity: 0.28,
          side: THREE.DoubleSide,
          depthTest: false,
          depthWrite: false,
        });
        const fanMesh = new THREE.Mesh(fanGeo, fanMat);
        fanMesh.renderOrder = 915;
        overlay.add(fanMesh);

        // Bright curved arc outline
        const arcGeo = new THREE.BufferGeometry().setFromPoints(arcPoints);
        const arcMat = new THREE.LineBasicMaterial({
          color: new THREE.Color("#34D399"),
          transparent: true,
          opacity: 0.98,
          depthTest: false,
          depthWrite: false,
        });
        const arcLine = new THREE.Line(arcGeo, arcMat);
        arcLine.renderOrder = 930;
        overlay.add(arcLine);

        // Angle value label along the bisector
        const bisector = u1.clone().add(u2);
        if (bisector.lengthSq() < 1e-6) {
          bisector.copy(normal).cross(u1);
        }
        bisector.normalize();

        const label = createPillSprite({
          text: `${m.value.toFixed(1)}°`,
          bgColor: "rgba(6, 78, 59, 0.92)",
          borderColor: "rgba(52, 211, 153, 0.95)",
          textColor: "#D1FAE5",
          fontSizePx: 26,
          worldHeight: 0.44,
          renderOrder: 965,
          depthTest: false,
        });
        label.position.copy(pV).addScaledVector(bisector, arcRadius + 0.44);
        overlay.add(label);
      }
    }
  }

  return overlay;
}
