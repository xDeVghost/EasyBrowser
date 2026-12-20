const lazy = {};
ChromeUtils.defineESModuleGetters(lazy, {
  AsyncShutdown: "resource://gre/modules/AsyncShutdown.sys.mjs",
  EasyBrowserConfig: "moz-src:///browser/components/custom/EasyBrowserConfig.sys.mjs",
  EasyBrowserRouting: "moz-src:///browser/components/custom/EasyBrowserRouting.sys.mjs",
  EasyBrowserZapret: "moz-src:///browser/components/custom/EasyBrowserZapret.sys.mjs",
  Subprocess: "resource://gre/modules/Subprocess.sys.mjs",
  clearTimeout: "resource://gre/modules/Timer.sys.mjs",
  setTimeout: "resource://gre/modules/Timer.sys.mjs",
});

const PROGRESS_TOPIC = "easybrowser-telegram-progress";
const TELEGRAM_HARD_LIMIT_BYTES = 50 * 1024 * 1024;
const ALLOWED_YT_HOSTS = new Set([
  "youtube.com",
  "www.youtube.com",
  "m.youtube.com",
  "music.youtube.com",
  "youtu.be",
]);
const COOKIE_HOSTS = ["youtube.com", "google.com", "googlevideo.com"];

let activeProc = null;
let activeJobPromise = null;
let blockerRegistered = false;
let pendingWebVideo = null;
let pendingCleanupTimer = null;

async function cleanupPendingWebVideo() {
  if (pendingCleanupTimer !== null) {
    lazy.clearTimeout(pendingCleanupTimer);
    pendingCleanupTimer = null;
  }
  const current = pendingWebVideo;
  pendingWebVideo = null;
  if (current?.dirPath) {
    try {
      await IOUtils.remove(current.dirPath, { recursive: true, ignoreAbsent: true });
    } catch (error) {
      console.warn("EasyBrowserTelegram: failed to remove pending temp dir", error);
    }
  }
}

function bytesToBase64(bytes) {
  let binary = "";
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const sub = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode.apply(null, sub);
  }
  return btoa(binary);
}

function registerShutdownBlocker() {
  if (blockerRegistered) {
    return;
  }
  blockerRegistered = true;
  lazy.AsyncShutdown.profileBeforeChange.addBlocker(
    "EasyBrowserTelegram: stop yt-dlp and cleanup temp",
    async () => {
      if (activeProc) {
        try {
          await activeProc.kill();
        } catch {
          // Process already exited.
        }
        activeProc = null;
      }
      await cleanupPendingWebVideo();
    }
  );
}

function notifyProgress(payload) {
  try {
    Services.obs.notifyObservers(null, PROGRESS_TOPIC, JSON.stringify(payload));
  } catch (error) {
    console.warn("EasyBrowserTelegram: failed to notify progress", error);
  }
}

function validateYouTubeUrl(rawUrl) {
  if (typeof rawUrl !== "string" || !rawUrl.trim()) {
    throw new Error("Не указана ссылка на видео.");
  }
  let parsed;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    throw new Error("Некорректная ссылка на видео.");
  }
  if (!["http:", "https:"].includes(parsed.protocol)) {
    throw new Error("Неподдерживаемый протокол ссылки.");
  }
  const host = parsed.hostname.toLowerCase();
  if (!ALLOWED_YT_HOSTS.has(host)) {
    throw new Error("Отправка поддерживается только для видео с YouTube.");
  }
  return parsed.href;
}

async function resolveYtDlpBinary(configuredPath) {
  if (configuredPath && (await IOUtils.exists(configuredPath))) {
    return configuredPath;
  }
  for (const dirKey of ["GreD", "XCurProcD"]) {
    try {
      const base = Services.dirsvc.get(dirKey, Ci.nsIFile);
      for (const prefix of [[], ["browser"]]) {
        const candidate = PathUtils.join(base.path, ...prefix, "easybrowser", "yt-dlp.exe");
        if (await IOUtils.exists(candidate)) {
          return candidate;
        }
      }
    } catch {
      // Try next directory key.
    }
  }
  for (const name of ["yt-dlp.exe", "yt-dlp"]) {
    try {
      const found = await lazy.Subprocess.pathSearch(name);
      if (found) {
        return found;
      }
    } catch {
      // Not in PATH.
    }
  }
  return null;
}

