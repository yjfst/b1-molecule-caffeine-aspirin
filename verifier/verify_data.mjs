#!/usr/bin/env node
/**
 * Pure Node.js chemical topology, 3D geometry, V2000 SDF fixed-width format,
 * and SHA-256 input/reference_app parity verifier.
 * Zero external npm dependencies.
 */

import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, "..");
const INPUT_DIR = path.join(REPO_ROOT, "input");
const APP_DATA_DIR = path.join(REPO_ROOT, "reference_app", "src", "data");

const REQUIRED_DATA_FILES = [
  "caffeine.json",
  "caffeine.sdf",
  "aspirin.json",
  "aspirin.sdf",
  "cpk_spec.json",
];

const EXPECTED_MOLECULES = {
  caffeine: {
    formula: "C8H10N4O2",
    atomCount: 24,
    heavyAtomCount: 14,
    bondCount: 25,
    ringCount: 2,
    elements: { C: 8, H: 10, N: 4, O: 2 },
    mwTarget: 194.19,
  },
  aspirin: {
    formula: "C9H8O4",
    atomCount: 21,
    heavyAtomCount: 13,
    bondCount: 21,
    ringCount: 1,
    elements: { C: 9, H: 8, O: 4 },
    mwTarget: 180.16,
  },
};

const EXPECTED_VALENCE = { C: 4, H: 1, N: 3, O: 2 };

let passCount = 0;
let failCount = 0;
const failures = [];

function check(condition, label, detail = "") {
  if (condition) {
    passCount += 1;
    console.log(`  [PASS] ${label}${detail ? ` (${detail})` : ""}`);
  } else {
    failCount += 1;
    const msg = `${label}${detail ? ` -> ${detail}` : ""}`;
    failures.push(msg);
    console.error(`  [FAIL] ${msg}`);
  }
}

function sha256File(filePath) {
  const buf = fs.readFileSync(filePath);
  return crypto.createHash("sha256").update(buf).digest("hex");
}

function dist3(a, b) {
  const dx = a.x - b.x;
  const dy = a.y - b.y;
  const dz = a.z - b.z;
  return Math.sqrt(dx * dx + dy * dy + dz * dz);
}

function angleDeg(a, b, c) {
  const v1x = a.x - b.x;
  const v1y = a.y - b.y;
  const v1z = a.z - b.z;
  const v2x = c.x - b.x;
  const v2y = c.y - b.y;
  const v2z = c.z - b.z;
  const dot = v1x * v2x + v1y * v2y + v1z * v2z;
  const n1 = Math.sqrt(v1x * v1x + v1y * v1y + v1z * v1z);
  const n2 = Math.sqrt(v2x * v2x + v2y * v2y + v2z * v2z);
  const cosVal = Math.max(-1, Math.min(1, dot / (n1 * n2)));
  return (Math.acos(cosVal) * 180) / Math.PI;
}

