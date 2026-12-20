const PROGRESS_TOPIC = "easybrowser-network-progress";
const SPEECH_PROGRESS_TOPIC = "ml-model-download-progress";
const TELEGRAM_PROGRESS_TOPIC = "easybrowser-telegram-progress";
const VPN_STATUS_TOPIC = "easybrowser-vpn-status";

function grantMicrophonePermission(context) {
  try {
    const principal = context?.extension?.principal;
    if (principal) {
      Services.perms.addFromPrincipal(
        principal,
        "microphone",
        Services.perms.ALLOW_ACTION
      );
    }
  } catch (error) {
    console.warn("EasyBrowser: failed to pre-grant microphone permission", error);
  }
}

this.easyBrowser = class extends ExtensionAPI {
  getAPI(context) {
    const EventManager = ExtensionCommon.EventManager;
    const { EasyBrowserConfig } = ChromeUtils.importESModule(
      "moz-src:///browser/components/custom/EasyBrowserConfig.sys.mjs"
    );
    const { EasyBrowserRouting } = ChromeUtils.importESModule(
      "moz-src:///browser/components/custom/EasyBrowserRouting.sys.mjs"
    );
    const { EasyBrowserTelegram } = ChromeUtils.importESModule(
      "moz-src:///browser/components/custom/EasyBrowserTelegram.sys.mjs"
    );
    const { EasyBrowserZapret } = ChromeUtils.importESModule(
      "moz-src:///browser/components/custom/EasyBrowserZapret.sys.mjs"
    );
    const { EasyBrowserShell } = ChromeUtils.importESModule(
      "moz-src:///browser/components/custom/EasyBrowserShell.sys.mjs"
    );
    grantMicrophonePermission(context);
    return {
      easyBrowser: {
        getQuickServices: () => EasyBrowserConfig.getQuickServices(),
        getServiceCatalog: async () => EasyBrowserConfig.getServiceCatalog(),
        saveQuickServices: services => EasyBrowserConfig.saveQuickServices(services),
        getHelpConfig: () => EasyBrowserConfig.getHelpConfig(),
        getSearchMode: () => EasyBrowserConfig.getSearchMode(),
        setSearchMode: mode => EasyBrowserConfig.setSearchMode(mode),
        getVpnStatus: async () => EasyBrowserRouting.getVpnStatus(),
        setCustomVpnKey: uri =>
          EasyBrowserRouting.setCustomVpnKey(uri)
            .then(status => ({ ok: true, status }))
            .catch(error => ({
              ok: false,
              error: String(error?.message || error || "Не удалось применить ключ ВПН."),
            })),
        setCustomVpnEnabled: enabled =>
          EasyBrowserRouting.setCustomVpnEnabled(Boolean(enabled))
            .then(status => ({ ok: true, status }))
            .catch(error => ({
              ok: false,
              error: String(error?.message || error || "Не удалось переключить ВПН."),
            })),
        deleteCustomVpnKey: () =>
          EasyBrowserRouting.deleteCustomVpnKey()
            .then(status => ({ ok: true, status }))
            .catch(error => ({
              ok: false,
              error: String(error?.message || error || "Не удалось удалить ключ ВПН."),
            })),
        resetVpnToWarp: () =>
          EasyBrowserRouting.resetVpnToWarp()
            .then(status => ({ ok: true, status }))
            .catch(error => ({
              ok: false,
              error: String(error?.message || error || "Не удалось переключить на WARP."),
            })),
        openFrozenChildTab: url => {
          try {
            const win = Services.wm.getMostRecentWindow("navigator:browser");
            if (!win) {
              return { ok: false, error: "Окно браузера не найдено." };
            }
            const opened = EasyBrowserShell.openFrozenChildTab(win, url);
            return { ok: Boolean(opened) };
          } catch (error) {
            return { ok: false, error: String(error?.message || error || "Не удалось открыть вкладку.") };
          }
        },
        getTelegramConfig: () => EasyBrowserConfig.getTelegramConfig(),
        sendYouTubeToTelegram: payload =>
          EasyBrowserTelegram.sendVideo(payload).catch(error => ({
            ok: false,
            error: String(error?.message || error || "Не удалось отправить видео."),
          })),
        prepareYouTubeForTelegramWeb: payload =>
          EasyBrowserTelegram.prepareVideoForTelegramWeb(payload).catch(error => ({
            ok: false,
            error: String(error?.message || error || "Не удалось скачать видео."),
          })),
        cancelActiveTelegramDownload: () => EasyBrowserTelegram.cancelActive(),
        getPendingTelegramVideo: async () =>
          EasyBrowserTelegram.getPendingWebVideoMeta(),
        consumePendingTelegramVideo: id =>
          EasyBrowserTelegram.consumePendingWebVideo(id).catch(error => ({
            ok: false,
            error: String(error?.message || error || "Не удалось прочитать видео."),
          })),
        cancelPendingTelegramVideo: () =>
          EasyBrowserTelegram.cancelPendingWebVideo(),
        getNetworkStatus: async () => EasyBrowserZapret.getStatus(),
        runNetworkSetup: options => EasyBrowserZapret.runBenchmark(options || {}),
        diagnoseAndFixNetwork: () =>
          EasyBrowserZapret.diagnoseAndFix().catch(error => ({
            ok: false,
            suggestCustomVpn: false,
            summary: "Не удалось выполнить проверку сети",
            steps: [
              {
                id: "error",
                title: "Проверка сети",
                status: "error",
                detail: String(error?.message || error || "Неизвестная ошибка"),
              },
            ],
          })),
        dismissNetworkNotice: async () => EasyBrowserZapret.dismissNotification(),
        onNetworkProgress: new EventManager({
          context,
          name: "easyBrowser.onNetworkProgress",
          register: fire => {
            const observer = (_subject, _topic, data) => {
              try {
                const payload = data ? JSON.parse(data) : EasyBrowserZapret.getStatus();
                fire.async(payload).catch(() => {});
              } catch (error) {
                console.warn("EasyBrowser: invalid progress payload", error);
              }
            };
            Services.obs.addObserver(observer, PROGRESS_TOPIC);
            return () => {
              Services.obs.removeObserver(observer, PROGRESS_TOPIC);
            };
          },
        }).api(),
        onVpnStatus: new EventManager({
          context,
          name: "easyBrowser.onVpnStatus",
          register: fire => {
            const observer = (_subject, _topic, data) => {
              try {
                const payload = data ? JSON.parse(data) : EasyBrowserRouting.getVpnStatus();
                fire.async(payload).catch(() => {});
              } catch (error) {
                console.warn("EasyBrowser: invalid vpn status payload", error);
              }
            };
            Services.obs.addObserver(observer, VPN_STATUS_TOPIC);
            return () => {
              Services.obs.removeObserver(observer, VPN_STATUS_TOPIC);
            };
          },
        }).api(),
        onSpeechProgress: new EventManager({
          context,
          name: "easyBrowser.onSpeechProgress",
          register: fire => {
            const observer = (subject, topic) => {
              if (topic !== SPEECH_PROGRESS_TOPIC) {
                return;
              }
              try {
                const props = subject.QueryInterface(Ci.nsIPropertyBag2);
                const percent = Math.max(
                  0,
                  Math.min(100, Math.floor(props.getPropertyAsInt32("progress") || 0))
                );
                const done = Boolean(props.getPropertyAsBool("done"));
                const ok = Boolean(props.getPropertyAsBool("ok"));
                fire.async({ percent, done, ok }).catch(() => {});
              } catch (error) {
                console.warn("EasyBrowser: invalid speech progress payload", error);
              }
            };
            Services.obs.addObserver(observer, SPEECH_PROGRESS_TOPIC);
            return () => {
              Services.obs.removeObserver(observer, SPEECH_PROGRESS_TOPIC);
            };
          },
        }).api(),
        onTelegramProgress: new EventManager({
          context,
          name: "easyBrowser.onTelegramProgress",
          register: fire => {
            const observer = (_subject, _topic, data) => {
              try {
                const payload = data ? JSON.parse(data) : null;
                if (payload) {
                  fire.async(payload).catch(() => {});
                }
              } catch (error) {
                console.warn("EasyBrowser: invalid telegram progress payload", error);
              }
            };
            Services.obs.addObserver(observer, TELEGRAM_PROGRESS_TOPIC);
            return () => {
              Services.obs.removeObserver(observer, TELEGRAM_PROGRESS_TOPIC);
            };
          },
        }).api(),
      },
    };
  }
};
