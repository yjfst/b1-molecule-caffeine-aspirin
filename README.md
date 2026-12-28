# 咖啡因 & 阿司匹林 · 交互式 3D 分子结构对比实验室

> **题型定位**：B1 Visual Coding · 3D 场景 · 分子结构 · 专家级  
> **主题对象**：咖啡因（Caffeine, $\mathrm{C_8H_{10}N_4O_2}$）与阿司匹林（Aspirin, $\mathrm{C_9H_8O_4}$）同比例尺交互式 3D 结构对比实验室

本项目是一道完整可评测的专家级 Visual Coding 3D 分子可视化基准题，包含**原始需求、化学输入素材与矢量参考稿、100% 离线可独立构建运行的 WebGL 参考成品、全二元客观判定 Rubric、自动化化学与浏览器验证套件以及完整溯源与 AI 训练/改写授权说明**。

---

## 一、仓库结构与四部分交付对照

```text
.
├── README.md                         # 本总览文档、目录索引与一键启动/核验指南
├── LICENSE                           # 根目录 MIT 许可证
├── PROVENANCE_AND_LICENSE.md         # [合规与授权] 溯源声明、全量 npm SPDX 许可清单、AI 训练/评测/改写授权
├── PROMPT.md                         # [第1部分] 原始需求（真实委托语气 + 3 轮递进演进 + 完整输入 Schema + 定量基线）
├── RUBRIC.md                         # [第4部分] 验收 Rubric（视觉 / 功能 / 定量 / 工程 30 项全「是/否」判定 + Hard Fail）
├── input/                            # [第2部分] 输入素材
│   ├── caffeine.json                 # 咖啡因 24 原子 / 25 键精确 3D 坐标、官能团、环平面与理化描述符
│   ├── caffeine.sdf                  # 标准定宽 V2000 SDF（与 JSON 逐原子坐标差 0.0000 Å）
│   ├── aspirin.json                  # 阿司匹林 21 原子 / 21 键精确 3D 坐标、官能团、环平面与理化描述符
│   ├── aspirin.sdf                   # 标准定宽 V2000 SDF（与 JSON 逐原子坐标差 0.0000 Å）
│   ├── cpk_spec.json                 # CPK 元素配色、共价/范德华半径(Å)、IUPAC 原子量与渲染规范
│   └── design_reference.svg          # 100% 原创矢量布局、双键/共轭与测量 HUD 视觉参考稿
├── reference_app/                    # [第3部分] 100% 离线可独立构建的 Vite + React + TypeScript + Three.js 参考成品
│   ├── package.json
│   ├── package-lock.json
│   ├── tsconfig.json
│   ├── vite.config.ts
│   ├── index.html
│   └── src/
│       ├── data/                     # 与 input/ 逐字节 SHA-256 一致的分子数据与 CPK 规范副本
│       ├── types/                    # 严格 TypeScript 化学与状态类型定义
│       ├── utils/                    # 3D 距离(Å)、空间夹角(°) 与邻接化学键计算工具
│       ├── three/                    # Three.js PBR 离线棚拍环境、平面内平行双键、芳香内侧虚线、3D 测量与场景控制
│       ├── components/               # 顶栏、左侧对比/官能团/CPK 面板、右侧原子检视/测量面板、底部工具坞、内联 SVG 图标
│       └── App.tsx / main.tsx / styles.css
├── scripts/                          # 可复现辅助脚本
│   ├── generate_molecules.py         # RDKit (ETKDGv3 + MMFF94 + PCA XY 对齐) 分子构象与 V2000 SDF 生成脚本
│   └── export_licenses.mjs           # 自动扫描 package-lock.json 输出全量 SPDX 许可证报告
└── verifier/                         # 与 reference_app 解耦的自动化验证套件
    ├── package.json                  # 独立 Playwright 依赖（不污染 reference_app）
    ├── verify_data.mjs               # 纯 Node 化学拓扑、键长/键角物理范围、防穿模、V2000 定宽、SHA-256 校验
    ├── verify_app.mjs                # 无头浏览器真实 WebGL 实测、3D 射线拾取、数值断言与多视角截图输出
    └── verification_screenshots/     # 7 张实测截图证据（球棍、测距、测角、CPK、骨架、双分子对比、双分子 CPK）
```

---

## 二、核心科学可视化与交互亮点

1. **真实平衡构象与精准几何渲染**：
   - 分子三维构象由 RDKit `ETKDGv3 + MMFF94` 能量最小化生成并经主环 PCA 对齐至 XY 平面（咖啡因双环平面度 `Z-RMSD = 0.0000 Å`，阿司匹林苯环 `Z-RMSD = 0.0052 Å`，邻位 `-COOH` 与 `-OCOCH₃` 真实三维扭转防穿模）；
   - **半键双色共价键** + **局部平面内偏移平行双键**（$\vec{u}_{\text{offset}} = \text{normalize}(\vec{n}_{\text{local}} \times \vec{b})$，正视环平面双键清晰并列）+ **芳香环内侧虚线共轭键**；
   - Three.js 内置离线 `RoomEnvironment` + `PMREMGenerator` 棚拍高光反射与三点科研照明，零外部 HDR/CDN 依赖。
2. **三视图 × 三渲染模式**：
   - 视图：单分子「咖啡因」、单分子「阿司匹林」、**「双分子 1:1 Å 并排对比」**（45 原子同屏防重叠 + 并排理化参数对比表）；
   - 模式：球棍模式（Ball-and-Stick）、空间填充 CPK（1.0× 范德华半径 + 贴合式外轮廓光晕）、平滑骨架/棍棒模式（Stick + 半透明环平面）。
