const lazy = {};
ChromeUtils.defineESModuleGetters(lazy, {
  AsyncShutdown: "resource://gre/modules/AsyncShutdown.sys.mjs",
  EasyBrowserCerts: "moz-src:///browser/components/custom/EasyBrowserCerts.sys.mjs",
  EasyBrowserConfig: "moz-src:///browser/components/custom/EasyBrowserConfig.sys.mjs",
  EasyBrowserProcesses: "moz-src:///browser/components/custom/EasyBrowserProcesses.sys.mjs",
  EasyBrowserRouting: "moz-src:///browser/components/custom/EasyBrowserRouting.sys.mjs",
  Subprocess: "resource://gre/modules/Subprocess.sys.mjs",
  clearTimeout: "resource://gre/modules/Timer.sys.mjs",
  setTimeout: "resource://gre/modules/Timer.sys.mjs",
});

const PROGRESS_TOPIC = "easybrowser-network-progress";
const EXTERNAL_SERVICES = [
  "zapret",
  "GoodbyeDPI",
  "discordfix_zapret",
  "winws1",
  "winws2",
];

const DEFAULT_TARGETS = [
  { name: "YouTubeWeb", url: "https://www.youtube.com" },
  { name: "YouTubeShort", url: "https://youtu.be" },
  { name: "YouTubeImage", url: "https://i.ytimg.com" },
  { name: "YouTubeVideoRedirect", url: "https://redirector.googlevideo.com" },
  { name: "GoogleMain", url: "https://www.google.com" },
  { name: "GoogleGstatic", url: "https://www.gstatic.com" },
];

const BYEDPI_TARGETS = [
  { name: "YouTubeWeb", url: "https://www.youtube.com/" },
  { name: "YouTubeVideoRedirect", url: "https://redirector.googlevideo.com/" },
  { name: "WhatsAppWeb", url: "https://web.whatsapp.com/" },
];

const BYEDPI_STRATEGIES = [
  {
    id: "byedpi-fake-t4-s1",
    name: "ByeDPI Fake TTL 4 + Split",
    args: ["-f-1", "-t4", "-s1", "-d1", "-r1+s"],
  },
  {
    id: "byedpi-fake-t5-o1",
    name: "ByeDPI Fake TTL 5 + OOB",
    args: ["-f-1", "-t5", "-o1", "-r1+s"],
  },
  {
    id: "byedpi-fake-auto",
    name: "ByeDPI Fake Auto + Split",
    args: ["-f-1", "-r1+s", "-s1", "-A", "torst", "-d1"],
  },
  {
    id: "byedpi-s1-d1-tls",
    name: "ByeDPI Split + Disorder + TLS",
    args: ["-s1", "-d1", "-r1+s", "-a1"],
  },
  {
    id: "byedpi-fake-t6-d1",
    name: "ByeDPI Fake TTL 6 + Disorder",
    args: ["-f-1", "-t6", "-d1", "-r1+s"],
  },
  {
    id: "byedpi-fake-t3-s1",
    name: "ByeDPI Fake TTL 3 + Split",
    args: ["-f-1", "-t3", "-s1", "-d1", "-r1+s"],
  },
  {
    id: "byedpi-o1-tls",
    name: "ByeDPI OOB + TLS Record",
    args: ["-o1", "-d1", "-r1+s"],
  },
  {
    id: "byedpi-auto-all",
    name: "ByeDPI Universal Auto",
    args: ["-o1", "-r1+s", "-A", "torst,t", "-d1", "-s1", "-r1+s", "-A", "torst,t", "-f-1", "-t6", "-s1"],
  },
];

let activeProc = null;
let activeDpiPort = null;
let blockerRegistered = false;
let benchmarkPromise = null;
let shuttingDown = false;

let status = {
  phase: "idle",
  percent: 0,
  step: 0,
  total: 0,
  strategyId: null,
  selectedStrategy: null,
  score: null,
  external: null,
  message: "",
  uiDismissed: false,
  autoSetupAttempted: false,
};

function notifyProgress(patch) {
  status = { ...status, ...patch };
  try {
    Services.obs.notifyObservers(null, PROGRESS_TOPIC, JSON.stringify(status));
  } catch (error) {
    console.warn("EasyBrowserZapret: failed to notify progress", error);
  }
  return structuredClone(status);
}

