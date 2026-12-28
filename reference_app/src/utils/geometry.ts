import type { AtomData, BondData, MoleculeData } from "../types/molecule";

export function getAtomById(
  molecule: MoleculeData,
  atomId: string
): AtomData | undefined {
  return molecule.atoms.find((a) => a.id === atomId);
}

export function computeDistance(a: AtomData, b: AtomData): number {
  const dx = a.x - b.x;
  const dy = a.y - b.y;
  const dz = a.z - b.z;
  return Math.sqrt(dx * dx + dy * dy + dz * dz);
}

export function computeAngleDeg(
  a: AtomData,
  vertex: AtomData,
  c: AtomData
): number {
  const v1x = a.x - vertex.x;
  const v1y = a.y - vertex.y;
  const v1z = a.z - vertex.z;
  const v2x = c.x - vertex.x;
  const v2y = c.y - vertex.y;
  const v2z = c.z - vertex.z;
  const n1 = Math.sqrt(v1x * v1x + v1y * v1y + v1z * v1z);
  const n2 = Math.sqrt(v2x * v2x + v2y * v2y + v2z * v2z);
  if (n1 < 1e-8 || n2 < 1e-8) return 0;
  const dot = v1x * v2x + v1y * v2y + v1z * v2z;
  const cosVal = Math.max(-1, Math.min(1, dot / (n1 * n2)));
  return (Math.acos(cosVal) * 180) / Math.PI;
}

export function findBondBetween(
  molecule: MoleculeData,
  atomIdA: string,
  atomIdB: string
): BondData | undefined {
  return molecule.bonds.find(
    (b) =>
      (b.from === atomIdA && b.to === atomIdB) ||
      (b.from === atomIdB && b.to === atomIdA)
  );
}

export function getConnectedBonds(
  molecule: MoleculeData,
  atomId: string
): Array<{ bond: BondData; neighbor: AtomData }> {
  const atomMap = new Map(molecule.atoms.map((a) => [a.id, a]));
  const result: Array<{ bond: BondData; neighbor: AtomData }> = [];
  for (const bond of molecule.bonds) {
    if (bond.from === atomId) {
      const nbr = atomMap.get(bond.to);
      if (nbr) result.push({ bond, neighbor: nbr });
    } else if (bond.to === atomId) {
      const nbr = atomMap.get(bond.from);
      if (nbr) result.push({ bond, neighbor: nbr });
    }
  }
  return result;
}

export function formatCoord(value: number): string {
  const cleaned = Math.abs(value) < 0.00005 ? 0 : value;
  return cleaned >= 0 ? `+${cleaned.toFixed(4)}` : cleaned.toFixed(4);
}
