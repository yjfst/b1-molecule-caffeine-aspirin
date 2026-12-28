#!/usr/bin/env python3
"""Generate chemically accurate 3D conformers for Caffeine and Aspirin.

Pipeline:
1. Build molecular graphs from canonical Kekule SMILES with explicit hydrogens.
2. Generate 32 conformers using RDKit ETKDGv3 (fixed seed for reproducibility).
3. Minimize all conformers with MMFF94 force field and select the lowest-energy conformer.
4. Center the all-atom centroid at (0, 0, 0) and apply a proper rotation (det = +1)
   via SVD/PCA so the primary ring plane aligns cleanly with the XY plane.
5. Round coordinates to 4 decimal places (0.0001 A) before writing BOTH strict
   fixed-width V2000 SDF and JSON files so SDF/JSON coordinates are bit-exact.
6. Self-verify SDF round-trip parsing via RDKit and sync all input assets to
   reference_app/src/data/ for byte-identical SHA-256 consistency.
"""

from __future__ import annotations

import json
import math
import shutil
import sys
from pathlib import Path
from typing import Any

import numpy as np
from rdkit import Chem
from rdkit.Chem import AllChem, Descriptors, rdMolDescriptors

REPO_ROOT = Path(__file__).resolve().parent.parent
INPUT_DIR = REPO_ROOT / "input"
APP_DATA_DIR = REPO_ROOT / "reference_app" / "src" / "data"

ELEMENT_META: dict[str, dict[str, Any]] = {
    "C": {"nameZh": "碳", "nameEn": "Carbon", "atomicNumber": 6, "atomicMass": 12.011},
    "H": {"nameZh": "氢", "nameEn": "Hydrogen", "atomicNumber": 1, "atomicMass": 1.008},
    "N": {"nameZh": "氮", "nameEn": "Nitrogen", "atomicNumber": 7, "atomicMass": 14.007},
    "O": {"nameZh": "氧", "nameEn": "Oxygen", "atomicNumber": 8, "atomicMass": 15.999},
}


def clean_zero(value: float, ndigits: int = 4) -> float:
    rounded = round(float(value), ndigits)
    return 0.0 if abs(rounded) < 10 ** (-(ndigits + 1)) else rounded


def embed_and_optimize(smiles: str, seed: int, num_confs: int = 32) -> tuple[Chem.Mol, Chem.Mol, float]:
    mol_no_h = Chem.MolFromSmiles(smiles)
    if mol_no_h is None:
        raise ValueError(f"Invalid SMILES: {smiles}")
    Chem.SanitizeMol(mol_no_h)

    mol = Chem.AddHs(mol_no_h)

    params = AllChem.ETKDGv3()
    params.randomSeed = seed
    params.useSmallRingTorsions = True
    params.useBasicKnowledge = True
    params.numThreads = 0

    conf_ids = list(AllChem.EmbedMultipleConfs(mol, numConfs=num_confs, params=params))
    if not conf_ids:
        raise RuntimeError(f"ETKDGv3 embedding failed for {smiles}")

    if not AllChem.MMFFHasAllMoleculeParams(mol):
        raise RuntimeError(f"MMFF94 parameters missing for {smiles}")

    results = AllChem.MMFFOptimizeMoleculeConfs(mol, numThreads=0, maxIters=2000)
    best_idx = None
    best_energy = float("inf")
    for idx, (not_converged, energy) in enumerate(results):
        if not_converged == 0 and energy < best_energy:
            best_energy = float(energy)
            best_idx = idx

    if best_idx is None:
        for idx, (_, energy) in enumerate(results):
            if energy < best_energy:
                best_energy = float(energy)
                best_idx = idx

    assert best_idx is not None
    best_conf_id = conf_ids[best_idx]

    # Keep only the lowest-energy conformer as conformer 0
    best_conf = Chem.Conformer(mol.GetConformer(best_conf_id))
    best_conf.SetId(0)
    mol.RemoveAllConformers()
    mol.AddConformer(best_conf, assignId=True)

    return mol_no_h, mol, best_energy


