# 素材来源声明、开源依赖清单与 AI 训练/改写授权说明

## 1. 交付物原创性与素材来源声明（Provenance）

本仓库中的所有交付内容按来源分类透明披露如下：

| 仓库路径 | 来源与生成方式 | 版权 / 权属状态 |
| :--- | :--- | :--- |
| `PROMPT.md`, `RUBRIC.md`, `README.md`, `PROVENANCE_AND_LICENSE.md` | 100% 原创撰写 | 原创交付，无第三方受限内容 |
| `input/design_reference.svg` | 100% 原创手写矢量 SVG 设计规范稿 | 原创交付 |
| `input/cpk_spec.json` | 基于化学界公开物理常量（IUPAC 2021 原子量、Cordero 2008 共价半径、Bondi 1964 范德华半径、经典 CPK 元素配色规范）整理的原创结构化规范 | 科学事实与原创整理，无版权限制 |
| `input/caffeine.json`, `input/caffeine.sdf`, `input/aspirin.json`, `input/aspirin.sdf` | 由本仓库脚本 `scripts/generate_molecules.py` 基于公开分子拓扑（咖啡因 `C8H10N4O2`、阿司匹林 `C9H8O4`）调用开源化学计算库 **RDKit（BSD-3-Clause）** 的 `ETKDGv3` 构象采样 + `MMFF94` 力场能量最小化与主环 PCA 对齐现场计算生成；**未从 CSD 等受限商业晶体数据库拷贝任何坐标** | 公开科学几何平衡构象，可完全本地复现，无第三方数据权属负担 |
| `reference_app/**` | 100% 原创 TypeScript / React / Three.js 前端代码与内联 SVG 图标（零外部 CDN、零在线字体、零外部图片/模型/HDR 文件） | 原创交付（MIT License） |
| `scripts/**`, `verifier/**` | 100% 原创数据生成、化学验证、WebGL 自动化测试与许可证审计脚本，及本机实测生成的验证截图 | 原创交付（MIT License） |

### 合规与隐私安全自查
- **不含**任何真实生产环境数据、业务日志或客户敏感数据；
- **不含**个人隐私信息（PII）或本地设备绝对路径；
- **不含**任何有效 API 密钥、Token、密码或私有凭证；
- **不含**任何无权对外分发的第三方受限字体、图标库、3D 模型或商业科学数据库内容。

---

## 2. AI 模型训练、评测与二次改写显式授权声明

交付方（著作权人）在此就本仓库全部原创交付内容——包括但不限于题目文本（`PROMPT.md`）、输入数据与设计参考稿（`input/`）、参考成品源码（`reference_app/`）、评分标准（`RUBRIC.md`）、自动化验证脚本及截图证据（`verifier/`、`scripts/`）与文档——向接收方、平台方及公众授予**全球范围、永久性、不可撤销、免版税、非独占且可再许可**的完整权利，明确覆盖以下全部用途：

1. **AI 模型训练（AI Model Training）**：允许将本仓库全部或部分代码、提示词、数据、评分标准及渲染产物用于各类人工智能/大语言模型/多模态与代码生成模型的预训练（Pre-training）、有监督微调（SFT）、强化学习与人类反馈对齐（RLHF / RLAIF）及合成数据扩增；
2. **AI 模型评测与基准测试（Evaluation & Benchmarking）**：允许用于自动化及人工评测管线、排行榜打分、回归测试与模型能力对比研究；
3. **二次改写与衍生加工（Modification & Derivative Works）**：允许自由复制、分发、翻译、裁剪、重构、改写题干与 Rubric、二次开发衍生场景或整合进更大规模的数据集与工程项目；
4. **商业与非商业使用（Commercial & Non-Commercial Use）**：上述全部权利同时适用于商业与非商业用途。

- 代码文件遵循根目录 **`LICENSE`（MIT License）**；
- 题目文本、输入数据、SVG 设计稿与 Rubric 文档同时在 **CC0 1.0 Universal（公共领域贡献）** 及 **MIT License** 双重宽松许可下开放，接收方可任选其一适用。

---

## 3. 参考成品（`reference_app`）npm 依赖 SPDX 许可证清单

经 `node scripts/export_licenses.mjs` 对 `reference_app/package-lock.json` 进行全量依赖树扫描：

- **解析依赖总数**：**129 个包**（含全部直接依赖与传递依赖）
- **SPDX 许可证分布**：
  - `MIT`：119 个
  - `ISC`：5 个
  - `Apache-2.0`：2 个
  - `BSD-3-Clause`：2 个
  - `CC-BY-4.0`：1 个（`caniuse-lite`）
- **高风险 / 传染性 / 未知许可证（GPL / AGPL / LGPL / UNLICENSED / UNKNOWN）**：**0 个**

### 直接依赖明细（`reference_app/package.json`）

| 包名（Package） | 锁定版本（Version） | 作用域（Scope） | SPDX 许可证 |
| :--- | :--- | :--- | :--- |
| `react` | `18.3.1` | runtime | `MIT` |
| `react-dom` | `18.3.1` | runtime | `MIT` |
| `three` | `0.170.0` | runtime | `MIT` |
| `@types/react` | `18.3.33` | dev | `MIT` |
| `@types/react-dom` | `18.3.7` | dev | `MIT` |
| `@types/three` | `0.170.0` | dev | `MIT` |
| `@vitejs/plugin-react` | `4.7.0` | dev | `MIT` |
| `typescript` | `5.9.3` | dev | `Apache-2.0` |
| `vite` | `6.4.6` | dev | `MIT` |

> 说明：
> 1. 端到端验证依赖 `playwright`（`Apache-2.0`）完全隔离在独立的 `verifier/package.json` 中，不进入 `reference_app` 的依赖树与构建产物；
> 2. 分子数据离线生成脚本依赖开源 `rdkit`（`BSD-3-Clause`）与 `numpy`（`BSD-3-Clause`），仅在重新生成数据时需要，运行或构建 `reference_app` 无需 Python 环境；
> 3. 可随时在仓库根目录运行 `node scripts/export_licenses.mjs` 复现全部 129 个依赖包的逐行 SPDX 审计报告。
