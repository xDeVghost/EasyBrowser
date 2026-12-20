browser.easyBrowser.getQuickServices().then(
  services => console.info("EasyBrowser Core: loaded", services.length, "quick services"),
  error => console.error("EasyBrowser Core initialization failed", error)
);

let activeTelegramTabId = null;

if (browser.easyBrowser.onTelegramProgress?.addListener) {
  browser.easyBrowser.onTelegramProgress.addListener(progress => {
    if (activeTelegramTabId === null) {
      return;
    }
    browser.tabs
      .sendMessage(activeTelegramTabId, {
        type: "eb:telegramProgress",
        progress,
      })
      .catch(() => {});
  });
}

browser.runtime.onMessage.addListener((message, sender) => {
  if (!message || typeof message !== "object") {
    return undefined;
  }

  if (message.type === "eb:getTelegramConfig") {
    return browser.easyBrowser.getTelegramConfig();
  }

  if (message.type === "eb:getSearchMode") {
    return browser.easyBrowser.getSearchMode();
  }

  if (message.type === "eb:isTelegramAvailable") {
    return browser.easyBrowser
      .getVpnStatus()
      .then(st => ({ available: Boolean(st?.telegramAvailable) }))
      .catch(() => ({ available: false }));
  }

  if (message.type === "eb:openFrozenChildTab") {
    return browser.easyBrowser
      .openFrozenChildTab(String(message.url || ""))
      .catch(() => ({ ok: false }));
  }

  if (message.type === "eb:prepareYouTubeForTelegramWeb") {
    activeTelegramTabId = sender?.tab?.id ?? null;
    const payload = {
      url: String(message.payload?.url || ""),
      title: String(message.payload?.title || ""),
      target: message.payload?.target === "whatsapp" ? "whatsapp" : "telegram",
    };
    return browser.easyBrowser
      .prepareYouTubeForTelegramWeb(payload)
      .then(result =>
        result && result.ok === false
          ? { ok: false, error: result.error || "Не удалось скачать видео." }
          : { ok: true, result }
      )
      .catch(error => ({
        ok: false,
        error: String(error?.message || error || "Не удалось скачать видео."),
      }));
  }

  if (message.type === "eb:cancelActiveTelegramDownload") {
    return browser.easyBrowser.cancelActiveTelegramDownload();
  }

  if (message.type === "eb:getPendingTelegramVideo") {
    return browser.easyBrowser.getPendingTelegramVideo();
  }

  if (message.type === "eb:consumePendingTelegramVideo") {
    return browser.easyBrowser.consumePendingTelegramVideo(
      typeof message.id === "string" ? message.id : undefined
    );
  }

  if (message.type === "eb:cancelPendingTelegramVideo") {
    return browser.easyBrowser.cancelPendingTelegramVideo();
  }

  if (message.type === "eb:sendYouTubeToTelegram") {
    activeTelegramTabId = sender?.tab?.id ?? null;
    const payload = {
      url: String(message.payload?.url || ""),
      title: String(message.payload?.title || ""),
      chatId: String(message.payload?.chatId || ""),
    };
    return browser.easyBrowser
      .sendYouTubeToTelegram(payload)
      .then(result =>
        result && result.ok === false
          ? { ok: false, error: result.error || "Не удалось отправить видео." }
          : { ok: true, result }
      )
      .catch(error => ({
        ok: false,
        error: String(error?.message || error || "Не удалось отправить видео."),
      }));
  }

  return undefined;
});