function registerShutdownBlocker() {
  if (blockerRegistered) {
    return;
  }
  blockerRegistered = true;
  lazy.AsyncShutdown.profileBeforeChange.addBlocker(
    "EasyBrowserZapret: terminate winws2",
    () => {
      shuttingDown = true;
      return EasyBrowserZapret.stop();
    }
  );
}

async function readStdout(proc) {
  let out = "";
  while (true) {
    const chunk = await proc.stdout.readString();
    if (!chunk) {
      break;
    }
    out += chunk;
  }
  return out;
}

function drainStream(stream) {
  if (!stream) {
    return;
  }
  (async () => {
    try {
      while (await stream.readString()) {
        // Discard output so child process never blocks on full pipe buffer.
      }
    } catch {
      // Stream closed.
    }
  })();
}

async function firstExistingDir(relParts) {
  for (const dirKey of ["GreD", "XCurProcD"]) {
    try {
      const base = Services.dirsvc.get(dirKey, Ci.nsIFile);
      for (const prefix of [[], ["browser"]]) {
        const candidate = PathUtils.join(base.path, ...prefix, ...relParts);
        if (await IOUtils.exists(candidate)) {
          return candidate;
        }
      }
    } catch {
      // Try next directory key
    }
  }
  return null;
}

async function firstExistingFile(relParts) {
  return firstExistingDir(relParts);
}

async function resolvePaths(zapretCfg) {
  const hasExplicitBinary =
    typeof zapretCfg?.binary === "string" && zapretCfg.binary.trim();
  const forceWinws = zapretCfg?.engine === "winws" || Boolean(hasExplicitBinary);

  if (!forceWinws) {
    const ciadpiPath = await firstExistingFile(["easybrowser", "ciadpi.exe"]);
    if (ciadpiPath) {
      return {
        mode: "byedpi",
        zapretDir: null,
        binaryPath: ciadpiPath,
        workdirPath: PathUtils.parent(ciadpiPath),
        strategiesPath: null,
      };
    }
  }

  const zapretDir = await firstExistingDir(["easybrowser", "zapret"]);
  const binaryPath = hasExplicitBinary
    ? zapretCfg.binary
    : zapretDir
      ? PathUtils.join(zapretDir, "bin", "winws2.exe")
      : null;

  const workdirPath = binaryPath ? PathUtils.parent(binaryPath) : null;

  let strategiesPath = null;
  if (
    typeof zapretCfg?.strategiesPath === "string" &&
    zapretCfg.strategiesPath.trim()
  ) {
    strategiesPath = zapretCfg.strategiesPath;
  } else {
    strategiesPath = await firstExistingFile([
      "easybrowser",
      "zapret",
      "strategies.json",
    ]);
  }

  return { mode: "winws", zapretDir, binaryPath, workdirPath, strategiesPath };
}

function resolveStrategyArgs(rawArgs, zapretDir, workdirPath) {
  const binDir =
    (zapretDir ? PathUtils.join(zapretDir, "bin") : workdirPath || "") + "\\";
  const listsDir =
    (zapretDir ? PathUtils.join(zapretDir, "lists") : workdirPath || "") + "\\";
  const luaDir =
    (zapretDir ? PathUtils.join(zapretDir, "lua") : workdirPath || "") + "\\";

  return rawArgs.map(arg =>
    String(arg)
      .replace(/\{BIN\}/g, binDir)
      .replace(/\{LISTS\}/g, listsDir)
      .replace(/\{LUA\}/g, luaDir)
  );
}

async function probeUrl(url, timeoutMs = 4000, useProbeHeader = false) {
  const started = Date.now();
  const controller = new AbortController();
  const timer = lazy.setTimeout(
    () => controller.abort(new Error("timeout")),
    timeoutMs
  );
  try {
    const fetchOpts = {
      method: "HEAD",
      cache: "no-store",
      redirect: "manual",
      signal: controller.signal,
    };
    if (useProbeHeader) {
      fetchOpts.headers = { "X-EasyBrowser-Probe": "1" };
    }
    const response = await fetch(url, fetchOpts);
    return {
      url,
      ok: response.status > 0,
      status: response.status,
      elapsedMs: Date.now() - started,
    };
  } catch (error) {
    return {
      url,
      ok: false,
      status: 0,
      error: String(error?.message || error),
      elapsedMs: Date.now() - started,
    };
  } finally {
    lazy.clearTimeout(timer);
  }
}

