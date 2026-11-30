# 交付检查

`dsh-nx` 的交付检查拆成两条互补命令：

- **`dsh-nx deliver`**（纯 JS，不启动 NX）：对落盘的交换文件（STEP / STL / PDF / DXF）与 `.prt` 存在性做确定性字节检查。
- **`dsh-nx verify`**（在批处理 NX 内通过 NXOpen 运行）：打开二进制 `.prt`，实测体数、面数、边数、体积、质量与包围盒，并在 `--profile half` 时核对零件属性与命名表达式。

## 退出码与三态判定（`deliver`）

| 退出码 | verdict | 含义 |
|---|---|---|
| `0` | `pass` | 全部可检查项通过，没有 failure，也没有 blocked |
| `1` | `fail` | 存在 `severity: "error"` 的检查失败、`--require` 类型缺席、或目标里没有任何可识别文件 |
| `2` | `unknown` | 没有 failure，但至少有一项因为缺少解析能力而**无法判定**（如仅有 DXF 而本地未走 `ezdxf` 检查）。**`unknown` 绝不是 `pass`** |
| `3` | — | 参数/用法错误或目标路径不存在（未生成有效交付判定） |

> 注：从本次语义对齐起，用法/路径错误从退出码 `2` 调整为 `3`，把 `2` 统一让给与 [`cad-deliver-mcp`](https://github.com/27painter/cad-deliver-mcp) 一致的 `unknown` 语义。

## `deliver` 检查项清单（共 17 个 check id）

### 通用与交付级

| id | 读什么 | 级别 |
|---|---|---|
| `file.size` | 文件字节数达到该类型最低阈值（STEP/STL/PDF `1024` B、DXF `2048` B、`.prt` `10240` B） | 错误 |
| `check.crashed` | 解析单文件字节流时抛出未预期异常 | 错误 |
| `required.<kind>` | `--require` 声明的类型在交付中至少存在一个文件 | 错误 |
| `delivery.empty` | 目标里没有任何可识别文件（`.step`/`.stp`/`.stl`/`.pdf`/`.prt`/`.dxf`） | 错误 |

### STEP（`.step` / `.stp`）

| id | 读什么 | 级别 |
|---|---|---|
| `step.schema` | 头部 `FILE_SCHEMA` 认得出 AP242 / AP214（`AUTOMOTIVE_DESIGN`）/ AP203（`CONFIG_CONTROL_DESIGN`） | 错误 |
| `step.entities` | `DATA` 段实体数（`^#\d+=`）大于 `100` | 错误 |
| `step.pmi` | 仅当 `AP203` 时提示会丢失颜色与装配结构（建议 AP214 或 AP242） | 告警 |
| `step.bbox` | 从 `CARTESIAN_POINT` 原始坐标计算包围盒；全点重合视为退化（错误），无坐标点时无法算包围盒（告警） | 错误 / 告警 |

### STL（`.stl`）

| id | 读什么 | 级别 |
|---|---|---|
| `stl.parsed` | 识别 ASCII STL 或二进制 STL 头部 | 信息（ok） |
| `stl.triangles` | 三角面片数 `> 0` | 错误 |
| `stl.bbox` | 全部顶点包围盒非零（任意一轴跨度 `> 1e-6`） | 错误 |

### PDF（`.pdf`）

| id | 读什么 | 级别 |
|---|---|---|
| `pdf.header` | 文件头为 `%PDF`，统计解压流后的 `/Type /Page` 页数 | 错误 |
| `pdf.sheet` | 读取 `/MediaBox` 对照 ISO 216（A4–A0，±2 mm）；有 `/MediaBox` 但非 ISO A 判错误，缺少 `/MediaBox` 记告警 | 错误 / 告警 |
| `pdf.text` | 在原始字节与解压的 `FlateDecode` 流里检索 `/Font` 对象（纯图片导出通常没有字体对象） | 告警 |

### 原生零件与图纸（`.prt` / `.dxf`）

| id | 读什么 | 级别 |
|---|---|---|
| `part.present` | `.prt` 文件达到最小字节数（`10240` B） | 错误 |
| `part.unverified` | 提醒 `.prt` 仅检查存在性，几何需跑 `dsh-nx verify` 实测 | 告警 |
| `drawing.unchecked` | 当前纯 JS 判定器不含 `ezdxf`，无法对 DXF 实体做检查；记入 `blocked[]`，使整体 verdict 成为 `unknown`（exit `2`） | `blocked` |

## 与 `cad-deliver-mcp` / `dsh-sw-cad` 能力对照

| 检查能力 | `dsh-nx` | `cad-deliver-mcp==1.0.1`（`dsh-sw-cad`） |
|---|---|---|
| STEP schema / entities / bbox / AP203 告警 | ✅（`deliver`） | ✅ |
| PDF 幅面（ISO A） | ✅（`deliver`） | ✅ |
| PDF 文字层 | ⚠️ 查 `/Font` 对象（告警） | ✅ PyMuPDF 实测（错误） |
| DXF 实体级检查（尺寸/`$INSUNITS`/图纸空间/比例/字体/线宽/标注值/重叠） | ⛔ `drawing.unchecked` → `unknown`（exit 2） | ✅ 8 项实体检查 |
| DWG（经转换器） | ❌ 不识别 | ✅ |
| `*_review_report.json` 证据链 / GB 规则层 | ❌ | ✅ |
| **STL 三角形与包围盒** | ✅（`deliver` 独有） | ❌ |
| **`.prt` 几何实测（NXOpen 读回体积/质量/体数/包围盒）** | ✅（`verify` 独有） | ❌ 只验存在性 |
| 三态 verdict（`pass` / `fail` / `unknown`，exit `2`） | ✅ | ✅ |

## `half` 交付模式与取值表出处（与 `dsh-sw-cad` 同名不同物）

- **取值表出处**：[`lib/standards.json`](../lib/standards.json) 镜像自 PyPI 上游 [`cad-deliver-mcp`](https://github.com/27painter/cad-deliver-mcp) 固定版本 **`1.0.1`** 包内的 `src/cad_deliver/standards.json`（版本钉死在 [`lib/upstream.json`](../lib/upstream.json) 的 `cadDeliver` 字段），不再指向早期在 `dsh-sw-cad` 中已移除的本地标准表路径。
- **检查对象差异**：
  - **`dsh-nx` 的 `half` 读零件**：在 `dsh-nx verify --profile half` 中执行，通过 NXOpen 读取 `.prt` 零件上的材料属性（含 `NX_MaterialMissingAssignments`）、配合代号和命名表达式里的 `Ra` 粗糙度值，对照 `lib/standards.json` 核验。
  - **`dsh-sw-cad` 的 `half` 读图纸**：在 `dsh-sw-cad deliver --profile half` 中执行，直接从 DXF/工程图文字层提取材料、配合和粗糙度并核验。
- **`dsh-nx deliver --profile half` 的行为**：`deliver` 接受 `--profile normal|half`（未传时沿用 `dsh-nx mode` 保存的配置），把 `profile` 写入 `delivery.json`，并在输出中明确提醒「`deliver` 只做交换文件检查；取值表检查请跑 `dsh-nx verify --profile half`」。

## `delivery.json` 产物示例（DXF-only → `unknown`）

```json
{
  "generated": "2026-11-30T12:00:00.000Z",
  "profile": "normal",
  "targets": [
    "D:\\nx-work\\dxf-only"
  ],
  "verdict": "unknown",
  "required": [],
  "missing": [],
  "counts": {
    "files": 1,
    "failures": 0,
    "warnings": 0,
    "blocked": 1
  },
  "blocked": [
    {
      "path": "D:\\nx-work\\dxf-only\\drawing.dxf",
      "id": "drawing.unchecked",
      "detail": "DXF needs ezdxf; not checked here"
    }
  ],
  "files": [
    {
      "path": "D:\\nx-work\\dxf-only\\drawing.dxf",
      "kind": "drawing",
      "bytes": 2450,
      "sha256": "...",
      "checks": [
        { "id": "file.size", "ok": true, "detail": "2450 bytes", "severity": "error" },
        { "id": "drawing.unchecked", "ok": false, "detail": "DXF needs ezdxf; not checked here", "severity": "blocked" }
      ]
    }
  ]
}
```
