const lazy = {};
ChromeUtils.defineESModuleGetters(lazy, {
  AsyncShutdown: "resource://gre/modules/AsyncShutdown.sys.mjs",
  Subprocess: "resource://gre/modules/Subprocess.sys.mjs",
  clearTimeout: "resource://gre/modules/Timer.sys.mjs",
  setTimeout: "resource://gre/modules/Timer.sys.mjs",
});

const DEFAULT_MEDIA_PORT = 10801;
const DEFAULT_TUNNEL_PORT = 10802;
const DEFAULT_WARP_PUBLIC_KEY = "bmXOC+F1FxEMF9dyiK2H5/1SUtzH0JuVo51h2wPfgyo=";
const WARP_MASQUE_PORTS = [1701, 4500, 500, 2408, 443];

const running = new Map();
const inFlightProcs = new Set();
let sessionGen = 0;
let blockerRegistered = false;

function delay(ms) {
  return new Promise(resolve => lazy.setTimeout(resolve, ms));
}

function resolveBundledBinary(fileName) {
  const file = Services.dirsvc.get("GreD", Ci.nsIFile);
  file.append("easybrowser");
  file.append(fileName);
  return file.path;
}

function pickFreePort(preferredPort = 0) {
  for (const candidate of preferredPort > 0 ? [preferredPort, 0] : [0]) {
    const server = Cc["@mozilla.org/network/server-socket;1"].createInstance(
      Ci.nsIServerSocket
    );
    try {
      server.init(candidate, true, -1);
      const port = server.port;
      server.close();
      if (Number.isInteger(port) && port > 0) {
        return port;
      }
    } catch {
      try {
        server.close();
      } catch {}
    }
  }
  return preferredPort || 10802;
}

function registerShutdownBlocker() {
  if (blockerRegistered) {
    return;
  }
  blockerRegistered = true;
  lazy.AsyncShutdown.profileBeforeChange.addBlocker(
    "EasyBrowserProcesses: terminate child processes",
    () => EasyBrowserProcesses.stopAll()
  );
}

function decodeBase64Safe(str) {
  const normalized = String(str || "")
    .replace(/-/g, "+")
    .replace(/_/g, "/")
    .replace(/\s+/g, "");
  const padded = normalized + "=".repeat((4 - (normalized.length % 4)) % 4);
  try {
    return atob(padded);
  } catch {
    throw new Error("Не удалось разобрать base64 в ключе ВПН.");
  }
}

function buildMaskedUri(scheme, idOrUser, serverPort) {
  const id = String(idOrUser || "").trim();
  if (!id) {
    return `${scheme}://${serverPort}`;
  }
  const head = id.length > 6 ? id.slice(0, 6) : id.slice(0, 3);
  return `${scheme}://${head}…@${serverPort}`;
}

function decodeFragmentName(parsed, fallbackLabel) {
  const rawHash = parsed?.hash ? parsed.hash.slice(1) : "";
  if (!rawHash) {
    return fallbackLabel;
  }
  try {
    const decoded = decodeURIComponent(rawHash).replace(/\s+/g, " ").trim();
    return decoded || fallbackLabel;
  } catch {
    return rawHash.trim() || fallbackLabel;
  }
}

