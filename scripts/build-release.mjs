// 带更新签名密钥执行 tauri build（由 pnpm release 调用）。
// updater 需要 TAURI_SIGNING_PRIVATE_KEY 才能生成 *.sig 更新产物；
// 密钥来源（二选一，不写入仓库）：
//   1. 环境变量 TAURI_SIGNING_PRIVATE_KEY / NOTEPLUS_UPDATER_KEY
//   2. 本机文件 ~/.noteplus-updater.key（tauri signer generate -w 生成）
// 密钥缺失时仅警告并继续构建（产物没有 .sig，latest.json 不会生成，应用内更新不可用）。
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

const keyFile = join(homedir(), ".noteplus-updater.key");

function loadPrivateKey() {
  if (process.env.TAURI_SIGNING_PRIVATE_KEY) return process.env.TAURI_SIGNING_PRIVATE_KEY;
  if (process.env.NOTEPLUS_UPDATER_KEY) return process.env.NOTEPLUS_UPDATER_KEY;
  if (existsSync(keyFile)) return readFileSync(keyFile, "utf8").trim();
  return "";
}

const key = loadPrivateKey();
const env = { ...process.env };
if (key) {
  env.TAURI_SIGNING_PRIVATE_KEY = key;
  if (env.TAURI_SIGNING_PRIVATE_KEY_PASSWORD === undefined) {
    env.TAURI_SIGNING_PRIVATE_KEY_PASSWORD = "";
  }
} else {
  console.warn(
    `警告：未找到更新签名密钥（${keyFile} 或环境变量 NOTEPLUS_UPDATER_KEY），\n` +
    "本次构建不会生成应用内更新产物（*.app.tar.gz / *.sig）。\n" +
    "生成方式：pnpm tauri signer generate -w ~/.noteplus-updater.key"
  );
}

console.log("==> tauri build（生成应用与更新产物）");
// 额外参数透传给 tauri build，例如 --bundles nsis（预览版跳过 MSI：WiX 不接受含字母的 pre-release）
const extraArgs = process.argv.slice(2);
const res = spawnSync("pnpm", ["tauri", "build", ...extraArgs], {
  stdio: "inherit",
  env,
  shell: process.platform === "win32",
});
process.exit(res.status ?? 1);
