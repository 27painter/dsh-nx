# 交付检查

`dsh-nx` 的交付检查拆成两条互补命令：

- **`dsh-nx deliver`**（薄壳委托上游 + NX STL 扩展，不启动 NX）：对落盘文件委托给钉死版本的 PyPI 包 [`cad-deliver-mcp`](https://github.com/27painter/cad-deliver-mcp)（见 [`lib/upstream.json`](../lib/upstream.json)，当前 pin `1.7.1`）执行 STEP / PDF（PyMuPDF）/ DXF（`ezdxf`）/ DWG / 原生模型存在性 / review 报告与 GB 规则检查，并将 NX 独有的 STL 几何检查（`stl.parsed`、`stl.triangles`、`stl.bbox`）合并进同一份 `delivery.json`。
- **`dsh-nx verify`**（在批处理 NX 内通过 NXOpen 运行）：打开二进制 `.prt`，实测体数、面数、边数、体积、质量与包围盒，并在 `verify --profile half` 时核对零件属性与命名表达式。

## 上游依赖与解释器解析顺序

`lib/deliver-upstream.mjs` 按以下顺序查找可导入 `cad_deliver` 的 Python 解释器：

1. **`NX_DELIVER_PYTHON`**：若已设置，**仅使用该路径**（失败时不回退到其他环境，便于 CI 与故障定位）。
2. **`<BaseDir>\venv-solidworks\Scripts\python.exe`**（已装 `dsh-sw-cad` 的机器可直接复用）。
3. **`<BaseDir>\venv-nx\Scripts\python.exe`**（`install.ps1` 会检查/安装 `cad-deliver-mcp==1.7.1`）。
4. **`python`**（系统 PATH 上的 Python）。

**缺包行为（绝不静默降级）**：如果上述环境中都找不到 `cad-deliver-mcp`（或 `NX_DELIVER_PYTHON` 不可用），`dsh-nx deliver` 仍会写出 `delivery.json`，标注 `verdict: "unknown"`、`counts.blocked: 1`、`blocked[0].id: "cad_deliver.imported"`、`upstream.available: false`，提示安装 `pip install cad-deliver-mcp==1.7.1` 并以 **exit `2`** 退出，绝不会悄悄回退成自写弱检查或报 `pass`。

## 退出码与三态判定（`deliver`）

| 退出码 | verdict | 含义 |
|---|---|---|
| `0` | `pass` | 全部检查通过，没有 failure，也没有 blocked |
| `1` | `fail` | 存在 `severity: "error"` 的检查/规则失败、`--require` 类型缺席、或目标里没有任何可识别文件 |
| `2` | `unknown` | 没有 failure，但缺少 `cad-deliver-mcp` / `ezdxf` / `PyMuPDF` / DWG 转换器，或关键规则未适用而**无法判定**。**`unknown` 绝不是 `pass`** |
| `3` | — | 参数/用法错误（如未知选项、无效 `--profile`、非法或冲突的 `.dsh-nx-mode`）或目标路径不存在（不写 `delivery.json`） |

## 检查来源与清单

### NX 侧扩展检查（`lib/deliver.mjs`）

| id | 读什么 | 级别 |
|---|---|---|
| `file.size`（STL） | `.stl` 文件字节数达到 `1024` B 最低阈值 | 错误 |
| `stl.parsed` | 识别 ASCII STL 或二进制 STL 头部 | 信息（ok） |
| `stl.triangles` | 三角面片数 `> 0` | 错误 |
| `stl.bbox` | 全部顶点包围盒非零（任意一轴跨度 `> 1e-6`） | 错误 |
| `required.<kind>` | `--require` 声明的类型在合并后的交付中存在（`part` 同时兼容上游的 `.prt` `model`） | 错误 |
| `delivery.empty` | 合并上游结果与 STL 后仍没有任何可识别文件 | 错误 |

### 委托给 `cad-deliver-mcp==1.7.1` 的检查

| 文件类型 | 主要检查项 | 缺解析器时 |
|---|---|---|
| DXF（`.dxf`） | `drawing.dimensions`、`drawing.entities`、`drawing.layers`、`drawing.units`、[`drawing.sheets` / `drawing.titleblock` / `drawing.lineweights` / `drawing.fonts` / `drawing.dim_overlap` 告警]、`drawing.sheet`、`drawing.scale`、`drawing.dim_values`（及 `--profile half` 图纸文字标准项、`GB_T_TIER1` 规则） | `dxf.parsed` → `unknown`（exit 2） |
| DWG（`.dwg`） | 经 `DSH_SW_CAD_DWG_CONVERTER` / `dwg2dxf` / ODA 转为临时 DXF 后按完整 DXF 检查（含 `dwg.converted` 告警） | `drawing.entities` → `unknown`（exit 2） |
| PDF（`.pdf`） | PyMuPDF 实测页数（`pdf.pages`）、ISO A 幅面（`pdf.sheet`）、可提取文字层（`pdf.text`） | `pdf.parsed` → `unknown`（exit 2） |
| STEP（`.step`/`.stp`） | `step.schema`（AP242/AP214/AP203）、`step.pmi`（AP203 告警）、`step.entities`、`step.bbox` | — |
| 原生模型（`.prt`/`.sldprt` 等） | `model.header`（SolidWorks）、`model.unchecked`（提醒原生零件几何需走 `dsh-nx verify`） | — |
| 评审报告（`*_review_report.json`） | `review.status`、`review.issues`、`review.checks`、`review.previews`、`review.outputs`、`review.previews_on_disk`、`review.manual`、`review.score` | — |

### `1.7.1` 相对 `1.2.0` 的变化（与 `dsh-nx deliver` 委托契约相关）

PyPI 上 `1.2.0` 之后的下一版是 `1.7.1`（`1.3.0`–`1.7.0` 未发布到 PyPI）。`dsh-nx` 只依赖 `cad_deliver.cli --profile <normal|half> --out <file> --quiet` 与 `delivery.json` 中的 `verdict` / `files[].checks` / `rules` / `not_checked` / `rule_profile` / `delivery_mode`，这些字段与退出码语义在 `1.7.1` 中未变；测试 `test/deliver.test.mjs` 已针对 `1.7.1` 实跑通过。上游新增能力（`dsh-nx` 暂未透传）：

- **结构化修复计划（`1.7.0`）**：`drawing.units` 等规则带 `fix_plan`；`--fix-dry-run` 只输出计划，`--apply-fixes` / `--fix-out-dir` 仅改副本并自动复验。`1.7.1` 移除了 `gb.title_block` 伪造的 `"TBD"` `set_attrib` 操作，顶层 `verdict` 仍绑定原文件。
- **`confidence` 维度（`1.7.0`）**：`delivery.json` 增加 `confidence: {measured, inferred}` 统计，`gb.dim_text` 中按比例推算的判定标 `inferred`，不改变 verdict 语义。
- **报告格式与门禁（`1.4.1`–`1.6.0`）**：多格式输出（SARIF / GitHub / JUnit）、waivers、baseline、外部规则、delivery spec 与 in-toto 证明；`1.7.1` 把崩溃文件计入 `counts.failures` 并在各格式中以 `E_FILE_CRASHED` 呈现。
- **`1.2.0` 的四项图纸文字行为保留**：材料按字段抽取、`heat_treatment`/`surface_treatment`/`general_tolerance` 可选声明、`φ40H7` 单公差配合、两档均写 `not_checked`。

## 外部库件（标准件 / 重用库 `.prt`）的检查边界

- 外部来源的 `.prt`（包括 `%NX_HOME%\NXPARTS\Reuse Library\Reuse Examples\Standard Parts\` 示例库、用户自建 `.prt` 库或第三方标准件工具生成的零件）在 `dsh-nx deliver` 中一律标 `model.unchecked`（与普通 `.prt` 相同）。
- 几何核验必须走 **`dsh-nx verify <件>.prt`**：它会在批处理 NX 内读回体数、面数、边数、体积、质量与包围盒，这部分是**实测**。
- **`verify --profile half` 不会因“是标准件”而放行**：`lib/verify.mjs` 做牌号匹配时刻意忽略 `NX_` 前缀属性，`NX_Material=Steel` 属于 NX 内置材料类别，**不算 `lib/standards.json` 里的牌号**，且外部库件通常没有 `Ra` 属性，因此会判 FAIL。这是属性口径不同，不是插件故障——请照实汇报，或在副本部件中补齐牌号与 `Ra` 后重跑。
- **不查项**：国标身份（例如“是不是 GB/T 5780 的 M5×16”）与选型是否正确都不由 `verify` / `deliver` 核验。装配（`ComponentAssembly.AddComponent`）分工与自带库清单见 [`README.zh.md#和外部库怎么配合`](../README.zh.md#和外部库怎么配合)。

## 与 `cad-deliver-mcp` / `dsh-sw-cad` 能力对照

| 检查能力 | `dsh-nx`（C 批委托后） | `cad-deliver-mcp==1.7.1`（`dsh-sw-cad`） |
|---|---|---|
| STEP / PDF（PyMuPDF）/ DXF（8+ 项）/ DWG / review 报告 / GB 规则 | ✅（`deliver` 委托上游） | ✅ |
| **STL 三角形与包围盒** | ✅（`deliver` NX 扩展） | ❌ |
| **`.prt` 几何实测（NXOpen 读回体积/质量/体数/包围盒）** | ✅（`verify` 独有） | ❌ 只验存在性 |
| 三态 verdict（`pass` / `fail` / `unknown`，exit `2`） | ✅ | ✅ |

## 零件 `half` 与图纸 `half` 模式（取值表出处与口径统一）

- **取值表出处**：[`lib/standards.json`](../lib/standards.json) 镜像自 PyPI 上游 [`cad-deliver-mcp`](https://github.com/27painter/cad-deliver-mcp) 固定版本 **`1.7.1`** 包内的 `src/cad_deliver/standards.json`（版本钉死在 [`lib/upstream.json`](../lib/upstream.json) 的 `cadDeliver` 字段）。取值表内容与 `1.7.1` 包内文件一致（该文件自 `1.2.0` 起未改动），升钉仅更新 `_comment` 与 `_source` 元数据，未改动任何判定键值。
- **目录级模式绑定与来源追溯（`.dsh-nx-mode`）**：
  - 优先级：`--profile` 参数 > `<目标目录>/.dsh-nx-mode`（`verify` 取 `.prt` 所在目录；`deliver` 取目标目录）> `~/.dsh/nx.json` > `normal`。
  - `.dsh-nx-mode` 为单行文本，仅接受 `normal` 或 `half`；非法值或多目标目录冲突会直接报错（`deliver` 退出 `3`、`verify` 与 `mode` 退出 `2`，与参数/用法错误同口径，不写报告也不启动 NX），不猜测不回退。
  - `dsh-nx mode` 无参仅检查**当前工作目录**的 `.dsh-nx-mode`（不向上查找父目录），输出三种格式之一：`half (source: dir, <路径>)`、`half (source: config, set <UTC ISO>)` 或 `normal (source: default)`；`dsh-nx mode half` 会同时写入 `profileSetAt`。
  - `verify.json` 与 `delivery.json`（含 `--json` stdout）都会记录 `"profile_source"`（`"flag"` / `"dir"` / `"config"` / `"default"`）。
- **两条命令的 `half` 检查对象不同（各有明确边界）**：
  - **`dsh-nx verify --profile half`（零件半交付检查）**：在批处理 NX 内通过 NXOpen 读取 **`.prt` 零件上的部件属性与命名表达式**（材料、配合代号、`Ra` 粗糙度，以及 `NX_MaterialMissingAssignments`），对照本地 `lib/standards.json` 核验。
  - **`dsh-nx deliver --profile half` 与 `dsh-sw-cad deliver --profile half`（图纸半交付检查）**：委托上游 `cad-deliver-mcp` 读取 **DXF/DWG 图纸文字层**中的材料、配合代号与 `Ra` 粗糙度（`standards.material` / `standards.material_table` / `standards.fit` / `standards.roughness`）。
- 若交付目录只有 STEP/PDF/STL/PRT 而无 DXF/DWG，`dsh-nx deliver --profile half` 仍会把 `profile: "half"` 记入 `delivery.json`，并提示 `.prt` 属性/表达式的零件半交付核验需跑 `dsh-nx verify --profile half`。
- **零件或图纸半交付的 `pass` 都不是全合规**：两处均不核查公差合理性、材料适用性、审签（设计/校对/审核/批准）、尺寸链闭合与零件可加工性。

## `delivery.json` 产物示例（上游委托 + STL 扩展）

```json
{
  "generated": "2026-11-30T12:00:00.000Z",
  "profile": "normal",
  "profile_source": "default",
  "targets": [
    "D:\\nx-work\\part-001"
  ],
  "verdict": "pass",
  "required": ["step", "stl", "pdf"],
  "missing": [],
  "not_checked": [],
  "counts": {
    "files": 3,
    "failures": 0,
    "warnings": 0,
    "blocked": 0
  },
  "blocked": [],
  "rules": [],
  "upstream": {
    "available": true,
    "package": "cad-deliver-mcp",
    "pinned": "1.7.1",
    "version": "1.7.1",
    "python": "D:\\cad-agents\\venv-solidworks\\Scripts\\python.exe",
    "source": "venv-solidworks",
    "rule_profile": "LEGACY_COMPAT",
    "delivery_mode": "normal",
    "exit_code": 0
  },
  "files": [
    {
      "path": "D:\\nx-work\\part-001\\part.stl",
      "kind": "stl",
      "bytes": 67284,
      "sha256": "...",
      "checks": [
        { "id": "file.size", "ok": true, "detail": "67284 bytes (minimum 1024)", "severity": "error" },
        { "id": "stl.parsed", "ok": true, "detail": "binary STL", "severity": "error" },
        { "id": "stl.triangles", "ok": true, "detail": "1344 triangle(s)", "severity": "error" },
        { "id": "stl.bbox", "ok": true, "detail": "bounding box 101.00 x 50.00 x 32.00", "severity": "error" }
      ]
    }
  ]
}
```
