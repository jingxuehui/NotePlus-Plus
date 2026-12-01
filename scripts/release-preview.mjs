// 预览版发版：在当前稳定版本基础上生成 X.Y.Z-beta.N，构建并推送为 GitHub / Gitee prerelease。
// 版本文件在构建期间临时改为预览号，结束后恢复；稳定版本号不会被预览版占用。
// 用法：pnpm release:preview
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import {
  root,
  readVersion,
  bumpPatch,
  isPreviewVersion,
  writeVersion,
  snapshotVersionFiles,
  restoreVersionFiles,
} from "./version-utils.mjs";

const statePath = join(homedir(), ".noteplus-preview-state.json");
const stableVersion = readVersion();
if (isPreviewVersion(stableVersion)) {
  throw new Error(`当前 tauri.conf.json 是预览版本 ${stableVersion}，请先恢复稳定版本`);
}

// 预览版基号取稳定版本 patch+1（如 0.1.9 -> 0.1.10-beta.1），不再预占当前稳定版本号；
// 构建计数按基号记录在 ~/.noteplus-preview-state.json。
const baseVersion = bumpPatch(stableVersion);
let state = {};
if (existsSync(statePath)) {
  try {
    state = JSON.parse(readFileSync(statePath, "utf8"));
  } catch {
    state = {};
  }
}
const buildNumber = (state[baseVersion] ?? 0) + 1;
state[baseVersion] = buildNumber;
writeFileSync(statePath, `${JSON.stringify(state, null, 2)}\n`);
const previewVersion = `${baseVersion}-beta.${buildNumber}`;

const snapshot = snapshotVersionFiles();
const run = (cmd, args) =>
  execFileSync(cmd, args, { cwd: root, stdio: "inherit" });

try {
  writeVersion(previewVersion);
  console.log(`预览版本: ${stableVersion} -> ${previewVersion}`);
  run(process.execPath, [join(root, "scripts", "build-release.mjs")]);
  if (process.platform === "darwin") {
    run("bash", [join(root, "scripts", "post-build.sh")]);
  }
  run(process.execPath, [join(root, "scripts", "upload-release.mjs"), "--preview"]);
} finally {
  restoreVersionFiles(snapshot);
  console.log(`版本文件已恢复为 ${stableVersion}`);
}
