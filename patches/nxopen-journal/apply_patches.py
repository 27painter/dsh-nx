#!/usr/bin/env python
"""Apply the dsh-nx skill patches to EVOL233awa/nxopen-journal.

The upstream skill (pinned at 4b77d88 / v1.3.0) was authored for Siemens NX 12
(CPython 3.6.1). dsh-nx applies six idempotent patches across four files after
install:
  - SKILL.md (nxopen-skill-md): list the embedded interpreter per NX release and --python-version
  - SKILL.md (nxopen-external-library): prefer external libraries for standard parts
  - SKILL.md (nxopen-delivery-gate): enforce verify/deliver gate and unknown!=pass discipline
  - scripts/check_journal.py: add --python-version, --print-python, and version-gated traps
  - agents/openai.yaml: update release scope (12 / 2406 / 2506)
  - scripts/tests/verify_check_rules.py: add version-gating selftest for 3.10

Exit codes:
  Default (apply): 0 when all patches are present/applied; 1 on missing/drifted.
  --check        : 0 when all patches are already applied; 1 if pending/missing/drifted.
"""
import argparse
import json
import sys
from pathlib import Path

# Ensure non-ASCII/emoji characters in drifted anchors (e.g. "⚠") never crash
# Windows GBK/cp936 consoles when stdout/stderr are piped.
for _stream in (sys.stdout, sys.stderr):
    try:
        _stream.reconfigure(encoding="utf-8", errors="replace")
    except Exception:
        pass

