// Stdio JSON-RPC handshake and schema budget gate for the NX MCP sidecar.
// Runs without NX or a bridge: verifies the 16 certified tools, zero outputSchema
// bloat, and wire-size / token budget.
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { resolveLayout } from "../lib/paths.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const PKG_ROOT = path.join(HERE, "..");
const NXSRC = path.join(PKG_ROOT, "nxsrc");

const MAX_BYTES = 5600;
const MAX_TOKENS = 1250;
const TIMEOUT_MS = 20_000;

function parseArgs(argv) {
  let json = false;
  let python = "";
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--json") {
      json = true;
    } else if (arg === "--python") {
      const next = argv[++i];
      if (!next) throw new Error("--python requires a path");
      python = next;
    } else if (arg.startsWith("--python=")) {
      python = arg.slice("--python=".length);
      if (!python) throw new Error("--python= requires a path");
    } else {
      throw new Error(`unknown option: ${arg}`);
    }
  }
  return { json, python };
}

function canImportSidecar(py) {
  try {
    const res = spawnSync(py, ["-c", "import mcp, pydantic"], {
      stdio: "ignore",
      timeout: 10_000,
    });
    return res.status === 0;
  } catch {
    return false;
  }
}

function resolveSidecarPython(explicitPython) {
  const candidates = [];
  if (explicitPython) candidates.push(explicitPython);
  if (process.env.NX_SIDECAR_PYTHON) candidates.push(process.env.NX_SIDECAR_PYTHON);

  const layout = resolveLayout();
  const winVenv = path.join(layout.baseDir, "venv-nx", "Scripts", "python.exe");
  const posixVenv = path.join(layout.baseDir, "venv-nx", "bin", "python");
  if (fs.existsSync(winVenv)) candidates.push(winVenv);
  if (fs.existsSync(posixVenv)) candidates.push(posixVenv);

  candidates.push("python", "python3");

  for (const cand of candidates) {
    if (canImportSidecar(cand)) return cand;
  }
  return "";
}

function loadCertifiedToolNames(py) {
  const res = spawnSync(
    py,
    ["-c", "import json; from nx_mcp.certified import CERTIFIED_TOOL_NAMES; print(json.dumps(sorted(CERTIFIED_TOOL_NAMES)))"],
    {
      env: { ...process.env, PYTHONPATH: NXSRC, PYTHONIOENCODING: "utf-8", PYTHONDONTWRITEBYTECODE: "1" },
      encoding: "utf8",
      timeout: 10_000,
    },
  );
  if (res.status !== 0) {
    throw new Error(`failed to read CERTIFIED_TOOL_NAMES: ${(res.stderr || res.stdout || "").trim()}`);
  }
  return JSON.parse(res.stdout.trim());
}

function countTokensCl100k(py, rawLine) {
  const res = spawnSync(
    py,
    ["-c", "import sys, tiktoken; enc = tiktoken.get_encoding('cl100k_base'); print(len(enc.encode(sys.stdin.read())))"],
    {
      env: { ...process.env, PYTHONDONTWRITEBYTECODE: "1" },
      input: rawLine,
      encoding: "utf8",
      timeout: 10_000,
    },
  );
  if (res.status !== 0) return null;
  const n = Number.parseInt(res.stdout.trim(), 10);
  return Number.isFinite(n) ? n : null;
}