function parseCustomVpnUri(rawUri) {
  const trimmed = String(rawUri || "").trim();
  if (!trimmed) {
    throw new Error("Введите ключ ВПН.");
  }

  let parsed;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error("Неверный формат ключа. Поддерживаются vless://, trojan://, ss://, socks5:// и http://.");
  }

  const scheme = parsed.protocol.replace(/:$/, "").toLowerCase();

  if (scheme === "socks5" || scheme === "socks" || scheme === "socks5h" || scheme === "http" || scheme === "https") {
    const host = parsed.hostname;
    const port = Number(parsed.port) || (scheme.startsWith("socks") ? 1080 : 8080);
    if (!host || !Number.isInteger(port) || port < 1 || port > 65535) {
      throw new Error("Укажите корректный адрес и порт прокси.");
    }
    const protocol = scheme.startsWith("socks") ? "SOCKS5" : "HTTP";
    const serverAddr = `${host}:${port}`;
    const label = `${protocol} (${serverAddr})`;
    return {
      kind: "direct-proxy",
      proxyType: scheme.startsWith("socks") ? "socks" : "http",
      host,
      port,
      username: decodeURIComponent(parsed.username || ""),
      password: decodeURIComponent(parsed.password || ""),
      protocol,
      server: serverAddr,
      name: decodeFragmentName(parsed, label),
      maskedUri: buildMaskedUri(scheme, parsed.username ? decodeURIComponent(parsed.username) : "", serverAddr),
      label,
    };
  }

  if (scheme === "vless") {
    const uuid = decodeURIComponent(parsed.username || "").trim();
    const server = parsed.hostname;
    const port = Number(parsed.port) || 443;
    if (!uuid || !server || !Number.isInteger(port) || port < 1 || port > 65535) {
      throw new Error("В ключе vless:// не хватает ID пользователя, сервера или порта.");
    }
    const q = parsed.searchParams;
    const security = (q.get("security") || "none").toLowerCase();
    const sni = q.get("sni") || q.get("servername") || server;
    const fp = q.get("fp") || "chrome";
    const flow = q.get("flow") || "";
    const netType = (q.get("type") || "tcp").toLowerCase();

    const outbound = {
      type: "vless",
      tag: "custom-out",
      server,
      server_port: port,
      uuid,
    };
    if (flow) {
      outbound.flow = flow;
    }
    if (security === "tls" || security === "reality") {
      outbound.tls = {
        enabled: true,
        server_name: sni,
        utls: { enabled: true, fingerprint: fp },
      };
      if (security === "reality") {
        const pbk = q.get("pbk") || "";
        const sid = q.get("sid") || "";
        if (!pbk) {
          throw new Error("В ключе VLESS Reality отсутствует параметр pbk.");
        }
        outbound.tls.reality = {
          enabled: true,
          public_key: pbk,
          short_id: sid,
        };
      }
    }
    if (netType === "ws") {
      outbound.transport = {
        type: "ws",
        path: q.get("path") || "/",
        headers: q.get("host") ? { Host: q.get("host") } : undefined,
      };
    } else if (netType === "grpc") {
      outbound.transport = {
        type: "grpc",
        service_name: q.get("serviceName") || q.get("path") || "",
      };
    }
    const serverAddr = `${server}:${port}`;
    const label = `VLESS (${serverAddr})`;
    return {
      kind: "sing-box",
      outbound,
      protocol: "VLESS",
      server: serverAddr,
      name: decodeFragmentName(parsed, label),
      maskedUri: buildMaskedUri("vless", uuid, serverAddr),
      label,
    };
  }

  if (scheme === "trojan") {
    const password = decodeURIComponent(parsed.username || "").trim();
    const server = parsed.hostname;
    const port = Number(parsed.port) || 443;
    if (!password || !server || !Number.isInteger(port) || port < 1 || port > 65535) {
      throw new Error("В ключе trojan:// не хватает пароля, сервера или порта.");
    }
    const q = parsed.searchParams;
    const security = (q.get("security") || "tls").toLowerCase();
    const sni = q.get("sni") || q.get("servername") || server;
    const fp = q.get("fp") || "chrome";
    const outbound = {
      type: "trojan",
      tag: "custom-out",
      server,
      server_port: port,
      password,
    };
    if (security !== "none") {
      outbound.tls = {
        enabled: true,
        server_name: sni,
        utls: { enabled: true, fingerprint: fp },
      };
    }
    const netType = (q.get("type") || "tcp").toLowerCase();
    if (netType === "ws") {
      outbound.transport = {
        type: "ws",
        path: q.get("path") || "/",
        headers: q.get("host") ? { Host: q.get("host") } : undefined,
      };
    } else if (netType === "grpc") {
      outbound.transport = {
        type: "grpc",
        service_name: q.get("serviceName") || q.get("path") || "",
      };
    }
    const serverAddr = `${server}:${port}`;
    const label = `Trojan (${serverAddr})`;
    return {
      kind: "sing-box",
      outbound,
      protocol: "Trojan",
      server: serverAddr,
      name: decodeFragmentName(parsed, label),
      maskedUri: buildMaskedUri("trojan", password, serverAddr),
      label,
    };
  }

  if (scheme === "ss") {
    let method = "";
    let password = "";
    let server = parsed.hostname;
    let port = Number(parsed.port);
    if (parsed.username && !parsed.password && server && port) {
      const decoded = decodeBase64Safe(decodeURIComponent(parsed.username));
      const idx = decoded.indexOf(":");
      if (idx > 0) {
        method = decoded.slice(0, idx);
        password = decoded.slice(idx + 1);
      }
    } else if (parsed.username && parsed.password && server && port) {
      method = decodeURIComponent(parsed.username);
      password = decodeURIComponent(parsed.password);
    } else {
      // ss://base64(method:pass@host:port)
      const body = trimmed.slice(5).split("#")[0].split("?")[0];
      const decoded = decodeBase64Safe(body);
      const atIdx = decoded.lastIndexOf("@");
      if (atIdx > 0) {
        const creds = decoded.slice(0, atIdx);
        const hostPort = decoded.slice(atIdx + 1);
        const colonIdx = creds.indexOf(":");
        const hpIdx = hostPort.lastIndexOf(":");
        if (colonIdx > 0 && hpIdx > 0) {
          method = creds.slice(0, colonIdx);
          password = creds.slice(colonIdx + 1);
          server = hostPort.slice(0, hpIdx);
          port = Number(hostPort.slice(hpIdx + 1));
        }
      }
    }
    if (!method || !password || !server || !Number.isInteger(port) || port < 1 || port > 65535) {
      throw new Error("Не удалось разобрать ключ Shadowsocks (ss://).");
    }
    const serverAddr = `${server}:${port}`;
    const label = `Shadowsocks (${serverAddr})`;
    return {
      kind: "sing-box",
      outbound: {
        type: "shadowsocks",
        tag: "custom-out",
        server,
        server_port: port,
        method,
        password,
      },
      protocol: "Shadowsocks",
      server: serverAddr,
      name: decodeFragmentName(parsed, label),
      maskedUri: buildMaskedUri("ss", method, serverAddr),
      label,
    };
  }

  throw new Error(
    `Формат ${scheme}:// не поддерживается. Используйте vless://, trojan://, ss://, socks5:// или http://.`
  );
}

