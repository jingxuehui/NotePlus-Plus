// 正式版打包后自动推送安装包到 GitHub Release 与 Gitee Release
// 用法：pnpm release:upload  （或 pnpm release && pnpm release:upload）
// Token 来源（二选一，不写入仓库）：
//   1. 环境变量 GH_TOKEN / GITEE_TOKEN
//   2. 本机文件 ~/.noteplus-release.env，内容格式：
//      GH_TOKEN=github_pat_xxx
//      GITEE_TOKEN=xxx
import { readFileSync, writeFileSync, existsSync, readdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { homedir } from "node:os";
import { fileURLToPath } from "node:url";
import { releaseNotesFor, unreleasedNotes } from "./changelog.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const previewRelease = process.argv.includes("--preview");

// Release 正文取自 CHANGELOG.md 对应版本段落；预览版优先取尚未归类的提交
function releaseBody(version) {
  if (previewRelease) {
    const base = version.replace(/-beta\.\d+$/, "");
    const notes = unreleasedNotes() ?? releaseNotesFor(base) ?? "";
    return `预览版 ${version}（基于 v${base}）${notes ? `\n\n${notes}` : ""}`;
  }
  return releaseNotesFor(version) ?? `NotePlus+ 正式版 ${version}`;
}

// ---------- 读取 token ----------
function loadTokens() {
  let tokens = { GH_TOKEN: process.env.GH_TOKEN, GITEE_TOKEN: process.env.GITEE_TOKEN };
  const envFile = join(homedir(), ".noteplus-release.env");
  if (existsSync(envFile)) {
    for (const line of readFileSync(envFile, "utf8").split(/\r?\n/)) {
      const m = line.match(/^\s*([A-Z_]+)\s*=\s*(.+?)\s*$/);
      if (m && !tokens[m[1]]) tokens[m[1]] = m[2];
    }
  }
  return tokens;
}

// ---------- 版本号 ----------
function getVersion() {
  const conf = readFileSync(join(root, "src-tauri", "tauri.conf.json"), "utf8");
  return conf.match(/"version"\s*:\s*"([^"]+)"/)[1];
}

// ---------- 查找打包产物（dmg / 应用内更新包 / Windows 安装器及签名） ----------
function findArtifacts() {
  const dir = join(root, "src-tauri", "target", "release", "bundle");
  const out = [];
  for (const sub of ["dmg", "macos", "nsis", "msi"]) {
    const p = join(dir, sub);
    if (!existsSync(p)) continue;
    for (const f of readdirSync(p)) {
      if (
        f.endsWith(".dmg") ||
        f.endsWith(".app.tar.gz") ||
        f.endsWith(".app.tar.gz.sig") ||
        f.endsWith(".exe") ||
        f.endsWith(".exe.sig") ||
        f.endsWith(".msi") ||
        f.endsWith(".msi.sig")
      ) {
        out.push(join(p, f));
      }
    }
  }
  if (out.length === 0) throw new Error("未找到打包产物，请先执行 pnpm release");
  return out;
}

// ---------- 生成应用内更新清单 ----------
// 稳定版写入 latest.json（跟随 latest release），预览版写入 latest-preview.json
// （跟随固定的 preview prerelease，避免覆盖稳定版更新通道）。
// 平台 URL 指向对应 release 资产（macOS .app.tar.gz / Windows NSIS 安装器），
// signature 取对应 .sig 文件的完整内容。
function makeLatestJson(version, artifacts) {
  const byName = new Map(artifacts.map((f) => [f.split("/").pop(), f]));
  const base = `https://github.com/jingxuehui/NotePlus-Plus/releases/download/v${version}`;
  const platforms = {};
  const macTar = [...byName.keys()].find((n) => n.endsWith(".app.tar.gz"));
  if (macTar && byName.has(`${macTar}.sig`)) {
    platforms["darwin-aarch64"] = {
      signature: readFileSync(byName.get(`${macTar}.sig`), "utf8"),
      url: `${base}/${macTar}`,
    };
  }
  const winExe = [...byName.keys()].find((n) => n.endsWith(".exe"));
  if (winExe && byName.has(`${winExe}.sig`)) {
    platforms["windows-x86_64"] = {
      signature: readFileSync(byName.get(`${winExe}.sig`), "utf8"),
      url: `${base}/${winExe}`,
    };
  }
  if (Object.keys(platforms).length === 0) {
    console.warn("警告：缺少带签名的更新产物（*.app.tar.gz / *.exe + *.sig），跳过生成 latest.json");
    return null;
  }
  const manifestName = previewRelease ? "latest-preview.json" : "latest.json";
  const latest = {
    version,
    notes: releaseBody(version),
    pub_date: new Date().toISOString(),
    platforms,
  };
  const outPath = join(root, "src-tauri", "target", "release", "bundle", manifestName);
  writeFileSync(outPath, `${JSON.stringify(latest, null, 2)}\n`);
  console.log(`已生成 ${manifestName}（${Object.keys(platforms).join(", ")}）`);
  return outPath;
}

