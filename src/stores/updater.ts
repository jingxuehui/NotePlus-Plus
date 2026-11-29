import { computed, ref, watch } from "vue";
import { getVersion } from "@tauri-apps/api/app";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { relaunch } from "@tauri-apps/plugin-process";
import { settings } from "./settings";
import { notify } from "./toast";
import { t } from "@/i18n";
import { fetchReleases, type ReleaseInfo } from "@/commands";

/**
 * 应用内自动更新（tauri-plugin-updater，按设置选择稳定/预览渠道）：
 * 启动后按设置检查对应渠道 → 下载并校验签名 → 原地替换应用 → 重启生效。
 * macOS 直接替换 .app bundle；Windows 运行 NSIS 静默安装后重启。
 * Release 列表（更新日志页）仍走 fetch_releases 拉取 GitHub / Gitee。
 */

const appVersion = ref(__APP_VERSION__);
const source = ref<"github" | "gitee">("gitee");
const releases = ref<ReleaseInfo[]>([]);
const checking = ref(false);
const loading = ref(false);
const loadError = ref("");

/** Rust 侧按渠道检查得到的更新摘要（缓存的 Update 资源由原生命令持有） */
interface ChannelUpdate {
  version: string;
  currentVersion: string;
  body: string | null;
  date: string | null;
}

const pendingUpdate = ref<ChannelUpdate | null>(null);
const downloading = ref(false);
const installed = ref(false);
const installError = ref("");
const progressPercent = ref<number | null>(null);
let initialized = false;

// 切换渠道后旧的待更新结果失效，需重新检查
watch(
  () => settings.updateChannel,
  () => {
    pendingUpdate.value = null;
    installed.value = false;
    installError.value = "";
    progressPercent.value = null;
  }
);

function compareVersions(a: string, b: string): number {
  const parse = (v: string) =>
    v.replace(/^v/i, "").split(/[.-]/).map((p) => Number.parseInt(p, 10) || 0);
  const pa = parse(a);
  const pb = parse(b);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (d !== 0) return d;
  }
  return 0;
}

const latest = computed<ReleaseInfo | null>(() => releases.value[0] ?? null);
const olderReleases = computed(() => releases.value.slice(1));
const updateVersion = computed(() => pendingUpdate.value?.version ?? "");
const hasUpdate = computed(
  () => !!pendingUpdate.value && pendingUpdate.value.version !== settings.ignoredVersion
);
const isDownloaded = computed(() => installed.value);
const downloadState = computed<"idle" | "downloading" | "done" | "error">(() => {
  if (!hasUpdate.value) return "idle";
  if (downloading.value) return "downloading";
  if (installed.value) return "done";
  if (installError.value) return "error";
  return "idle";
});

/** 更新说明：优先 updater manifest 的 notes，回退 release 列表里的正文 */
const updateNotes = computed(() => {
  const body = pendingUpdate.value?.body?.trim();
  if (body) return body;
  const matched = releases.value.find(
    (r) => compareVersions(r.tag, updateVersion.value) === 0
  );
  return matched?.body ?? "";
});

/** 拉取 releases（更新日志页展示），失败不影响应用内更新主流程 */
async function refreshReleases() {
  try {
    const data = await fetchReleases(source.value);
    if (!Array.isArray(data)) throw new Error(t("uc.badData"));
    // preview 是滚动更新通道的虚拟 release，不作为版本记录展示；
    // 稳定渠道隐藏 prerelease，预览渠道展示全部记录
    releases.value = data
      .filter((r) => r.tag !== "preview" && (settings.updateChannel === "preview" || !r.prerelease))
      .map((r) => ({
        tag: r.tag ?? "",
        name: r.name ?? "",
        body: typeof r.body === "string" ? r.body : "",
        publishedAt: r.publishedAt ?? "",
        htmlUrl: r.htmlUrl ?? "",
        prerelease: !!r.prerelease,
        assets: Array.isArray(r.assets) ? r.assets : [],
      }));
  } catch (e) {
    releases.value = [];
    loadError.value = e instanceof Error ? e.message : String(e);
  }
}

