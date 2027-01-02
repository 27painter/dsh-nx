# dsh-nx

[![跨 Agent：dsh · Codex · Antigravity](https://img.shields.io/static/v1?label=cross-agent&message=dsh%20%C2%B7%20Codex%20%C2%B7%20Antigravity&color=e05a3a&labelColor=1f2937&style=flat-square)](#安装)
[![npm 版本](https://img.shields.io/npm/v/dsh-nx?style=flat-square&logo=npm&logoColor=white&label=npm&labelColor=1f2937&color=cb3837)](https://www.npmjs.com/package/dsh-nx)
[![npm 下载量](https://img.shields.io/npm/dt/dsh-nx?style=flat-square&logo=npm&logoColor=white&label=downloads&labelColor=1f2937&color=2ea043)](https://www.npmjs.com/package/dsh-nx)
[![license](https://img.shields.io/static/v1?label=license&message=MIT&color=3b82f6&labelColor=1f2937&style=flat-square)](LICENSE)
[![awesome-dsh-plugin](https://img.shields.io/static/v1?label=awesome-dsh-plugin&message=listed&color=3b82f6&labelColor=1f2937&style=flat-square)](https://github.com/awesome-dsh-plugin/awesome-dsh-plugin)

[English](README.md) | 中文

> 别的 NX MCP 告诉 agent 该做什么，**dsh-nx 告诉它到底做成了没有。**

让 DeepSeek Harness 的 agent 驱动 Siemens NX **2406、2506 与 2512**——**以及 NX 12**，那一版上游桥根本够
不着，因为它要求 Python 3.10+，而 NX 12 内嵌 3.6.1。

NXOpen 跑在 NX 进程内，所以自动化的唯一办法是起一个批处理 NX、把 journal 放进去跑。这个仓库就是
这层运行时：一套代码覆盖三个版本；一个能告诉你「这次到底成没成」的执行器；一个能把版本分清楚的探测
——以及从 1.3.0 起，**把零件读回来**：在 NX 里打开、量一遍，和你期望的数字对。

## 缺的是什么，这里补了什么

| 能力 | 之前 | 现在 |
|---|---|---|
| 知道一次运行**成没成** | `run_journal.exe` 对一个自己吞掉异常的 journal 照样返回 `0` | `run-journal`：判定来自日志，超时杀进程树，JSON 里带原因 |
| 一套运行时覆盖 **2406、2506、2512 与 12** | 上游桥要求 Python 3.10+，NX 12 够不着，而且每个版本都得单独配 | 五个模块 1,785 行移植到 3.6.1 并向后打垫片；一套代码，三个版本上都是同一组 16 个工具 |
| 知道机器上是**哪个 NX** | 查注册表，或者靠猜 | `probe.py`：列出每一份安装、各自的解释器、以及 `verified` / `expected` 标签 |
| 把它**装上** | 克隆、建 venv、做 junction、设 `NX_HOME`、配许可目录，全手工 | `install.ps1` + `doctor`，后者会指出唯一出错的那一处 |
| 让 agent 会写 NXOpen | 一份把版本写死在文字里的技能 | 同一份技能，安装时自动打入多版本 Python 指引与版本门控检查（`--python-version`） |

前两行是这个仓库存在的理由，后三行是它能在真机器上跑起来、而不只是演示的原因。

## 安装

NX 本身既不安装也不修改。`install.ps1` 建一个给 sidecar 用的 venv、取回 pinned 技能、并做好 junction。

```powershell
npm install -g dsh-nx       # 把 dsh-nx 放进 PATH
dsh-nx install              # [1/5] python  [2/5] venv-nx  [3/5] 技能  [4/5] NX_HOME  [5/5] junction
dsh-nx doctor               # 只读；缺东西时退出码 1
```

想读代码或改代码，就从仓库装：

```powershell
git clone https://github.com/27painter/dsh-nx
cd dsh-nx
npm install -g .
dsh-nx install
```

`dsh-nx install` 是对 `install.ps1` 的薄包装；想直接看脚本输出就跑脚本：

```powershell
.\install.ps1
.\install.ps1 -BaseDir "E:\cad"             # 换位置（venv 已存在会复用）
.\install.ps1 -Check                        # 只读；缺东西时退出码 1
```

npm 上这个包装的是 CLI 和安装器，不是预编译好的 NX sidecar——第一次 `dsh-nx install` 仍然要建 venv、取回 pinned 技能。

### 开始之前

- **不需要先打开 NX，打开也没用。** 每条路都是通过 `run_journal.exe` 自己起一个批处理 NX；你已经打开
  的那个窗口驱动不了，因为 NXOpen 跑在进程内。那个窗口不会被复用，也不会被看见。
  这和 [`dsh-sw-cad`](https://github.com/27painter/dsh-sw-cad) 恰好相反——它走 COM 驱动 AutoCAD 与
  SolidWorks，所以**确实**希望那两个应用已经开着。
- `NX_HOME` 要指向你想用的那份安装——`dsh-nx doctor` 会打印它选了哪个、依据是什么。
- **一个空闲的许可席位。** 批处理 NX 跑多久就占多久。已经开着的 NX 窗口是否也占席位取决于你的许可
  类型；如果运行停在 `failed to initialize UFUN 948792`，先把它关掉重试，再怀疑别的地方。
- **一个可写的 workdir**（`-w`），因为默认是 journal 所在目录——当插件是从 profile junction 加载时，
  那个目录是只读的。

### 真正说明问题的那一步

一个立方体、一个体积、一个判定。这条命令打出 `OK`，就说明 NXOpen 在这台机器上真的做出了几何——
后面所有说法都建立在这件事上：

```powershell
dsh-nx run-journal examples\quickcheck.py --expect QUICKCHECK_OK -w D:\nx-work
```

```
CUBE_EDGE=50.0
VOLUME=125000.000
QUICKCHECK_OK
[dsh-nx] OK  10.8s
```

它建一个 50 mm 的方块，向 `MeasureManager` 要体积，数字不是 125000 mm³ 就判失败。冷启动约 20 秒
（要等 NX 起来），热启动 11 秒。`examples/smoke.py` 是同一件事但不要几何，只想确认 NX 能不能起时用它。

到这里**技能**就能用了。要用 **MCP 工具**，还得做下面的插件行。

### 插件行

装入插件后跑一条 `setup` 即可把 venv、技能、补丁与 junction 一次配齐：

```powershell
dsh plugin --profile desktop add dsh-nx
dsh-nx setup
dsh-nx doctor
```

手工联调步骤（从本地仓库 `link:` 加载时使用）：`dsh plugin --profile desktop add link:<路径>`，然后在
`dependencies` 里加 `"dsh-nx": "link:D:/path/to/dsh-nx"`，在 `dsh.profile.bundles` 里加 `"dsh-nx"`。
**不再需要往 `node_modules` 里补 junction**：`lib/mcp-client.mjs` 会从 `DSH_INSTALL_DIR` 取宿主那份
`@deepseek-ai/dsh-mcp-client`（打包桌面版在 `app.asar` 内），本地副本只有 `>= 0.3.0-rc.1` 才会被采用。

两个上游的原始手工安装步骤（仅用于排错对照）归档在 [`docs/upstream-install.md`](docs/upstream-install.md)。

### Codex 与 Antigravity 插件

`dsh-nx` 现已内置 **Codex**（`.codex-plugin/plugin.json`、`.mcp.json`、`hooks/hooks.json`、
`.agents/plugins/marketplace.json`）与 **Antigravity**（`.antigravity-plugin/plugin.json`、`mcp_config.json`、
根目录 `hooks.json`、`scripts/antigravity-preflight.mjs`）插件壳，均通过 `dsh-nx serve --ensure-bridge`
暴露 16 个 `nx_*` 工具：

- **首次连接会冷启动批处理 NX 桥（约 60 秒）**（Codex 配 `startup_timeout_sec: 300`，Antigravity 配
  `timeoutSeconds: 600`），第二次连接起直接复用常驻桥。
- **SessionStart 预检**：Codex 跑 `dsh-nx doctor --plugin --soft`；Antigravity 跑
  `node ./scripts/antigravity-preflight.mjs`（环境完整时静默输出 `{"injectSteps":[]}`，缺件时注入提示并始终 exit `0`）。
- **Antigravity 说明**：Antigravity 只读 `mcp_config.json` 与根目录 `hooks.json`（会忽略 `.mcp.json`）；
  由于仓库同时含 Codex 清单，校验请跑非严格的 `agy plugin validate ./`。
- **不要预先打开 NX 窗口**：`serve --ensure-bridge` 会自己起批处理 NX 会话。

## 状态

下面所有内容都以这张表为前提。

| | 状态 |
|---|---|
| NX 2406（2406.1700，CPython 3.10） | **基准版本。** 16 个工具、技能、`run-journal`，以及四个示例全部端到端跑过 |
| NX 2506 / 2512（CPython 3.12） | **已在 NX 2512.1700（CPython 3.12.11）验证**：`examples/a_model.py` 端到端跑通（`bodies=1`、`VOLUME=76223.097 mm³`、`MODEL_DONE`，见 [#1](https://github.com/27painter/dsh-nx/issues/1)）；探测将 3.12 标为 `verified` |
| NX 12（12.0.0.27，CPython 3.6.1） | 16 个工具、技能、`run-journal` 在真实零件上跑过；示例没有在这里重跑 |
| NX 2306（2306.1700，CPython 3.10.9） | 仅验证批处理。设置 `NX_HOME` 后运行 `node test/nx-roundtrip.mjs`，成功创建并重新打开边长 50 mm 的立方体（1 个实体，125000 mm³），并识别出 Journal 未捕获的异常。未测试 MCP 工具。 |
| 16 个 MCP 工具 | 只覆盖建模与导出——**不含 Drafting**：没有视图投影、没有尺寸、没有标题栏、没有 GB 图框、没有 PDF |
| 驱动你已经打开的那个 NX 窗口 | **做不到**，这是 NXOpen 的进程模型决定的 |
| npm 上的包 | 已发布——`npm install -g dsh-nx` 给的是 CLI 和安装器；NX sidecar 仍要在第一次运行时本地构建 |

要从 NX 出图，无论走哪条路都落在 journal 上——工具做不了，这份 README 也不假装它能。

## 为什么需要它

两条硬约束决定了这里每个设计：

**NXOpen 跑在 NX 里面。** 没有 COM 服务器，没有进程外句柄，agent 没有任何办法挂到你打开的那个 NX
上。可选的路只有两条：「自己起一个批处理 NX」或「把 journal 拷进去手工跑」。这里每条路都走第一条，
这也是常驻桥活着时 NX 被占用的原因。

**NX 各版本不共用一个 Python。** 2406 内嵌 3.10，2506 与 2512 是 3.12，而仍在服役的 12 是 3.6.1。只按最新
的那个写，最老的就彻底没有自动化路径——上游桥正是这个状态。这里的移植按 3.6.1 写、向后打垫片，
所以 2406、2506 与 2512 跑的是同一套代码、垫片自动失效，NX 12 也能跑。

## 箱子里有什么

| 路径 | 行数 | 是什么 |
|---|---|---|
| `nxsrc/` | 3,030（30 个文件） | 跑在 NX **内部**的桥——移植版，见[建立在什么之上](#建立在什么之上) |
| `nxsrc/nx_mcp/nx_bridge.py` + `bridge.py` | 766 + 872 | 移植后的核心：会话、回环 JSON-RPC、16 个工具实现 |
| `lib/run-journal.mjs` | 408 | 执行器：解析 NX、运行、判定、杀进程 |
| `lib/probe.py` | 243 | 找出机器上每一份 NX，并标出各自能干什么 |
| `bin/dsh-nx.mjs` | — | `setup` / `install` / `doctor` / `where` / `serve` / `run-journal` / `verify` / `deliver` / `mode` / `bridge-start` / `bridge-stop` / `version` |
| `lib/capture.mjs` | 74 | 用文件描述符而不是管道跑子进程 |
| `lib/nx-root.mjs` + `lib/paths.mjs` | 77 + 71 | 「用哪个 NX」只有一处实现，以及布局默认值 |
| `install.ps1` + `patches/nxopen-journal/` | — | venv、pinned 技能、幂等版本适配补丁、junction、`NX_HOME` |
| `.codex-plugin/` + `.antigravity-plugin/` + `scripts/` | — | Codex 与 Antigravity 插件清单、`mcp_config.json`/`.mcp.json`、SessionStart 预检钩子与 `assets/` 图标 |
| `lib/verify_journal.py` + `lib/verify.mjs` | 205 + 227 | 在 NX 里打开 `.prt`，报体数、面数、体积、质量、包围盒；`verify` 拿它和 `--expect-*` 比 |
| `lib/deliver.mjs` + `lib/deliver-upstream.mjs` | — | 薄壳委托钉死版本的 `cad-deliver-mcp==1.7.1` 检查 STEP/PDF/DXF/DWG/模型存在性/review 报告，并合并 NX 独有的 STL 几何检查（`stl.*`） |
| `lib/standards.json` | — | **零件属性**半交付取值表，供 `verify --profile half` 核对（镜像自 PyPI `cad-deliver-mcp==1.7.1` 的 `src/cad_deliver/standards.json`，版本钉死在 `lib/upstream.json`） |
| `lib/mode.mjs` | — | 解析目录级 `.dsh-nx-mode`、全局 `~/.dsh/nx.json` 与 `--profile` 优先级，并输出 `profile_source` |
| `examples/` | 4 个 journal | 体积自检、冒烟、零件、以及这个零件的 GB A3 工程图 |

`bin/`、`lib/`、`install.ps1` 共 14 个自有源码文件（不计 `nxsrc/` 移植层与 `test/`）。

## 三条入口

| 路线 | 机制 | 什么时候用 |
|---|---|---|
| **技能**（默认） | agent 写 NXOpen Python，`run-journal` 执行 | 凡是需要 agent 现写的：建模、工程图、有限元、运动仿真 |
| **`run-journal`** | 一个 journal 进，一个判定出 | 手上已经有 journal，只想知道成没成 |
| **16 个 MCP 工具**（opt-in） | 对着常驻批处理 NX 的类型化调用 | 同一个零件上要调很多次小工具，冷启动那 60 秒不划算 |

技能默认开，因为它不占 NX。工具默认关，因为启动 dsh 不该等一个 CAD 应用。

```
  agent ──写──▶ journal.py ──run-journal──▶ run_journal.exe ──▶ 批处理 NX ──▶ .prt / .pdf / .stp
                    │                            │
                    │                            └── 判定来自日志，不是退出码
                    └── 先过 check_journal.py（3.6 子集，任何版本都能跑）

  agent ──nx_* 工具──▶ dsh-nx 插件 ──stdio──▶ sidecar（venv-nx）──回环──▶ 批处理 NX
```

## 上下文成本

工具 schema 在第一次请求前就要占用上下文，按 `tools/list` 线上 JSON 响应计量（`cl100k_base` 分词）：

| 配置 | 工具数 | 线上字节 | token |
|---|---:|---:|---:|
| 默认（未设 `NX_ENABLE_MCP`） | 0 | 0 B | **0** |
| 开启工具（`NX_ENABLE_MCP=1`，改前带 `outputSchema`） | 16 | 14,524 B | 3,364 |
| 开启工具（`NX_ENABLE_MCP=1`，当前） | 16 | 5,292 B | **1,216**（−64%） |

两项刻意取舍：

- **默认实际付 0。** 未设置 `NX_ENABLE_MCP=1` 时不注册 MCP 行，走技能或 `run-journal` 路线的用户不会为工具
  schema 付费。
- **不上 discovery 模式（`search_tools` / `call_tool`）。** 目前只有 16 个工具，套一层 discovery 会多一次往返
  和一层失败点，收益仅 ~500–700 token；工具数超过 30 再议。

`node test/serve-handshake.mjs`（无需 NX 即可在 CI 运行）负责守住这 16 个工具名、零 `outputSchema` 以及线上
字节/token 预算。

## 示例

| journal | 证明什么 | 成功 token |
|---|---|---|
| `examples/quickcheck.py` | NXOpen 真的做出了几何：50 mm 方块，量出 125000 mm³ | `QUICKCHECK_OK` |
| `examples/smoke.py` | 这台机器能不能跑 journal | `SMOKE_OK` |
| `examples/a_model.py` | 一个完整零件——凸台、通孔、键槽、台阶腔、孔——每步体数断言 | `MODEL_DONE` |
| `examples/b_drawing.py` | 这个零件的 GB A3 工程图：2:1 三视图、12 个尺寸、图框标题栏、PDF | `DRAWING_PRODUCTS_OK` |

```powershell
dsh-nx run-journal examples\quickcheck.py --expect QUICKCHECK_OK -w D:\nx-work
dsh-nx run-journal examples\a_model.py --expect MODEL_DONE -w D:\nx-work
dsh-nx run-journal examples\b_drawing.py --expect DRAWING_PRODUCTS_OK -w D:\nx-work --allow-traceback
```

每个示例需要什么——许可席位、可写 workdir、出图那个还要上一步的零件——写在
[`examples/README.md`](examples/README.md)。

## `run-journal`

```powershell
dsh-nx run-journal .\part.py                       # workdir 默认是 journal 所在目录
dsh-nx run-journal .\part.py -w .\build -t 900     # 指定 workdir（也可用 --workdir / --cwd）和超时（默认 600 秒）
dsh-nx run-journal .\part.py --expect DRAWING_OK   # 要求输出里出现某个 token
dsh-nx run-journal .\part.py --allow-traceback     # journal 会捕获并记录异常
dsh-nx run-journal .\part.py --log run1.log        # 换个日志文件
dsh-nx run-journal .\part.py --json                # 机器可读的判定
dsh-nx run-journal .\part.py --no-kill             # 超时不杀，保留现场
dsh-nx run-journal .\part.py --kill-grace 5        # 进程树有几秒可以死（默认 2）
dsh-nx run-journal .\part.py --print-command       # 只打印命令和环境，不跑
```

**为什么判定不是退出码。** `run_journal.exe` 对一个自己接住异常的 journal 返回 `0`，对干净结束返回
`0xC0000409`。这两个数字都不是调用方想要的，所以由日志来判：

| 信号 | 判定 |
|---|---|
| `General Fault Exception`、`failed to initialize UFUN`、`FATAL ERROR`、`_FAIL`、`BRIDGE_FAIL` | fail |
| 有 traceback **且** 非干净退出 | `uncaught exception (exit N)` —— `--allow-traceback` **不豁免** |
| 有 traceback **且** 干净退出 | 默认 fail；加 `--allow-traceback` 降为 warning |
| `--expect TOKEN` 没出现 | fail |
| 退出码既不是 `0` 也不是 `0xC0000409` | fail（除非上面已经判了） |

退出码是用来区分「崩了」和「健壮脚本」的：每步 try/except 记日志继续跑的 journal 照样干净结束，而
停在异常上的那个不会。

**超时时**对子进程树跑 `taskkill /T /F`——NX 会派生子进程，只杀 shell 会把 `ugraf.exe` 留在那里占着
许可——等 `--kill-grace` 秒后复查 pid。JSON 里有 `killed` 和 `kill_ok`。

**日志是追加的，且只判本次写入的字节**，所以上一次失败会留在盘上，但不会决定下一次的结论。

## 和外部库怎么配合

`dsh-nx` **不驱动**闭源第三方标准件插件（这类插件通常绑定 GUI、账号登录与 NX 主版本，且无法随 MIT 仓库分发）。标准件和通用件优先使用外部来源落盘，agent 负责非标件建模、装配与交付核验：

| 环节 | 谁来做 |
|---|---|
| 标准件 / 通用件（螺栓、螺母、垫圈、销、型材等） | 优先用外部来源生成或提供落盘 `.prt`（NX 自带重用库、用户自建 `.prt` 库、第三方标准件工具） |
| 非标件 | agent 用 `dsh-nx`（journal 或 16 个 MCP 工具）建模 |
| 装配 | agent 用 journal 的 `ComponentAssembly.AddComponent`（见 `references/assembly.md` §A.1）把落盘 `.prt` 装进装配体 |
| 收尾 | `dsh-nx verify <件>.prt` 读回几何 + `dsh-nx deliver <目录>` 检查导出产物 |

**用法约定**：标准件优先用外部来源。用户只给了规格（如“M10×30 螺栓”）而本机没有现成件时，**先问用户有没有现成件或库目录，不要从头画**。这条纪律已通过 `patches/nxopen-journal/apply_patches.py` 写入技能 `SKILL.md`（`nxopen-external-library`）。

**NX 自带重用库清单（本机 NX 2406 实测）**：位于 `%NX_HOME%\NXPARTS\Reuse Library\Reuse Examples\Standard Parts\`（GB 8 / DIN 9 / JIS 15 / ANSI Inch 8 / ANSI Metric 4 / UNI 5），其中 GB 下有 Bolt / Nut / Pin / Profile / Washer 共 8 个 `.prt`（每个配 `.krx` 与 `.bmp`）。注意目录名就是 **`Reuse Examples`——这是西门子随安装分发的示例库，覆盖面窄（没有轴承、键等）**，缺件时应照实告诉用户“库里没有”，由用户自建 `.prt` 目录或第三方工具补齐。

**交付边界**：`dsh-nx verify <件>.prt` 能实测外部库件的体数、面数、边数、体积、质量与包围盒，但**不得声称国标身份已验证**；`verify --profile half` 若因内置材料（如 `NX_Material=Steel`）不是 `lib/standards.json` 牌号或缺少 `Ra` 判 FAIL，照实报给用户（补齐牌号/`Ra` 后重跑，或接受 FAIL），这是属性口径不同，不是故障。详见 [`docs/delivery.md`](docs/delivery.md#外部库件标准件--重用库-prt的检查边界)。

## 交付检查

`run-journal` 回答的是「journal 跑完了没有」。还有两个命令回答下一个问题。

**`verify` —— 把零件读回来。** `.prt` 是二进制，只有 NX 能读，所以读取发生在 NX 内部：一段小 journal
打开文件、量一遍、打一行 JSON，`verify` 拿它和你给的值比。

```powershell
dsh-nx verify part.prt --expect-volume 76223 --tol 0.5
dsh-nx verify part.prt --expect-bbox 101x50x32 --expect-bodies 1
```

```
sw测试  bodies 1, faces 19, edges 47
  volume 76223.097 mm³   mass 0.596876 kg
  bbox   101.00 x 50.00 x 32.00 mm
  ok   volume     76223.097 mm³
  ok   bodies     1
OK  11.4s  -> part.verify.json
```

这是 NX 2406 上的真实零件，11.4 秒（含 NX 自己的启动）。`verify` 会写 `<零件名>.verify.json`：实测值、
期望值、以及差在哪。

**`deliver` —— 查其他产物。** 不需要 NX：把 STEP、PDF（PyMuPDF）、DXF（`ezdxf`）、DWG、原生模型存在性、
review 报告和 GB 规则（`LEGACY_COMPAT` / `GB_T_TIER1` / `GEOMETRY_ONLY`）委托给钉死版本的
`cad-deliver-mcp==1.7.1`（按 `NX_DELIVER_PYTHON` → `venv-solidworks` → `venv-nx` → `python` 顺序找解释器），
并把 NX 独有的 STL 检查（`stl.parsed`、`stl.triangles`、`stl.bbox`）合并进 `delivery.json`。
未装 `cad-deliver-mcp` 时**绝不静默降级**，写出 `verdict: "unknown"`（`cad_deliver.imported`）并以
exit `2` 退出。完整检查项、退出码以及与 `cad-deliver-mcp` / `dsh-sw-cad` 的对照见 [`docs/delivery.md`](docs/delivery.md)。

```powershell
dsh-nx deliver D:\nx-work --require pdf,step,stl
```

```
pdf     sw_test.pdf  48236 B
  ok   pdf.pages             1 page(s)
  ok   pdf.sheet             297 x 420 mm (A3)
  ok   pdf.text              412 characters of extractable text
stl     sw_test.stl  67284 B
  ok   stl.parsed            binary STL
  ok   stl.triangles         1344 triangle(s)
  ok   stl.bbox              bounding box 101.00 x 50.00 x 32.00
model   sw_test.prt  204099 B
  warn model.unchecked       geometry not verified: reading a native part needs the application
profile: normal
verdict: pass  (0 failure(s), 1 warning(s), 0 blocked)  -> D:\nx-work\delivery.json
```

退出码：`0`（`pass`）、`1`（`fail`）、`2`（`unknown`——缺 `cad-deliver-mcp`、缺 `ezdxf`/`PyMuPDF`
或缺 DWG 转换器，**绝不**报成 `pass`）、`3`（用法/路径错误，含非法或冲突的 `.dsh-nx-mode`，不写 `delivery.json`）。`verify` 与 `mode` 对非法 `--profile` 或 `.dsh-nx-mode` 退出 `2`。

**两种模式（零件 `half` 与图纸 `half` 区分）。** `normal`（默认）查文件本身；**`half`** 因命令而异：
- **零件级 `half`（`dsh-nx verify --profile half`）**：在 NX 内读取 **`.prt` 零件部件属性与命名表达式**，
  对照 `lib/standards.json` 查材料（没赋材料报 `NX_MaterialMissingAssignments=TRUE`）、配合和 `Ra`。
- **图纸级 `half`（`dsh-nx deliver --profile half` 与 `dsh-sw-cad deliver --profile half`）**：委托
  `cad-deliver-mcp --profile half` 从 **DXF/DWG 图纸文字层**核对材料、配合与 `Ra`（并提醒 `.prt` 属性核对需跑 `dsh-nx verify --profile half`）。

```powershell
# 推荐：按目录绑定交付模式（写入输出目录，不影响其他任务）
Set-Content -Path "<输出目录>\.dsh-nx-mode" -Value half

dsh-nx mode half      # 设全局默认值（写入 ~/.dsh/nx.json，含 profileSetAt）
dsh-nx mode           # 显示生效值、来源与设置时间
```

优先级：`--profile` > `<目录>/.dsh-nx-mode`（单行 `normal` 或 `half`，非法值直接报错不猜）> `~/.dsh/nx.json` > `normal`。`dsh-nx mode` 无参仅检查当前工作目录的 `.dsh-nx-mode`（在交付目录里跑才看得到目录绑定），输出三种格式：`half (source: dir, <路径>)`、`half (source: config, set <UTC ISO>)` 或 `normal (source: default)`。

模式按任务定一次，不按零件问。`verify.json` / `delivery.json` 会写 `profile`、`profile_source`（`"flag"` / `"dir"` / `"config"` / `"default"`）和仍未检查的项：**无论是零件级还是图纸级半交付的 pass 都不是全合规**。技能已内置该纪律（`nxopen-delivery-gate`：退出码 `2` = `unknown`，不得当 `pass` 汇报）。

它不查：公差选得对不对（只查是不是取自表里）、材料是否合适、审签、尺寸链闭合。

## 出问题的时候

这些都是在这台机器上真遇到过的，按症状查：

| 症状 | 真正的原因 | 怎么办 |
|---|---|---|
| `NX_HOME` 明明对，`doctor` 却说 `nx not found` | 沙箱读不到安装目录，解释器探测根本没跑起来 | 看它下面那行，那里写了原因；把下面的路径加进白名单 |
| 运行停在 `failed to initialize UFUN 948792` | NX 够不到许可或配置目录 | 白名单 `C:\ProgramData\Siemens` 和 `%LOCALAPPDATA%\Siemens\NX<release>`，或设 `UGII_USER_PROFILE_DIR` |
| 判定因为 traceback 失败，但 journal 其实跑完了 | 分步 try/except 的 journal 本来就会记 traceback | 加 `--allow-traceback`，或用 `--expect` 把关 |
| `tools/list` 什么都没有 | 桥是在 MCP 握手期间才起的，而握手先超时了 | 先 `dsh-nx bridge-start`，**再**启动 dsh |
| 插件加载报 `ERR_MODULE_NOT_FOUND` | 解析器没找到 `>= 0.3.0-rc.1` 的 `@deepseek-ai/dsh-mcp-client`，报错里会列出试过的每一条路径 | 在 dsh 里跑（它读 `DSH_INSTALL_DIR`）、在本包内装 `>= 0.3.0-rc.1`，或用 `DSH_MCP_CLIENT_PATH` 指定一份 |
| `doctor` 点名了磁盘上另一份副本 | 工作区和已安装副本是两处 | 更新它点名的那份 |
| 日志只有 100 字节，但 journal 干了不少活 | NX 在非控制台环境下缓冲 stdout | 用 `--expect` 判定，或看 journal 自己写的文件日志 |
| 超时之后 `ugraf.exe` 还在 | 早先的版本只杀 shell | 当前版本杀整棵树；`--no-kill` 是显式选择，不是默认 |

## 建立在什么之上

两个上游。哪些是「用」，哪些是「重写」，这里划清楚。

**桥 —— [`DreamEnding/NX_MCP`](https://github.com/DreamEnding/NX_MCP) 的 `4a7c8811`，MIT。**
上游要求 Python 3.10+，提供 C# GUI 桥和 Python 批处理桥两个。这里只留 Python 那个，因为 C# 桥要按
NX 12 的程序集重编，而加载未签名 DLL 需要 NX Open .NET 作者许可。五个模块——`bridge_journal.py`、
`nx_bridge.py`、`bridge.py`、`runtime.py`、`workspace.py`，共 1,785 行——被移植到 3.6.1：

- 去掉 `from __future__ import annotations`，再用**按 AST 偏移的改写工具把 256 条注解逐条加引号**，
  让它们永不被求值（`str | None`、`dict[str, int]` 是 3.10/3.9 语法）。正则会把注释和排版一起吃掉，
  这个不会。
- 给 3.6 补了一个 `dataclasses` 替身，且**在 3.7+ 上是直通**——Pydantic 会检查 `__dataclass_fields__`，
  只模仿 dataclass 的东西会被它拒掉。
- `str.isascii()`、`Path.unlink(missing_ok=True)` 和 walrus 运算符逐处替换。这三处都是**跑工具跑出来
  的**，读代码一处也看不出来。
- 拉伸那一段重写：上游的 `CreateRuleCurveFeature([sketch], Null)` 在 12 和 2406 上都报 NX 错误
  650004，现在按顺序试四种建截面的组合并记录是哪一步失败。失败会指出具体那一步，而不是丢回一句
  "Bridge execution failed"。

每一处改动的证据都记在 [`nxsrc/PORT-NOTES.md`](nxsrc/PORT-NOTES.md)。

**技能 —— [`EVOL233awa/nxopen-journal`](https://github.com/EVOL233awa/nxopen-journal) 的
`4b77d88`（v1.3.0），MIT。** 作者是另一个人，不是这个账号。安装时以 zip 取回并 junction 进来；
不 vendor，所以你拿到的是上游代码，著作权也归他们。由于上游原本只面向 NX 12，`install.ps1` 在解压后会
立刻执行 [`patches/nxopen-journal/apply_patches.py`](patches/nxopen-journal/apply_patches.py) 的六项幂等补丁
（`SKILL.md` 按版本列出 3.6.1 / 3.10 / 3.12、外部库优先纪律与交付门禁纪律、`scripts/check_journal.py` 支持 `--python-version` 与
`--print-python`、`agents/openai.yaml` 更新适用版本、`verify_check_rules.py` 增加 3.10 版本门控自测），
并由 `dsh-nx doctor` 实时校验补丁是否漂移。

**其余部分**——执行器、探测、安装器、MCP 行、示例——都是本仓库写的。同样的划分（带 commit 与许可证
路径）也写在 [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md)。

## 验证方式

| | NX 2406.1700 | NX 12.0.0.27 |
|---|---|---|
| 五个 in-NX 模块能导入 | 3.10 | 3.6.1 |
| 桥能起、`nx_status` 有回应 | `connected: true`，`v2406` | `connected: true`，`v12` |
| 16 个工具 | 全过 | 全过 |
| `examples/quickcheck.py` | 125000 mm³，冷 21.6 秒、热 10.8 秒 | — |
| `examples/a_model.py` | 通过，写出 `.prt` | — |
| `examples/b_drawing.py` | 17.9 秒；`.prt` 204 KB、`.pdf` 48 KB、`.stl` 67 KB | — |

判定逻辑在 2406 上对着四个 journal 验过。每一个都必须让同一条代码路径给出不同的答案，否则这套逻辑
等于没做事：

| journal | 期望 | 实际 |
|---|---|---|
| `examples/smoke.py` | ok | ok，10.1 秒，退出码 `0xC0000409` 按干净处理 |
| 故意抛异常 | fail | `uncaught exception (exit 1)` |
| 接住异常但跑完 | 先 fail，后 ok | 默认是 fail 原因；加 `--allow-traceback` 变 warning |
| `sleep` 超过 `--timeout 5` | fail | `timeout … killed 4 process(es)`，7.2 秒返回 |

`verify` 和 `deliver` 是对着真实零件和它的导出物验的，不只有构造样例：

| 动作 | 期望 | 实际 |
|---|---|---|
| `verify` 跑 `sw测试.prt`（2406） | 量出来 | 1 体、19 面、47 边、76223.097 mm³、0.596876 kg、包围盒 101 × 50 × 32，11.4 秒 |
| `verify --expect-volume 76223 --expect-bbox 101x50x32 --expect-bodies 1 --tol 0.5` | 通过 | 通过 |
| `verify --expect-volume 125000 --expect-bodies 2` | 失败 | 失败，两项都点名 |
| `deliver` 跑同一个目录 | 读导出物 | PDF 297 × 420 mm（A3）且有字体对象；STL 1,344 个三角形、包围盒 101 × 50 × 32 |
| `verify --profile half`（零件级）跑那个零件 | 失败 | 失败：`NX_MaterialMissingAssignments=TRUE`，零件上没有 Ra |

STL 的包围盒和 `verify` 的包围盒是两段完全不同的代码算的——两边都是 101 × 50 × 32，这是没有第三方工具时
最便宜的一次交叉验证。

复跑第一条：

```powershell
dsh-nx run-journal examples\smoke.py --expect SMOKE_OK --json
```

CI 不需要 NX：移植后的源码按 3.6 / 3.10 / 3.12 三套语法解析；五个 in-NX 模块能导入并建出 dataclass；
探测对每种解释器的假安装都能报出正确的支持档位。

## 版本

### 1.7.1

钉版 `cad-deliver-mcp` 由 `1.2.0` 升至 `1.7.1`（PyPI 上 `1.2.0` 之后的下一版）：同步更新 `lib/upstream.json`（`validated: "2027-01-02"`）、`lib/deliver-upstream.mjs` 回退值、`lib/standards.json` 元数据、`docs/delivery.md`、`docs/upstream-install.md`、两份 README，以及 `test/deliver.test.mjs`、`test/antigravity-plugin.test.mjs`、`test/install-probe.ps1` 中的版本断言。委托契约（`--profile` / `--out` / `--quiet` 与 `verdict` / `checks` / `rules` / `not_checked` 字段）未变；`lib/standards.json` 键值未动（上游该文件自 `1.2.0` 起未改动）。

### 1.7.0

钉版 `cad-deliver-mcp` 升至 `1.2.0`，补齐 `SECURITY.md` 与 `.gitattributes`；技能新增外部库优先（`nxopen-external-library`）与交付门禁（`nxopen-delivery-gate`）两条补丁并配静态断言；新增目录级 `.dsh-nx-mode`、`profile_source` 来源追溯与新版 `dsh-nx mode` 输出格式，并统一非法/冲突模式配置与参数错误的退出码（`deliver` 退出 `3`，`verify`/`mode` 退出 `2`）。

<details>
<summary>更早版本</summary>

- **1.6.2** — 适配 DeepSeek Harness 0.4.0-rc.1：将 `engines.dsh` 与 `peerDependencies["@deepseek-ai/dsh-mcp-client"]` 放宽至 `>=0.2.0-rc.1 <0.5.0-0`，`devDependencies["@deepseek-ai/dsh-mcp-client"]` 升至 `^0.4.0-rc.1`，`lib/mcp-client.mjs` 的 `MIN_HOST` 保持 `0.3.0-rc.1`（兼顾 0.3 与 0.4 宿主）。无运行时代码改动。

- **1.6.1** — 适配 DeepSeek Harness 0.3：将 `peerDependencies["@deepseek-ai/dsh-mcp-client"]` 放宽至 `>=0.2.0-rc.1 <0.4.0-0` 并补齐同区间 `engines.dsh`；重写 `lib/mcp-client.mjs`，优先解析运行中宿主自带的副本（`DSH_INSTALL_DIR`，含打包桌面版 `app.asar` 内副本）而不再裸 import，不再需要 `node_modules` junction 变通方案。
- **1.6.0** — 新增 Codex 与 Antigravity 插件壳（`.codex-plugin/`、`.antigravity-plugin/`、`.mcp.json`、`mcp_config.json`、`SessionStart` 预检钩子与图标），新增 `dsh-nx serve --ensure-bridge` 按需拉起批处理 NX 桥，以及 `doctor --plugin [--host ...] [--soft]`。
- **1.5.0** — 为上游 `EVOL233awa/nxopen-journal` 技能增加幂等安装补丁与漂移检测（`patches/nxopen-journal/apply_patches.py`），新增一键 `dsh-nx setup`、未开启 `NX_ENABLE_MCP=1` 时的缺件提示、`docs/upstream-install.md`，以及 `verify`/`mode`/补丁单测与 CI 门禁。
- **1.4.2** — 去除 MCP 工具 `outputSchema` 冗余（常驻 token 下降 64% 至 1,216）、加入 `serve-handshake` CI 门禁，并修正安装脚本与技能文档（用 `-Check` 替代不存在的 `-Force`）。
- **1.4.1** — 修复 `1.4.0` 损坏构建（清理 6 个文件中的 19 处合并冲突标记，恢复 `cadDeliver` 钉版与 `--profile` 处理、对齐安装器测试），并加入 `test/no-conflicts.test.mjs` 与 `preversion`/`prepublishOnly` 测试钩子。
- **1.4.0** — 已废弃（包含未解决的合并冲突标记），请使用 `1.4.1` 及以上版本；其计划改动（三态 `deliver` 委托钉版 `cad-deliver-mcp==1.0.1` + NX STL 检查与零件/图纸 `half` 区分）已完整落地于 `1.4.1`。
- **1.3.1** — 修复 Windows PowerShell 5.1 下 `install.ps1` 首次安装中断（引入 `Invoke-NativeQuiet`），完成 NX 2512 / CPython 3.12 验证（`probe.py` 标记 3.12 为 `verified`），为 `run-journal` 增加 `--cwd` 别名与拼写建议，并补齐 PS 5.1 回归测试。
- **1.3.0** — 新增 `dsh-nx verify`（在批处理 NX 内读回 `.prt` 实体、面、边、体积、质量与包围盒）、`dsh-nx deliver` 以及 `dsh-nx mode normal|half` 与 `lib/standards.json`。

</details>

## 许可证

MIT，Copyright (c) 2026 27painter —— 见 [LICENSE](LICENSE)。两个上游，一个 vendor、一个安装时拉取；
各自是什么、改了什么，记在 [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md)。