SKILL_MD_PATCH = {
    "id": "nxopen-skill-md",
    "title": "SKILL.md: document embedded Python per NX release and --python-version",
    "target": "SKILL.md",
    "marker": "journal 解释器随 NX 版本变化",
    "edits": [
        (
            "name: nxopen-journal\n"
            "description: 生成、检查并批处理回放 Siemens NX 12 的 NXOpen Python journal 脚本（NX 安装根用环境变量 NX_HOME 指定），"
            "覆盖三维建模、装配、Drafting 工程图、Advanced Simulation 有限元与 NX Motion 运动仿真自动化。"
            "用于“用 UG 建模/出三视图/做有限元分析/做运动仿真”或“写 NXOpen 脚本”类请求；"
            "触发词包括 NXOpen、journal、UG 脚本、NX 二次开发、自动建模、Drafting、NX Nastran、运动仿真、NX Motion、run_journal；"
            "英文触发词（English triggers）：Siemens NX automation, NXOpen Python journal, NX journal scripting, "
            "NX 12 automation, UG NX API, NX modeling, NX drafting, NX Nastran FEA, NX Motion simulation, run_journal.exe.\n"
            "---\n",
            "name: nxopen-journal\n"
            "description: 生成、检查并批处理回放 Siemens NX（12 / 2406 / 2506）的 NXOpen Python journal 脚本（NX 安装根用环境变量 NX_HOME 指定），"
            "覆盖三维建模、装配、Drafting 工程图、Advanced Simulation 有限元与 NX Motion 运动仿真自动化。"
            "用于“用 UG 建模/出三视图/做有限元分析/做运动仿真”或“写 NXOpen 脚本”类请求；"
            "触发词包括 NXOpen、journal、UG 脚本、NX 二次开发、自动建模、Drafting、NX Nastran、运动仿真、NX Motion、run_journal；"
            "英文触发词（English triggers）：Siemens NX automation, NXOpen Python journal, NX journal scripting, "
            "NX 12 / 2406 / 2506 automation, UG NX API, NX modeling, NX drafting, NX Nastran FEA, NX Motion simulation, run_journal.exe.\n"
            "---\n",
        ),
        (
            "\n# NXOpen Journal 生成（NX 12）\n\n"
            "NX 自动化唯一入口是 NXOpen API。本技能生成可在 NX 12 回放的 Python journal，覆盖建模/装配/工程图/有限元/运动仿真。\n"
            "分层：本文件 = 会话与部件层（必读）；八个域文件按任务选读其一（§5 路由表）。\n",
            "\n# NXOpen Journal 生成（NX 12 / 2406 / 2506）\n\n"
            "NX 自动化唯一入口是 NXOpen API。本技能生成可在 NX 12 / 2406 / 2506 回放的 Python journal，覆盖建模/装配/工程图/有限元/运动仿真。\n"
            "分层：本文件 = 会话与部件层（必读）；八个域文件按任务选读其一（§5 路由表）。\n",
        ),
        (
            "\n⚠ **journal 解释器 = NX 12 内嵌 Python 3.6.1**：无 `math.dist`、`math.prod`、`math.isqrt`、f-string `=`、dict 合并运算符、`functools.cache`。"
            "`subprocess.run` 可用。宿主 3.12 预演通过不等于 NX 可跑，写完先过 `check_journal.py`。\n\n",
            "\n⚠ **journal 解释器随 NX 版本变化**：NX 12 = Python 3.6.1、NX 2406 = 3.10、NX 2506 = 3.12。"
            "`python scripts/check_journal.py --print-python` 读 `NX_HOME` 判定（看 `NXBIN\\python3NN.dll`，NX 12 在 `NXBIN\\python\\python36.dll`）。\n"
            "默认按 3.6 子集写：无 `math.dist`、`math.prod`、`math.isqrt`、f-string `=`、dict 合并运算符、`functools.cache`、`itertools.pairwise` —— "
            "该子集在三个版本上都能跑。确认解释器 ≥3.10 后可放开 3.8/3.9 API，检查时传 `--python-version 3.10`（或 `3.12`）。"
            "宿主预演通过不等于 NX 可跑，写完先过 `check_journal.py`。\n\n",
        ),
        (
            "\n- **NX 安装根 = 环境变量 `NX_HOME`，默认 `D:\\UG-NX12`**；换位置只设该变量。"
            "`run_journal_batch.bat` 解析不到 `run_journal.exe` 时打印 `ERROR: run_journal.exe not found under NX_HOME=...` 并以 2 退出。\n"
            "- NX 12.0.0.27；NXOpen .NET 程序集与 XML 文档在 `%NX_HOME%\\NXBIN\\managed\\`。\n",
            "\n- **NX 安装根 = 环境变量 `NX_HOME`**，`dsh-nx install` 按探测结果设置；未设时 `run_journal_batch.bat` 退回 `D:\\UG-NX12`。"
            "换位置只设该变量，解析不到 `run_journal.exe` 时打印 `ERROR: run_journal.exe not found under NX_HOME=...` 并以 2 退出。\n"
            "- 版本与内嵌解释器：NX 12.0.0.27 = 3.6.1、2406 = 3.10、2506 = 3.12；`check_journal.py --print-python` 读 `NXBIN` 下的 dll 判定。"
            "NXOpen .NET 程序集与 XML 文档在 `%NX_HOME%\\NXBIN\\managed\\`。\n",
        ),
        (
            "\n- NX12 全集：Acis/Catiav4/Catiav5/Proe/Step(203/214/242)/Iges/Dxfdwg/Asc/Virtuallab/Stl/Nxto2d；"
            "3dxml/cgr 不在支持列表，先转 STEP/Parasolid 再导入。\n",
            "\n- NX 12 的导入器全集：Acis/Catiav4/Catiav5/Proe/Step(203/214/242)/Iges/Dxfdwg/Asc/Virtuallab/Stl/Nxto2d；"
            "更高版本按上面的 `dir()` 枚举，不假设与 NX 12 相同。3dxml/cgr 不在 NX 12 支持列表，先转 STEP/Parasolid 再导入。\n",
        ),
        (
            "\n`DexManager` 在 NX12 没有 Parasolid 导出方法。\n\n",
            "\n`DexManager` 没有 Parasolid 导出方法，Parasolid 走下面的 `ufs.Ps.ExportData`。\n\n",
        ),
        (
            "4. 按域文件配方生成 journal（`main()`、Session、部件新建/打开、保存、日志与阶段断言）。\n"
            "5. `python scripts/check_journal.py <journal.py>` 静态检查。豁免标记：整文件探针写 `# check_journal: allow-probes`，单行负向对照写 `# check_journal: expected-raise`。\n",
            "4. 按域文件配方生成 journal（`main()`、Session、部件新建/打开、保存、日志与阶段断言）。\n"
            "5. `python scripts/check_journal.py <journal.py>` 静态检查（默认按 3.6；确认 NX 为 2406/2506 时加 `--python-version`）。"
            "豁免标记：整文件探针写 `# check_journal: allow-probes`，单行负向对照写 `# check_journal: expected-raise`。\n",
        ),
        (
            "\n宿主 Python 使用 3.11+（仓库检查、PDF 复核与 nxopen MCP 共用）；NX journal 仍由 NX 内嵌 Python 3.6.1 执行，两者无关。\n\n",
            "\n宿主 Python 使用 3.11+（仓库检查、PDF 复核与 nxopen MCP 共用）；NX journal 由 NX 内嵌解释器执行（12 = 3.6.1、2406 = 3.10、2506 = 3.12），两者无关。\n\n",
        ),
        (
            "├── scripts/check_journal.py        ← 静态检查（语法/占位符/已固化约束，含 NX12 专属名与 Py3.6 API）\n",
            "├── scripts/check_journal.py        ← 静态检查（语法/占位符/已固化约束，含 NX 专属名与目标解释器 API；`--python-version` 选目标）\n",
        ),
    ],
}