def pca_align_coords(
    coords: np.ndarray,
    ring_indices: list[int],
    mol_key: str,
    orientation_hints: dict[str, list[int]],
) -> np.ndarray:
    """Center coordinates and apply a proper rotation (det=+1) aligning the primary ring to XY."""
    all_centroid = coords.mean(axis=0)
    centered = coords - all_centroid

    ring_pts = centered[ring_indices]
    ring_center = ring_pts.mean(axis=0)
    _, _, vt = np.linalg.svd(ring_pts - ring_center, full_matrices=False)

    # vt rows are orthonormal basis vectors: vt[0] major axis, vt[1] minor in-plane axis, vt[2] plane normal
    rot = vt.copy()
    if np.linalg.det(rot) < 0:
        rot[2] = -rot[2]

    aligned = centered @ rot.T

    # Deterministic, textbook-friendly canonical orientation using proper 180-deg rotations only (det = +1)
    if mol_key == "caffeine":
        # Put 5-membered imidazole ring on +X (right) and 6-membered ring on -X (left)
        imid_x = aligned[orientation_hints["imidazole_atoms"], 0].mean()
        if imid_x < 0:
            aligned = aligned @ np.diag([-1.0, -1.0, 1.0])  # 180 deg around Z
        # Put N7 (methylated imidazole N, adjacent to C6=O) on +Y (top-right)
        n7_y = aligned[orientation_hints["n7_atom"], 1].mean()
        if n7_y < 0:
            aligned = aligned @ np.diag([1.0, -1.0, -1.0])  # 180 deg around X
    elif mol_key == "aspirin":
        # Put ortho substituents on +X (right) and benzene ring on -X (left)
        subst_x = aligned[orientation_hints["substituent_atoms"], 0].mean()
        if subst_x < 0:
            aligned = aligned @ np.diag([-1.0, -1.0, 1.0])  # 180 deg around Z
        # Put carboxyl group on +Y (top-right) and acetoxy group on -Y (bottom-right)
        cooh_y = aligned[orientation_hints["carboxyl_atoms"], 1].mean()
        if cooh_y < 0:
            aligned = aligned @ np.diag([1.0, -1.0, -1.0])  # 180 deg around X

    # Re-center all-atom centroid after rotation and round to exact 4 decimal places
    aligned = aligned - aligned.mean(axis=0)
    rounded = np.array(
        [[clean_zero(row[0], 4), clean_zero(row[1], 4), clean_zero(row[2], 4)] for row in aligned],
        dtype=np.float64,
    )
    return rounded


def format_hybridization(atom: Chem.Atom) -> str:
    if atom.GetSymbol() == "H":
        return "1s"
    hyb = atom.GetHybridization()
    if hyb == Chem.rdchem.HybridizationType.SP2:
        return "sp2"
    if hyb == Chem.rdchem.HybridizationType.SP3:
        return "sp3"
    if hyb == Chem.rdchem.HybridizationType.SP:
        return "sp"
    return "sp2" if atom.GetIsAromatic() else "sp3"


