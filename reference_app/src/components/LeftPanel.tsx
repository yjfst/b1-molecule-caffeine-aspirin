import React from "react";
import { ASPIRIN_DATA, CAFFEINE_DATA, CPK_SPEC, MOLECULES } from "../data";
import type { ElementSymbol, MoleculeId, ViewMode } from "../types/molecule";

interface LeftPanelProps {
  open: boolean;
  viewMode: ViewMode;
  highlightedGroup: { moleculeId: MoleculeId; groupId: string } | null;
  onToggleFunctionalGroup: (moleculeId: MoleculeId, groupId: string) => void;
}

const ELEMENT_ORDER: ElementSymbol[] = ["C", "H", "N", "O"];
const SUBSCRIPT_MAP: Record<string, string> = {
  "₀": "0",
  "₁": "1",
  "₂": "2",
  "₃": "3",
  "₄": "4",
  "₅": "5",
  "₆": "6",
  "₇": "7",
  "₈": "8",
  "₉": "9",
};

function renderChemText(text: string): React.ReactNode {
  const parts = text.split(/([₀-₉]+)/g);
  return parts.map((part, idx) => {
    if (/^[₀-₉]+$/.test(part)) {
      const asciiDigits = part
        .split("")
        .map((ch) => SUBSCRIPT_MAP[ch] ?? ch)
        .join("");
      return (
        <sub key={idx} className="chem-sub">
          {asciiDigits}
        </sub>
      );
    }
    return <React.Fragment key={idx}>{part}</React.Fragment>;
  });
}