CHECK_JOURNAL_PATCH = {
    "id": "nxopen-check-journal",
    "title": "scripts/check_journal.py: version-gated API traps, --python-version, --print-python",
    "target": "scripts/check_journal.py",
    "marker": "--python-version",
    "edits": [
        (
            "import ast\nimport re\n",
            "import ast\nimport os\nimport re\n",
        ),
        (
            "\ndef check(path: Path) -> int:\n    text = path.read_text(encoding=\"utf-8-sig\", errors=\"replace\")\n",
            "\n# journal 解释器目标。3.6 是跨版本安全线: 该子集在 NX 12/2406/2506 上都能跑。\n"
            "TARGETS = {\"3.6\": (3, 6), \"3.10\": (3, 10), \"3.12\": (3, 12)}\n"
            "TARGET_DEFAULT = (3, 6)\n\n\n"
            "def _ver(version: tuple[int, int]) -> str:\n"
            "    return \"%d.%d\" % version\n\n\n"
            "def detect_nx_python() -> tuple[int, int] | None:\n"
            "    \"\"\"NX 内嵌的解释器版本; 判断不了时返回 None。\n\n"
            "    只读文件名, 不 import 也不执行: NX 12 把 python36.dll 放在 NXBIN\\\\python,\n"
            "    更高版本把 python3NN.dll 直接放在 NXBIN。\n"
            "    \"\"\"\n"
            "    root = os.environ.get(\"NX_HOME\") or os.environ.get(\"UGII_BASE_DIR\")\n"
            "    if not root:\n"
            "        return None\n"
            "    for folder in (Path(root) / \"NXBIN\" / \"python\", Path(root) / \"NXBIN\"):\n"
            "        try:\n"
            "            names = sorted(item.name.lower() for item in folder.iterdir())\n"
            "        except OSError:\n"
            "            continue\n"
            "        for name in names:\n"
            "            if not name.startswith(\"python\") or not name.endswith(\".dll\"):\n"
            "                continue\n"
            "            digits = name[len(\"python\"):-len(\".dll\")]\n"
            "            if digits == \"27\":\n"
            "                return (2, 7)\n"
            "            if digits.isdigit() and len(digits) in (2, 3):\n"
            "                return (int(digits[0]), int(digits[1:]))\n"
            "    return None\n\n\n"
            "def check(path: Path, target: tuple[int, int] | None = None) -> int:\n"
            "    if target is None:\n"
            "        target = TARGET_DEFAULT\n"
            "    text = path.read_text(encoding=\"utf-8-sig\", errors=\"replace\")\n",
        ),
        (
            "\n    # 5.16  journal 解释器 = NX12 内嵌 Python 3.6.1, 拦截 3.7+ 专属 API\n"
            "    # 依据 (探针 journal): sys.version = 3.6.1 (v3.6.1:69c0db5, Mar 21 2017),\n"
            "    # sys.hexversion = 0x030601. Host python (3.12) preview will pass,\n"
            "    # 但 NX 回放报 AttributeError —— 不要在这条路线上尝试。\n"
            "    # 用 AST 取真实调用/属性访问, 避免注释/字符串里提到名字就误报\n"
            "    # (如本技能 tests/18 的注释 \"不用 math.dist\")。\n"
            "    PY36_TRAPS = {\n"
            "        (\"math\", \"dist\"): \"3.8+; 用 math.hypot(dx, dy) 或 sqrt(dx**2 + dy**2)\",\n"
            "        (\"math\", \"prod\"): \"3.8+; 用 functools.reduce(operator.mul, xs, 1)\",\n"
            "        (\"math\", \"isqrt\"): \"3.8+; 用 int(math.sqrt(n))\",\n"
            "        (\"math\", \"comb\"): \"3.8+; 用 math.factorial 自行组合\",\n"
            "        (\"math\", \"perm\"): \"3.8+; 同上\",\n"
            "        (\"math\", \"nextafter\"): \"3.9+\",\n"
            "        (\"functools\", \"cache\"): \"3.9+; 用 functools.lru_cache(maxsize=None)\",\n"
            "        (\"functools\", \"cached_property\"): \"3.8+\",\n"
            "        (\"itertools\", \"pairwise\"): \"3.10+; 用 zip(xs, xs[1:])\",\n"
            "    }\n",
            "\n    # 5.16  journal 解释器随 NX 版本变化, 拦截高于目标版本的 API\n"
            "    # NX 12 = 3.6.1、NX 2406 = 3.10、NX 2506 = 3.12 (SKILL.md §2)。\n"
            "    # 默认目标 3.6: 该子集在三个版本上都能跑, 是跨版本安全线; 确认 NX_HOME\n"
            "    # 指向 2406/2506 时可用 --python-version 3.10/3.12 放开对应 API。\n"
            "    # 用 AST 取真实调用/属性访问, 避免注释/字符串里提到名字就误报\n"
            "    # (如本技能 tests/18 的注释 \"不用 math.dist\")。\n"
            "    PY_TRAPS = {\n"
            "        (\"math\", \"dist\"): ((3, 8), \"用 math.hypot(dx, dy) 或 sqrt(dx**2 + dy**2)\"),\n"
            "        (\"math\", \"prod\"): ((3, 8), \"用 functools.reduce(operator.mul, xs, 1)\"),\n"
            "        (\"math\", \"isqrt\"): ((3, 8), \"用 int(math.sqrt(n))\"),\n"
            "        (\"math\", \"comb\"): ((3, 8), \"用 math.factorial 自行组合\"),\n"
            "        (\"math\", \"perm\"): ((3, 8), \"同上\"),\n"
            "        (\"math\", \"nextafter\"): ((3, 9), \"用 math.nextafter 的替代写法或 numpy\"),\n"
            "        (\"functools\", \"cache\"): ((3, 9), \"用 functools.lru_cache(maxsize=None)\"),\n"
            "        (\"functools\", \"cached_property\"): ((3, 8), \"用 property + 手工缓存\"),\n"
            "        (\"itertools\", \"pairwise\"): ((3, 10), \"用 zip(xs, xs[1:])\"),\n"
            "    }\n",
        ),
        (
            "                mod = alias_mod.get(v.id, v.id)\n"
            "                hit = PY36_TRAPS.get((mod, node.attr))\n"
            "                if hit:\n"
            "                    issues.append(\n"
            "                        f\"第 {node.lineno} 行: journal 解释器是 NX12 内嵌 Python 3.6.1, \"\n"
            "                        f\"{mod}.{node.attr} 不支持 ({hit})\"\n"
            "                    )\n",
            "                mod = alias_mod.get(v.id, v.id)\n"
            "                hit = PY_TRAPS.get((mod, node.attr))\n"
            "                if hit and hit[0] > target:\n"
            "                    issues.append(\n"
            "                        f\"第 {node.lineno} 行: 目标解释器 Python {_ver(target)}, \"\n"
            "                        f\"{mod}.{node.attr} 需要 {_ver(hit[0])}+ ({hit[1]})\"\n"
            "                    )\n",
        ),
        (
            "            if mod:\n"
            "                hit = PY36_TRAPS.get((mod, node.func.id))\n"
            "                if hit:\n"
            "                    issues.append(\n"
            "                        f\"第 {node.lineno} 行: journal 解释器是 NX12 内嵌 Python 3.6.1, \"\n"
            "                        f\"from {mod} import {node.func.id} 后调用不支持 ({hit})\"\n"
            "                    )\n",
            "            if mod:\n"
            "                hit = PY_TRAPS.get((mod, node.func.id))\n"
            "                if hit and hit[0] > target:\n"
            "                    issues.append(\n"
            "                        f\"第 {node.lineno} 行: 目标解释器 Python {_ver(target)}, \"\n"
            "                        f\"from {mod} import {node.func.id} 需要 {_ver(hit[0])}+ ({hit[1]})\"\n"
            "                    )\n",
        ),
        (
            "        if isinstance(node, ast.Call) and isinstance(node.func, ast.Attribute) \\\n"
            "                and node.func.attr in (\"removeprefix\", \"removesuffix\"):\n"
            "            warnings.append(\n"
            "                f\"第 {node.lineno} 行: str.{node.func.attr} 是 Python 3.9+, \"\n"
            "                f\"journal 解释器为 3.6.1; 改用 re.sub 或切片\"\n"
            "            )\n",
            "        if isinstance(node, ast.Call) and isinstance(node.func, ast.Attribute) \\\n"
            "                and node.func.attr in (\"removeprefix\", \"removesuffix\") and target < (3, 9):\n"
            "            warnings.append(\n"
            "                f\"第 {node.lineno} 行: str.{node.func.attr} 是 Python 3.9+, \"\n"
            "                f\"目标解释器为 {_ver(target)}; 改用 re.sub 或切片\"\n"
            "            )\n",
        ),
        (
            "        return 1\n    print(f\"[OK] {path} 通过静态检查 ({len(text.splitlines())} 行)\")\n    return 0\n",
            "        return 1\n    print(f\"[OK] {path} 通过静态检查 (目标 Python {_ver(target)}, {len(text.splitlines())} 行)\")\n    return 0\n",
        ),
        (
            "    ap = argparse.ArgumentParser(description=\"NXOpen journal 静态检查\")\n"
            "    ap.add_argument(\"path\", type=Path, help=\"journal .py 文件路径\")\n"
            "    args = ap.parse_args()\n"
            "    if not args.path.exists():\n"
            "        print(f\"[错误] 文件不存在: {args.path}\")\n"
            "        sys.exit(1)\n"
            "    sys.exit(check(args.path))\n",
            "    ap = argparse.ArgumentParser(description=\"NXOpen journal 静态检查\")\n"
            "    ap.add_argument(\"path\", type=Path, nargs=\"?\", help=\"journal .py 文件路径\")\n"
            "    ap.add_argument(\n"
            "        \"--python-version\",\n"
            "        choices=sorted(TARGETS),\n"
            "        default=None,\n"
            "        help=\"journal 解释器版本 (默认 3.6: 该子集在 NX 12/2406/2506 上都能跑)\",\n"
            "    )\n"
            "    ap.add_argument(\"--print-python\", action=\"store_true\", help=\"只打印探测到的解释器并退出\")\n"
            "    args = ap.parse_args()\n"
            "    if args.print_python:\n"
            "        detected = detect_nx_python()\n"
            "        print(_ver(detected) if detected else \"unknown (set NX_HOME)\")\n"
            "        sys.exit(0)\n"
            "    if args.path is None:\n"
            "        ap.error(\"缺少 journal .py 文件路径\")\n"
            "    if not args.path.exists():\n"
            "        print(f\"[错误] 文件不存在: {args.path}\")\n"
            "        sys.exit(1)\n"
            "    target = TARGETS[args.python_version] if args.python_version else TARGET_DEFAULT\n"
            "    sys.exit(check(args.path, target))\n",
        ),
    ],
}

