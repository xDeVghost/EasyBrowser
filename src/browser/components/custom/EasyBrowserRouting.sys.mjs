const lazy = {};
ChromeUtils.defineESModuleGetters(lazy, {
  EasyBrowserConfig: "moz-src:///browser/components/custom/EasyBrowserConfig.sys.mjs",
  EasyBrowserProcesses: "moz-src:///browser/components/custom/EasyBrowserProcesses.sys.mjs",
  clearTimeout: "resource://gre/modules/Timer.sys.mjs",
  setTimeout: "resource://gre/modules/Timer.sys.mjs",
});

const VPN_STATUS_TOPIC = "easybrowser-vpn-status";

const MEDIA = [
  "youtube.com",
  "youtu.be",
  "youtube-nocookie.com",
  "googlevideo.com",
  "ytimg.com",
  "youtubei.googleapis.com",
];

const DPI_TUNNEL = [
  "google.com",
  "google.ru",
  "gstatic.com",
  "googleapis.com",
  "googleusercontent.com",
  "whatsapp.com",
  "whatsapp.net",
  "wa.me",
];

const STRICT_TUNNEL = [
  "telegram.org",
  "t.me",
  "telegram.me",
  "tdesktop.com",
  "telesco.pe",
  "cdn-telegram.org",
  "telegra.ph",
];

const TUNNEL = [...DPI_TUNNEL, ...STRICT_TUNNEL];

function matches(host, domains) {
  return domains.some(domain => host === domain || host.endsWith("." + domain));
}

function makeProxyFromPort(proxyService, port) {
  if (port === null || port === undefined) {
    return null;
  }
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error("EasyBrowser: SOCKS port must be an integer from 1 to 65535");
  }
  return proxyService.newProxyInfo(
    "socks",
    "127.0.0.1",
    port,
    "",
    "",
    Ci.nsIProxyInfo.TRANSPARENT_PROXY_RESOLVES_HOST,
    0xffffffff,
    null
  );
}

function makeDirectCustomProxy(proxyService, cfg) {
  if (!cfg || !cfg.host || !cfg.port) {
    return null;
  }
  const type = cfg.proxyType === "http" ? "http" : "socks";
  const flags =
    type === "socks" ? Ci.nsIProxyInfo.TRANSPARENT_PROXY_RESOLVES_HOST : 0;
  if (cfg.username || cfg.password) {
    return proxyService.newProxyInfoWithAuth(
      type,
      cfg.host,
      cfg.port,
      cfg.username || "",
      cfg.password || "",
      "",
      "",
      flags,
      0xffffffff,
      null
    );
  }
  return proxyService.newProxyInfo(
    type,
    cfg.host,
    cfg.port,
    "",
    "",
    flags,
    0xffffffff,
    null
  );
}

let service;
let ready;
let currentRoutes = null;
let dpiProxy = null;
let dpiProxyPort = null;
let probeProxy = null;
let legacyExplicitRouting = false;
let autoRetriedWarpWithDpi = false;
let routeGen = 0;
let routingDisabled = false;
let activeTunnelProxyUrl = null;
let configLoaded = false;
let knownExtraTunnelDomains = [];
let vpnStatus = {
  mode: "warp",
  active: false,
  connecting: true,
  hasCustomKey: false,
  customVpnEnabled: false,
  customKeyInfo: null,
  telegramAvailable: false,
  hasDpiBypass: false,
  warpPort: null,
  message: "Подключаем встроенный WARP…",
};

function enrichVpnStatus(next) {
  const merged = {
    ...vpnStatus,
    ...next,
    hasDpiBypass: Boolean(dpiProxyPort),
  };
  merged.telegramAvailable = Boolean(
    merged.mode === "custom" &&
      merged.active &&
      merged.hasCustomKey &&
      merged.customVpnEnabled
  );
  if (
    merged.mode === "warp" &&
    !merged.active &&
    !merged.connecting &&
    merged.hasDpiBypass
  ) {
    merged.message =
      "Ютуб и Ватсап работают через встроенный обход. Провайдер блокирует WARP — для Телеграма введите ключ ВПН.";
  } else if (merged.mode === "off" && !merged.connecting && merged.hasCustomKey) {
    merged.message = merged.hasDpiBypass
      ? "ВПН отключён (Ютуб и Ватсап работают через встроенный обход)"
      : "ВПН отключён";
  }
  return merged;
}

function publishVpnStatus(next) {
  vpnStatus = enrichVpnStatus(next);
  try {
    Services.obs.notifyObservers(null, VPN_STATUS_TOPIC, JSON.stringify(vpnStatus));
  } catch (error) {
    console.warn("EasyBrowserRouting: failed to notify VPN status", error);
  }
  return structuredClone(vpnStatus);
}

