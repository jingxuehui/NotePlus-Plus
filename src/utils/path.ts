import { isWindows } from "./platform";

/** 取路径最后一段（文件名 / 文件夹名），同时兼容 macOS 的 / 与 Windows 的 \ 分隔符 */
export function baseName(path: string): string {
  return path.split(/[\\/]/).filter(Boolean).pop() ?? path;
}

/** 取路径所在目录，兼容 / 与 \ 分隔符 */
export function dirName(path: string): string {
  const i = Math.max(path.lastIndexOf("/"), path.lastIndexOf("\\"));
  return i <= 0 ? path : path.slice(0, i);
}

/**
 * 路径比较用的归一化：统一分隔符、去尾斜杠；Windows 下忽略大小写。
 * 不用于实际文件访问，只用于 key / 前缀匹配。
 */
export function normalizePath(path: string): string {
  const s = path.replace(/\\/g, "/").replace(/\/+$/, "");
  return isWindows ? s.toLowerCase() : s;
}

/** 拼接目录与名称，使用当前平台的分隔符 */
export function joinPath(dir: string, name: string): string {
  const parent = dir.replace(/[\\/]+$/, "");
  const sep = isWindows ? "\\" : "/";
  return `${parent}${sep}${name}`;
}