OPENAI_YAML_PATCH = {
    "id": "nxopen-openai-yaml",
    "title": "agents/openai.yaml: update NX release scope (12 / 2406 / 2506)",
    "target": "agents/openai.yaml",
    "marker": "Siemens NX（12 / 2406 / 2506）",
    "edits": [
        (
            "  display_name: \"NXOpen Journal 生成\"\n"
            "  short_description: \"生成并回放 Siemens NX 12 的 NXOpen journal 脚本\"\n"
            "  default_prompt: \"使用 $nxopen-journal 生成并验证可在 NX 12 中回放的 NXOpen journal。\"\n",
            "  display_name: \"NXOpen Journal 生成\"\n"
            "  short_description: \"生成并回放 Siemens NX（12 / 2406 / 2506）的 NXOpen journal 脚本\"\n"
            "  default_prompt: \"使用 $nxopen-journal 生成并验证可在 NX 中回放的 NXOpen journal（12 / 2406 / 2506）。\"\n",
        ),
    ],
}

VERIFY_RULES_PATCH = {
    "id": "nxopen-verify-check-rules",
    "title": "scripts/tests/verify_check_rules.py: test 3.10 version-gated allowance",
    "target": "scripts/tests/verify_check_rules.py",
    "marker": "DIST_SAMPLE",
    "edits": [
        (
            "# (名, 期望规则痕迹, 反例源码) —— 每例必须命中 [错误] 且退出码 1\n"
            "COUNTER_EXAMPLES = [\n",
            "# (名, 期望规则痕迹, 反例源码) —— 每例必须命中 [错误] 且退出码 1\n"
            "# 5.16 的样本单独拿出来: 同一条代码在目标 3.10 下必须放行, 用来验版本门控本身能失效\n"
            "DIST_SAMPLE = (\n"
            "    \"from math import dist\\n\"\n"
            "    \"import NXOpen\\n\"\n"
            "    \"\\n\"\n"
            "    \"\\n\"\n"
            "    \"def main():\\n\"\n"
            "    \"    print(dist((0.0, 0.0), (3.0, 4.0)))\\n\"\n"
            ")\n\n"
            "COUNTER_EXAMPLES = [\n",
        ),
        (
            "    (\"5.16 from math import dist\",\n"
            "     \"3.6.1\",\n"
            "     \"from math import dist\\n\"\n"
            "     \"import NXOpen\\n\"\n"
            "     \"\\n\"\n"
            "     \"\\n\"\n"
            "     \"def main():\\n\"\n"
            "     \"    print(dist((0.0, 0.0), (3.0, 4.0)))\\n\"),\n"
            "]\n",
            "    (\"5.16 from math import dist\",\n"
            "     \"需要 3.8+\",\n"
            "     DIST_SAMPLE),\n"
            "]\n",
        ),
        (
            "\ndef run_check(src: str):\n"
            "    with tempfile.NamedTemporaryFile(",
            "\ndef run_check(src: str, target=None):\n"
            "    with tempfile.NamedTemporaryFile(",
        ),
        (
            "        with contextlib.redirect_stdout(buf):\n"
            "            rc = check_journal.check(path)\n"
            "    finally:\n",
            "        with contextlib.redirect_stdout(buf):\n"
            "            rc = check_journal.check(path, target)\n"
            "    finally:\n",
        ),
        (
            "        failures.append(\"阴性对照被误报 (rc=%d, 规则过严?)\" % rc_clean)\n"
            "    if failures:\n",
            "        failures.append(\"阴性对照被误报 (rc=%d, 规则过严?)\" % rc_clean)\n"
            "    # 版本门控: 目标 3.10 的 journal 里 math.dist 合法, 同一条反例必须放行。\n"
            "    # 门控失效时这里会红, 而不是等到 2406 上白报一堆错。\n"
            "    rc_relaxed, out_relaxed = run_check(DIST_SAMPLE, (3, 10))\n"
            "    if rc_relaxed != 0:\n"
            "        failures.append(\"5.16 版本门控失效: 目标 3.10 仍拦 math.dist (rc=%d) %s\"\n"
            "                        % (rc_relaxed, out_relaxed.strip().splitlines()[-1:]))\n"
            "    if failures:\n",
        ),
        (
            "        return 1\n"
            "    print(\"PASS check_journal rule selftest - %d 反例命中对应规则 + 1 阴性通过\"\n"
            "          % len(COUNTER_EXAMPLES))\n",
            "        return 1\n"
            "    print(\"PASS check_journal rule selftest - %d 反例命中对应规则 + 1 阴性通过 + 1 版本门控放行\"\n"
            "          % len(COUNTER_EXAMPLES))\n",
        ),
    ],
}

