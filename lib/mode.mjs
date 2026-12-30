// Resolve delivery mode (`normal` | `half`) and its provenance.
//
// Precedence:
//   --profile flag > <target-dir>/.dsh-nx-mode > ~/.dsh/nx.json > "normal"
import fs from "node:fs";
import path from "node:path";

import { configPath, exists } from "./paths.mjs";

export const DIR_MODE_FILE = ".dsh-nx-mode";

export function readGlobalMode(cfgFile = configPath()) {
  try {
    const cfg = JSON.parse(fs.readFileSync(cfgFile, "utf8"));
    const profile = cfg && (cfg.profile === "half" || cfg.profile === "normal") ? cfg.profile : null;
    const profileSetAt = cfg && typeof cfg.profileSetAt === "string" && cfg.profileSetAt ? cfg.profileSetAt : null;
    return { profile, profileSetAt };
  } catch {
    return { profile: null, profileSetAt: null };
  }
}

export function readDirModeFile(filePath) {
  let raw = "";
  try {
    raw = fs.readFileSync(filePath, "utf8").replace(/^\uFEFF/, "");
  } catch (err) {
    throw new Error(`could not read ${filePath}: ${err.message}`);
  }
  const trimmed = raw.trim();
  if (trimmed !== "normal" && trimmed !== "half") {
    throw new Error(
      `invalid delivery mode in ${filePath}: expected "normal" or "half" (got ${JSON.stringify(trimmed)})`,
    );
  }
  return trimmed;
}

export function resolveProfile(argv = [], targets = [], opts = {}) {
  let hasFlag = false;
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--profile") {
      hasFlag = true;
      i++;
    } else if (arg.startsWith("--profile=")) {
      hasFlag = true;
    }
  }
  if (hasFlag) {
    return { profile: null, source: "flag", hasFlag: true, modeFile: null, profileSetAt: null };
  }

  const seenModeFiles = new Set();
  const foundModes = [];
  for (const target of targets) {
    if (!target || !exists(target)) continue;
    let dir;
    try {
      const abs = path.resolve(target);
      dir = fs.statSync(abs).isDirectory() ? abs : path.dirname(abs);
    } catch {
      continue;
    }
    const modePath = path.join(dir, DIR_MODE_FILE);
    if (!exists(modePath) || seenModeFiles.has(modePath)) continue;
    seenModeFiles.add(modePath);
    foundModes.push({ modePath, value: readDirModeFile(modePath) });
  }

  if (foundModes.length > 0) {
    const first = foundModes[0];
    const conflict = foundModes.find((item) => item.value !== first.value);
    if (conflict) {
      throw new Error(
        `conflicting ${DIR_MODE_FILE} values across targets: ${first.modePath}=${first.value}, ${conflict.modePath}=${conflict.value}`,
      );
    }
    return {
      profile: first.value,
      source: "dir",
      hasFlag: false,
      modeFile: first.modePath,
      profileSetAt: null,
    };
  }

  const globalMode = readGlobalMode(opts.cfgFile);
  if (globalMode.profile) {
    return {
      profile: globalMode.profile,
      source: "config",
      hasFlag: false,
      modeFile: null,
      profileSetAt: globalMode.profileSetAt,
    };
  }

  return { profile: "normal", source: "default", hasFlag: false, modeFile: null, profileSetAt: null };
}