async function request(url, { method = "GET", headers = {}, body } = {}) {
  const res = await fetch(url, { method, headers, body });
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch { /* 非 JSON */ }
  if (!res.ok) throw new Error(`${method} ${url} -> ${res.status}\n${text.slice(0, 500)}`);
  return json ?? text;
}

// ---------- GitHub Release ----------
async function pushGitHub(version, artifacts, token) {
  const repo = "jingxuehui/NotePlus-Plus";
  const tag = `v${version}`;
  const headers = {
    Authorization: `Bearer ${token}`,
    Accept: "application/vnd.github+json",
    "Content-Type": "application/json",
  };
  // 若 release 已存在则复用
  let release;
  try {
    release = await request(`https://api.github.com/repos/${repo}/releases/tags/${tag}`, { headers });
  } catch {
    release = await request(`https://api.github.com/repos/${repo}/releases`, {
      method: "POST",
      headers,
      body: JSON.stringify({
        tag_name: tag,
        name: previewRelease ? `NotePlus+ ${version}（预览版）` : `NotePlus+ ${version}`,
        body: releaseBody(version),
        draft: false,
        prerelease: previewRelease,
      }),
    });
  }
  // 更新清单只放在对应的通道 release 中：稳定版放版本 release，预览版放固定 preview release
  const versionedArtifacts = previewRelease
    ? artifacts.filter((f) => !f.split("/").pop().endsWith("latest-preview.json"))
    : artifacts;
  const uploadUrl = release.upload_url.split("{")[0];
  for (const file of versionedArtifacts) {
    const name = file.split("/").pop();
    const existing = (release.assets ?? []).find((a) => a.name === name);
    if (existing) {
      // latest.json 每次发布都可能变化（pub_date / notes），存在则覆盖
      if (name === "latest.json") {
        await request(
          `https://api.github.com/repos/${repo}/releases/assets/${existing.id}`,
          { method: "DELETE", headers: { Authorization: `Bearer ${token}` } }
        );
        console.log("GitHub: 已删除旧 latest.json，准备覆盖");
      } else {
        console.log(`GitHub: ${name} 已存在，跳过`);
        continue;
      }
    }
    await request(`${uploadUrl}?name=${encodeURIComponent(name)}`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/octet-stream" },
      body: readFileSync(file),
    });
    console.log(`GitHub: 已上传 ${name}`);
  }
  console.log(`GitHub Release: https://github.com/${repo}/releases/tag/${tag}`);
  if (previewRelease) await pushPreviewChannel(version, artifacts, token);
}

// 预览版更新通道：固定 tag=preview 的 prerelease，始终提供最新的 latest-preview.json。
// 使用 prerelease=true 可避免它成为 latest release，从而不覆盖稳定版更新端点。
async function pushPreviewChannel(version, artifacts, token) {
  const repo = "jingxuehui/NotePlus-Plus";
  const tag = "preview";
  const headers = {
    Authorization: `Bearer ${token}`,
    Accept: "application/vnd.github+json",
    "Content-Type": "application/json",
  };
  let release;
  try {
    release = await request(`https://api.github.com/repos/${repo}/releases/tags/${tag}`, { headers });
  } catch {
    release = await request(`https://api.github.com/repos/${repo}/releases`, {
      method: "POST",
      headers,
      body: JSON.stringify({
        tag_name: tag,
        name: "NotePlus+ 预览版通道",
        body: `当前预览版：v${version}\n\n更新清单 latest-preview.json 始终指向最新预览构建。`,
        draft: false,
        prerelease: true,
      }),
    });
  }
  const manifest = artifacts.find((f) => f.split("/").pop() === "latest-preview.json");
  if (!manifest) throw new Error("未找到 latest-preview.json，无法更新预览通道");
  const uploadUrl = release.upload_url.split("{")[0];
  const existing = (release.assets ?? []).find((a) => a.name === "latest-preview.json");
  if (existing) {
    await request(
      `https://api.github.com/repos/${repo}/releases/assets/${existing.id}`,
      { method: "DELETE", headers: { Authorization: `Bearer ${token}` } }
    );
    console.log("GitHub: 已删除旧 latest-preview.json，准备覆盖");
  }
  await request(`${uploadUrl}?name=latest-preview.json`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/octet-stream" },
    body: readFileSync(manifest),
  });
  console.log(`GitHub 预览通道: https://github.com/${repo}/releases/tag/${tag}`);
}