function matchesCookieHost(domain) {
  const clean = String(domain || "").toLowerCase().replace(/^\./, "");
  return COOKIE_HOSTS.some(host => clean === host || clean.endsWith("." + host));
}

async function exportYouTubeCookies(filePath) {
  const lines = ["# Netscape HTTP Cookie File"];
  const seen = new Set();
  const allCookies = [];

  try {
    for (const c of Services.cookies.cookies) {
      allCookies.push(c);
    }
  } catch {
    for (const host of COOKIE_HOSTS) {
      try {
        for (const c of Services.cookies.getCookiesFromHost(host, {})) {
          allCookies.push(c);
        }
      } catch {
        // Ignore host lookup failure.
      }
    }
  }

  for (const cookie of allCookies) {
    const domain = cookie.host || "";
    if (!matchesCookieHost(domain)) {
      continue;
    }
    const name = cookie.name || "";
    const path = cookie.path || "/";
    const key = `${domain}\t${path}\t${name}`;
    if (!domain || !name || seen.has(key)) {
      continue;
    }
    seen.add(key);
    const includeSubdomains = domain.startsWith(".") ? "TRUE" : "FALSE";
    const isSecure = cookie.isSecure ? "TRUE" : "FALSE";
    const rawExpiry = Number(cookie.expiry) || 0;
    const expirySec = rawExpiry > 1e12 ? Math.floor(rawExpiry / 1000) : Math.floor(rawExpiry);
    const expiry = cookie.isSession ? "0" : String(Math.max(0, expirySec));
    lines.push(
      `${domain}\t${includeSubdomains}\t${path}\t${isSecure}\t${expiry}\t${name}\t${cookie.value || ""}`
    );
  }

  await IOUtils.writeUTF8(filePath, lines.join("\n") + "\n");
  return seen.size;
}

function detectVideoFileMeta(filePath) {
  const baseName = PathUtils.filename(filePath) || "video.mp4";
  const lower = baseName.toLowerCase();
  if (lower.endsWith(".mp4")) {
    return { fileName: baseName, mimeType: "video/mp4" };
  }
  if (lower.endsWith(".webm")) {
    return { fileName: baseName, mimeType: "video/webm" };
  }
  if (lower.endsWith(".mkv")) {
    return { fileName: baseName, mimeType: "video/x-matroska" };
  }
  return { fileName: `${baseName}.mp4`, mimeType: "video/mp4" };
}

async function resolveMediaProxyUrl() {
  try {
    const routing = await lazy.EasyBrowserConfig.getRouting();
    const explicitPort = routing?.mediaProxy?.port ?? routing?.mediaPort;
    if (routing?.enabled === true && Number.isInteger(explicitPort) && explicitPort > 0) {
      return `socks5h://127.0.0.1:${explicitPort}`;
    }
    const dpiPort = lazy.EasyBrowserZapret.getDpiProxyPort();
    if (Number.isInteger(dpiPort) && dpiPort > 0) {
      return `socks5h://127.0.0.1:${dpiPort}`;
    }
    const tunnelUrl = lazy.EasyBrowserRouting.getActiveTunnelProxyUrl();
    if (tunnelUrl) {
      return tunnelUrl;
    }
  } catch {
    // Direct / Zapret WinDivert path.
  }
  return null;
}

async function findDownloadedVideo(dirPath) {
  const entries = await IOUtils.getChildren(dirPath);
  const candidates = [];
  for (const fullPath of entries) {
    const lower = fullPath.toLowerCase();
    if (
      lower.endsWith("cookies.txt") ||
      lower.endsWith(".part") ||
      lower.endsWith(".ytdl") ||
      lower.endsWith(".tmp")
    ) {
      continue;
    }
    try {
      const stat = await IOUtils.stat(fullPath);
      if (stat.type === "regular" && stat.size > 0) {
        candidates.push({ path: fullPath, size: stat.size });
      }
    } catch {
      // Skip unreadable entry.
    }
  }
  candidates.sort((a, b) => {
    const aMp4 = a.path.toLowerCase().endsWith(".mp4") ? 1 : 0;
    const bMp4 = b.path.toLowerCase().endsWith(".mp4") ? 1 : 0;
    if (aMp4 !== bMp4) {
      return bMp4 - aMp4;
    }
    return b.size - a.size;
  });
  return candidates[0] || null;
}