def classify_caffeine_groups(mol: Chem.Mol) -> tuple[dict[int, tuple[str, str]], list[dict[str, Any]]]:
    ring_info = mol.GetRingInfo()
    ring_atoms = {a.GetIdx() for a in mol.GetAtoms() if a.IsInRing()}
    carbonyl_o = {a.GetIdx() for a in mol.GetAtoms() if a.GetSymbol() == "O"}
    carbonyl_c = {
        nbr.GetIdx()
        for o_idx in carbonyl_o
        for nbr in mol.GetAtomWithIdx(o_idx).GetNeighbors()
    }
    methyl_c = {a.GetIdx() for a in mol.GetAtoms() if a.GetSymbol() == "C" and not a.IsInRing()}
    methyl_h = {
        nbr.GetIdx()
        for c_idx in methyl_c
        for nbr in mol.GetAtomWithIdx(c_idx).GetNeighbors()
        if nbr.GetSymbol() == "H"
    }
    ring_h = {
        nbr.GetIdx()
        for r_idx in ring_atoms
        for nbr in mol.GetAtomWithIdx(r_idx).GetNeighbors()
        if nbr.GetSymbol() == "H"
    }

    assert len(ring_atoms) == 9, f"Expected 9 purine ring atoms, got {len(ring_atoms)}"
    assert len(carbonyl_o) == 2 and len(carbonyl_c) == 2
    assert len(methyl_c) == 3 and len(methyl_h) == 9
    assert len(ring_h) == 1
    assert len(ring_atoms | carbonyl_o | methyl_c | methyl_h | ring_h) == 24

    primary_map: dict[int, tuple[str, str]] = {}
    for idx in ring_atoms | ring_h:
        primary_map[idx] = ("purine_core", "嘌呤共轭杂环")
    for idx in carbonyl_o | carbonyl_c:
        primary_map[idx] = ("carbonyl", "羰基 (C=O)")
    for idx in methyl_c | methyl_h:
        primary_map[idx] = ("methyl", "N-甲基 (-CH₃)")

    groups_spec = [
        {
            "id": "purine_core",
            "nameZh": "嘌呤双环母核",
            "nameEn": "Purine Bicyclic Core",
            "description": "六元嘧啶二酮环与五元咪唑环稠合构成的平面共轭双环骨架",
            "color": "#38BDF8",
            "atomIndices0": sorted(ring_atoms | ring_h),
        },
        {
            "id": "carbonyl",
            "nameZh": "双羰基 (C=O)",
            "nameEn": "Carbonyl Groups (C=O)",
            "description": "C2 与 C6 位极性双键氧原子，是咖啡因与腺苷受体形成氢键的主要受体位点",
            "color": "#F87171",
            "atomIndices0": sorted(carbonyl_c | carbonyl_o),
        },
        {
            "id": "methyl",
            "nameZh": "三甲基 (-CH₃)",
            "nameEn": "N-Methyl Groups (-CH₃)",
            "description": "N1、N3、N7 位三个四面体 sp³ 甲基，提升亲脂性以穿越血脑屏障",
            "color": "#A78BFA",
            "atomIndices0": sorted(methyl_c | methyl_h),
        },
    ]

    # Orientation hints for PCA canonicalization
    five_ring = [r for r in ring_info.AtomRings() if len(r) == 5]
    assert len(five_ring) == 1
    five_ring_set = set(five_ring[0])
    n7_candidates = [
        idx
        for idx in five_ring_set
        if mol.GetAtomWithIdx(idx).GetSymbol() == "N"
        and any(nbr.GetIdx() in methyl_c for nbr in mol.GetAtomWithIdx(idx).GetNeighbors())
    ]
    assert len(n7_candidates) == 1

    groups_spec.append(
        {
            "_hints": {
                "imidazole_atoms": sorted(five_ring_set),
                "n7_atom": n7_candidates,
            }
        }
    )
    return primary_map, groups_spec


def classify_aspirin_groups(
    mol_no_h: Chem.Mol, mol: Chem.Mol
) -> tuple[dict[int, tuple[str, str]], list[dict[str, Any]]]:
    benzene_c = {a.GetIdx() for a in mol.GetAtoms() if a.IsInRing()}
    benzene_h = {
        nbr.GetIdx()
        for c_idx in benzene_c
        for nbr in mol.GetAtomWithIdx(c_idx).GetNeighbors()
        if nbr.GetSymbol() == "H"
    }

    carboxyl_pat = Chem.MolFromSmarts("[CX3](=O)[OX2H1]")
    acetoxy_pat = Chem.MolFromSmarts("[OX2][CX3](=O)[CX4H3]")

    carboxyl_matches = mol_no_h.GetSubstructMatches(carboxyl_pat)
    acetoxy_matches = mol_no_h.GetSubstructMatches(acetoxy_pat)
    assert len(carboxyl_matches) == 1, f"Expected 1 carboxyl match, got {carboxyl_matches}"
    assert len(acetoxy_matches) == 1, f"Expected 1 acetoxy match, got {acetoxy_matches}"

    carboxyl_heavy = set(carboxyl_matches[0])
    carboxyl_h = {
        nbr.GetIdx()
        for idx in carboxyl_heavy
        for nbr in mol.GetAtomWithIdx(idx).GetNeighbors()
        if nbr.GetSymbol() == "H"
    }
    carboxyl_all = carboxyl_heavy | carboxyl_h

    acetoxy_heavy = set(acetoxy_matches[0])
    acetoxy_h = {
        nbr.GetIdx()
        for idx in acetoxy_heavy
        for nbr in mol.GetAtomWithIdx(idx).GetNeighbors()
        if nbr.GetSymbol() == "H"
    }
    acetoxy_all = acetoxy_heavy | acetoxy_h

    benzene_all = benzene_c | benzene_h

    assert len(benzene_all) == 10, f"Expected 10 benzene atoms, got {len(benzene_all)}"
    assert len(carboxyl_all) == 4, f"Expected 4 carboxyl atoms, got {len(carboxyl_all)}"
    assert len(acetoxy_all) == 7, f"Expected 7 acetoxy atoms, got {len(acetoxy_all)}"
    assert len(benzene_all & carboxyl_all) == 0
    assert len(benzene_all & acetoxy_all) == 0
    assert len(carboxyl_all & acetoxy_all) == 0
    assert len(benzene_all | carboxyl_all | acetoxy_all) == 21

    primary_map: dict[int, tuple[str, str]] = {}
    for idx in benzene_all:
        primary_map[idx] = ("benzene_ring", "苯环 (芳香母核)")
    for idx in carboxyl_all:
        primary_map[idx] = ("carboxyl", "羧基 (-COOH)")
    for idx in acetoxy_all:
        primary_map[idx] = ("acetoxy", "乙酰氧基 (-OCOCH₃)")

    groups_spec = [
        {
            "id": "benzene_ring",
            "nameZh": "苯环芳香母核",
            "nameEn": "Benzene Aromatic Ring",
            "description": "六元共轭芳香环，6 枚环碳严格共面，键长约 1.39 Å",
            "color": "#38BDF8",
            "atomIndices0": sorted(benzene_all),
        },
        {
            "id": "carboxyl",
            "nameZh": "羧基 (-COOH)",
            "nameEn": "Carboxyl Group (-COOH)",
            "description": "提供弱酸性与唯一氢键供体 (-OH)，参与环氧化酶 COX 活性位点结合",
            "color": "#F87171",
            "atomIndices0": sorted(carboxyl_all),
        },
        {
            "id": "acetoxy",
            "nameZh": "乙酰氧基 (-OCOCH₃)",
            "nameEn": "Acetoxy Group (-OCOCH₃)",
            "description": "因邻位空间位阻相对苯环平面发生二面角扭转，可不可逆乙酰化 COX 丝氨酸残基",
            "color": "#A78BFA",
            "atomIndices0": sorted(acetoxy_all),
        },
        {
            "_hints": {
                "substituent_atoms": sorted(carboxyl_heavy | acetoxy_heavy),
                "carboxyl_atoms": sorted(carboxyl_heavy),
            }
        },
    ]
    return primary_map, groups_spec