export const LeftPanel: React.FC<LeftPanelProps> = ({
  open,
  viewMode,
  highlightedGroup,
  onToggleFunctionalGroup,
}) => {
  if (!open) return null;

  const isCompare = viewMode === "compare";
  const singleMol = isCompare ? null : MOLECULES[viewMode];

  const renderGroupButtons = (molId: MoleculeId) => {
    const mol = MOLECULES[molId];
    return (
      <div className="fg-list" key={molId}>
        {isCompare && (
          <div className="fg-mol-heading">
            <span className={`dot-tag ${molId}`} />
            <span>
              {mol.nameZh} ({renderChemText(mol.descriptors.formulaUnicode)})
            </span>
          </div>
        )}
        <div className="fg-chips">
          {mol.functionalGroups.map((fg) => {
            const active =
              highlightedGroup?.moleculeId === molId &&
              highlightedGroup?.groupId === fg.id;
            return (
              <button
                key={fg.id}
                type="button"
                className={`fg-chip ${active ? "active" : ""}`}
                data-testid={`fg-${molId}-${fg.id}`}
                aria-pressed={active}
                onClick={() => onToggleFunctionalGroup(molId, fg.id)}
                title={fg.description}
              >
                <span
                  className="fg-dot"
                  style={{ backgroundColor: fg.color }}
                />
                <span>{renderChemText(fg.nameZh)}</span>
                <span className="fg-count">{fg.atomIds.length}</span>
              </button>
            );
          })}
        </div>
      </div>
    );
  };

  return (
    <aside className="side-panel left-panel" aria-label="分子信息与理化参数">
      {isCompare ? (
        <section className="panel-card compact-card" data-testid="compare-card">
          <div className="card-header">
            <h2>双分子理化参数对比</h2>
            <span className="pill-badge">同比例 1:1 Å</span>
          </div>
          <table className="compare-table">
            <thead>
              <tr>
                <th>参数指标</th>
                <th>咖啡因</th>
                <th>阿司匹林</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td>分子式</td>
                <td className="mono">
                  {renderChemText(CAFFEINE_DATA.descriptors.formulaUnicode)}
                </td>
                <td className="mono">
                  {renderChemText(ASPIRIN_DATA.descriptors.formulaUnicode)}
                </td>
              </tr>
              <tr>
                <td>分子量 (g/mol)</td>
                <td className="mono">
                  {CAFFEINE_DATA.descriptors.molecularWeight.toFixed(2)}
                </td>
                <td className="mono">
                  {ASPIRIN_DATA.descriptors.molecularWeight.toFixed(2)}
                </td>
              </tr>
              <tr>
                <td>总原子 / 重原子</td>
                <td className="mono">
                  {CAFFEINE_DATA.descriptors.atomCount} /{" "}
                  {CAFFEINE_DATA.descriptors.heavyAtomCount}
                </td>
                <td className="mono">
                  {ASPIRIN_DATA.descriptors.atomCount} /{" "}
                  {ASPIRIN_DATA.descriptors.heavyAtomCount}
                </td>
              </tr>
              <tr>
                <td>共价键 / 环数</td>
                <td className="mono">
                  {CAFFEINE_DATA.descriptors.bondCount} /{" "}
                  {CAFFEINE_DATA.descriptors.ringCount}
                </td>
                <td className="mono">
                  {ASPIRIN_DATA.descriptors.bondCount} /{" "}
                  {ASPIRIN_DATA.descriptors.ringCount}
                </td>
              </tr>
              <tr>
                <td>氢键供体 HBD</td>
                <td className="mono">{CAFFEINE_DATA.descriptors.hBondDonors}</td>
                <td className="mono">{ASPIRIN_DATA.descriptors.hBondDonors}</td>
              </tr>
              <tr>
                <td title="RDKit CalcNumHBA 化学活性受体（括号为 Lipinski N+O 总数）">
                  氢键受体 HBA <span className="help-dot">?</span>
                </td>
                <td className="mono">
                  {CAFFEINE_DATA.descriptors.hBondAcceptors}
                  <span className="muted-inline">
                    {" "}
                    ({CAFFEINE_DATA.descriptors.hBondAcceptorsLipinski})
                  </span>
                </td>
                <td className="mono">
                  {ASPIRIN_DATA.descriptors.hBondAcceptors}
                  <span className="muted-inline">
                    {" "}
                    ({ASPIRIN_DATA.descriptors.hBondAcceptorsLipinski})
                  </span>
                </td>
              </tr>
              <tr>
                <td>极性面积 TPSA</td>
                <td className="mono">
                  {CAFFEINE_DATA.descriptors.tpsa.toFixed(2)} Å²
                </td>
                <td className="mono">
                  {ASPIRIN_DATA.descriptors.tpsa.toFixed(2)} Å²
                </td>
              </tr>
              <tr>
                <td>旋键 / LogP</td>
                <td className="mono">
                  {CAFFEINE_DATA.descriptors.rotatableBonds} /{" "}
                  {CAFFEINE_DATA.descriptors.logP.toFixed(2)}
                </td>
                <td className="mono">
                  {ASPIRIN_DATA.descriptors.rotatableBonds} /{" "}
                  {ASPIRIN_DATA.descriptors.logP.toFixed(2)}
                </td>
              </tr>
            </tbody>
          </table>
          <div className="footnote">
            口径：RDKit Ertl TPSA；HBA 为 RDKit 化学活性受体（括号为 Lipinski N+O）。
          </div>
        </section>
      ) : (
        singleMol && (
          <section className="panel-card" data-testid="molecule-overview-card">
            <div className="card-header">
              <div>
                <h2>
                  {singleMol.nameZh}{" "}
                  <span className="en-sub">{singleMol.nameEn}</span>
                </h2>
                <div className="category-text">{singleMol.categoryZh}</div>
              </div>
              <span className="formula-pill">
                {renderChemText(singleMol.descriptors.formulaUnicode)}
              </span>
            </div>
            <p className="card-desc">{singleMol.summaryZh}</p>

            <div className="metrics-grid">
              <div className="metric-box">
                <span className="metric-label">分子量</span>
                <span className="metric-val mono">
                  {singleMol.descriptors.molecularWeight.toFixed(2)}{" "}
                  <small>g/mol</small>
                </span>
              </div>
              <div className="metric-box">
                <span className="metric-label">原子 / 重原子</span>
                <span className="metric-val mono">
                  {singleMol.descriptors.atomCount} /{" "}
                  {singleMol.descriptors.heavyAtomCount}
                </span>
              </div>
              <div className="metric-box">
                <span className="metric-label">共价键 / 环数</span>
                <span className="metric-val mono">
                  {singleMol.descriptors.bondCount} /{" "}
                  {singleMol.descriptors.ringCount}
                </span>
              </div>
              <div className="metric-box">
                <span className="metric-label">TPSA 极性面积</span>
                <span className="metric-val mono">
                  {singleMol.descriptors.tpsa.toFixed(2)} <small>Å²</small>
                </span>
              </div>
              <div
                className="metric-box"
                title="HBD 为标准氢键供体；HBA 为 RDKit 化学活性受体（括号内为 Lipinski N+O 原子总数）"
              >
                <span className="metric-label">
                  氢键供/受体 <span className="help-dot">?</span>
                </span>
                <span className="metric-val mono">
                  {singleMol.descriptors.hBondDonors} /{" "}
                  {singleMol.descriptors.hBondAcceptors}
                  <small>
                    {" "}
                    (N+O:{singleMol.descriptors.hBondAcceptorsLipinski})
                  </small>
                </span>
              </div>
              <div className="metric-box">
                <span className="metric-label">LogP / 旋键</span>
                <span className="metric-val mono">
                  {singleMol.descriptors.logP.toFixed(2)} /{" "}
                  {singleMol.descriptors.rotatableBonds}
                </span>
              </div>
            </div>
            <div className="iupac-line" title={singleMol.iupacName}>
              <span>IUPAC:</span> {singleMol.iupacName}
            </div>
            <div className="footnote">
              口径：RDKit Ertl TPSA；HBA 括号内为 Lipinski N+O 总数。
            </div>
          </section>
        )
      )}

      <section className="panel-card compact-card">
        <div className="card-header">
          <h3>官能团高亮联动</h3>
          {highlightedGroup && (
            <button
              type="button"
              className="link-btn"
              onClick={() =>
                onToggleFunctionalGroup(
                  highlightedGroup.moleculeId,
                  highlightedGroup.groupId
                )
              }
            >
              取消高亮
            </button>
          )}
        </div>
        <div className="fg-container">
          {isCompare ? (
            <>
              {renderGroupButtons("caffeine")}
              {renderGroupButtons("aspirin")}
            </>
          ) : (
            renderGroupButtons(viewMode)
          )}
        </div>
      </section>

      <section className="panel-card compact-card" data-testid="cpk-legend-card">
        <div className="card-header">
          <h3>CPK 元素图例</h3>
          <span className="muted-inline">共价 / 范德华 (Å)</span>
        </div>
        <div className="cpk-grid">
          {ELEMENT_ORDER.map((sym) => {
            const el = CPK_SPEC.elements[sym];
            return (
              <div key={sym} className="cpk-item">
                <span
                  className="cpk-swatch"
                  style={{ backgroundColor: el.color }}
                />
                <div className="cpk-meta">
                  <div className="cpk-name">
                    <strong>{el.symbol}</strong> {el.nameZh}
                  </div>
                  <div className="cpk-radii mono">
                    {el.covalentRadius.toFixed(2)} / {el.vdwRadius.toFixed(2)} Å
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </section>
    </aside>
  );
};