async function loadStrategies(paths) {
  if (paths?.mode === "byedpi") {
    return BYEDPI_STRATEGIES.map(s => ({ ...s, args: [...s.args] }));
  }
  const strategiesPath = typeof paths === "string" ? paths : paths?.strategiesPath;
  if (!strategiesPath || !(await IOUtils.exists(strategiesPath))) {
    return [];
  }
  const parsed = JSON.parse(await IOUtils.readUTF8(strategiesPath));
  return Array.isArray(parsed?.strategies) ? parsed.strategies : [];
}

function delay(ms) {
  return new Promise(resolve => lazy.setTimeout(resolve, ms));
}

async function executeBenchmark(options) {
  const routing = await lazy.EasyBrowserConfig.getRouting();
  const zapretCfg = routing?.zapret || {};

  if (!options.skipExternalCheck && !zapretCfg.ignoreExternal) {
    const external = await EasyBrowserZapret.detectExternal();
    if (external.runningExternal) {
      return notifyProgress({
        phase: "external-active",
        percent: 100,
        external,
        message: "Обход блокировок уже активен на этом компьютере",
      });
    }
  }

  const paths = await resolvePaths(zapretCfg);
  if (!paths.binaryPath || !(await IOUtils.exists(paths.binaryPath))) {
    return notifyProgress({
      phase: "unavailable",
      percent: 0,
      message: "Компонент обхода сети не найден",
    });
  }

  let strategies = await loadStrategies(paths);
  if (!strategies.length) {
    return notifyProgress({
      phase: "unavailable",
      percent: 0,
      message: "Список стратегий обхода не найден",
    });
  }

  const maxStrategies =
    Number.isInteger(options.maxStrategies) && options.maxStrategies > 0
      ? options.maxStrategies
      : strategies.length;
  strategies = strategies.slice(0, maxStrategies);

  const defaultTargets = paths.mode === "byedpi" ? BYEDPI_TARGETS : DEFAULT_TARGETS;
  const targets =
    Array.isArray(options.targets) && options.targets.length
      ? options.targets
      : Array.isArray(zapretCfg.targets) && zapretCfg.targets.length
        ? zapretCfg.targets
        : defaultTargets;

  const timeoutMs =
    Number.isInteger(options.timeoutMs) && options.timeoutMs > 0
      ? options.timeoutMs
      : Number.isInteger(zapretCfg.timeoutMs) && zapretCfg.timeoutMs > 0
        ? zapretCfg.timeoutMs
        : paths.mode === "byedpi"
          ? 3500
          : 4000;

  const stopOnFullSuccess =
    options.stopOnFullSuccess !== undefined
      ? Boolean(options.stopOnFullSuccess)
      : zapretCfg.stopOnFullSuccess !== undefined
        ? Boolean(zapretCfg.stopOnFullSuccess)
        : true;

  let best = null;
  const total = strategies.length;

  for (let index = 0; index < total; index++) {
    if (shuttingDown) {
      await EasyBrowserZapret.stop();
      return status;
    }
    const strategy = strategies[index];
    notifyProgress({
      phase: "testing",
      percent: Math.round((index / total) * 100),
      step: index + 1,
      total,
      strategyId: strategy.id,
      selectedStrategy: null,
      score: null,
      message: "Проверяем настройки сети…",
    });

    const started = await EasyBrowserZapret.startStrategy(
      strategy,
      zapretCfg,
      paths
    );
    if (started.exitedEarly) {
      if ((started.needsAdmin || (index === 0 && started.exitCode !== 0)) && paths.mode !== "byedpi") {
        await EasyBrowserZapret.stop();
        return notifyProgress({
          phase: "needs-admin",
          percent: 0,
          step: index + 1,
          total,
          strategyId: strategy.id,
          message: "Для настройки обхода сети нужны права администратора",
        });
      }
      await EasyBrowserZapret.stop();
      continue;
    }

    const useProbeHeader = paths.mode === "byedpi" && Boolean(started.dpiPort);
    if (useProbeHeader) {
      lazy.EasyBrowserRouting.setProbeProxyPort(started.dpiPort);
    }
    let probes;
    try {
      probes = await Promise.all(
        targets.map(target => probeUrl(target.url, timeoutMs, useProbeHeader))
      );
    } finally {
      if (useProbeHeader) {
        lazy.EasyBrowserRouting.setProbeProxyPort(null);
      }
    }
    const okCount = probes.filter(p => p.ok).length;
    const totalElapsedMs = probes.reduce((sum, p) => sum + p.elapsedMs, 0);

    await EasyBrowserZapret.stop();

    if (
      !best ||
      okCount > best.okCount ||
      (okCount === best.okCount && totalElapsedMs < best.totalElapsedMs)
    ) {
      best = { strategy, okCount, totalElapsedMs };
    }

    if (stopOnFullSuccess && okCount === targets.length) {
      break;
    }
  }

  if (shuttingDown) {
    await EasyBrowserZapret.stop();
    return status;
  }

  if (best && best.okCount > 0) {
    const score = {
      ok: best.okCount,
      total: targets.length,
      totalElapsedMs: best.totalElapsedMs,
    };
    await lazy.EasyBrowserConfig.updateRouting({
      zapret: {
        engine: paths.mode,
        selectedStrategy: best.strategy.id,
        testedAt: new Date().toISOString(),
        score,
      },
    });
    const startedBest = await EasyBrowserZapret.startStrategy(
      best.strategy,
      zapretCfg,
      paths
    );
    if (startedBest.exitedEarly) {
      if (paths.mode !== "byedpi" && (startedBest.needsAdmin || startedBest.exitCode !== 0)) {
        return notifyProgress({
          phase: "needs-admin",
          percent: 0,
          selectedStrategy: best.strategy.id,
          score,
          message: "Для настройки обхода сети нужны права администратора",
        });
      }
      return notifyProgress({
        phase: "failed",
        percent: 0,
        selectedStrategy: best.strategy.id,
        score,
        message: "Не удалось запустить встроенный обход сети",
      });
    }
    if (startedBest.dpiPort) {
      activeDpiPort = startedBest.dpiPort;
      lazy.EasyBrowserRouting.setDpiProxyPort(activeDpiPort);
    }
    return notifyProgress({
      phase: "ready",
      percent: 100,
      step: total,
      total,
      strategyId: best.strategy.id,
      selectedStrategy: best.strategy.id,
      score,
      message: "Готово! Всё настроено",
    });
  }

  return notifyProgress({
    phase: "failed",
    percent: 100,
    step: total,
    total,
    message: "Не удалось подобрать настройку автоматически",
  });
}

