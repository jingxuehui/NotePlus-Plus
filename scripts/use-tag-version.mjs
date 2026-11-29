// CI 按 Git tag 同步版本号（tag 由发版脚本通过 GitHub API 创建，指向已提交的代码）。
// 用法：node scripts/use-tag-version.mjs "$GITHUB_REF_NAME"
import { writeVersion, readVersion } from "./version-utils.mjs";

const tag = process.argv[2] ?? process.env.GITHUB_REF_NAME;
if (!tag) throw new Error("请提供 tag，例如 v0.1.7 或 v0.1.8-beta.1");
const version = tag.replace(/^v/, "");
if (!/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(version)) {
  throw new Error(`非法版本 tag: ${tag}`);
}
writeVersion(version);
console.log(`已按 tag ${tag} 设置版本: ${readVersion()}`);