def write_v2000_sdf(
    title: str,
    comment: str,
    atoms: list[dict[str, Any]],
    bonds: list[dict[str, Any]],
    properties: dict[str, str],
) -> str:
    """Format a strict fixed-width MDL V2000 SDF string."""
    lines: list[str] = [
        title,
        "  RDKit-MMFF94   3D",
        comment,
        f"{len(atoms):3d}{len(bonds):3d}  0  0  0  0  0  0  0  0999 V2000",
    ]
    for atom in atoms:
        x = atom["x"]
        y = atom["y"]
        z = atom["z"]
        sym = atom["element"]
        lines.append(
            f"{x:10.4f}{y:10.4f}{z:10.4f} {sym:<3s} 0  0  0  0  0  0  0  0  0  0  0  0"
        )
    for bond in bonds:
        lines.append(
            f"{bond['fromIndex']:3d}{bond['toIndex']:3d}{bond['order']:3d}  0  0  0  0"
        )
    lines.append("M  END")
    for key, val in properties.items():
        lines.append(f"> <{key}>")
        lines.append(str(val))
        lines.append("")
    lines.append("$$$$")
    return "\n".join(lines) + "\n"


def compute_distance(a: dict[str, Any], b: dict[str, Any]) -> float:
    return math.sqrt((a["x"] - b["x"]) ** 2 + (a["y"] - b["y"]) ** 2 + (a["z"] - b["z"]) ** 2)


def compute_angle_deg(a: dict[str, Any], b: dict[str, Any], c: dict[str, Any]) -> float:
    v1 = np.array([a["x"] - b["x"], a["y"] - b["y"], a["z"] - b["z"]], dtype=np.float64)
    v2 = np.array([c["x"] - b["x"], c["y"] - b["y"], c["z"] - b["z"]], dtype=np.float64)
    cos_val = float(np.dot(v1, v2) / (np.linalg.norm(v1) * np.linalg.norm(v2)))
    cos_val = max(-1.0, min(1.0, cos_val))
    return math.degrees(math.acos(cos_val))