// ---------- Gitee Release ----------
async function pushGitee(version, artifacts, token) {
  const owner = "jingxuehui";
  const repo = "NotePlus-Plus";
  const tag = `v${version}`;
  const headers = { "Content-Type": "application/json" };
  // 注意：Gitee 的 token 放 query 参数会返回 null，必须放在 body 中；
  // 且 tag 不存在时该接口返回 200 + "null" 而非 404
  let release = null;
  try {
    const r = await request(`https://gitee.com/api/v5/repos/${owner}/${repo}/releases/tags/${tag}`);
    if (r && typeof r === "object" && r.id) release = r;
  } catch { /* tag 不存在 */ }
  if (!release) {
    release = await request(
      `https://gitee.com/api/v5/repos/${owner}/${repo}/releases`,
      {
        method: "POST",
        headers,
        body: JSON.stringify({
          access_token: token,
          tag_name: tag,
          name: previewRelease ? `NotePlus+ ${version}（预览版）` : `NotePlus+ ${version}`,
          body: releaseBody(version),
          target_commitish: "main",
          prerelease: previewRelease,
        }),
      }
    );
  }
  if (!release?.id) throw new Error(`Gitee 创建发行版失败: ${JSON.stringify(release).slice(0, 300)}`);
  // 上传 dmg、应用内更新包与 Windows 安装器（.sig 与 latest.json 仅 GitHub 需要）
  const giteeRe = /\.(dmg|exe|msi|app\.tar\.gz)$/;
  for (const file of artifacts.filter((f) => giteeRe.test(f.split("/").pop()))) {
    const name = file.split("/").pop();
    const norm = (s) => s.replace(/\+/g, " ").replace(/\s+/g, " ").trim();
    const existing = (release.assets ?? []).some((a) => norm(a.name) === norm(name));
    if (existing) {
      console.log(`Gitee: ${name} 已存在，跳过`);
      continue;
    }
    // Gitee attach 需要 multipart
    const form = new FormData();
    form.append("access_token", token);
    const buf = readFileSync(file);
    form.append("file", new Blob([buf]), name);
    const res = await fetch(
      `https://gitee.com/api/v5/repos/${owner}/${repo}/releases/${release.id}/attach_files`,
      { method: "POST", body: form }
    );
    if (!res.ok) throw new Error(`Gitee 上传失败 ${name}: ${res.status}\n${await res.text()}`);
    console.log(`Gitee: 已上传 ${name}`);
  }
  console.log(`Gitee Release: https://gitee.com/${owner}/${repo}/releases/tag/${tag}`);
}

// ---------- 主流程 ----------
const tokens = loadTokens();
const version = getVersion();
const artifacts = findArtifacts();
const latestJson = makeLatestJson(version, artifacts);
if (latestJson) artifacts.push(latestJson);
console.log(`${previewRelease ? "预览版" : "正式版"} ${version}，产物: ${artifacts.map((f) => f.split("/").pop()).join(", ")}`);

const failed = [];
if (tokens.GH_TOKEN) {
  try { await pushGitHub(version, artifacts, tokens.GH_TOKEN); }
  catch (e) { failed.push(`GitHub: ${e.message}`); }
} else failed.push("GitHub: 未配置 GH_TOKEN");

if (tokens.GITEE_TOKEN) {
  try { await pushGitee(version, artifacts, tokens.GITEE_TOKEN); }
  catch (e) { failed.push(`Gitee: ${e.message}`); }
} else failed.push("Gitee: 未配置 GITEE_TOKEN");

if (failed.length) {
  console.error("\n以下推送失败:\n" + failed.join("\n---\n"));
  process.exit(1);
}
console.log("\n全部推送完成");
