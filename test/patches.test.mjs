// Unit tests for patches/nxopen-journal/apply_patches.py (apply, idempotency, drift detection).
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const PATCHER = path.join(HERE, "..", "patches", "nxopen-journal", "apply_patches.py");

function runPatcher(args, extraEnv = {}) {
  const res = spawnSync("python", [PATCHER, ...args], {
    encoding: "utf8",
    env: { ...process.env, PYTHONDONTWRITEBYTECODE: "1", ...extraEnv },
  });
  assert.equal(res.error, undefined, `python failed: ${res.error?.message}`);
  return res;
}

function writeFixture(root) {
  fs.mkdirSync(path.join(root, "scripts", "tests"), { recursive: true });
  fs.mkdirSync(path.join(root, "agents"), { recursive: true });

  fs.writeFileSync(
    path.join(root, "SKILL.md"),
    [
      "---",
      "name: nxopen-journal",
      "description: 生成、检查并批处理回放 Siemens NX 12 的 NXOpen Python journal 脚本（NX 安装根用环境变量 NX_HOME 指定），覆盖三维建模、装配、Drafting 工程图、Advanced Simulation 有限元与 NX Motion 运动仿真自动化。用于“用 UG 建模/出三视图/做有限元分析/做运动仿真”或“写 NXOpen 脚本”类请求；触发词包括 NXOpen、journal、UG 脚本、NX 二次开发、自动建模、Drafting、NX Nastran、运动仿真、NX Motion、run_journal；英文触发词（English triggers）：Siemens NX automation, NXOpen Python journal, NX journal scripting, NX 12 automation, UG NX API, NX modeling, NX drafting, NX Nastran FEA, NX Motion simulation, run_journal.exe.",
      "---",
      "",
      "# NXOpen Journal 生成（NX 12）",
      "",
      "NX 自动化唯一入口是 NXOpen API。本技能生成可在 NX 12 回放的 Python journal，覆盖建模/装配/工程图/有限元/运动仿真。",
      "分层：本文件 = 会话与部件层（必读）；八个域文件按任务选读其一（§5 路由表）。",
      "",
      "⚠ **journal 解释器 = NX 12 内嵌 Python 3.6.1**：无 `math.dist`、`math.prod`、`math.isqrt`、f-string `=`、dict 合并运算符、`functools.cache`。`subprocess.run` 可用。宿主 3.12 预演通过不等于 NX 可跑，写完先过 `check_journal.py`。",
      "",
      "- **NX 安装根 = 环境变量 `NX_HOME`，默认 `D:\\UG-NX12`**；换位置只设该变量。`run_journal_batch.bat` 解析不到 `run_journal.exe` 时打印 `ERROR: run_journal.exe not found under NX_HOME=...` 并以 2 退出。",
      "- NX 12.0.0.27；NXOpen .NET 程序集与 XML 文档在 `%NX_HOME%\\NXBIN\\managed\\`。",
      "",
      "- NX12 全集：Acis/Catiav4/Catiav5/Proe/Step(203/214/242)/Iges/Dxfdwg/Asc/Virtuallab/Stl/Nxto2d；3dxml/cgr 不在支持列表，先转 STEP/Parasolid 再导入。",
      "",
      "`DexManager` 在 NX12 没有 Parasolid 导出方法。",
      "",
      "8. 不修改 NX 安装目录（默认 `D:\\UG-NX12`，可用 `NX_HOME` 覆盖）；脚本与模型保存到用户工作区。",
      "9. 回放前要求用户备份当前 Part；先用最小用例（新建 Part + 方块 + 保存）验证环境，再跑正式脚本。",
      "",
      "4. 按域文件配方生成 journal（`main()`、Session、部件新建/打开、保存、日志与阶段断言）。",
      "5. `python scripts/check_journal.py <journal.py>` 静态检查。豁免标记：整文件探针写 `# check_journal: allow-probes`，单行负向对照写 `# check_journal: expected-raise`。",
      "",
      "宿主 Python 使用 3.11+（仓库检查、PDF 复核与 nxopen MCP 共用）；NX journal 仍由 NX 内嵌 Python 3.6.1 执行，两者无关。",
      "",
      "├── scripts/check_journal.py        ← 静态检查（语法/占位符/已固化约束，含 NX12 专属名与 Py3.6 API）",
      "",
    ].join("\n"),
    "utf8",
  );

  fs.writeFileSync(
    path.join(root, "scripts", "check_journal.py"),
    [
      "import argparse",
      "import ast",
      "import re",
      "from pathlib import Path",
      "",
      "def check(path: Path) -> int:",
      '    text = path.read_text(encoding="utf-8-sig", errors="replace")',
      "    issues = []",
      "    warnings = []",
      "",
      "    # 5.16  journal 解释器 = NX12 内嵌 Python 3.6.1, 拦截 3.7+ 专属 API",
      "    # 依据 (探针 journal): sys.version = 3.6.1 (v3.6.1:69c0db5, Mar 21 2017),",
      "    # sys.hexversion = 0x030601. Host python (3.12) preview will pass,",
      "    # 但 NX 回放报 AttributeError —— 不要在这条路线上尝试。",
      "    # 用 AST 取真实调用/属性访问, 避免注释/字符串里提到名字就误报",
      '    # (如本技能 tests/18 的注释 "不用 math.dist")。',
      "    PY36_TRAPS = {",
      '        ("math", "dist"): "3.8+; 用 math.hypot(dx, dy) 或 sqrt(dx**2 + dy**2)",',
      '        ("math", "prod"): "3.8+; 用 functools.reduce(operator.mul, xs, 1)",',
      '        ("math", "isqrt"): "3.8+; 用 int(math.sqrt(n))",',
      '        ("math", "comb"): "3.8+; 用 math.factorial 自行组合",',
      '        ("math", "perm"): "3.8+; 同上",',
      '        ("math", "nextafter"): "3.9+",',
      '        ("functools", "cache"): "3.9+; 用 functools.lru_cache(maxsize=None)",',
      '        ("functools", "cached_property"): "3.8+",',
      '        ("itertools", "pairwise"): "3.10+; 用 zip(xs, xs[1:])",',
      "    }",
      "    if True:",
      "        if True:",
      "            if True:",
      "                mod = alias_mod.get(v.id, v.id)",
      "                hit = PY36_TRAPS.get((mod, node.attr))",
      "                if hit:",
      "                    issues.append(",
      '                        f"第 {node.lineno} 行: journal 解释器是 NX12 内嵌 Python 3.6.1, "',
      '                        f"{mod}.{node.attr} 不支持 ({hit})"',
      "                    )",
      "            if mod:",
      "                hit = PY36_TRAPS.get((mod, node.func.id))",
      "                if hit:",
      "                    issues.append(",
      '                        f"第 {node.lineno} 行: journal 解释器是 NX12 内嵌 Python 3.6.1, "',
      '                        f"from {mod} import {node.func.id} 后调用不支持 ({hit})"',
      "                    )",
      "        if isinstance(node, ast.Call) and isinstance(node.func, ast.Attribute) \\",
      '                and node.func.attr in ("removeprefix", "removesuffix"):',
      "            warnings.append(",
      '                f"第 {node.lineno} 行: str.{node.func.attr} 是 Python 3.9+, "',
      '                f"journal 解释器为 3.6.1; 改用 re.sub 或切片"',
      "            )",
      "    if issues:",
      "        return 1",
      '    print(f"[OK] {path} 通过静态检查 ({len(text.splitlines())} 行)")',
      "    return 0",
      "",
      "def main() -> None:",
      '    ap = argparse.ArgumentParser(description="NXOpen journal 静态检查")',
      '    ap.add_argument("path", type=Path, help="journal .py 文件路径")',
      "    args = ap.parse_args()",
      "    if not args.path.exists():",
      '        print(f"[错误] 文件不存在: {args.path}")',
      "        sys.exit(1)",
      "    sys.exit(check(args.path))",
      "",
    ].join("\n"),
    "utf8",
  );

  fs.writeFileSync(
    path.join(root, "agents", "openai.yaml"),
    [
      "interface:",
      '  display_name: "NXOpen Journal 生成"',
      '  short_description: "生成并回放 Siemens NX 12 的 NXOpen journal 脚本"',
      '  default_prompt: "使用 $nxopen-journal 生成并验证可在 NX 12 中回放的 NXOpen journal。"',
      "",
    ].join("\n"),
    "utf8",
  );

  fs.writeFileSync(
    path.join(root, "scripts", "tests", "verify_check_rules.py"),
    [
      "# (名, 期望规则痕迹, 反例源码) —— 每例必须命中 [错误] 且退出码 1",
      "COUNTER_EXAMPLES = [",
      '    ("5.16 from math import dist",',
      '     "3.6.1",',
      '     "from math import dist\\n"',
      '     "import NXOpen\\n"',
      '     "\\n"',
      '     "\\n"',
      '     "def main():\\n"',
      '     "    print(dist((0.0, 0.0), (3.0, 4.0)))\\n"),',
      "]",
      "",
      "def run_check(src: str):",
      "    with tempfile.NamedTemporaryFile(",
      "    ):",
      "        with contextlib.redirect_stdout(buf):",
      "            rc = check_journal.check(path)",
      "    finally:",
      "        pass",
      "    if rc_clean != 0:",
      '        failures.append("阴性对照被误报 (rc=%d, 规则过严?)" % rc_clean)',
      "    if failures:",
      "        return 1",
      '    print("PASS check_journal rule selftest - %d 反例命中对应规则 + 1 阴性通过"',
      "          % len(COUNTER_EXAMPLES))",
      "    return 0",
      "",
    ].join("\n"),
    "utf8",
  );
}

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "dsh-nx-patches-"));
try {
  writeFixture(tmp);

  // 1. --check on unpatched fixture exits 1 (pending)
  const pre = runPatcher(["--skill-dir", tmp, "--check", "--json"]);
  assert.equal(pre.status, 1);
  assert.equal(JSON.parse(pre.stdout).status, "pending");

  // 2. Apply patches -> exits 0, target strings present
  const apply = runPatcher(["--skill-dir", tmp]);
  assert.equal(apply.status, 0, apply.stdout + apply.stderr);
  const patchedSkill = fs.readFileSync(path.join(tmp, "SKILL.md"), "utf8");
  assert.match(patchedSkill, /3\.10/);
  for (const token of [
    "外部来源",
    "Reuse Library",
    "Reuse Examples",
    "AddComponent",
    "退出码 2",
    "不得当 pass",
    "dsh-nx verify",
  ]) {
    assert.ok(patchedSkill.includes(token), `patched SKILL.md missing token: ${token}`);
  }
  assert.match(fs.readFileSync(path.join(tmp, "scripts", "check_journal.py"), "utf8"), /--python-version/);

  // 3. --check after apply -> exits 0 (applied)
  const post = runPatcher(["--skill-dir", tmp, "--check", "--json"]);
  assert.equal(post.status, 0);
  assert.equal(JSON.parse(post.stdout).status, "applied");

  // 4. Re-apply is idempotent -> exits 0
  const again = runPatcher(["--skill-dir", tmp]);
  assert.equal(again.status, 0);

  // 5. Drifted anchor -> --check exits 1 and names anchor (including under GBK console)
  fs.writeFileSync(path.join(tmp, "SKILL.md"), "# upstream changed\n", "utf8");
  const drifted = runPatcher(["--skill-dir", tmp, "--check"]);
  assert.equal(drifted.status, 1);
  assert.match(drifted.stdout, /DRIFTED/);
  assert.match(drifted.stdout, /anchor not found:/);

  const driftedGbk = runPatcher(["--skill-dir", tmp, "--check"], { PYTHONIOENCODING: "gbk" });
  assert.equal(driftedGbk.status, 1);
  assert.match(driftedGbk.stdout, /DRIFTED/);
  assert.match(driftedGbk.stdout, /anchor not found:/);

  const applyDrifted = runPatcher(["--skill-dir", tmp]);
  assert.equal(applyDrifted.status, 1);

  // 6. Removing only iron-rule #9 causes nxopen-external-library to report DRIFTED.
  writeFixture(tmp);
  const missingRule9 = fs
    .readFileSync(path.join(tmp, "SKILL.md"), "utf8")
    .replace("9. 回放前要求用户备份当前 Part；先用最小用例（新建 Part + 方块 + 保存）验证环境，再跑正式脚本。\n", "");
  fs.writeFileSync(path.join(tmp, "SKILL.md"), missingRule9, "utf8");
  const rule9Drifted = runPatcher(["--skill-dir", tmp, "--check", "--json"]);
  assert.equal(rule9Drifted.status, 1);
  const rule9Report = JSON.parse(rule9Drifted.stdout);
  const extPatch = rule9Report.patches.find((p) => p.id === "nxopen-external-library");
  assert.ok(extPatch && extPatch.state === "drifted", `expected nxopen-external-library drifted, got ${JSON.stringify(extPatch)}`);

  console.log("patches: 6 cases (pending, apply, check, idempotent, drift, rule9-drift) behave as intended");
} finally {
  fs.rmSync(tmp, { recursive: true, force: true });
}