function hexLuminance(hex) {
  const clean = hex.replace("#", "");
  const r = parseInt(clean.slice(0, 2), 16) / 255;
  const g = parseInt(clean.slice(2, 4), 16) / 255;
  const b = parseInt(clean.slice(4, 6), 16) / 255;
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function verifyFilesAndSync() {
  console.log("\n[1/4] Checking file existence, LF line endings, and SHA-256 parity...");
  for (const file of REQUIRED_DATA_FILES) {
    const inputPath = path.join(INPUT_DIR, file);
    const appPath = path.join(APP_DATA_DIR, file);

    const inputExists = fs.existsSync(inputPath);
    const appExists = fs.existsSync(appPath);
    check(inputExists, `input/${file} exists`);
    check(appExists, `reference_app/src/data/${file} exists`);

    if (inputExists && appExists) {
      const rawInput = fs.readFileSync(inputPath, "utf8");
      check(!rawInput.includes("\r\n"), `input/${file} uses strict LF line endings`);

      const h1 = sha256File(inputPath);
      const h2 = sha256File(appPath);
      check(
        h1 === h2,
        `SHA-256 byte-for-byte parity for ${file}`,
        h1 === h2 ? h1.slice(0, 12) : `input=${h1.slice(0, 12)} vs app=${h2.slice(0, 12)}`
      );
    }
  }
}

function verifyCpkSpec() {
  console.log("\n[2/4] Checking input/cpk_spec.json integrity...");
  const cpkPath = path.join(INPUT_DIR, "cpk_spec.json");
  if (!fs.existsSync(cpkPath)) return;
  const cpk = JSON.parse(fs.readFileSync(cpkPath, "utf8"));

  for (const sym of ["C", "H", "N", "O"]) {
    const el = cpk.elements?.[sym];
    check(Boolean(el), `CPK element ${sym} defined`);
    if (!el) continue;
    check(
      el.covalentRadius > 0 && el.vdwRadius > el.covalentRadius,
      `CPK ${sym} radii physical (cov < vdW)`,
      `${el.covalentRadius} Å < ${el.vdwRadius} Å`
    );
    check(/^#[0-9A-Fa-f]{6}$/.test(el.color), `CPK ${sym} valid hex color`, el.color);
  }

  const cLum = hexLuminance(cpk.elements.C.color);
  check(
    cLum >= 0.25 && cLum <= 0.60,
    "CPK Carbon luminance legible on dark scientific canvas (not pure black)",
    `color=${cpk.elements.C.color}, luminance=${cLum.toFixed(3)}`
  );

  check(
    Boolean(cpk.renderModes?.ball_and_stick && cpk.renderModes?.space_filling && cpk.renderModes?.stick),
    "CPK renderModes defines ball_and_stick, space_filling, and stick"
  );
}

function getBondLengthBounds(a1, a2, bond) {
  const pair = [a1.element, a2.element].sort().join("-");
  if (pair === "C-H") return [0.95, 1.15];
  if (pair === "H-O") return [0.90, 1.06];
  if (pair === "C-O" && bond.order === 2) return [1.16, 1.28];
  if (pair === "C-O" && bond.order === 1) return [1.28, 1.46];
  if (pair === "C-C" && bond.isAromatic) return [1.33, 1.44];
  if (pair === "C-C" && bond.order === 2) return [1.31, 1.44];
  if (pair === "C-C" && bond.order === 1) {
    const isConjugatedSp2 = a1.hybridization === "sp2" && a2.hybridization === "sp2";
    return isConjugatedSp2 || bond.inRing ? [1.38, 1.54] : [1.43, 1.58];
  }
  if (pair === "C-N" && bond.order === 2) return [1.27, 1.40];
  if (pair === "C-N" && bond.order === 1) return [1.30, 1.50];
  return [0.90, 1.80];
}

function computeAllPairsGraphDistance(n, adjIndices) {
  const dist = Array.from({ length: n }, () => new Array(n).fill(Infinity));
  for (let s = 0; s < n; s += 1) {
    dist[s][s] = 0;
    const queue = [s];
    let head = 0;
    while (head < queue.length) {
      const u = queue[head++];
      for (const v of adjIndices[u]) {
        if (dist[s][v] === Infinity) {
          dist[s][v] = dist[s][u] + 1;
          queue.push(v);
        }
      }
    }
  }
  return dist;
}

function parseAndVerifyV2000Sdf(molKey, molJson) {
  const sdfPath = path.join(INPUT_DIR, `${molKey}.sdf`);
  const sdfText = fs.readFileSync(sdfPath, "utf8");
  const lines = sdfText.split("\n");

  const countsLine = lines[3] ?? "";
  check(
    countsLine.length === 39 && countsLine.endsWith("999 V2000"),
    `${molKey}.sdf V2000 counts line exact fixed width (39 chars, ends with '999 V2000')`,
    `len=${countsLine.length}`
  );

  const sdfAtomCount = parseInt(countsLine.slice(0, 3).trim(), 10);
  const sdfBondCount = parseInt(countsLine.slice(3, 6).trim(), 10);
  check(
    sdfAtomCount === molJson.atoms.length && sdfBondCount === molJson.bonds.length,
    `${molKey}.sdf counts match JSON`,
    `atoms=${sdfAtomCount}, bonds=${sdfBondCount}`
  );

  let maxCoordDiff = 0;
  let atomLineFormatOk = true;
  let elemParityOk = true;
  const atomStart = 4;

  for (let i = 0; i < sdfAtomCount; i += 1) {
    const line = lines[atomStart + i] ?? "";
    if (line.length < 69) {
      atomLineFormatOk = false;
      break;
    }
    const x = parseFloat(line.slice(0, 10));
    const y = parseFloat(line.slice(10, 20));
    const z = parseFloat(line.slice(20, 30));
    const sym = line.slice(31, 34).trim();
    const jAtom = molJson.atoms[i];

    if (Number.isNaN(x) || Number.isNaN(y) || Number.isNaN(z)) {
      atomLineFormatOk = false;
      break;
    }
    if (sym !== jAtom.element) {
      elemParityOk = false;
    }
    const diff = Math.sqrt((x - jAtom.x) ** 2 + (y - jAtom.y) ** 2 + (z - jAtom.z) ** 2);
    if (diff > maxCoordDiff) maxCoordDiff = diff;
  }

  check(atomLineFormatOk, `${molKey}.sdf atom block fixed-width columns valid (>= 69 chars)`);
  check(elemParityOk, `${molKey}.sdf atom elements match JSON index-by-index`);
  check(
    maxCoordDiff <= 1e-4,
    `${molKey}.sdf coordinates match JSON strictly`,
    `maxDiff=${maxCoordDiff.toFixed(6)} Å`
  );

  const bondStart = atomStart + sdfAtomCount;
  const sdfBondSet = new Set();
  let bondLineFormatOk = true;
  for (let j = 0; j < sdfBondCount; j += 1) {
    const line = lines[bondStart + j] ?? "";
    if (line.length < 21) {
      bondLineFormatOk = false;
      break;
    }
    const a1 = parseInt(line.slice(0, 3).trim(), 10);
    const a2 = parseInt(line.slice(3, 6).trim(), 10);
    const order = parseInt(line.slice(6, 9).trim(), 10);
    if (Number.isNaN(a1) || Number.isNaN(a2) || Number.isNaN(order)) {
      bondLineFormatOk = false;
      break;
    }
    sdfBondSet.add(`${Math.min(a1, a2)}-${Math.max(a1, a2)}:${order}`);
  }

  const jsonBondSet = new Set(
    molJson.bonds.map((b) => `${Math.min(b.fromIndex, b.toIndex)}-${Math.max(b.fromIndex, b.toIndex)}:${b.order}`)
  );
  const bondsExact =
    sdfBondSet.size === jsonBondSet.size && [...jsonBondSet].every((k) => sdfBondSet.has(k));

  check(bondLineFormatOk, `${molKey}.sdf bond block fixed-width columns valid (>= 21 chars)`);
  check(bondsExact, `${molKey}.sdf bond table matches JSON Kekule orders 100%`);

  const endLine = lines[bondStart + sdfBondCount] ?? "";
  check(endLine.trim() === "M  END", `${molKey}.sdf has proper 'M  END' terminator`);
  check(sdfText.includes("$$$$"), `${molKey}.sdf has proper '$$$$' record delimiter`);
}

function verifyMolecule(molKey) {
  const expected = EXPECTED_MOLECULES[molKey];
  const jsonPath = path.join(INPUT_DIR, `${molKey}.json`);
  const mol = JSON.parse(fs.readFileSync(jsonPath, "utf8"));
  const d = mol.descriptors;

  console.log(`\nChecking molecule: ${mol.nameEn} (${mol.nameZh})...`);

  check(d.formula === expected.formula, `${molKey} formula`, d.formula);
  check(mol.atoms.length === expected.atomCount && d.atomCount === expected.atomCount, `${molKey} atom count`, `${mol.atoms.length}`);
  check(mol.bonds.length === expected.bondCount && d.bondCount === expected.bondCount, `${molKey} bond count`, `${mol.bonds.length}`);
  check(d.heavyAtomCount === expected.heavyAtomCount, `${molKey} heavy atom count`, `${d.heavyAtomCount}`);
  check(mol.rings.length === expected.ringCount && d.ringCount === expected.ringCount, `${molKey} ring count`, `${mol.rings.length}`);

  const elemCounts = {};
  let computedMw = 0;
  for (const a of mol.atoms) {
    elemCounts[a.element] = (elemCounts[a.element] || 0) + 1;
    computedMw += a.atomicMass;
  }
  const elemsMatch =
    Object.keys(expected.elements).length === Object.keys(elemCounts).length &&
    Object.entries(expected.elements).every(([k, v]) => elemCounts[k] === v);
  check(elemsMatch, `${molKey} element stoichiometry exact`, JSON.stringify(elemCounts));
  check(
    Math.abs(computedMw - expected.mwTarget) <= 0.02 && Math.abs(d.molecularWeight - computedMw) <= 0.02,
    `${molKey} molecular weight accurate`,
    `computed=${computedMw.toFixed(2)}, json=${d.molecularWeight}`
  );

  const n = mol.atoms.length;
  const atomById = new Map(mol.atoms.map((a) => [a.id, a]));
  const adj = Array.from({ length: n }, () => []);
  const valenceSum = new Array(n).fill(0);

  for (const b of mol.bonds) {
    const u = b.fromIndex - 1;
    const v = b.toIndex - 1;
    adj[u].push(v);
    adj[v].push(u);
    valenceSum[u] += b.order;
    valenceSum[v] += b.order;
  }

  const graphDist = computeAllPairsGraphDistance(n, adj);
  const isConnected = graphDist[0].every((x) => Number.isFinite(x));
  check(isConnected, `${molKey} molecular graph is 1 connected component`);

  const badValences = [];
  for (let i = 0; i < n; i += 1) {
    const el = mol.atoms[i].element;
    if (valenceSum[i] !== EXPECTED_VALENCE[el]) {
      badValences.push(`${mol.atoms[i].id}(got=${valenceSum[i]}, exp=${EXPECTED_VALENCE[el]})`);
    }
  }
  check(badValences.length === 0, `${molKey} Kekule valence exact for all ${n} atoms`, badValences.join(", "));

  const badBonds = [];
  let maxLenFieldErr = 0;
  for (const b of mol.bonds) {
    const a1 = mol.atoms[b.fromIndex - 1];
    const a2 = mol.atoms[b.toIndex - 1];
    const actualLen = dist3(a1, a2);
    const lenErr = Math.abs(actualLen - b.length);
    if (lenErr > maxLenFieldErr) maxLenFieldErr = lenErr;

    const [lo, hi] = getBondLengthBounds(a1, a2, b);
    if (actualLen < lo || actualLen > hi) {
      badBonds.push(`${b.id}(${a1.id}-${a2.id}=${actualLen.toFixed(3)}Å not in [${lo},${hi}])`);
    }
  }
  check(badBonds.length === 0, `${molKey} all ${mol.bonds.length} bond lengths physically realistic`, badBonds.join("; "));
  check(maxLenFieldErr <= 0.0005, `${molKey} stored bond.length matches 3D coordinates`, `maxErr=${maxLenFieldErr.toFixed(5)} Å`);

  const badAngles = [];
  const badSp2Sums = [];
  for (let i = 0; i < n; i += 1) {
    const center = mol.atoms[i];
    const nbrs = adj[i];
    if (nbrs.length < 2) continue;

    let sumDeg = 0;
    for (let p = 0; p < nbrs.length; p += 1) {
      for (let q = p + 1; q < nbrs.length; q += 1) {
        const deg = angleDeg(mol.atoms[nbrs[p]], center, mol.atoms[nbrs[q]]);
        sumDeg += deg;
        if (deg < 98 || deg > 132) {
          badAngles.push(`${mol.atoms[nbrs[p]].id}-${center.id}-${mol.atoms[nbrs[q]].id}=${deg.toFixed(1)}°`);
        }
        if (center.hybridization === "sp3" && center.element === "C" && (deg < 103 || deg > 116)) {
          badAngles.push(`sp3 ${center.id}=${deg.toFixed(1)}°`);
        }
      }
    }

    if (center.hybridization === "sp2" && nbrs.length === 3) {
      const minSum = center.element === "C" ? 357.0 : 345.0;
      if (sumDeg < minSum || sumDeg > 360.2) {
        badSp2Sums.push(`${center.id}(sum=${sumDeg.toFixed(1)}°)`);
      }
    }
  }
  check(badAngles.length === 0, `${molKey} all bond angles within physical chemistry bounds`, badAngles.join("; "));
  check(badSp2Sums.length === 0, `${molKey} 3-coordinate sp2 centers planar (angle sum ~360°)`, badSp2Sums.join("; "));

  let minDist13 = Infinity;
  let minDistSteric = Infinity;
  let minStericPair = "";
  const stericClashes = [];

  for (let i = 0; i < n; i += 1) {
    for (let j = i + 1; j < n; j += 1) {
      const gd = graphDist[i][j];
      if (gd <= 1) continue;
      const a = mol.atoms[i];
      const b = mol.atoms[j];
      const d3 = dist3(a, b);
      const bothH = a.element === "H" && b.element === "H";
      const anyH = a.element === "H" || b.element === "H";

      if (gd === 2) {
        if (d3 < minDist13) minDist13 = d3;
        const floor13 = bothH ? 1.55 : anyH ? 1.80 : 2.10;
        if (d3 < floor13) {
          stericClashes.push(`1,3-clash ${a.id}-${b.id}=${d3.toFixed(3)}Å < ${floor13}Å`);
        }
      } else {
        if (d3 < minDistSteric) {
          minDistSteric = d3;
          minStericPair = `${a.id}···${b.id}`;
        }
        const floorSteric = bothH ? 1.75 : anyH ? 1.65 : 2.45;
        if (d3 < floorSteric) {
          stericClashes.push(`steric-clash ${a.id}···${b.id}=${d3.toFixed(3)}Å < ${floorSteric}Å`);
        }
      }
    }
  }
  check(
    stericClashes.length === 0,
    `${molKey} zero steric clashes / atom overlap`,
    `min(1,3)=${minDist13.toFixed(3)}Å, min(non-bonded>=3)=${minDistSteric.toFixed(3)}Å (${minStericPair})`
  );

  const meanX = mol.atoms.reduce((s, a) => s + a.x, 0) / n;
  const meanY = mol.atoms.reduce((s, a) => s + a.y, 0) / n;
  const meanZ = mol.atoms.reduce((s, a) => s + a.z, 0) / n;
  const centroidNorm = Math.sqrt(meanX * meanX + meanY * meanY + meanZ * meanZ);
  check(centroidNorm <= 0.005, `${molKey} all-atom centroid centered at origin`, `offset=${centroidNorm.toFixed(5)} Å`);

  const ringAtoms = mol.atoms.filter((a) => a.inRing);
  const meanRingZ = ringAtoms.reduce((s, a) => s + a.z, 0) / ringAtoms.length;
  const ringPlaneZRmsd = Math.sqrt(
    ringAtoms.reduce((s, a) => s + (a.z - meanRingZ) ** 2, 0) / ringAtoms.length
  );
  check(
    ringPlaneZRmsd <= 0.05,
    `${molKey} primary ring parallel to XY plane (PCA)`,
    `ring Z-spread RMSD=${ringPlaneZRmsd.toFixed(4)} Å (meanRingZ=${meanRingZ.toFixed(4)} Å)`
  );

  const allAtomsHaveFg = mol.atoms.every((a) => Boolean(a.functionalGroupId && a.functionalGroup));
  const fgValidRefs =
    Array.isArray(mol.functionalGroups) &&
    mol.functionalGroups.length >= 3 &&
    mol.functionalGroups.every(
      (fg) => fg.atomIds.length > 0 && fg.atomIds.every((id) => atomById.has(id))
    );
  check(allAtomsHaveFg && fgValidRefs, `${molKey} functional groups complete & valid`, `${mol.functionalGroups.length} groups`);

  parseAndVerifyV2000Sdf(molKey, mol);
}

function main() {
  console.log("========================================================================");
  console.log("  B1 Visual Coding 3D Molecule Lab - Data & Chemistry Verifier");
  console.log("========================================================================");

  verifyFilesAndSync();
  verifyCpkSpec();

  console.log("\n[3/4] Checking molecular chemistry, 3D geometry, and V2000 SDF parity...");
  if (fs.existsSync(path.join(INPUT_DIR, "caffeine.json"))) {
    verifyMolecule("caffeine");
  }
  if (fs.existsSync(path.join(INPUT_DIR, "aspirin.json"))) {
    verifyMolecule("aspirin");
  }

  console.log("\n[4/4] Verification Summary");
  console.log("------------------------------------------------------------------------");
  console.log(`  PASSED: ${passCount}`);
  console.log(`  FAILED: ${failCount}`);
  if (failures.length > 0) {
    console.error("\nFailed checks:");
    for (const f of failures) {
      console.error(`  - ${f}`);
    }
    process.exit(1);
  }
  console.log("  STATUS: ALL CHEMICAL, GEOMETRIC, SDF & SHA-256 CHECKS PASSED!");
  console.log("========================================================================");
}

main();
