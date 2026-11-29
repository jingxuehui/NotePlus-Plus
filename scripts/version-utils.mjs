// 版本读写工具：tauri.conf.json 为权威版本，同步写入 package.json 与 Cargo.toml
import { readFileSync, writeFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

export const root = join(dirname(fileURLToPath(import.meta.url)), "..");
export const versionFiles = {
  conf: join(root, "src-tauri", "tauri.conf.json"),
  pkg: join(root, "package.json"),
  cargo: join(root, "src-tauri", "Cargo.toml"),
};

export function readVersion() {
  const conf = readFileSync(versionFiles.conf, "utf8");
  const m = conf.match(/"version"\s*:\s*"([^"]+)"/);
  if (!m) throw new Error("tauri.conf.json 中未找到 version 字段");
  return m[1];
}

export function isPreviewVersion(version) {
  return /^\d+\.\d+\.\d+-/.test(version);
}

export function bumpPatch(version) {
  const m = version.match(/^(\d+)\.(\d+)\.(\d+)/);
  if (!m) throw new Error(`无法解析版本号: ${version}`);
  return `${m[1]}.${m[2]}.${Number(m[3]) + 1}`;
}

const replaceIn = (text, re, version) =>
  text.replace(re, (_, p1, _old, p3) => `${p1}${version}${p3}`);

export function writeVersion(version) {
  writeFileSync(
    versionFiles.conf,
    replaceIn(readFileSync(versionFiles.conf, "utf8"), /("version"\s*:\s*")([^"]*)(")/, version)
  );
  writeFileSync(
    versionFiles.pkg,
    replaceIn(readFileSync(versionFiles.pkg, "utf8"), /("version"\s*:\s*")([^"]*)(")/, version)
  );
  writeFileSync(
    versionFiles.cargo,
    replaceIn(readFileSync(versionFiles.cargo, "utf8"), /(^\s*version\s*=\s*")([^"]*)(")/m, version)
  );
}

export function snapshotVersionFiles() {
  return Object.fromEntries(
    Object.entries(versionFiles).map(([key, path]) => [key, readFileSync(path, "utf8")])
  );
}

export function restoreVersionFiles(snapshot) {
  for (const [key, content] of Object.entries(snapshot)) {
    writeFileSync(versionFiles[key], content);
  }
}