function runHandshake(py) {
  return new Promise((resolve, reject) => {
    const env = {
      ...process.env,
      PYTHONPATH: NXSRC,
      PYTHONIOENCODING: "utf-8",
      PYTHONDONTWRITEBYTECODE: "1",
    };
    delete env.NX_MCP_ENABLE_EXPERIMENTAL;
    delete env.NX_MCP_ENABLE_JOURNAL;

    const child = spawn(py, ["-u", "-m", "nx_mcp.server"], {
      cwd: PKG_ROOT,
      env,
      stdio: ["pipe", "pipe", "pipe"],
    });

    let settled = false;
    let buf = "";
    let stderr = "";
    let serverInfo = null;

    const finish = (err, data) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try {
        child.kill();
      } catch {}
      if (err) reject(err);
      else resolve(data);
    };

    const timer = setTimeout(() => {
      const errDetail = stderr.trim() ? `\n${stderr.trim()}` : "";
      finish(new Error(`handshake timed out after ${TIMEOUT_MS}ms${errDetail}`));
    }, TIMEOUT_MS);

    child.on("error", (err) => finish(err));
    child.on("exit", (code, signal) => {
      if (!settled) {
        const errDetail = stderr.trim() ? `\n${stderr.trim()}` : "";
        finish(new Error(`sidecar exited early (code=${code}, signal=${signal})${errDetail}`));
      }
    });

    child.stderr.on("data", (chunk) => {
      stderr += chunk.toString("utf8");
    });

    child.stdout.on("data", (chunk) => {
      buf += chunk.toString("utf8");
      const lines = buf.split("\n");
      buf = lines.pop() ?? "";
      for (const raw of lines) {
        const line = raw.replace(/\r$/, "").trim();
        if (!line) continue;
        let msg;
        try {
          msg = JSON.parse(line);
        } catch (err) {
          finish(new Error(`invalid JSON-RPC line: ${err.message}\n${line}`));
          return;
        }
        if (msg.id === 1) {
          if (msg.error) {
            finish(new Error(`initialize error: ${JSON.stringify(msg.error)}`));
            return;
          }
          serverInfo = msg.result?.serverInfo ?? null;
          if (!serverInfo || serverInfo.name !== "nx-mcp") {
            finish(new Error(`unexpected serverInfo: ${JSON.stringify(serverInfo)}`));
            return;
          }
          child.stdin.write(
            JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized", params: {} }) + "\n",
          );
          child.stdin.write(
            JSON.stringify({ jsonrpc: "2.0", id: 2, method: "tools/list", params: {} }) + "\n",
          );
        } else if (msg.id === 2) {
          if (msg.error) {
            finish(new Error(`tools/list error: ${JSON.stringify(msg.error)}`));
            return;
          }
          finish(null, {
            server: serverInfo,
            rawLine: line,
            wireBytes: Buffer.byteLength(line, "utf8"),
            tools: msg.result?.tools ?? [],
          });
          return;
        }
      }
    });

    child.stdin.write(
      JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method: "initialize",
        params: {
          protocolVersion: "2024-11-05",
          capabilities: {},
          clientInfo: { name: "dsh-nx-handshake-test", version: "1.0.0" },
        },
      }) + "\n",
    );
  });
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const py = resolveSidecarPython(args.python);
  if (!py) {
    console.error(
      'FAIL: no Python with mcp + pydantic found. Install via `pip install "mcp>=2.2,<3" "pydantic>=2.12,<3"` or `dsh-nx install`.',
    );
    process.exit(1);
  }

  const expectedNames = loadCertifiedToolNames(py);
  const { server, rawLine, wireBytes, tools } = await runHandshake(py);

  const actualNames = tools.map((t) => t.name);
  assert.deepEqual(
    actualNames.slice().sort(),
    expectedNames.slice().sort(),
    `tools/list mismatch: expected ${expectedNames.length} certified tools, got ${actualNames.length}`,
  );
  assert.equal(actualNames.length, 16, `expected 16 certified tools, got ${actualNames.length}`);

  const withOutputSchema = tools.filter((t) => t.outputSchema !== undefined && t.outputSchema !== null);
  assert.equal(
    withOutputSchema.length,
    0,
    `outputSchema must be omitted on all tools (found on: ${withOutputSchema.map((t) => t.name).join(", ")})`,
  );

  const missingInputSchema = tools.filter((t) => t.inputSchema === undefined || t.inputSchema === null);
  assert.equal(
    missingInputSchema.length,
    0,
    `inputSchema missing on: ${missingInputSchema.map((t) => t.name).join(", ")}`,
  );

  assert.ok(
    wireBytes <= MAX_BYTES,
    `tools/list wire size ${wireBytes} B exceeds budget ${MAX_BYTES} B`,
  );

  const tokens = countTokensCl100k(py, rawLine);
  const tokenMethod = tokens !== null ? "cl100k_base" : "bytes-fallback";
  if (tokens !== null) {
    assert.ok(
      tokens <= MAX_TOKENS,
      `tools/list token count ${tokens} exceeds budget ${MAX_TOKENS}`,
    );
  }

  if (args.json) {
    console.log(
      JSON.stringify(
        {
          server,
          python: py,
          toolCount: actualNames.length,
          tools: actualNames,
          outputSchemaCount: withOutputSchema.length,
          wireBytes,
          maxBytes: MAX_BYTES,
          tokens,
          tokenMethod,
          maxTokens: MAX_TOKENS,
          ok: true,
        },
        null,
        2,
      ),
    );
  } else {
    const tokenPart =
      tokens !== null
        ? `tokens=${tokens}/${MAX_TOKENS} (${tokenMethod})`
        : `tokens=n/a (bytes-fallback <=${MAX_BYTES} B)`;
    console.log(
      `serve-handshake: ${server.name} ${server.version} OK — ${actualNames.length} tools, outputSchema=0, wire=${wireBytes}/${MAX_BYTES} B, ${tokenPart}`,
    );
  }
}

main().catch((err) => {
  console.error(`FAIL: ${err.message}`);
  process.exit(1);
});