EXTERNAL_LIBRARY_LINE = (
    "10. **标准件/通用件优先用外部来源**（NX 自带重用库 `%NX_HOME%\\NXPARTS\\Reuse Library\\Reuse Examples\\Standard Parts\\`、"
    "用户自建 `.prt` 库、第三方标准件工具）。用户只给了规格（如“M10×30 螺栓”）而本机没有现成件时，"
    "**先问用户有没有现成件或库目录，不要从头画**。已有落盘 `.prt` 时，用 `ComponentAssembly.AddComponent` 装进装配"
    "（见 `references/assembly.md` §A.1），不要重新建模。交付时用 `dsh-nx verify <件>.prt` 读回几何；外部库件**不得**声称"
    "“国标身份已验证”；`verify --profile half` 若因材料不是牌号/无 `Ra` 判 FAIL，照实报，不得改口径。"
    "注意自带库是 **Reuse Examples**（GB 仅 8 个件），覆盖不了时照实说“库里没有”。\n"
)

EXTERNAL_LIBRARY_PATCH = {
    "id": "nxopen-external-library",
    "title": "SKILL.md: prefer external libraries for standard parts",
    "target": "SKILL.md",
    "marker": "标准件/通用件优先用外部来源",
    "edits": [
        (
            "9. 回放前要求用户备份当前 Part；先用最小用例（新建 Part + 方块 + 保存）验证环境，再跑正式脚本。\n",
            "9. 回放前要求用户备份当前 Part；先用最小用例（新建 Part + 方块 + 保存）验证环境，再跑正式脚本。\n"
            + EXTERNAL_LIBRARY_LINE,
        ),
    ],
}