function describeCustomVpnUri(rawUri) {
  if (typeof rawUri !== "string" || !rawUri.trim()) {
    return null;
  }
  try {
    const info = parseCustomVpnUri(rawUri);
    return {
      protocol: info.protocol,
      server: info.server,
      name: info.name,
      maskedUri: info.maskedUri,
      label: info.label,
    };
  } catch {
    return null;
  }
}

function buildSingBoxConfig(port, tunnelCfg) {
  let outbound = { type: "direct", tag: "direct" };
  let endpoints = null;
  let defaultTag = "direct";

  if (tunnelCfg?.outbound && typeof tunnelCfg.outbound === "object") {
    outbound = { ...tunnelCfg.outbound };
    defaultTag = outbound.tag || "tunnel-out";
    outbound.tag = defaultTag;
  } else if (tunnelCfg?.warp?.privateKey) {
    const warp = tunnelCfg.warp;
    const localAddress = ["172.16.0.2/32"];
    if (typeof warp.ipv6Address === "string" && warp.ipv6Address.trim()) {
      const addr = warp.ipv6Address.includes("/")
        ? warp.ipv6Address
        : `${warp.ipv6Address}/128`;
      localAddress.push(addr);
    }
    endpoints = [
      {
        type: "wireguard",
        tag: "warp-out",
        address: localAddress,
        private_key: warp.privateKey,
        peers: [
          {
            address: warp.endpoint || "engage.cloudflareclient.com",
            port: Number.isInteger(warp.endpointPort) ? warp.endpointPort : 2408,
            public_key: warp.peerPublicKey || DEFAULT_WARP_PUBLIC_KEY,
            allowed_ips: ["0.0.0.0/0", "::/0"],
          },
        ],
      },
    ];
    defaultTag = "warp-out";
  }

  const outbounds =
    endpoints || defaultTag === "direct"
      ? [outbound]
      : [outbound, { type: "direct", tag: "direct" }];

  const cfg = {
    log: { level: "warn" },
    inbounds: [
      {
        type: "socks",
        tag: "socks-in",
        listen: "127.0.0.1",
        listen_port: port,
      },
    ],
    outbounds,
    route: {
      final: defaultTag,
    },
  };
  if (endpoints) {
    cfg.endpoints = endpoints;
  }
  return cfg;
}