async function checkForUpdates() {
  if (loading.value) return;
  loading.value = true;
  loadError.value = "";
  try {
    await refreshReleases();
    if (!pendingUpdate.value && !installed.value) {
      const update = await invoke<ChannelUpdate | null>("check_channel_update", {
        channel: settings.updateChannel,
      });
      pendingUpdate.value = update;
    }
  } catch (e) {
    loadError.value = e instanceof Error ? e.message : String(e);
  } finally {
    loading.value = false;
  }
}

async function refreshManually() {
  if (checking.value) return;
  checking.value = true;
  try {
    await checkForUpdates();
  } finally {
    checking.value = false;
  }
}

/** 下载并安装更新（原地替换应用 / 静默运行安装器），完成后需重启生效 */
async function downloadAndInstall() {
  const update = pendingUpdate.value;
  if (!update || downloading.value || installed.value) return;
  downloading.value = true;
  installError.value = "";
  progressPercent.value = 0;
  let downloaded = 0;
  let unlisten: (() => void) | null = null;
  try {
    unlisten = await listen<{ chunk: number; total: number | null }>("updater-progress", (event) => {
      downloaded += event.payload.chunk;
      const total = event.payload.total ?? 0;
      if (total > 0) progressPercent.value = Math.min(100, Math.round((downloaded / total) * 100));
    });
    await invoke("install_channel_update");
    progressPercent.value = 100;
    // 保留 pendingUpdate：「重启应用」按钮与徽标依赖 hasUpdate
    installed.value = true;
    // 安装完成后提示并自动重启（与 dbx 行为一致），toast 留出展示时间
    notify(t("uc.autoInstalled", { tag: update.version }));
    window.setTimeout(() => void relaunch(), 1800);
  } catch (e) {
    installError.value = e instanceof Error ? e.message : String(e);
    progressPercent.value = null;
  } finally {
    unlisten?.();
    downloading.value = false;
  }
}

/** 重启应用加载新版本（更新已安装时） */
async function restartToUpdate() {
  if (!installed.value) return;
  await relaunch();
}

async function install() {
  if (installed.value) {
    await restartToUpdate();
    return;
  }
  if (!pendingUpdate.value) return;
  await downloadAndInstall();
  if (!installed.value && installError.value) {
    notify(t("uc.updateFailed", { err: installError.value }));
  }
}

function ignore() {
  if (!pendingUpdate.value) return;
  settings.ignoredVersion = pendingUpdate.value.version;
  pendingUpdate.value = null;
  installError.value = "";
  progressPercent.value = null;
}

/** 自动更新：有新版本时后台下载安装，安装完成后由 downloadAndInstall 统一触发重启 */
async function autoUpdate() {
  await checkForUpdates();
  const update = pendingUpdate.value;
  if (!update || update.version === settings.ignoredVersion) return;
  try {
    await downloadAndInstall();
    if (!installed.value && installError.value) {
      notify(t("uc.updateFailed", { err: installError.value }));
    }
  } catch (e) {
    notify(t("uc.updateFailed", { err: e instanceof Error ? e.message : String(e) }));
  }
}

/** 启动时初始化：自动更新关闭时不做后台检查 */
function initUpdater() {
  if (initialized) return;
  initialized = true;
  getVersion()
    .then((v) => { appVersion.value = v; })
    .catch(() => { /* 使用编译期版本 */ });
  if (settings.autoUpdate && settings.toolbar.updateButton) {
    // 延后到启动高峰之后，避免与会话恢复争抢网络与磁盘
    window.setTimeout(() => void autoUpdate().catch(() => {}), 8000);
  }
}

export const updater = {
  appVersion,
  source,
  releases,
  checking,
  downloading,
  loading,
  loadError,
  installError,
  progressPercent,
  installed,
  latest,
  olderReleases,
  hasUpdate,
  isDownloaded,
  updateVersion,
  updateNotes,
  downloadState,
  checkForUpdates,
  refreshManually,
  downloadAndInstall,
  restartToUpdate,
  install,
  ignore,
  initUpdater,
};