DELIVERY_GATE_PATCH = {
    "id": "nxopen-delivery-gate",
    "title": "SKILL.md: enforce verify/deliver gate and unknown!=pass discipline",
    "target": "SKILL.md",
    "marker": "交付门禁（弃权不是通过）",
    "edits": [
        (
            EXTERNAL_LIBRARY_LINE,
            EXTERNAL_LIBRARY_LINE
            + "11. **交付门禁（弃权不是通过）**：交付前 `.prt` 几何用 `dsh-nx verify <件>.prt [--expect-volume …]` 读回；"
            "其他产物（STEP/PDF/DXF/DWG/STL）用 `dsh-nx deliver <目录> --require …`。"
            "**退出码 2 = `unknown`（缺 `cad-deliver-mcp` / `ezdxf` / `PyMuPDF` / DWG 转换器）不是通过，不得当 pass 汇报**；"
            "工具返回成功 ≠ 任务完成；`half` 的 pass 也不是全合规（审签、尺寸链闭合、公差选得对不对都不查）。"
            "模式可按目录写入 `.dsh-nx-mode`（`normal` / `half`）。\n",
        ),
    ],
}

PATCHES = [
    SKILL_MD_PATCH,
    CHECK_JOURNAL_PATCH,
    OPENAI_YAML_PATCH,
    VERIFY_RULES_PATCH,
    EXTERNAL_LIBRARY_PATCH,
    DELIVERY_GATE_PATCH,
]


