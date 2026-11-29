// Windows CI 构建并上传安装包后，把 windows-x86_64 合入已有的更新清单。
// 稳定版：合并到版本 release 的 latest.json；预览版：合并到固定 preview release 的
// latest-preview.json，URL 指向版本 release 中的 Windows 安装包。
// 用法：node scripts/merge-windows-manifest.mjs --tag vX.Y.Z [--preview]
import { readFileSync, existsSync, readdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { homedir } from "node:os";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const repo = "jingxuehui/NotePlus-Plus";

const args = process.argv.slice(2);
const tagIdx = args.indexOf("--tag");
const tag = (tagIdx >= 0 ? args[tagIdx + 1] : process.env.RELEASE_TAG) ?? "";
const preview = args.includes("--preview");
if (!tag) throw new Error("请提供 --tag，例如 --tag v0.1.8 或 --tag v0.1.8-beta.1");
const version = tag.replace(/^v/, "");
const manifestName = preview ? "latest-preview.json" : "latest.json";
const targetTag = preview ? "preview" : tag;

function loadTokens() {
  let tokens = { GH_TOKEN: process.env.GH_TOKEN };
  const envFile = join(homedir(), ".noteplus-release.env");
  if (existsSync(envFile)) {
    for (const line of readFileSync(envFile, "utf8").split(/\r?\n/)) {
      const m = line.match(/^\s*([A-Z_]+)\s*=\s*(.+?)\s*$/);
      if (m && !tokens[m[1]]) tokens[m[1]] = m[2];
    }
  }
  return tokens;
}

async function request(url, { method = "GET", headers = {}, body } = {}) {
  const res = await fetch(url, { method, headers, body });
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch { /* 非 JSON */ }
  if (!res.ok) throw new Error(`${method} ${url} -> ${res.status}\n${text.slice(0, 500)}`);
  return json ?? text;
}

function authHeaders(token, extra = {}) {
  return {
    Authorization: `Bearer ${token}`,
    Accept: "application/vnd.github+json",
    ...extra,
  };
}

async function findRelease(token, releaseTag, headers) {
  try {
    const release = await request(
      `https://api.github.com/repos/${repo}/releases/tags/${releaseTag}`,
      { headers }
    );
    if (release?.id) return release;
  } catch { /* release 不存在 */ }
  return null;
}

async function ensureRelease(token) {
  const headers = authHeaders(token, { "Content-Type": "application/json" });
  const existing = await findRelease(token, targetTag, headers);
  if (existing) return existing;
  if (!preview) throw new Error(`未找到 release: ${targetTag}`);
  const created = await request(`https://api.github.com/repos/${repo}/releases`, {
    method: "POST",
    headers,
    body: JSON.stringify({
      tag_name: targetTag,
      name: "NotePlus+ 预览版通道",
      body: `当前预览版：v${version}\n\n更新清单 latest-preview.json 始终指向最新预览构建。`,
      draft: false,
      prerelease: true,
    }),
  });
  if (!created?.id) throw new Error(`创建预览通道 release 失败: ${JSON.stringify(created).slice(0, 300)}`);
  console.log(`GitHub: 已创建预览通道 release ${targetTag}`);
  return created;
}

async function readManifest() {
  // 公开仓库可直接从 releases/download 读取；清单缺失时构造最小清单
  try {
    const res = await fetch(
      `https://github.com/${repo}/releases/download/${targetTag}/${manifestName}`
    );
    if (res.ok) return JSON.parse(await res.text());
  } catch { /* 使用最小清单 */ }
  return {
    version,
    notes: `NotePlus+ ${version}`,
    pub_date: new Date().toISOString(),
    platforms: {},
  };
}

function findWindowsArtifact() {
  const bundle = join(root, "src-tauri", "target", "release", "bundle");
  const candidates = [
    { dir: join(bundle, "nsis"), ext: ".exe" },
    { dir: join(bundle, "msi"), ext: ".msi" },
  ];
  for (const { dir, ext } of candidates) {
    if (!existsSync(dir)) continue;
    const file = readdirSync(dir).find((n) => n.endsWith(ext) && !n.endsWith(`${ext}.sig`));
    if (!file) continue;
    const sig = join(dir, `${file}.sig`);
    if (existsSync(sig)) return { path: join(dir, file), name: file, sig };
  }
  return null;
}

async function uploadManifest(release, token, manifest) {
  const headers = authHeaders(token);
  const existing = (release.assets ?? []).find((a) => a.name === manifestName);
  if (existing) {
    await request(
      `https://api.github.com/repos/${repo}/releases/assets/${existing.id}`,
      { method: "DELETE", headers: authHeaders(token) }
    );
    console.log(`GitHub: 已删除旧 ${manifestName}`);
  }
  const uploadUrl = release.upload_url.split("{")[0];
  await request(`${uploadUrl}?name=${encodeURIComponent(manifestName)}`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/octet-stream" },
    body: Buffer.from(`${JSON.stringify(manifest, null, 2)}\n`),
  });
  console.log(`GitHub: 已上传 ${manifestName}`);
}

const token = loadTokens().GH_TOKEN;
if (!token) throw new Error("未找到 GH_TOKEN（环境变量或 ~/.noteplus-release.env）");

const release = await ensureRelease(token);
const manifest = await readManifest();
const artifact = findWindowsArtifact();
if (!artifact) {
  console.warn("警告：未找到带签名的 Windows 安装包（*.exe.sig / *.msi.sig），跳过合并");
  process.exit(0);
}

manifest.version = manifest.version || version;
manifest.notes = manifest.notes || `NotePlus+ ${version}`;
manifest.pub_date = manifest.pub_date || new Date().toISOString();
manifest.platforms = manifest.platforms || {};
manifest.platforms["windows-x86_64"] = {
  signature: readFileSync(artifact.sig, "utf8"),
  url: `https://github.com/${repo}/releases/download/${tag}/${artifact.name}`,
};
await uploadManifest(release, token, manifest);
console.log(
  `${preview ? "预览版" : "正式版"} ${version} 的 ${manifestName} 已合入 windows-x86_64: ${artifact.name}`
);