async function buildRoutes(gen) {
  const routing = await lazy.EasyBrowserConfig.getRouting();
  if (gen !== routeGen) {
    return null;
  }
  configLoaded = true;
  legacyExplicitRouting = Boolean(
    routing.enabled === true && (routing.mediaProxy || routing.tunnelProxy)
  );
  knownExtraTunnelDomains = Array.isArray(routing.tunnelDomains)
    ? routing.tunnelDomains.map(d => String(d).toLowerCase())
    : [];
  const keyInfo = lazy.EasyBrowserProcesses.describeCustomVpnUri(routing.customVpnUri);
  const hasCustomKey = Boolean(keyInfo);

  if (routing.enabled === false) {
    routingDisabled = true;
    currentRoutes = null;
    activeTunnelProxyUrl = null;
    publishVpnStatus({
      mode: "off",
      active: false,
      connecting: false,
      hasCustomKey,
      customVpnEnabled: false,
      customKeyInfo: keyInfo,
      message: "Туннель отключён",
    });
    return null;
  }
  routingDisabled = false;

  const domains = routing.tunnelDomains ?? [];
  if (
    !Array.isArray(domains) ||
    !domains.every(
      domain =>
        typeof domain === "string" &&
        /^(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z][a-z0-9-]*$/i.test(domain)
    )
  ) {
    throw new Error("EasyBrowser: tunnelDomains must contain DNS names");
  }

  const nextMode =
    routing.vpnMode === "off"
      ? "off"
      : routing.vpnMode === "custom" && routing.customVpnEnabled !== false
        ? "custom"
        : "warp";
  publishVpnStatus({
    mode: nextMode,
    active: false,
    connecting: nextMode !== "off",
    hasCustomKey,
    customVpnEnabled: nextMode === "custom" && hasCustomKey,
    customKeyInfo: keyInfo,
    message:
      nextMode === "off"
        ? "Отключаем ВПН…"
        : nextMode === "custom"
          ? "Подключаем ваш ключ ВПН…"
          : "Подключаем встроенный WARP…",
  });

  const cachedWarpPort = Services.prefs.getIntPref("easybrowser.warp.port", 0);
  const routingWithHint =
    !routing.warpPort && cachedWarpPort > 0
      ? { ...routing, warpPort: cachedWarpPort }
      : routing;

  const onTunnelExit = () => {
    if (gen !== routeGen) {
      return;
    }
    activeTunnelProxyUrl = null;
    if (currentRoutes) {
      currentRoutes.tunnel = null;
      currentRoutes.isCustomVpn = false;
    }
    publishVpnStatus({
      active: false,
      connecting: false,
      message:
        vpnStatus.mode === "custom"
          ? "Подключение ВПН прервано — проверьте ключ"
          : "Соединение WARP прервано",
    });
  };

  const started = await lazy.EasyBrowserProcesses.startForRouting(routingWithHint, {
    dpiProxyPort,
    onTunnelExit,
  });
  if (gen !== routeGen || started.aborted) {
    return null;
  }

  if (started.warpPort && cachedWarpPort !== started.warpPort) {
    try {
      Services.prefs.setIntPref("easybrowser.warp.port", started.warpPort);
    } catch {}
  }

  const media = makeProxyFromPort(service, started.mediaPort);
  const tunnel = started.tunnelDirectProxy
    ? makeDirectCustomProxy(service, started.tunnelDirectProxy)
    : makeProxyFromPort(service, started.tunnelPort);

  if (started.tunnelDirectProxy) {
    const dp = started.tunnelDirectProxy;
    const proto = dp.proxyType === "http" ? "http" : "socks5h";
    const auth =
      dp.username || dp.password
        ? `${encodeURIComponent(dp.username || "")}:${encodeURIComponent(dp.password || "")}@`
        : "";
    activeTunnelProxyUrl = `${proto}://${auth}${dp.host}:${dp.port}`;
  } else if (started.tunnelPort) {
    activeTunnelProxyUrl = `socks5h://127.0.0.1:${started.tunnelPort}`;
  } else {
    activeTunnelProxyUrl = null;
  }

  const routes =
    media || tunnel || dpiProxy
      ? {
          media,
          tunnel,
          isCustomVpn: started.vpnStatus?.mode === "custom" && Boolean(tunnel),
          tunnelDomains: [...TUNNEL, ...domains.map(d => d.toLowerCase())],
          extraTunnelDomains: domains.map(d => d.toLowerCase()),
        }
      : {
          media: null,
          tunnel: null,
          isCustomVpn: false,
          tunnelDomains: [...TUNNEL, ...domains.map(d => d.toLowerCase())],
          extraTunnelDomains: domains.map(d => d.toLowerCase()),
        };

  currentRoutes = routes;
  publishVpnStatus({
    ...(started.vpnStatus || {}),
    connecting: false,
    hasCustomKey,
    customKeyInfo: keyInfo,
  });
  return routes;
}

