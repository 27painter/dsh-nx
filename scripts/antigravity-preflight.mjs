import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const cli = path.resolve(here, "..", "bin", "dsh-nx.mjs");

function sameFile(a, b) {
  const norm = (p) => {
    let resolved = path.resolve(p);
    try {
      resolved = fs.realpathSync(resolved);
    } catch {}
    return process.platform === "win32" ? resolved.toLowerCase() : resolved;
  };
  return norm(a) === norm(b);
}

export function formatPreflightResult(res) {
  if (res.error) {
    return {
      ok: false,
      summary: `[dsh-nx] preflight check could not run: ${res.error.message}`,
    };
  }

  const stderrLines = (res.stderr || "")
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.startsWith("[dsh-nx]"));

  const hasProblemLine = stderrLines.some((line) =>
    /^\[dsh-nx\]\s+(MISSING|WARN)\b/.test(line),
  );

  if (res.status === 0 && !hasProblemLine) {
    return { ok: true, summary: "" };
  }

  if (stderrLines.length > 0) {
    if (!stderrLines.some((line) => line.includes("dsh-nx setup"))) {
      stderrLines.push("[dsh-nx] preflight found missing pieces; run `dsh-nx setup` before using NX.");
    }
    return { ok: false, summary: stderrLines.join("\n") };
  }

  const fallback = `${res.stderr || ""}\n${res.stdout || ""}`.trim();
  return {
    ok: false,
    summary: fallback || `[dsh-nx] preflight failed (exit ${res.status ?? 1}).`,
  };
}

export function buildHookPayload(res) {
  const { ok, summary } = formatPreflightResult(res);
  if (ok) {
    return { injectSteps: [] };
  }
  return {
    injectSteps: [
      {
        systemMessage: {
          systemMessage: summary,
        },
      },
    ],
  };
}

function runPreflight() {
  return spawnSync(process.execPath, [cli, "doctor", "--plugin", "--host", "antigravity"], {
    encoding: "utf8",
    timeout: 50000,
    env: { ...process.env, DSH_NX_HOST: "antigravity" },
    stdio: ["ignore", "pipe", "pipe"],
  });
}

if (process.argv[1] && sameFile(process.argv[1], fileURLToPath(import.meta.url))) {
  let payload;
  try {
    payload = buildHookPayload(runPreflight());
  } catch (err) {
    payload = {
      injectSteps: [
        {
          systemMessage: {
            systemMessage: `[dsh-nx] preflight error: ${err instanceof Error ? err.message : String(err)}`,
          },
        },
      ],
    };
  }
  process.stdout.write(`${JSON.stringify(payload)}\n`);
  process.exit(0);
}