async function readStreamWithProgress(stream, onLine) {
  let buffer = "";
  let all = "";
  while (true) {
    const chunk = await stream.readString();
    if (!chunk) {
      break;
    }
    all += chunk;
    buffer += chunk;
    const parts = buffer.split(/\r?\n|\r/);
    buffer = parts.pop() || "";
    for (const line of parts) {
      onLine?.(line);
    }
  }
  if (buffer) {
    onLine?.(buffer);
  }
  return all;
}

function formatFriendlyYtDlpError(rawDetail) {
  const txt = String(rawDetail || "");
  if (/max-filesize|File is larger than/i.test(txt)) {
    return "Видео слишком большое для отправки. Попробуйте более короткий ролик.";
  }
  if (/ProxyError|Unable to connect|timed out|Connection reset|getaddrinfo/i.test(txt)) {
    return "Не удалось подключиться к YouTube для скачивания видео. Проверьте соединение.";
  }
  if (/Sign in to confirm|confirm you.?re not a bot/i.test(txt)) {
    return "YouTube попросил подтвердить вход. Войдите в аккаунт на YouTube и попробуйте снова.";
  }
  if (/Video unavailable|Private video/i.test(txt)) {
    return "Это видео недоступно для скачивания.";
  }
  if (/aborted|cancelled|killed/i.test(txt)) {
    return "Скачивание отменено.";
  }
  return txt
    ? `Не удалось скачать видео: ${txt.slice(0, 180)}`
    : "Не удалось скачать видео. Попробуйте ещё раз.";
}

async function resolveJsRuntime(ytDlpBinaryPath) {
  const candidates = [];
  if (ytDlpBinaryPath) {
    try {
      const parentDir = PathUtils.parent(ytDlpBinaryPath);
      if (parentDir) {
        candidates.push({ kind: "deno", path: PathUtils.join(parentDir, "deno.exe") });
      }
    } catch {
      // Ignore invalid parent path.
    }
  }
  for (const dirKey of ["GreD", "XCurProcD"]) {
    try {
      const base = Services.dirsvc.get(dirKey, Ci.nsIFile);
      for (const prefix of [[], ["browser"]]) {
        candidates.push({
          kind: "deno",
          path: PathUtils.join(base.path, ...prefix, "easybrowser", "deno.exe"),
        });
      }
    } catch {
      // Try next directory key.
    }
  }
  for (const cand of candidates) {
    if (await IOUtils.exists(cand.path)) {
      return `${cand.kind}:${cand.path}`;
    }
  }
  for (const [kind, bin] of [
    ["deno", "deno.exe"],
    ["deno", "deno"],
    ["node", "node.exe"],
    ["node", "node"],
  ]) {
    try {
      const found = await lazy.Subprocess.pathSearch(bin);
      if (found) {
        return `${kind}:${found}`;
      }
    } catch {
      // Not in PATH.
    }
  }
  return null;
}