def build_molecule_dataset(spec: dict[str, Any]) -> tuple[dict[str, Any], str]:
    mol_no_h, mol, mmff_energy = embed_and_optimize(spec["smiles"], spec["seed"])

    if spec["id"] == "caffeine":
        primary_map, groups_raw = classify_caffeine_groups(mol)
    else:
        primary_map, groups_raw = classify_aspirin_groups(mol_no_h, mol)

    orientation_hints = groups_raw[-1]["_hints"]
    groups_clean = groups_raw[:-1]

    # Record aromaticity flags BEFORE kekulization
    aromatic_atoms = {a.GetIdx() for a in mol.GetAtoms() if a.GetIsAromatic()}
    aromatic_bonds = {b.GetIdx() for b in mol.GetBonds() if b.GetIsAromatic()}

    # Kekulize a copy for exact integer V2000 bond orders (1/2)
    mol_kek = Chem.Mol(mol)
    Chem.Kekulize(mol_kek, clearAromaticFlags=True)

    # Extract raw 3D coordinates and align primary ring to XY plane via PCA
    conf = mol.GetConformer(0)
    raw_coords = np.array(
        [[conf.GetAtomPosition(i).x, conf.GetAtomPosition(i).y, conf.GetAtomPosition(i).z] for i in range(mol.GetNumAtoms())],
        dtype=np.float64,
    )
    primary_ring_indices = [a.GetIdx() for a in mol.GetAtoms() if a.IsInRing()]
    aligned_coords = pca_align_coords(raw_coords, primary_ring_indices, spec["id"], orientation_hints)

    # Build deterministic human-friendly per-element atom IDs (C1, C2, ..., N1, ..., H1, ...)
    elem_counters: dict[str, int] = {}
    idx0_to_id: dict[int, str] = {}
    atoms_json: list[dict[str, Any]] = []

    for idx0 in range(mol.GetNumAtoms()):
        atom = mol.GetAtomWithIdx(idx0)
        sym = atom.GetSymbol()
        elem_counters[sym] = elem_counters.get(sym, 0) + 1
        atom_id = f"{sym}{elem_counters[sym]}"
        idx0_to_id[idx0] = atom_id
        meta = ELEMENT_META[sym]
        fg_id, fg_name = primary_map[idx0]

        atoms_json.append(
            {
                "id": atom_id,
                "index": idx0 + 1,
                "element": sym,
                "nameZh": meta["nameZh"],
                "nameEn": meta["nameEn"],
                "atomicNumber": meta["atomicNumber"],
                "atomicMass": meta["atomicMass"],
                "hybridization": format_hybridization(atom),
                "formalCharge": int(atom.GetFormalCharge()),
                "inRing": bool(atom.IsInRing()),
                "isAromatic": idx0 in aromatic_atoms,
                "functionalGroupId": fg_id,
                "functionalGroup": fg_name,
                "x": float(aligned_coords[idx0, 0]),
                "y": float(aligned_coords[idx0, 1]),
                "z": float(aligned_coords[idx0, 2]),
            }
        )

    # Build rings list
    ring_info = mol.GetRingInfo()
    rings_json: list[dict[str, Any]] = []
    ring_bond_map: dict[tuple[int, int], list[str]] = {}
    for r_idx, atom_ring in enumerate(ring_info.AtomRings()):
        ring_id = f"ring_{r_idx + 1}"
        ring_size = len(atom_ring)
        if spec["id"] == "caffeine":
            ring_name = "嘧啶二酮六元环" if ring_size == 6 else "咪唑五元环"
        else:
            ring_name = "苯环"

        ring_coords = aligned_coords[list(atom_ring)]
        rc = ring_coords.mean(axis=0)
        _, _, vt = np.linalg.svd(ring_coords - rc, full_matrices=False)
        normal = vt[2]
        if normal[2] < 0:
            normal = -normal

        ring_atom_set = set(atom_ring)
        ring_is_aromatic = all(i in aromatic_atoms for i in atom_ring)
        for b in mol.GetBonds():
            u, v = b.GetBeginAtomIdx(), b.GetEndAtomIdx()
            if u in ring_atom_set and v in ring_atom_set:
                key = (min(u, v), max(u, v))
                ring_bond_map.setdefault(key, []).append(ring_id)

        rings_json.append(
            {
                "id": ring_id,
                "nameZh": ring_name,
                "size": ring_size,
                "isAromatic": ring_is_aromatic,
                "atomIds": [idx0_to_id[i] for i in atom_ring],
                "atomIndices": [i + 1 for i in atom_ring],
                "centroid": [clean_zero(rc[0], 4), clean_zero(rc[1], 4), clean_zero(rc[2], 4)],
                "normal": [clean_zero(normal[0], 4), clean_zero(normal[1], 4), clean_zero(normal[2], 4)],
            }
        )

    # Build bonds list (Kekule integer order + aromatic flag + exact length)
    bonds_json: list[dict[str, Any]] = []
    for b_idx in range(mol_kek.GetNumBonds()):
        b_kek = mol_kek.GetBondWithIdx(b_idx)
        u = b_kek.GetBeginAtomIdx()
        v = b_kek.GetEndAtomIdx()
        btype = b_kek.GetBondType()
        if btype == Chem.rdchem.BondType.SINGLE:
            order = 1
        elif btype == Chem.rdchem.BondType.DOUBLE:
            order = 2
        elif btype == Chem.rdchem.BondType.TRIPLE:
            order = 3
        else:
            raise ValueError(f"Unexpected kekulized bond type: {btype}")

        is_arom = b_idx in aromatic_bonds
        key = (min(u, v), max(u, v))
        r_ids = ring_bond_map.get(key, [])
        length_angstrom = round(compute_distance(atoms_json[u], atoms_json[v]), 4)

        bonds_json.append(
            {
                "id": f"B{b_idx + 1}",
                "from": idx0_to_id[u],
                "to": idx0_to_id[v],
                "fromIndex": u + 1,
                "toIndex": v + 1,
                "order": order,
                "bondType": "aromatic" if is_arom else ("double" if order == 2 else "single"),
                "isAromatic": is_arom,
                "inRing": len(r_ids) > 0,
                "ringIds": r_ids,
                "length": length_angstrom,
            }
        )

    # Build interactive functional group summaries with atomIds & bondIds
    functional_groups_json: list[dict[str, Any]] = []
    for grp in groups_clean:
        atom_idx_set = set(grp["atomIndices0"])
        grp_atom_ids = [idx0_to_id[i] for i in grp["atomIndices0"]]
        grp_bond_ids = [
            b["id"]
            for b in bonds_json
            if (b["fromIndex"] - 1) in atom_idx_set and (b["toIndex"] - 1) in atom_idx_set
        ]
        functional_groups_json.append(
            {
                "id": grp["id"],
                "nameZh": grp["nameZh"],
                "nameEn": grp["nameEn"],
                "description": grp["description"],
                "color": grp["color"],
                "atomIds": grp_atom_ids,
                "bondIds": grp_bond_ids,
            }
        )

    # Compute exact IUPAC-consistent molecular weight and RDKit descriptors
    mw_iupac = round(sum(a["atomicMass"] for a in atoms_json), 2)
    hbd = int(rdMolDescriptors.CalcNumHBD(mol_no_h))
    hba_standard = int(rdMolDescriptors.CalcNumHBA(mol_no_h))
    hba_lipinski = int(rdMolDescriptors.CalcNumLipinskiHBA(mol_no_h))
    tpsa = round(float(rdMolDescriptors.CalcTPSA(mol_no_h)), 2)
    logp = round(float(Descriptors.MolLogP(mol_no_h)), 2)
    rot_bonds = int(rdMolDescriptors.CalcNumRotatableBonds(mol_no_h))
    exact_mass = round(float(Descriptors.ExactMolWt(mol_no_h)), 4)
    formula = rdMolDescriptors.CalcMolFormula(mol_no_h)

    dataset = {
        "schemaVersion": "1.0.0",
        "id": spec["id"],
        "nameZh": spec["nameZh"],
        "nameEn": spec["nameEn"],
        "iupacName": spec["iupacName"],
        "casNumber": spec["casNumber"],
        "categoryZh": spec["categoryZh"],
        "summaryZh": spec["summaryZh"],
        "smiles": spec["smiles"],
        "descriptors": {
            "formula": formula,
            "formulaUnicode": spec["formulaUnicode"],
            "molecularWeight": mw_iupac,
            "exactMass": exact_mass,
            "atomCount": len(atoms_json),
            "heavyAtomCount": int(mol_no_h.GetNumHeavyAtoms()),
            "hydrogenCount": len(atoms_json) - int(mol_no_h.GetNumHeavyAtoms()),
            "bondCount": len(bonds_json),
            "ringCount": len(rings_json),
            "rotatableBonds": rot_bonds,
            "hBondDonors": hbd,
            "hBondAcceptors": hba_standard,
            "hBondAcceptorsLipinski": hba_lipinski,
            "tpsa": tpsa,
            "logP": logp,
            "mmff94EnergyKcalMol": round(mmff_energy, 3),
            "methodology": {
                "molecularWeight": "按 IUPAC 2021 标准原子量逐原子求和 (C=12.011, H=1.008, N=14.007, O=15.999)",
                "hBondDonors": "RDKit CalcNumHBD（标准氢键供体数，与 PubChem 口径一致）",
                "hBondAcceptors": "RDKit CalcNumHBA（化学活性氢键受体数，排除酰胺/吡咯型离域氮；同时提供 Lipinski N+O 总数 hBondAcceptorsLipinski）",
                "tpsa": "Ertl 拓扑极性表面积 (RDKit CalcTPSA, Å²)",
                "conformer": f"RDKit ETKDGv3 (seed={spec['seed']}, 32 conformers) + MMFF94 力场全局最低能量优化，质心归零并经主环 PCA 刚体对齐至 XY 平面",
            },
        },
        "rings": rings_json,
        "functionalGroups": functional_groups_json,
        "atoms": atoms_json,
        "bonds": bonds_json,
    }

    sdf_text = write_v2000_sdf(
        title=spec["nameEn"],
        comment=f"{spec['nameEn']} ({formula}) | RDKit ETKDGv3+MMFF94 | PCA XY-aligned",
        atoms=atoms_json,
        bonds=bonds_json,
        properties={
            "MOLECULE_ID": spec["id"],
            "FORMULA": formula,
            "MOLECULAR_WEIGHT": f"{mw_iupac:.2f}",
            "CAS_NUMBER": spec["casNumber"],
            "SMILES": spec["smiles"],
        },
    )

    # Round-trip self-verification of V2000 SDF using RDKit
    parsed = Chem.MolFromMolBlock(sdf_text, removeHs=False, strictParsing=True)
    if parsed is None:
        raise RuntimeError(f"RDKit failed to parse generated V2000 SDF for {spec['id']}")
    if parsed.GetNumAtoms() != len(atoms_json) or parsed.GetNumBonds() != len(bonds_json):
        raise RuntimeError(f"SDF round-trip atom/bond count mismatch for {spec['id']}")
    parsed_conf = parsed.GetConformer(0)
    for i, atom_item in enumerate(atoms_json):
        pos = parsed_conf.GetAtomPosition(i)
        err = math.sqrt(
            (pos.x - atom_item["x"]) ** 2
            + (pos.y - atom_item["y"]) ** 2
            + (pos.z - atom_item["z"]) ** 2
        )
        if err > 1e-6:
            raise RuntimeError(f"SDF coordinate round-trip drift {err} for {spec['id']} atom {i + 1}")

    return dataset, sdf_text