export const EasyBrowserRouting = {
  init() {
    if (service) {
      return;
    }
    service = Cc["@mozilla.org/network/protocol-proxy-service;1"].getService(
      Ci.nsIProtocolProxyService
    );
    const gen = ++routeGen;
    ready = buildRoutes(gen).catch(error => {
      if (gen !== routeGen) {
        return null;
      }
      console.error("EasyBrowser routing configuration", error);
      currentRoutes = null;
      activeTunnelProxyUrl = null;
      publishVpnStatus({
        active: false,
        connecting: false,
        message: String(error?.message || error || "Ошибка настройки туннеля"),
      });
      return null;
    });
    service.registerChannelFilter(this, 0);
  },

  async reload() {
    if (!service) {
      this.init();
      await ready;
      return this.getVpnStatus();
    }
    const gen = ++routeGen;
    currentRoutes = null;
    activeTunnelProxyUrl = null;
    await lazy.EasyBrowserProcesses.stopAll();
    if (gen !== routeGen) {
      await ready;
      return this.getVpnStatus();
    }
    ready = buildRoutes(gen).catch(error => {
      if (gen !== routeGen) {
        return null;
      }
      console.error("EasyBrowser routing reload failed", error);
      currentRoutes = null;
      activeTunnelProxyUrl = null;
      publishVpnStatus({
        active: false,
        connecting: false,
        message: String(error?.message || error || "Ошибка перезапуска туннеля"),
      });
      return null;
    });
    await ready;
    return this.getVpnStatus();
  },

  async setCustomVpnKey(rawUri) {
    // Validate first before mutating config.
    lazy.EasyBrowserProcesses.parseCustomVpnUri(rawUri);
    await lazy.EasyBrowserConfig.updateRouting({
      vpnMode: "custom",
      customVpnUri: String(rawUri).trim(),
      customVpnEnabled: true,
    });
    return this.reload();
  },

  async setCustomVpnEnabled(enabled) {
    const routing = await lazy.EasyBrowserConfig.getRouting();
    if (enabled) {
      if (!routing?.customVpnUri || !String(routing.customVpnUri).trim()) {
        throw new Error("Сначала добавьте ключ ВПН.");
      }
      await lazy.EasyBrowserConfig.updateRouting({
        vpnMode: "custom",
        customVpnEnabled: true,
      });
    } else {
      await lazy.EasyBrowserConfig.updateRouting({
        vpnMode: "off",
        customVpnEnabled: false,
      });
    }
    return this.reload();
  },

  async deleteCustomVpnKey() {
    await lazy.EasyBrowserConfig.updateRouting({
      vpnMode: "warp",
      customVpnUri: "",
      customVpnEnabled: false,
    });
    return this.reload();
  },

  async resetVpnToWarp() {
    await lazy.EasyBrowserConfig.updateRouting({
      vpnMode: "warp",
      customVpnEnabled: false,
    });
    return this.reload();
  },

  getActiveTunnelProxyUrl() {
    return activeTunnelProxyUrl;
  },

  getVpnStatus() {
    return structuredClone(vpnStatus);
  },

  setDpiProxyPort(port) {
    dpiProxyPort = Number.isInteger(port) && port > 0 ? port : null;
    dpiProxy =
      service && dpiProxyPort ? makeProxyFromPort(service, dpiProxyPort) : null;
    publishVpnStatus({});
    if (
      dpiProxyPort &&
      !autoRetriedWarpWithDpi &&
      !legacyExplicitRouting &&
      vpnStatus.mode === "warp" &&
      !vpnStatus.active &&
      !vpnStatus.connecting
    ) {
      autoRetriedWarpWithDpi = true;
      this.reload().catch(() => {});
    }
  },

  setProbeProxyPort(port) {
    probeProxy =
      service && Number.isInteger(port) && port > 0
        ? makeProxyFromPort(service, port)
        : null;
  },

  uninit() {
    routeGen += 1;
    service?.unregisterChannelFilter(this);
    service = undefined;
    currentRoutes = null;
    activeTunnelProxyUrl = null;
    routingDisabled = false;
    dpiProxy = null;
    dpiProxyPort = null;
    probeProxy = null;
    lazy.EasyBrowserProcesses.stopAll().catch(error => {
      console.warn("EasyBrowser routing uninit stopAll failed", error);
    });
  },

  async probeThroughTunnel(url = "https://web.telegram.org/", timeoutMs = 6000) {
    const started = Date.now();
    const controller = new AbortController();
    const timer = lazy.setTimeout(() => controller.abort(new Error("timeout")), timeoutMs);
    try {
      const response = await fetch(url, {
        method: "HEAD",
        cache: "no-store",
        redirect: "manual",
        headers: { "X-EasyBrowser-Route": "1" },
        signal: controller.signal,
      });
      return {
        ok: response.status > 0,
        status: response.status,
        url,
        elapsedMs: Date.now() - started,
      };
    } catch (error) {
      return {
        ok: false,
        status: 0,
        error: String(error?.message || error),
        url,
        elapsedMs: Date.now() - started,
      };
    } finally {
      lazy.clearTimeout(timer);
    }
  },

  async checkConnectivity(url = "https://www.google.com/generate_204", timeoutMs = 5000) {
    const started = Date.now();
    const controller = new AbortController();
    const timer = lazy.setTimeout(() => controller.abort(new Error("timeout")), timeoutMs);
    try {
      const response = await fetch(url, {
        method: "HEAD",
        cache: "no-store",
        headers: { "X-EasyBrowser-Route": "1" },
        signal: controller.signal,
      });
      return {
        ok: response.ok || response.status === 204,
        status: response.status,
        url,
        elapsedMs: Date.now() - started,
      };
    } catch (error) {
      return {
        ok: false,
        status: 0,
        error: String(error?.message || error),
        url,
        elapsedMs: Date.now() - started,
      };
    } finally {
      lazy.clearTimeout(timer);
    }
  },

  applyFilter(channel, existingProxy, callback) {
    const { URI, loadInfo } = channel;
    if (
      !URI.schemeIs("http") &&
      !URI.schemeIs("https") &&
      !URI.schemeIs("ws") &&
      !URI.schemeIs("wss")
    ) {
      callback.onProxyFilterResult(existingProxy);
      return;
    }
    let forceEasyRoute = false;
    if (channel instanceof Ci.nsIHttpChannel) {
      if (probeProxy) {
        try {
          if (channel.getRequestHeader("X-EasyBrowser-Probe") === "1") {
            callback.onProxyFilterResult(probeProxy);
            return;
          }
        } catch {
          // Header not present.
        }
      }
      try {
        if (channel.getRequestHeader("X-EasyBrowser-Route") === "1") {
          forceEasyRoute = true;
        }
      } catch {
        // Header not present.
      }
    }

    if (routingDisabled) {
      callback.onProxyFilterResult(existingProxy);
      return;
    }

    const isContentContext = Boolean(loadInfo?.browsingContext?.top?.embedderElement);
    const isNonSystemWorker =
      !isContentContext &&
      Boolean(loadInfo?.loadingPrincipal) &&
      !loadInfo.loadingPrincipal.isSystemPrincipal &&
      !loadInfo.loadingPrincipal.isNullPrincipal;
    if (!forceEasyRoute && !isContentContext && !isNonSystemWorker) {
      callback.onProxyFilterResult(existingProxy);
      return;
    }
    const host = URI.asciiHost.toLowerCase().replace(/\.$/, "");

    const apply = routes => {
      if (routingDisabled) {
        callback.onProxyFilterResult(existingProxy);
        return;
      }
      const liveDpi =
        dpiProxy || (service && dpiProxyPort ? makeProxyFromPort(service, dpiProxyPort) : null);
      if (!routes) {
        if (matches(host, MEDIA) || matches(host, DPI_TUNNEL)) {
          callback.onProxyFilterResult(liveDpi);
        } else {
          callback.onProxyFilterResult(existingProxy);
        }
      } else if (matches(host, MEDIA)) {
        callback.onProxyFilterResult(
          routes.media || liveDpi || (routes.isCustomVpn ? routes.tunnel : null)
        );
      } else if (matches(host, DPI_TUNNEL)) {
        callback.onProxyFilterResult(routes.tunnel || liveDpi);
      } else if (
        matches(host, STRICT_TUNNEL) ||
        matches(host, routes.extraTunnelDomains || [])
      ) {
        callback.onProxyFilterResult(routes.tunnel);
      } else {
        callback.onProxyFilterResult(null);
      }
    };

    if (currentRoutes !== null) {
      apply(currentRoutes);
      return;
    }

    // Never delay loopback requests while tunnel initializes.
    if (host === "127.0.0.1" || host === "localhost" || host === "::1") {
      callback.onProxyFilterResult(existingProxy);
      return;
    }

    // While background WARP is probing, never block non-tunnel (Russian) sites or MEDIA when ByeDPI is ready.
    if (configLoaded && !legacyExplicitRouting) {
      if (matches(host, MEDIA) && dpiProxyPort) {
        const liveDpi =
          dpiProxy || (service ? makeProxyFromPort(service, dpiProxyPort) : null);
        callback.onProxyFilterResult(liveDpi);
        return;
      }
      if (!matches(host, MEDIA) && !matches(host, TUNNEL) && !matches(host, knownExtraTunnelDomains)) {
        callback.onProxyFilterResult(null);
        return;
      }
    }

    ready.then(apply, () => callback.onProxyFilterResult(existingProxy));
  },
};
