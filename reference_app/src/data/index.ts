import caffeineRaw from "./caffeine.json";
import aspirinRaw from "./aspirin.json";
import cpkSpecRaw from "./cpk_spec.json";
import type { CpkSpec, MoleculeData, MoleculeId } from "../types/molecule";

export const CAFFEINE_DATA = caffeineRaw as unknown as MoleculeData;
export const ASPIRIN_DATA = aspirinRaw as unknown as MoleculeData;
export const CPK_SPEC = cpkSpecRaw as unknown as CpkSpec;

export const MOLECULES: Record<MoleculeId, MoleculeData> = {
  caffeine: CAFFEINE_DATA,
  aspirin: ASPIRIN_DATA,
};