async function ensureSingBoxConfig(port, tunnelCfg, customFileName = "sing-box.json", overwrite = false) {
  if (!overwrite && typeof tunnelCfg?.configPath === "string" && tunnelCfg.configPath.trim()) {
    return tunnelCfg.configPath;
  }
  const dir = PathUtils.join(PathUtils.profileDir, "easybrowser");
  const configPath = PathUtils.join(dir, customFileName);
  if (!overwrite && (await IOUtils.exists(configPath))) {
    return configPath;
  }
  await IOUtils.makeDirectory(dir);
  const config = buildSingBoxConfig(port, tunnelCfg);
  await IOUtils.writeJSON(configPath, config, {
    tmpPath: configPath + ".tmp",
    mode: overwrite ? "overwrite" : "create",
  });
  return configPath;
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

async function spawnManaged(name, command, args, options = {}) {
  if (running.has(name)) {
    return running.get(name);
  }
  if (!(await IOUtils.exists(command))) {
    return null;
  }
  registerShutdownBlocker();
  const proc = await lazy.Subprocess.call({
    command,
    arguments: args,
    stderr: options.stderr || "stdout",
    stdout: options.stdout || "pipe",
  });
  drainStream(proc.stdout);
  if (options.stderr === "pipe") {
    drainStream(proc.stderr);
  }
  running.set(name, proc);
  proc.wait().then(
    () => {
      if (running.get(name) === proc) {
        running.delete(name);
      }
    },
    () => {
      if (running.get(name) === proc) {
        running.delete(name);
      }
    }
  );
  return proc;
}

async function startSingBoxChecked(sbBin, configPath, expectedGen, onUnexpectedExit) {
  if (expectedGen !== sessionGen) {
    return { ok: false, aborted: true };
  }
  registerShutdownBlocker();
  let proc;
  try {
    proc = await lazy.Subprocess.call({
      command: sbBin,
      arguments: ["run", "-c", configPath],
      stdout: "pipe",
      stderr: "pipe",
    });
  } catch (error) {
    return {
      ok: false,
      error: `Не удалось запустить sing-box.exe: ${String(error?.message || error)}`,
    };
  }
  if (expectedGen !== sessionGen) {
    try {
      await proc.kill();
    } catch {}
    return { ok: false, aborted: true };
  }
  inFlightProcs.add(proc);
  drainStream(proc.stdout);

  let stderrTail = "";
  (async () => {
    try {
      while (true) {
        const chunk = await proc.stderr.readString();
        if (!chunk) {
          break;
        }
        stderrTail = (stderrTail + chunk).slice(-2048);
      }
    } catch {
      // Stream closed.
    }
  })();

  let startedCleanly = false;
  const exitPromise = proc.wait().then(
    res => {
      inFlightProcs.delete(proc);
      if (running.get("tunnel") === proc) {
        running.delete("tunnel");
        if (startedCleanly && expectedGen === sessionGen) {
          try {
            onUnexpectedExit?.();
          } catch {}
        }
      }
      return { exited: true, exitCode: res.exitCode };
    },
    () => {
      inFlightProcs.delete(proc);
      if (running.get("tunnel") === proc) {
        running.delete("tunnel");
        if (startedCleanly && expectedGen === sessionGen) {
          try {
            onUnexpectedExit?.();
          } catch {}
        }
      }
      return { exited: true, exitCode: -1 };
    }
  );

  const outcome = await Promise.race([
    exitPromise,
    delay(450).then(() => ({ exited: false, exitCode: null })),
  ]);

  if (expectedGen !== sessionGen) {
    inFlightProcs.delete(proc);
    try {
      await proc.kill();
    } catch {}
    return { ok: false, aborted: true };
  }

  if (outcome.exited) {
    inFlightProcs.delete(proc);
    await delay(30);
    const cleanTail = stderrTail.replace(/\x1b\[[0-9;]*m/g, "");
    const fatalMatch = cleanTail.match(/FATAL[^\r\n]*/i);
    const detail = fatalMatch ? fatalMatch[0].slice(0, 140) : "";
    return {
      ok: false,
      error: detail
        ? `Не удалось запустить ВПН-ключ (ошибка конфигурации sing-box): ${detail}`
        : "Не удалось запустить ВПН-ключ (ошибка конфигурации sing-box).",
    };
  }

  startedCleanly = true;
  inFlightProcs.delete(proc);
  running.set("tunnel", proc);
  return { ok: true, proc };
}

async function ensureUsqueRegistered(usqueBin, usqueCfgPath, expectedGen, dpiProxyPort = null) {
  if (expectedGen !== sessionGen) {
    return false;
  }
  if (await IOUtils.exists(usqueCfgPath)) {
    return true;
  }
  await IOUtils.makeDirectory(PathUtils.parent(usqueCfgPath));
  const callOpts = {
    command: usqueBin,
    arguments: ["-c", usqueCfgPath, "register", "-a"],
    stdout: "pipe",
    stderr: "stdout",
  };
  if (Number.isInteger(dpiProxyPort) && dpiProxyPort > 0) {
    const proxyUrl = `socks5://127.0.0.1:${dpiProxyPort}`;
    callOpts.environmentAppend = true;
    callOpts.environment = {
      HTTPS_PROXY: proxyUrl,
      HTTP_PROXY: proxyUrl,
    };
  }
  const proc = await lazy.Subprocess.call(callOpts);
  if (expectedGen !== sessionGen) {
    try {
      await proc.kill();
    } catch {}
    return false;
  }
  inFlightProcs.add(proc);
  drainStream(proc.stdout);
  const timer = lazy.setTimeout(() => {
    proc.kill().catch(() => {});
  }, 12000);
  try {
    const res = await proc.wait();
    return expectedGen === sessionGen && res.exitCode === 0 && (await IOUtils.exists(usqueCfgPath));
  } finally {
    inFlightProcs.delete(proc);
    lazy.clearTimeout(timer);
  }
}

async function tryStartUsqueOnPort(
  usqueBin,
  usqueCfgPath,
  localPort,
  masquePort,
  expectedGen,
  onUnexpectedExit,
  connectTimeoutMs = 3200
) {
  if (expectedGen !== sessionGen) {
    return { ok: false, aborted: true, proc: null, masquePort };
  }
  registerShutdownBlocker();
  const proc = await lazy.Subprocess.call({
    command: usqueBin,
    arguments: [
      "-c",
      usqueCfgPath,
      "socks",
      "-b",
      "127.0.0.1",
      "-p",
      String(localPort),
      "-P",
      String(masquePort),
      "--always-reconnect",
      "-d",
      "1.1.1.1",
      "-d",
      "8.8.8.8",
    ],
    stdout: "pipe",
    stderr: "pipe",
  });
  if (expectedGen !== sessionGen) {
    try {
      await proc.kill();
    } catch {}
    return { ok: false, aborted: true, proc: null, masquePort };
  }
  inFlightProcs.add(proc);
  drainStream(proc.stdout);

  let connected = false;
  let exited = false;
  let promoted = false;
  let resolveWait;
  const readyPromise = new Promise(r => {
    resolveWait = r;
  });

  const timer = lazy.setTimeout(() => {
    resolveWait(false);
  }, connectTimeoutMs);

  (async () => {
    try {
      while (true) {
        const chunk = await proc.stderr.readString();
        if (!chunk) {
          break;
        }
        if (!connected && chunk.includes("Connected to MASQUE server")) {
          connected = true;
          resolveWait(true);
        }
      }
    } catch {
      // Stream closed.
    }
  })();

  proc.wait().then(
    () => {
      exited = true;
      inFlightProcs.delete(proc);
      if (running.get("tunnel") === proc) {
        running.delete("tunnel");
        if (promoted && expectedGen === sessionGen) {
          try {
            onUnexpectedExit?.();
          } catch {}
        }
      }
      resolveWait(false);
    },
    () => {
      exited = true;
      inFlightProcs.delete(proc);
      if (running.get("tunnel") === proc) {
        running.delete("tunnel");
        if (promoted && expectedGen === sessionGen) {
          try {
            onUnexpectedExit?.();
          } catch {}
        }
      }
      resolveWait(false);
    }
  );

  const ok = await readyPromise;
  lazy.clearTimeout(timer);

  if (expectedGen !== sessionGen) {
    inFlightProcs.delete(proc);
    try {
      await proc.kill();
    } catch {}
    return { ok: false, aborted: true, proc: null, masquePort };
  }

  if (ok && !exited) {
    promoted = true;
    inFlightProcs.delete(proc);
    running.set("tunnel", proc);
    return { ok: true, proc, masquePort };
  }

  inFlightProcs.delete(proc);
  try {
    await proc.kill();
  } catch {
    // Already exited.
  }
  return { ok: false, proc: null, masquePort };
}

async function startWarpMasque(localPort, preferredPort, expectedGen, dpiProxyPort = null, onUnexpectedExit = null) {
  if (expectedGen !== sessionGen) {
    return { ok: false, aborted: true, error: "Подключение WARP отменено." };
  }
  const usqueBin = resolveBundledBinary("usque.exe");
  if (!(await IOUtils.exists(usqueBin))) {
    return { ok: false, error: "Модуль WARP (usque.exe) не найден." };
  }

  const usqueCfgPath = PathUtils.join(PathUtils.profileDir, "easybrowser", "usque-config.json");
  const registered = await ensureUsqueRegistered(usqueBin, usqueCfgPath, expectedGen, dpiProxyPort);
  if (expectedGen !== sessionGen) {
    return { ok: false, aborted: true, error: "Подключение WARP отменено." };
  }
  if (!registered) {
    return { ok: false, error: "Не удалось зарегистрировать профиль Cloudflare WARP." };
  }

  const orderedPorts = [];
  if (Number.isInteger(preferredPort) && preferredPort > 0) {
    orderedPorts.push(preferredPort);
  }
  for (const p of WARP_MASQUE_PORTS) {
    if (!orderedPorts.includes(p)) {
      orderedPorts.push(p);
    }
  }

  for (const masquePort of orderedPorts) {
    if (expectedGen !== sessionGen) {
      return { ok: false, aborted: true, error: "Подключение WARP отменено." };
    }
    const attempt = await tryStartUsqueOnPort(
      usqueBin,
      usqueCfgPath,
      localPort,
      masquePort,
      expectedGen,
      onUnexpectedExit
    );
    if (attempt.aborted || expectedGen !== sessionGen) {
      return { ok: false, aborted: true, error: "Подключение WARP отменено." };
    }
    if (attempt.ok) {
      return {
        ok: true,
        port: localPort,
        masquePort,
      };
    }
  }

  return {
    ok: false,
    error: "Не удалось подключиться к Cloudflare WARP (провайдер может блокировать UDP).",
  };
}

export const EasyBrowserProcesses = {
  resolveBundledBinary,
  parseCustomVpnUri,
  describeCustomVpnUri,
  pickFreePort,

  async startForRouting(routing, options = {}) {
    if (!routing || routing.enabled === false) {
      return { mediaPort: null, tunnelPort: null, vpnStatus: { mode: "off", active: false, message: "Отключено" } };
    }

    // Legacy / explicit test configuration mode (stage3-smoke & stage3-full-smoke)
    if (routing.enabled === true && (routing.mediaProxy || routing.tunnelProxy)) {
      let mediaPort = routing.mediaProxy?.port ?? null;
      if (routing.mediaProxy?.managed !== false) {
        const mediaBin =
          routing.mediaProxy?.binary || resolveBundledBinary("ciadpi.exe");
        if (await IOUtils.exists(mediaBin)) {
          const port = mediaPort ?? DEFAULT_MEDIA_PORT;
          const args = Array.isArray(routing.mediaProxy?.args)
            ? routing.mediaProxy.args.map(String)
            : [
                "--ip",
                "127.0.0.1",
                "--port",
                String(port),
                "--disorder",
                "1",
                "--auto=torst",
                "--tlsrec",
                "1+s",
              ];
          const proc = await spawnManaged("media", mediaBin, args);
          if (proc) {
            mediaPort = port;
          }
        }
      }

      let tunnelPort = routing.tunnelProxy?.port ?? null;
      if (routing.tunnelProxy?.managed !== false) {
        const tunnelBin =
          routing.tunnelProxy?.binary || resolveBundledBinary("sing-box.exe");
        if (await IOUtils.exists(tunnelBin)) {
          const port = tunnelPort ?? DEFAULT_TUNNEL_PORT;
          let args;
          if (Array.isArray(routing.tunnelProxy?.args)) {
            args = routing.tunnelProxy.args.map(String);
          } else {
            const configPath = await ensureSingBoxConfig(port, routing.tunnelProxy);
            args = ["run", "-c", configPath];
          }
          const proc = await spawnManaged("tunnel", tunnelBin, args);
          if (proc) {
            tunnelPort = port;
          }
        }
      }

      return {
        mediaPort,
        tunnelPort,
        vpnStatus: {
          mode: tunnelPort ? "custom" : "off",
          active: Boolean(tunnelPort),
          message: tunnelPort ? "Туннель активен" : "Туннель не запущен",
        },
      };
    }

    const savedCustomKeyInfo = describeCustomVpnUri(routing.customVpnUri);
    const hasCustomKey = Boolean(savedCustomKeyInfo);

    // Paused custom VPN mode: keep key stored, do not start WARP or sing-box.
    if (routing.vpnMode === "off") {
      return {
        mediaPort: null,
        tunnelPort: null,
        vpnStatus: {
          mode: "off",
          active: false,
          hasCustomKey,
          customVpnEnabled: false,
          customKeyInfo: savedCustomKeyInfo,
          message: "ВПН отключён",
        },
      };
    }

    const gen = sessionGen;

    // Custom user VPN key mode
    if (
      routing.vpnMode === "custom" &&
      routing.customVpnEnabled !== false &&
      typeof routing.customVpnUri === "string" &&
      routing.customVpnUri.trim()
    ) {
      try {
        const parsed = parseCustomVpnUri(routing.customVpnUri);
        const keyInfo = describeCustomVpnUri(routing.customVpnUri);
        if (parsed.kind === "direct-proxy") {
          return {
            mediaPort: null,
            tunnelPort: null,
            tunnelDirectProxy: parsed,
            vpnStatus: {
              mode: "custom",
              active: true,
              hasCustomKey: true,
              customVpnEnabled: true,
              customKeyInfo: keyInfo,
              message: `Подключено: ${parsed.label}`,
            },
          };
        }
        const sbBin = resolveBundledBinary("sing-box.exe");
        if (!(await IOUtils.exists(sbBin))) {
          return {
            mediaPort: null,
            tunnelPort: null,
            vpnStatus: {
              mode: "custom",
              active: false,
              hasCustomKey: true,
              customVpnEnabled: true,
              customKeyInfo: keyInfo,
              message: "Модуль sing-box.exe не найден.",
            },
          };
        }
        const port = pickFreePort(DEFAULT_TUNNEL_PORT);
        const configPath = await ensureSingBoxConfig(
          port,
          { outbound: parsed.outbound },
          "sing-box-custom.json",
          true
        );
        const sbRes = await startSingBoxChecked(
          sbBin,
          configPath,
          gen,
          options?.onTunnelExit
        );
        if (sbRes.ok) {
          return {
            mediaPort: null,
            tunnelPort: port,
            vpnStatus: {
              mode: "custom",
              active: true,
              hasCustomKey: true,
              customVpnEnabled: true,
              customKeyInfo: keyInfo,
              message: `Подключено: ${parsed.label}`,
            },
          };
        }
        return {
          mediaPort: null,
          tunnelPort: null,
          aborted: Boolean(sbRes.aborted),
          vpnStatus: {
            mode: "custom",
            active: false,
            hasCustomKey: true,
            customVpnEnabled: true,
            customKeyInfo: keyInfo,
            message: sbRes.error || "Не удалось подключить ваш ключ ВПН.",
          },
        };
      } catch (error) {
        return {
          mediaPort: null,
          tunnelPort: null,
          vpnStatus: {
            mode: "custom",
            active: false,
            hasCustomKey,
            customVpnEnabled: true,
            customKeyInfo: savedCustomKeyInfo,
            message: String(error?.message || error),
          },
        };
      }
    }

    // Default automatic Cloudflare WARP over MASQUE (zero setup!)
    if (routing.warpEnabled !== false) {
      const localPort = pickFreePort(DEFAULT_TUNNEL_PORT);
      const warpRes = await startWarpMasque(
        localPort,
        routing.warpPort,
        gen,
        options?.dpiProxyPort ?? null,
        options?.onTunnelExit ?? null
      );
      if (warpRes.ok) {
        return {
          mediaPort: null,
          tunnelPort: warpRes.port,
          warpPort: warpRes.masquePort,
          vpnStatus: {
            mode: "warp",
            active: true,
            hasCustomKey,
            customVpnEnabled: false,
            customKeyInfo: savedCustomKeyInfo,
            warpPort: warpRes.masquePort,
            message: `Встроенный WARP активен (порт ${warpRes.masquePort})`,
          },
        };
      }
      return {
        mediaPort: null,
        tunnelPort: null,
        aborted: Boolean(warpRes.aborted),
        vpnStatus: {
          mode: "warp",
          active: false,
          hasCustomKey,
          customVpnEnabled: false,
          customKeyInfo: savedCustomKeyInfo,
          message: warpRes.error || "Не удалось подключить встроенный WARP.",
        },
      };
    }

    return {
      mediaPort: null,
      tunnelPort: null,
      vpnStatus: {
        mode: "off",
        active: false,
        hasCustomKey,
        customVpnEnabled: false,
        customKeyInfo: savedCustomKeyInfo,
        message: "Отключено",
      },
    };
  },

  getRunningNames() {
    return [...running.keys()];
  },

  async stopAll() {
    sessionGen += 1;
    const procsToKill = [...running.values(), ...inFlightProcs];
    running.clear();
    inFlightProcs.clear();
    await Promise.allSettled(
      procsToKill.map(async proc => {
        try {
          await proc.kill();
        } catch (error) {
          console.warn("EasyBrowser: failed to kill child process", error);
        }
      })
    );
  },
};