3. **交互式原子检视、官能团联动与 3D 实时测量**：
   - 3D 射线点击拾取任意原子（或原子索引快速点选），展示元素属性、杂化轨道、官能团、精确坐标与相连键；
   - 一键高亮咖啡因/阿司匹林各大官能团；
   - 两点键长/间距测量（`0.01 Å`）与三点键角测量（`0.1°`），3D 透视虚线、角度扇形弧与高 DPR 浮动标签不被 CPK 球体遮挡，且跨分子测量具备化学防呆提示；
   - 支持氢原子显隐、径向防重叠原子编号、4 预设视角与平滑阻尼过渡、自动缓慢旋转、动态 `Å` 比例尺与高清 WebGL PNG 截图导出。

---

## 三、干净环境一键启动指南

> 仅需 Node.js `>= 18`（已在 Node `v24.20.0` 验证），全程**零外链、零 Python 依赖**。

```bash
cd reference_app
npm ci
npm run build
npm run preview
```

构建完成后在浏览器打开终端显示的本地地址（默认 `http://127.0.0.1:4173`）即可体验完整应用。

---

## 四、自动化验证命令

在仓库根目录依次执行以下核验脚本：

### 1. 化学数据、几何物理性与 V2000 SDF / SHA-256 核验（纯 Node，零依赖）
```bash
node verifier/verify_data.mjs
```
核验内容：分子式与元素计量、Kekulé 化合价、全部 46 条共价键物理键长、全部键角与 `sp²` 共面性、非键最小间距防穿模、PCA 环平面对齐、V2000 定宽格式、JSON/SDF 坐标一致性及 `input/` 与 `reference_app/src/data/` 逐字节 SHA-256 一致性（**86/86 项通过**）。

### 2. 生产构建 Playwright 真实 WebGL 端到端实测
```bash
cd verifier
npm install
cd ..
node verifier/verify_app.mjs
```
核验内容：加载 `reference_app/dist` 生产构建，确认 0 控制台报错、0 异常、0 外部网络请求、WebGL 非黑屏多色 CPK 像素分布、默认画布防遮挡、氢原子显隐计数（`24 → 14 → 24`）、真实 `mouse.click` 3D 射线拾取与几何测量真值断言（咖啡因 `C2–O1 = 1.23 Å`、阿司匹林 `C4–C5–C6 = 120.0°`）、官能团高亮、CPK/骨架切换视觉差异、双分子 45 原子防重叠对比、自动旋转相机轨迹与 PNG 导出，并在 `verifier/verification_screenshots/` 输出 7 张验证截图。

### 3. 全量 npm 依赖 SPDX 许可证合规扫描
```bash
node scripts/export_licenses.mjs
```

---

## 五、关键定量基准真值速查

| 指标 / 测量锚点 | 咖啡因（Caffeine） | 阿司匹林（Aspirin） |
| :--- | :--- | :--- |
| 分子式 / 分子量 | `C8H10N4O2` / `194.19 g/mol` | `C9H8O4` / `180.16 g/mol` |
| 总原子 / 重原子 / 氢原子 | `24` / `14` / `10` | `21` / `13` / `8` |
| 共价键 / 环数 | `25` / `2`（6+5 稠环） | `21` / `1`（苯环） |
| HBD / HBA (Lipinski N+O) | `0` / `3` (`6`) | `1` / `3` (`4`) |
| 极性表面积 TPSA (RDKit Ertl) | `61.82 Å²` | `63.60 Å²` |
| 代表性双键键长真值 | `C2=O1`: `1.2347 Å`（显示 `1.23 Å`）<br>`C6=O2`: `1.2274 Å`（显示 `1.23 Å`） | `C2=O1`: `1.2244 Å`（显示 `1.22 Å`）<br>`C9=O3`: `1.2172 Å`（显示 `1.22 Å`） |
| 代表性键角真值 | `N1–C2–O1`: `120.90°`（显示 `120.9°`）<br>`C4–C5–C6`: `123.24°`（显示 `123.2°`） | `C4–C5–C6`: `119.96°`（显示 `120.0°`）<br>`C5–C6–C7`: `120.22°`（显示 `120.2°`） |

---

## 六、自动化实测截图证据（`verifier/verification_screenshots/`）

- `01_caffeine_ball_and_stick.png`：默认视图 · 咖啡因球棍模式（双色半键、平面内平行双键、无遮挡居中构图）
- `02_caffeine_distance_measure.png`：咖啡因正视图 · 原子编号标签 + 3D 实时测距 `C2–O1 = 1.23 Å`
- `03_aspirin_angle_measure.png`：阿司匹林正视图 · 芳香苯环虚线共轭 + 3D 实时测角 `C4–C5–C6 = 120.0°`
- `04_aspirin_cpk_space_filling.png`：阿司匹林空间填充（CPK）模式 · 真实范德华半径体积与外轮廓光晕
- `05_aspirin_stick_skeletal.png`：阿司匹林骨架/棍棒模式 · 高对比共价骨架与半透明苯环平面
- `06_side_by_side_compare.png`：双分子 1:1 Å 并排对比视图 · 45 原子同屏防重叠与完整左侧理化对比/CPK 图例
- `07_side_by_side_cpk.png`：双分子空间填充（CPK）并排对比视图 · 空间体积直观对比且零重叠