async function runYtDlpDownload({
  binaryPath,
  argsPrefix = [],
  videoUrl,
  cookiesPath,
  outDir,
  maxFileSizeMb,
  proxyUrl,
  contactName,
}) {
  registerShutdownBlocker();
  const limitMb = Math.max(5, Math.min(49, Number(maxFileSizeMb) || 48));
  // Prefer progressive single-file MP4 (video+audio already muxed) so ffmpeg is never required.
  const formatSelector =
    `best[ext=mp4][vcodec!=none][acodec!=none][filesize<=${limitMb}M]/` +
    `best[ext=mp4][vcodec!=none][acodec!=none][height<=720]/` +
    `best[vcodec!=none][acodec!=none][height<=720]/` +
    `18/best`;

  const jsRuntime = await resolveJsRuntime(binaryPath);
  const outputTemplate = PathUtils.join(outDir, "video.%(ext)s");
  const args = [
    ...argsPrefix,
    "--no-playlist",
    "--newline",
    "--socket-timeout",
    "20",
    "--retries",
    "2",
    "--fragment-retries",
    "2",
    "--cookies",
    cookiesPath,
    "--format",
    formatSelector,
    "--max-filesize",
    `${limitMb + 1}M`,
    "--output",
    outputTemplate,
  ];
  if (jsRuntime) {
    args.push("--js-runtimes", jsRuntime);
  }
  if (proxyUrl) {
    args.push("--proxy", proxyUrl);
  }
  args.push(videoUrl);

  const proc = await lazy.Subprocess.call({
    command: binaryPath,
    arguments: args,
    workdir: outDir,
    stdout: "pipe",
    stderr: "pipe",
  });
  activeProc = proc;
  let cancelled = false;
  proc._ebMarkCancelled = () => {
    cancelled = true;
  };

  let lastPct = -1;
  const parseLine = line => {
    const match = /\[download\]\s+(\d+(?:\.\d+)?)%/.exec(line);
    if (!match) {
      return;
    }
    const pct = Math.max(0, Math.min(99, Math.round(Number(match[1]))));
    if (pct !== lastPct) {
      lastPct = pct;
      notifyProgress({
        phase: "downloading",
        percent: pct,
        contactName,
        message: `Скачиваем видео… ${pct}%`,
      });
    }
  };

  const hardTimer = lazy.setTimeout(() => {
    if (activeProc === proc) {
      cancelled = true;
      proc.kill().catch(() => {});
    }
  }, 180000);

  let stdout = "";
  let stderr = "";
  try {
    [stdout, stderr] = await Promise.all([
      readStreamWithProgress(proc.stdout, parseLine),
      readStreamWithProgress(proc.stderr, parseLine),
    ]);
    const waitResult = await proc.wait();
    if (cancelled) {
      throw new Error("Скачивание отменено.");
    }
    if (waitResult.exitCode !== 0) {
      const lines = (stderr || stdout).trim().split(/\r?\n/).filter(Boolean);
      const errorLines = lines.filter(l => /\bERROR:/i.test(l));
      const detail = (errorLines.length ? errorLines : lines).slice(-2).join(" ");
      throw new Error(formatFriendlyYtDlpError(detail));
    }
  } finally {
    lazy.clearTimeout(hardTimer);
    if (activeProc === proc) {
      activeProc = null;
    }
  }

  return { stdout, stderr };
}