def apply_one(skill_dir: Path, patch: dict, dry_run: bool = False, text_cache=None):
    path = skill_dir / patch["target"]
    if not path.is_file():
        return "missing", f"not installed: {path}"

    if text_cache is not None and path in text_cache:
        text = text_cache[path]
    else:
        text = path.read_text(encoding="utf-8").replace("\r\n", "\n")
        if text_cache is not None:
            text_cache[path] = text

    if all(new in text for _, new in patch["edits"]):
        return "present", "already applied"

    applied = 0
    skipped = []
    for old, new in patch["edits"]:
        if new in text:
            continue
        if old in text:
            text = text.replace(old, new, 1)
            applied += 1
        else:
            skipped.append(old.strip().splitlines()[0][:60])

    if skipped:
        return "drifted", "anchor not found: " + " | ".join(skipped)

    if applied == 0:
        return "present", "already applied"

    if text_cache is not None:
        text_cache[path] = text
    if not dry_run:
        path.write_text(text, encoding="utf-8", newline="\n")
    return "applied", f"{applied} edit(s) in {path.name}"


def evaluate(skill_dir: Path, dry_run: bool = False, check_only: bool = False):
    results = []
    text_cache = {}
    for patch in PATCHES:
        state, detail = apply_one(
            skill_dir,
            patch,
            dry_run=dry_run or check_only,
            text_cache=text_cache,
        )
        results.append(
            {
                "id": patch["id"],
                "target": patch["target"],
                "state": state,
                "detail": detail,
            }
        )

    states = {r["state"] for r in results}
    if "drifted" in states:
        overall = "drifted"
    elif "missing" in states:
        overall = "missing"
    elif "applied" in states:
        overall = "pending" if check_only else "applied"
    else:
        overall = "applied"

    ok = overall == "applied"
    return ok, overall, results