def print_ground_truth_report(dataset: dict[str, Any]) -> None:
    d = dataset["descriptors"]
    atoms = {a["id"]: a for a in dataset["atoms"]}
    print("=" * 72)
    print(f"[{dataset['nameEn']} / {dataset['nameZh']}]  Formula: {d['formula']}  MW: {d['molecularWeight']} g/mol")
    print(
        f"  Atoms: {d['atomCount']} (Heavy: {d['heavyAtomCount']}, H: {d['hydrogenCount']}) | "
        f"Bonds: {d['bondCount']} | Rings: {d['ringCount']}"
    )
    print(
        f"  HBD: {d['hBondDonors']} | HBA(RDKit/PubChem): {d['hBondAcceptors']} "
        f"(Lipinski N+O: {d['hBondAcceptorsLipinski']}) | TPSA: {d['tpsa']} A^2 | "
        f"LogP: {d['logP']} | RotBonds: {d['rotatableBonds']} | MMFF94: {d['mmff94EnergyKcalMol']} kcal/mol"
    )

    # Ring planarity RMSD
    for r in dataset["rings"]:
        zs = [atoms[aid]["z"] for aid in r["atomIds"]]
        rmsd_z = math.sqrt(sum(z * z for z in zs) / len(zs))
        print(f"  Ring [{r['nameZh']}, size={r['size']}]: atoms={r['atomIds']} | Z-RMSD={rmsd_z:.4f} A")

    # Sample key bond lengths
    print("  Key Ground-Truth Bond Lengths:")
    for b in dataset["bonds"]:
        a1, a2 = atoms[b["from"]], atoms[b["to"]]
        if b["order"] == 2 or (a1["element"] != "H" and a2["element"] != "H" and b["isAromatic"]):
            print(
                f"    {b['id']:>3s}: {b['from']:>3s}({a1['element']}) - {b['to']:>3s}({a2['element']}) "
                f"[order={b['order']}, {b['bondType']:>8s}] = {b['length']:.4f} A"
            )

    # Sample key bond angles (ring interior angles & carbonyl angles)
    adj: dict[str, list[str]] = {aid: [] for aid in atoms}
    for b in dataset["bonds"]:
        adj[b["from"]].append(b["to"])
        adj[b["to"]].append(b["from"])

    print("  Key Ground-Truth Bond Angles (selected heavy-atom triplets):")
    printed = 0
    for center_id, neighbors in adj.items():
        heavy_nbrs = [n for n in neighbors if atoms[n]["element"] != "H"]
        if len(heavy_nbrs) >= 2 and atoms[center_id]["element"] in ("C", "N"):
            n1, n2 = heavy_nbrs[0], heavy_nbrs[1]
            ang = compute_angle_deg(atoms[n1], atoms[center_id], atoms[n2])
            print(f"    {n1}-{center_id}-{n2} = {ang:.2f} deg")
            printed += 1
            if printed >= 6:
                break