async function uploadVideoToTelegram({
  apiBaseUrl,
  botToken,
  chatId,
  filePath,
  title,
  timeoutMs = 120000,
}) {
  const bytes = await IOUtils.read(filePath);
  if (!bytes || bytes.byteLength === 0) {
    throw new Error("Скачанный файл видео оказался пустым.");
  }
  if (bytes.byteLength > TELEGRAM_HARD_LIMIT_BYTES) {
    throw new Error("Видео слишком большое для отправки через Telegram (лимит 50 МБ).");
  }

  const form = new FormData();
  form.append("chat_id", String(chatId));
  form.append("supports_streaming", "true");
  const safeCaption = String(title || "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 200);
  if (safeCaption) {
    form.append("caption", safeCaption);
  }
  const { fileName, mimeType } = detectVideoFileMeta(filePath);
  const fileObj = new File([bytes], fileName, {
    type: mimeType,
  });
  form.append("video", fileObj);

  const controller = new AbortController();
  const timer = lazy.setTimeout(() => controller.abort(new Error("timeout")), timeoutMs);
  try {
    const endpoint = `${apiBaseUrl}/bot${encodeURIComponent(botToken)}/sendVideo`;
    const response = await fetch(endpoint, {
      method: "POST",
      headers: { "X-EasyBrowser-Route": "1" },
      body: form,
      signal: controller.signal,
    });
    let body = null;
    try {
      body = await response.json();
    } catch {
      // Non-JSON response.
    }
    if (!response.ok || !body?.ok) {
      const desc = body?.description || `HTTP ${response.status}`;
      throw new Error(`Telegram не принял видео: ${desc}`);
    }
    return {
      ok: true,
      messageId: body.result?.message_id ?? null,
      fileSize: bytes.byteLength,
    };
  } finally {
    lazy.clearTimeout(timer);
  }
}

async function executeSendVideo(payload) {
  const videoUrl = validateYouTubeUrl(payload?.url);
  const title = typeof payload?.title === "string" ? payload.title.trim() : "";
  const requestedChatId = String(payload?.chatId || "").trim();

  const tgCfg = await lazy.EasyBrowserConfig.getTelegramInternalConfig();
  if (!tgCfg.botToken) {
    throw new Error("Не указан токен Telegram-бота в настройках браузера.");
  }
  const contact = tgCfg.contacts.find(c => c.chatId === requestedChatId);
  if (!contact) {
    throw new Error("Выбранный контакт не найден в настройках.");
  }

  const binaryPath = await resolveYtDlpBinary(tgCfg.ytDlpPath);
  if (!binaryPath) {
    throw new Error("Не найден компонент скачивания видео (yt-dlp.exe).");
  }

  const jobId = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const tmpRoot = PathUtils.join(PathUtils.profileDir, "easybrowser", "tmp");
  const jobDir = PathUtils.join(tmpRoot, `yt-${jobId}`);
  const cookiesPath = PathUtils.join(jobDir, "cookies.txt");

  await IOUtils.makeDirectory(jobDir);

  try {
    notifyProgress({
      phase: "preparing",
      percent: 5,
      contactName: contact.name,
      message: "Подготавливаем видео…",
    });

    const cookieCount = await exportYouTubeCookies(cookiesPath);
    const proxyUrl = await resolveMediaProxyUrl();

    notifyProgress({
      phase: "downloading",
      percent: 10,
      contactName: contact.name,
      message: "Скачиваем видео…",
    });

    await runYtDlpDownload({
      binaryPath,
      argsPrefix: tgCfg.ytDlpArgsPrefix,
      videoUrl,
      cookiesPath,
      outDir: jobDir,
      maxFileSizeMb: tgCfg.maxFileSizeMb,
      proxyUrl,
      contactName: contact.name,
    });

    const videoFile = await findDownloadedVideo(jobDir);
    if (!videoFile) {
      throw new Error("Видео не удалось сохранить (возможно, оно превышает лимит 50 МБ).");
    }

    notifyProgress({
      phase: "uploading",
      percent: 90,
      contactName: contact.name,
      message: `Отправляем в Телеграм (${contact.name})…`,
    });

    const uploaded = await uploadVideoToTelegram({
      apiBaseUrl: tgCfg.apiBaseUrl,
      botToken: tgCfg.botToken,
      chatId: contact.chatId,
      filePath: videoFile.path,
      title,
    });

    const donePayload = {
      ok: true,
      phase: "done",
      percent: 100,
      contactName: contact.name,
      fileSize: uploaded.fileSize,
      cookieCount,
      message: `Готово! Видео отправлено: ${contact.name}`,
    };
    notifyProgress(donePayload);
    return donePayload;
  } catch (error) {
    const errMsg = String(error?.message || error || "Не удалось отправить видео.");
    notifyProgress({
      ok: false,
      phase: "error",
      percent: 0,
      contactName: contact.name,
      message: errMsg,
    });
    throw error;
  } finally {
    try {
      await IOUtils.remove(jobDir, { recursive: true, ignoreAbsent: true });
    } catch (cleanupError) {
      console.warn("EasyBrowserTelegram: temp cleanup failed", cleanupError);
    }
  }
}

async function executePrepareForTelegramWeb(payload) {
  const videoUrl = validateYouTubeUrl(payload?.url);
  const title = typeof payload?.title === "string" ? payload.title.trim() : "";
  const target = payload?.target === "whatsapp" ? "whatsapp" : "telegram";
  const targetLabel = target === "whatsapp" ? "Ватсап" : "Телеграм";

  const tgCfg = await lazy.EasyBrowserConfig.getTelegramInternalConfig();
  const binaryPath = await resolveYtDlpBinary(tgCfg.ytDlpPath);
  if (!binaryPath) {
    throw new Error("Не найден компонент скачивания видео (yt-dlp.exe).");
  }

  await cleanupPendingWebVideo();

  const jobId = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const tmpRoot = PathUtils.join(PathUtils.profileDir, "easybrowser", "tmp");
  const jobDir = PathUtils.join(tmpRoot, `yt-web-${jobId}`);
  const cookiesPath = PathUtils.join(jobDir, "cookies.txt");

  await IOUtils.makeDirectory(jobDir);

  try {
    notifyProgress({
      phase: "preparing",
      percent: 5,
      message: "Подготавливаем видео…",
    });

    const cookieCount = await exportYouTubeCookies(cookiesPath);
    const proxyUrl = await resolveMediaProxyUrl();

    notifyProgress({
      phase: "downloading",
      percent: 10,
      message: "Скачиваем видео…",
    });

    const dlRes = await runYtDlpDownload({
      binaryPath,
      argsPrefix: tgCfg.ytDlpArgsPrefix,
      videoUrl,
      cookiesPath,
      outDir: jobDir,
      maxFileSizeMb: tgCfg.maxFileSizeMb,
      proxyUrl,
      contactName: targetLabel,
    });

    // Remove cookies file right after yt-dlp finishes.
    await IOUtils.remove(cookiesPath, { ignoreAbsent: true });

    const videoFile = await findDownloadedVideo(jobDir);
    if (!videoFile) {
      const combinedOut = `${dlRes?.stdout || ""}\n${dlRes?.stderr || ""}`;
      if (/max-filesize|File is larger than/i.test(combinedOut)) {
        throw new Error("Видео слишком большое для отправки. Попробуйте более короткий ролик.");
      }
      throw new Error("Не удалось сохранить видеофайл.");
    }

    const { fileName, mimeType } = detectVideoFileMeta(videoFile.path);

    pendingWebVideo = {
      id: jobId,
      target,
      filePath: videoFile.path,
      dirPath: jobDir,
      fileName,
      mimeType,
      title,
      size: videoFile.size,
      cookieCount,
      createdAt: Date.now(),
    };

    pendingCleanupTimer = lazy.setTimeout(() => {
      cleanupPendingWebVideo().catch(() => {});
    }, 15 * 60 * 1000);

    const readyPayload = {
      ok: true,
      phase: "ready",
      percent: 100,
      id: jobId,
      target,
      fileName,
      title,
      size: videoFile.size,
      cookieCount,
      message: `Видео скачано! Открываем ${targetLabel}…`,
    };
    notifyProgress(readyPayload);
    return readyPayload;
  } catch (error) {
    await IOUtils.remove(jobDir, { recursive: true, ignoreAbsent: true }).catch(() => {});
    const errMsg = String(error?.message || error || "Не удалось скачать видео.");
    notifyProgress({
      ok: false,
      phase: "error",
      percent: 0,
      message: errMsg,
    });
    throw error;
  }
}

export const EasyBrowserTelegram = {
  sendVideo(payload) {
    if (activeJobPromise) {
      return Promise.reject(new Error("Уже идёт отправка другого видео. Подождите немного."));
    }
    activeJobPromise = executeSendVideo(payload).finally(() => {
      activeJobPromise = null;
    });
    return activeJobPromise;
  },

  prepareVideoForTelegramWeb(payload) {
    if (activeJobPromise) {
      return Promise.reject(new Error("Уже идёт скачивание другого видео. Подождите немного."));
    }
    activeJobPromise = executePrepareForTelegramWeb(payload).finally(() => {
      activeJobPromise = null;
    });
    return activeJobPromise;
  },

  getPendingWebVideoMeta() {
    if (!pendingWebVideo) {
      return { pending: null };
    }
    return {
      pending: {
        id: pendingWebVideo.id,
        target: pendingWebVideo.target || "telegram",
        fileName: pendingWebVideo.fileName,
        title: pendingWebVideo.title,
        size: pendingWebVideo.size,
      },
    };
  },

  async consumePendingWebVideo(expectedId) {
    if (!pendingWebVideo) {
      return { ok: false, error: "Нет подготовленного видео." };
    }
    if (expectedId && pendingWebVideo.id !== expectedId) {
      return { ok: false, error: "Видео устарело, скачайте заново." };
    }
    const item = pendingWebVideo;
    try {
      const bytes = await IOUtils.read(item.filePath);
      const base64 = bytesToBase64(bytes);
      await cleanupPendingWebVideo();
      return {
        ok: true,
        id: item.id,
        fileName: item.fileName,
        title: item.title,
        mimeType: item.mimeType || "video/mp4",
        size: bytes.byteLength,
        base64,
      };
    } catch (error) {
      await cleanupPendingWebVideo();
      return {
        ok: false,
        error: String(error?.message || error || "Не удалось прочитать видеофайл."),
      };
    }
  },

  async cancelActive() {
    if (activeProc) {
      try {
        activeProc._ebMarkCancelled?.();
        await activeProc.kill();
      } catch {
        // Already exited.
      }
      activeProc = null;
    }
    await cleanupPendingWebVideo();
    return { ok: true };
  },

  async cancelPendingWebVideo() {
    await cleanupPendingWebVideo();
    return { ok: true };
  },

  isBusy() {
    return Boolean(activeJobPromise);
  },
};