def main() -> int:
    ap = argparse.ArgumentParser(
        description="Apply release-awareness patches to the installed nxopen-journal skill."
    )
    ap.add_argument("--base", default=r"D:\cad-agents", help="install root (default: D:\\cad-agents)")
    ap.add_argument("--skill-dir", default="", help="explicit path to nxopen-journal directory")
    ap.add_argument("--dry-run", action="store_true", help="report only, do not write")
    ap.add_argument("--check", action="store_true", help="exit 1 if any patch is missing, pending, or drifted")
    ap.add_argument("--json", action="store_true", help="emit JSON status summary")
    args = ap.parse_args()

    skill_dir = Path(args.skill_dir) if args.skill_dir else Path(args.base) / "dsh-skills" / "nxopen-journal"
    ok, overall, results = evaluate(skill_dir, dry_run=args.dry_run, check_only=args.check)

    if args.json:
        print(
            json.dumps(
                {
                    "status": overall,
                    "ok": ok,
                    "skillDir": str(skill_dir),
                    "patches": results,
                },
                ensure_ascii=False,
            )
        )
    else:
        labels = {
            "applied": "PATCHED",
            "present": "OK     ",
            "missing": "MISSING",
            "drifted": "DRIFTED",
        }
        for r in results:
            mark = labels[r["state"]]
            if args.check and r["state"] == "applied":
                mark = "PENDING"
            print(f"[{mark}] {r['id']:<28s} {r['detail']}")
        if overall == "drifted":
            print("\nUpstream nxopen-journal text changed; inspect anchors in patches/nxopen-journal/apply_patches.py.")

    return 0 if ok else 1


if __name__ == "__main__":
    sys.exit(main())