def main() -> int:
    INPUT_DIR.mkdir(parents=True, exist_ok=True)
    APP_DATA_DIR.mkdir(parents=True, exist_ok=True)

    molecule_specs = [
        {
            "id": "caffeine",
            "nameZh": "咖啡因",
            "nameEn": "Caffeine",
            "iupacName": "1,3,7-Trimethylpurine-2,6-dione",
            "casNumber": "58-08-2",
            "categoryZh": "黄嘌呤类生物碱 · 中枢神经兴奋剂",
            "summaryZh": "由六元嘧啶二酮环与五元咪唑环稠合而成的刚性平面双环分子，含 3 个 N-甲基与 2 个羰基。",
            "formulaUnicode": "C₈H₁₀N₄O₂",
            "smiles": "CN1C(=O)N(C)C2=C(C1=O)N(C)C=N2",
            "seed": 202604019,
        },
        {
            "id": "aspirin",
            "nameZh": "阿司匹林",
            "nameEn": "Aspirin",
            "iupacName": "2-Acetoxybenzoic acid",
            "casNumber": "50-78-2",
            "categoryZh": "水杨酸衍生物 · 非甾体抗炎药 (NSAID)",
            "summaryZh": "以六元芳香苯环为母核，邻位同时连接羧基与乙酰氧基；受空间位阻驱动，两取代基相对苯环呈明显三维扭转。",
            "formulaUnicode": "C₉H₈O₄",
            "smiles": "CC(=O)OC1=CC=CC=C1C(=O)O",
            "seed": 202604020,
        },
    ]

    generated_files: list[str] = []
    for spec in molecule_specs:
        dataset, sdf_text = build_molecule_dataset(spec)
        json_name = f"{spec['id']}.json"
        sdf_name = f"{spec['id']}.sdf"

        json_path = INPUT_DIR / json_name
        sdf_path = INPUT_DIR / sdf_name

        with open(json_path, "w", encoding="utf-8", newline="\n") as fj:
            json.dump(dataset, fj, ensure_ascii=False, indent=2)
            fj.write("\n")

        with open(sdf_path, "w", encoding="utf-8", newline="\n") as fs:
            fs.write(sdf_text)

        generated_files.extend([json_name, sdf_name])
        print_ground_truth_report(dataset)

    # Sync all input data files (including cpk_spec.json) to reference_app/src/data/
    sync_list = generated_files + ["cpk_spec.json"]
    print("=" * 72)
    print("Syncing input/ -> reference_app/src/data/ (byte-identical copy):")
    for fname in sync_list:
        src = INPUT_DIR / fname
        dst = APP_DATA_DIR / fname
        if not src.exists():
            print(f"  [WARN] Missing {src.relative_to(REPO_ROOT)}, skipped sync.", file=sys.stderr)
            continue
        shutil.copyfile(src, dst)
        print(f"  Synced: input/{fname} -> reference_app/src/data/{fname}")

    print("=" * 72)
    print("SUCCESS: All molecular 3D datasets generated and verified.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