export const EasyBrowserZapret = {
  async detectExternal() {
    let sysDir;
    try {
      sysDir = Services.dirsvc.get("SysD", Ci.nsIFile).path;
    } catch {
      return { runningExternal: false, services: [], processes: [] };
    }

    const scExe = PathUtils.join(sysDir, "sc.exe");
    const tasklistExe = PathUtils.join(sysDir, "tasklist.exe");
    const runningServices = [];
    const externalProcs = [];

    if (await IOUtils.exists(scExe)) {
      await Promise.all(
        EXTERNAL_SERVICES.map(async serviceName => {
          try {
            const proc = await lazy.Subprocess.call({
              command: scExe,
              arguments: ["query", serviceName],
              stdout: "pipe",
              stderr: "stdout",
            });
            const [stdout, waitRes] = await Promise.all([
              readStdout(proc),
              proc.wait(),
            ]);
            if (
              waitRes.exitCode === 0 &&
              /STATE\s*:\s*\d+\s+RUNNING/i.test(stdout)
            ) {
              runningServices.push(serviceName);
            }
          } catch {
            // Service not present or sc.exe failed
          }
        })
      );
    }

    if (await IOUtils.exists(tasklistExe)) {
      try {
        const proc = await lazy.Subprocess.call({
          command: tasklistExe,
          arguments: ["/FO", "CSV", "/NH"],
          stdout: "pipe",
          stderr: "stdout",
        });
        const [stdout] = await Promise.all([readStdout(proc), proc.wait()]);
        const ownPid = activeProc?.pid ? String(activeProc.pid) : null;
        for (const line of stdout.split(/\r?\n/)) {
          const trimmed = line.trim();
          if (!trimmed) {
            continue;
          }
          const match = trimmed.match(/^"([^"]+)","(\d+)"/);
          if (!match) {
            continue;
          }
          const imageName = match[1].toLowerCase();
          const pid = match[2];
          if (
            (imageName === "winws.exe" || imageName === "winws2.exe") &&
            pid !== ownPid
          ) {
            externalProcs.push({ imageName, pid: Number(pid) });
          }
        }
      } catch {
        // Ignore tasklist errors
      }
    }

    return {
      runningExternal: runningServices.length > 0 || externalProcs.length > 0,
      services: runningServices,
      processes: externalProcs,
    };
  },

  async stop() {
    const proc = activeProc;
    activeProc = null;
    activeDpiPort = null;
    try {
      lazy.EasyBrowserRouting.setProbeProxyPort(null);
      lazy.EasyBrowserRouting.setDpiProxyPort(null);
    } catch {
      // Routing module may not be initialized yet.
    }
    if (!proc) {
      return;
    }
    try {
      await proc.kill();
    } catch (error) {
      console.warn("EasyBrowserZapret: failed to kill process", error);
    }
  },

  getDpiProxyPort() {
    return activeDpiPort;
  },

  async startStrategy(strategy, zapretCfg, paths) {
    await this.stop();
    if (shuttingDown || !paths?.binaryPath || !(await IOUtils.exists(paths.binaryPath))) {
      return { proc: null, exitedEarly: true, exitCode: -1, dpiPort: null };
    }

    registerShutdownBlocker();
    let args;
    let dpiPort = null;
    if (paths.mode === "byedpi") {
      dpiPort = lazy.EasyBrowserProcesses.pickFreePort(10801);
      args = [
        "-i",
        "127.0.0.1",
        "-p",
        String(dpiPort),
        ...(strategy.args || []).map(String),
      ];
    } else {
      args = resolveStrategyArgs(
        strategy.args || [],
        paths.zapretDir,
        paths.workdirPath
      );
    }

    let proc;
    try {
      proc = await lazy.Subprocess.call({
        command: paths.binaryPath,
        arguments: args,
        workdir: paths.workdirPath,
        stdout: "pipe",
        stderr: "stdout",
      });
      drainStream(proc.stdout);
    } catch (error) {
      console.warn("EasyBrowserZapret: failed to spawn bypass binary", error);
      const errText = String(error?.message || error || "");
      const needsAdmin =
        paths.mode !== "byedpi" &&
        /740|elevat|access|permission|denied/i.test(errText);
      return {
        proc: null,
        exitedEarly: true,
        exitCode: needsAdmin ? 740 : -1,
        needsAdmin,
        dpiPort: null,
      };
    }
    activeProc = proc;

    const exitPromise = proc.wait().then(
      res => {
        if (activeProc === proc) {
          activeProc = null;
          activeDpiPort = null;
          if (!shuttingDown) {
            try {
              lazy.EasyBrowserRouting.setDpiProxyPort(null);
            } catch {}
          }
        }
        return { exited: true, exitCode: res.exitCode };
      },
      () => {
        if (activeProc === proc) {
          activeProc = null;
          activeDpiPort = null;
          if (!shuttingDown) {
            try {
              lazy.EasyBrowserRouting.setDpiProxyPort(null);
            } catch {}
          }
        }
        return { exited: true, exitCode: -1 };
      }
    );

    const outcome = await Promise.race([
      exitPromise,
      delay(300).then(() => ({ exited: false, exitCode: null })),
    ]);

    return {
      proc,
      exitedEarly: outcome.exited,
      exitCode: outcome.exitCode,
      dpiPort: outcome.exited ? null : dpiPort,
    };
  },

  async init() {
    try {
      const routing = await lazy.EasyBrowserConfig.getRouting();
      const zapretCfg = routing?.zapret || {};
      if (zapretCfg.enabled === false) {
        return notifyProgress({
          phase: "disabled",
          percent: 0,
          message: "Обход Zapret отключён в конфигурации",
        });
      }

      if (!zapretCfg.ignoreExternal) {
        const external = await this.detectExternal();
        if (external.runningExternal) {
          return notifyProgress({
            phase: "external-active",
            percent: 100,
            external,
            message: "Обход блокировок уже активен на этом компьютере",
          });
        }
      }

      const paths = await resolvePaths(zapretCfg);
      if (!paths.binaryPath || !(await IOUtils.exists(paths.binaryPath))) {
        return notifyProgress({
          phase: "unavailable",
          percent: 0,
          message: "Компонент обхода сети не найден",
        });
      }

      if (zapretCfg.selectedStrategy) {
        const strategies = await loadStrategies(paths);
        const saved = strategies.find(s => s.id === zapretCfg.selectedStrategy);
        if (saved) {
          const started = await this.startStrategy(saved, zapretCfg, paths);
          if (started.exitedEarly) {
            if (paths.mode !== "byedpi" && (started.needsAdmin || started.exitCode !== 0)) {
              return notifyProgress({
                phase: "needs-admin",
                percent: 0,
                selectedStrategy: saved.id,
                message: "Для настройки обхода сети нужны права администратора",
              });
            }
            return notifyProgress({
              phase: "failed",
              percent: 0,
              selectedStrategy: saved.id,
              message: "Не удалось запустить встроенный обход сети",
            });
          }
          if (started.dpiPort) {
            activeDpiPort = started.dpiPort;
            lazy.EasyBrowserRouting.setDpiProxyPort(activeDpiPort);
          }
          return notifyProgress({
            phase: "ready",
            percent: 100,
            selectedStrategy: saved.id,
            message: "Готово! Всё настроено",
          });
        }
      }

      if (zapretCfg.autoSetup !== false) {
        return notifyProgress({
          phase: "needs-setup",
          percent: 0,
          message: "Нужна первичная настройка сети",
        });
      }

      return notifyProgress({
        phase: "idle",
        percent: 0,
        message: "",
      });
    } catch (error) {
      console.error("EasyBrowserZapret.init failed", error);
      return notifyProgress({
        phase: "failed",
        percent: 0,
        message: "Ошибка инициализации сетевого модуля",
      });
    }
  },

  runBenchmark(options = {}) {
    if (benchmarkPromise) {
      return benchmarkPromise;
    }
    status = { ...status, autoSetupAttempted: true, uiDismissed: false };
    benchmarkPromise = executeBenchmark(options).finally(() => {
      benchmarkPromise = null;
    });
    return benchmarkPromise;
  },

  dismissNotification() {
    status = { ...status, uiDismissed: true, autoSetupAttempted: true };
    return structuredClone(status);
  },

  getStatus() {
    return structuredClone(status);
  },

  async diagnoseAndFix() {
    const steps = [];
    let suggestCustomVpn = false;

    // Step 1: Basic internet connectivity (reliable Russian sites, direct)
    const netProbes = await Promise.all([
      probeUrl("https://ya.ru/", 4000, false),
      probeUrl("https://www.gosuslugi.ru/", 4000, false),
    ]);
    const hasInternet = netProbes.some(p => p.ok);
    if (!hasInternet) {
      steps.push({
        id: "internet",
        title: "Подключение к интернету",
        status: "error",
        detail: "Нет связи с интернетом. Проверьте Wi-Fi или кабель.",
      });
      return {
        ok: false,
        suggestCustomVpn: false,
        summary: "Нет подключения к интернету",
        steps,
      };
    }
    steps.push({
      id: "internet",
      title: "Подключение к интернету",
      status: "ok",
      detail: "Связь с интернетом есть",
    });

    // Step 2: Check & auto-repair DPI bypass (YouTube & WhatsApp)
    const routing = await lazy.EasyBrowserConfig.getRouting();
    const zapretCfg = routing?.zapret || {};
    const external = zapretCfg.ignoreExternal
      ? { runningExternal: false }
      : await this.detectExternal();

    if (external.runningExternal) {
      steps.push({
        id: "dpi",
        title: "Ютуб и Ватсап",
        status: "ok",
        detail: "Работает внешний обход блокировок на компьютере",
      });
    } else {
      let dpiHealthy = false;
      if (Number.isInteger(activeDpiPort) && activeDpiPort > 0) {
        lazy.EasyBrowserRouting.setProbeProxyPort(activeDpiPort);
        try {
          const check = await Promise.all([
            probeUrl("https://www.youtube.com/", 3500, true),
            probeUrl("https://web.whatsapp.com/", 3500, true),
          ]);
          dpiHealthy = check.every(p => p.ok);
        } finally {
          lazy.EasyBrowserRouting.setProbeProxyPort(null);
        }
      }

      if (dpiHealthy) {
        steps.push({
          id: "dpi",
          title: "Ютуб и Ватсап",
          status: "ok",
          detail: "Встроенный обход работает исправно",
        });
      } else {
        const res = await this.runBenchmark({ skipExternalCheck: false });
        if (res.phase === "ready" || res.phase === "external-active") {
          steps.push({
            id: "dpi",
            title: "Ютуб и Ватсап",
            status: "fixed",
            detail: "Нашли рабочую настройку и перезапустили обход",
          });
        } else {
          steps.push({
            id: "dpi",
            title: "Ютуб и Ватсап",
            status: "warn",
            detail: res.message || "Не удалось автоматически настроить обход",
          });
        }
      }
    }

    // Step 3: Check & reconnect WARP / custom VPN (Telegram)
    let vpn = lazy.EasyBrowserRouting.getVpnStatus();
    if (vpn.mode === "custom") {
      if (!vpn.active) {
        vpn = await lazy.EasyBrowserRouting.reload();
      }
      let tgReachable = false;
      if (vpn.active) {
        let probe = await lazy.EasyBrowserRouting.probeThroughTunnel("https://web.telegram.org/", 5000);
        if (!probe.ok) {
          vpn = await lazy.EasyBrowserRouting.reload();
          if (vpn.active) {
            probe = await lazy.EasyBrowserRouting.probeThroughTunnel("https://web.telegram.org/", 5000);
          }
        }
        tgReachable = probe.ok;
      }
      const okCustom = vpn.active && tgReachable;
      steps.push({
        id: "vpn",
        title: "Телеграм (свой ВПН)",
        status: okCustom ? "ok" : "error",
        detail: okCustom
          ? "Подключено через ваш ключ ВПН — Телеграм доступен"
          : vpn.active
            ? "Ваш ключ ВПН запущен, но сервер не отвечает — проверьте ключ в меню справа сверху"
            : vpn.message || "Ваш ключ ВПН не подключается — проверьте его в меню справа сверху",
      });
      if (!okCustom) {
        suggestCustomVpn = true;
      }
    } else if (vpn.mode === "off") {
      if (!vpn.hasCustomKey) {
        suggestCustomVpn = true;
      }
      steps.push({
        id: "vpn",
        title: "Телеграм (ВПН отключён)",
        status: "warn",
        detail: vpn.hasCustomKey
          ? "Ваш ключ ВПН поставлен на паузу — включите его в меню справа сверху, чтобы появился Телеграм."
          : "Для доступа к Телеграму введите свой ключ ВПН в меню справа сверху.",
      });
    } else if (vpn.mode === "warp") {
      if (!vpn.active) {
        vpn = await lazy.EasyBrowserRouting.reload();
      }
      suggestCustomVpn = true;
      steps.push({
        id: "vpn",
        title: "Телеграм и ВПН",
        status: "warn",
        detail: vpn.active
          ? "Встроенный WARP работает для Google, но для Телеграма нужен свой ключ ВПН (меню справа сверху)."
          : "Для доступа к Телеграму введите свой ключ ВПН в меню справа сверху.",
      });
    }

    // Step 4: Russian Trusted CA certificates
    try {
      await lazy.EasyBrowserCerts.ensureInstalled();
      steps.push({
        id: "certs",
        title: "Госуслуги и банки",
        status: "ok",
        detail: "Сертификаты Минцифры установлены",
      });
    } catch {
      steps.push({
        id: "certs",
        title: "Госуслуги и банки",
        status: "warn",
        detail: "Не удалось проверить сертификаты",
      });
    }

    const hasError = steps.some(s => s.status === "error");
    const fixedAny = steps.some(s => s.status === "fixed");
    const hasWarn = steps.some(s => s.status === "warn");

    const summary = hasError
      ? "Обнаружена проблема с подключением"
      : fixedAny
        ? "Готово! Проблема исправлена"
        : hasWarn
          ? "Интернет, Ютуб и Ватсап работают"
          : "Всё отлично работает!";

    return {
      ok: !hasError,
      suggestCustomVpn,
      summary,
      steps,
    };
  },
};
