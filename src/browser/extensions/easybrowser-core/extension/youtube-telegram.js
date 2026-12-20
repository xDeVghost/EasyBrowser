(() => {
  if (globalThis.__EASYBROWSER_YT_TG_LOADED__) {
    return;
  }
  globalThis.__EASYBROWSER_YT_TG_LOADED__ = true;

  const SVG_NS = "http://www.w3.org/2000/svg";
  const TELEGRAM_WEB_URL = "https://web.telegram.org/a/";
  const WHATSAPP_WEB_URL = "https://web.whatsapp.com/";

  let barEl = null;
  let overlayEl = null;
  let sending = false;
  let lastHref = "";
  let telegramAvailable = false;
  let downloadGen = 0;
  let navTimer = null;
  let cancelInFlight = null;
  let mutationTimer = null;

  function clearNavTimer() {
    if (navTimer !== null) {
      clearTimeout(navTimer);
      navTimer = null;
    }
  }

  function applyTelegramButtonVisibility() {
    if (!barEl) {
      return;
    }
    const tgBtn = barEl.querySelector("#eb-yt-tg-send-btn");
    if (tgBtn) {
      tgBtn.hidden = !telegramAvailable;
      tgBtn.style.display = telegramAvailable ? "" : "none";
    }
  }

  function syncTelegramAvailability() {
    if (typeof browser === "undefined" || !browser?.runtime?.sendMessage) {
      return;
    }
    browser.runtime
      .sendMessage({ type: "eb:isTelegramAvailable" })
      .then(resp => {
        if (resp && typeof resp.available === "boolean") {
          telegramAvailable = resp.available;
          applyTelegramButtonVisibility();
        }
      })
      .catch(() => {});
  }

  function onYouTubeHomeClick(event) {
    if ((location.pathname || "/") !== "/") {
      return;
    }
    if (
      event.button !== 0 ||
      event.ctrlKey ||
      event.metaKey ||
      event.shiftKey ||
      event.altKey
    ) {
      return;
    }
    const path = typeof event.composedPath === "function" ? event.composedPath() : [];
    const targetEl = event.target;
    let anchor = null;
    for (const node of path) {
      if (!node || typeof node.matches !== "function") {
        continue;
      }
      if (
        node.matches("button, yt-icon-button, #menu, tp-yt-paper-dialog, ytd-menu-renderer")
      ) {
        return;
      }
      if (!anchor && node.matches("a[href]")) {
        anchor = node;
      }
    }
    if (!anchor) {
      if (!targetEl || typeof targetEl.closest !== "function") {
        return;
      }
      if (
        targetEl.closest(
          "button, yt-icon-button, #menu, tp-yt-paper-dialog, ytd-menu-renderer"
        )
      ) {
        return;
      }
      anchor = targetEl.closest("a[href]");
    }
    if (!anchor) {
      return;
    }
    let parsed;
    try {
      parsed = new URL(anchor.getAttribute("href"), location.href);
    } catch {
      return;
    }
    const host = parsed.hostname.toLowerCase();
    if (host !== "youtube.com" && !host.endsWith(".youtube.com")) {
      return;
    }
    const isVideoTarget =
      (parsed.pathname === "/watch" && parsed.searchParams.has("v")) ||
      parsed.pathname.startsWith("/shorts/");
    if (!isVideoTarget) {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    event.stopImmediatePropagation();

    for (const v of document.querySelectorAll("video")) {
      try {
        v.pause();
      } catch {}
    }
    if (typeof browser !== "undefined" && browser?.runtime?.sendMessage) {
      browser.runtime
        .sendMessage({
          type: "eb:openFrozenChildTab",
          url: parsed.href,
        })
        .then(resp => {
          if (!resp?.ok) {
            window.location.assign(parsed.href);
          }
        })
        .catch(() => {
          window.location.assign(parsed.href);
        });
    } else {
      window.location.assign(parsed.href);
    }
  }

  function isShortsPage() {
    return (location.pathname || "").startsWith("/shorts/");
  }

  function isVideoPage() {
    const path = location.pathname || "";
    if (path === "/watch") {
      return new URLSearchParams(location.search).has("v");
    }
    return isShortsPage();
  }

  function isVisibleElement(el) {
    if (!el || !el.parentElement) {
      return false;
    }
    if (el.hidden || el.closest("[hidden]")) {
      return false;
    }
    if (el.offsetParent === null) {
      return false;
    }
    const rect = el.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0;
  }

  function getVideoTitle() {
    const selectors = isShortsPage()
      ? [
          "ytd-reel-video-renderer[is-active] h2",
          "ytd-reel-video-renderer[is-active] .ytShortsVideoTitleViewModelShortsVideoTitle",
          "yt-shorts-video-title-view-model",
          "h2.title",
        ]
      : [
          "ytd-watch-metadata h1 yt-formatted-string",
          "#title h1 yt-formatted-string",
          "h1.ytd-watch-metadata",
          "h1.title",
          "h2.title",
        ];
    for (const sel of selectors) {
      const el = document.querySelector(sel);
      if (el && !el.closest("[hidden]")) {
        const txt = (el.textContent || "").replace(/\s+/g, " ").trim();
        if (txt) {
          return txt;
        }
      }
    }
    return (document.title || "").replace(/\s*-\s*YouTube\s*$/i, "").trim();
  }

  function createTelegramSvg() {
    const svg = document.createElementNS(SVG_NS, "svg");
    svg.setAttribute("viewBox", "0 0 24 24");
    svg.setAttribute("fill", "currentColor");
    svg.setAttribute("aria-hidden", "true");
    const path = document.createElementNS(SVG_NS, "path");
    path.setAttribute(
      "d",
      "M21.9 3.6a1.1 1.1 0 0 0-1.2-.2L2.6 10.6a1 1 0 0 0 .1 1.9l4.7 1.6 1.8 5.6a1 1 0 0 0 1.7.4l2.7-2.8 4.9 3.6a1.1 1.1 0 0 0 1.7-.7l2.9-15.4a1.1 1.1 0 0 0-1.2-1.2zM9.4 13.7l8.5-6.1-6.6 7.5-.4 2.7-1.2-3.7-3.4-1.1 11.4-4.5-8.3 5.2z"
    );
    svg.append(path);
    return svg;
  }

  function createWhatsAppSvg() {
    const svg = document.createElementNS(SVG_NS, "svg");
    svg.setAttribute("viewBox", "0 0 24 24");
    svg.setAttribute("fill", "currentColor");
    svg.setAttribute("aria-hidden", "true");
    const path = document.createElementNS(SVG_NS, "path");
    path.setAttribute(
      "d",
      "M12.03 2a9.9 9.9 0 0 0-8.5 14.95L2 22l5.2-1.36A9.9 9.9 0 1 0 12.03 2zm5.12 13.9c-.22.62-1.28 1.18-1.78 1.26-.46.07-1.03.1-1.67-.1-.39-.13-.88-.29-1.5-.56-2.66-1.15-4.4-3.83-4.53-4-.13-.18-1.08-1.44-1.08-2.75 0-1.3.68-1.95.93-2.21.24-.27.53-.33.7-.33h.51c.16 0 .38-.06.6.45.22.53.75 1.84.82 1.97.07.14.11.29.02.47-.09.18-.13.29-.27.44l-.4.47c-.13.13-.27.27-.11.54.15.27.69 1.13 1.48 1.84 1.01.9 1.87 1.18 2.13 1.31.27.14.42.11.58-.07.16-.18.66-.77.84-1.04.18-.26.35-.22.6-.13.24.09 1.54.73 1.81.86.26.14.44.2.5.31.07.11.07.64-.15 1.26z"
    );
    svg.append(path);
    return svg;
  }

  function updateModalProgress(progress) {
    if (!overlayEl || !progress) {
      return;
    }
    const statusBox = overlayEl.querySelector("#eb-yt-tg-status-box");
    const statusText = overlayEl.querySelector("#eb-yt-tg-status-text");
    const fill = overlayEl.querySelector("#eb-yt-tg-progress-fill");
    if (!statusBox || !statusText || !fill) {
      return;
    }
    statusBox.hidden = false;
    statusText.textContent = progress.message || "Подготавливаем видео…";
    statusText.classList.toggle("is-error", progress.phase === "error");
    statusText.classList.toggle(
      "is-done",
      progress.phase === "done" || progress.phase === "ready"
    );
    const pct = Math.max(0, Math.min(100, Number(progress.percent) || 0));
    fill.style.width = `${pct}%`;
  }

  function ensureOverlay() {
    if (overlayEl && document.body.contains(overlayEl)) {
      return overlayEl;
    }
    const overlay = document.createElement("div");
    overlay.id = "eb-yt-tg-overlay";
    overlay.setAttribute("role", "dialog");
    overlay.setAttribute("aria-modal", "true");
    overlay.setAttribute("aria-labelledby", "eb-yt-tg-title");
    overlay.hidden = true;

    const card = document.createElement("div");
    card.className = "eb-yt-tg-card";

    const heading = document.createElement("h2");
    heading.id = "eb-yt-tg-title";
    heading.textContent = "Отправить видео в Телеграм";

    const videoTitle = document.createElement("p");
    videoTitle.id = "eb-yt-tg-video-title";
    videoTitle.className = "eb-yt-tg-video-title";

    const contactsList = document.createElement("div");
    contactsList.id = "eb-yt-tg-contacts";
    contactsList.className = "eb-yt-tg-contacts";

    const statusBox = document.createElement("div");
    statusBox.id = "eb-yt-tg-status-box";
    statusBox.className = "eb-yt-tg-status-box";
    statusBox.hidden = true;

    const statusText = document.createElement("p");
    statusText.id = "eb-yt-tg-status-text";
    statusText.className = "eb-yt-tg-status-text";

    const track = document.createElement("div");
    track.className = "eb-yt-tg-progress-track";
    const fill = document.createElement("div");
    fill.id = "eb-yt-tg-progress-fill";
    fill.className = "eb-yt-tg-progress-fill";
    track.append(fill);
    statusBox.append(statusText, track);

    const actions = document.createElement("div");
    actions.className = "eb-yt-tg-actions";
    const closeBtn = document.createElement("button");
    closeBtn.id = "eb-yt-tg-close-btn";
    closeBtn.className = "eb-yt-tg-close-btn";
    closeBtn.type = "button";
    closeBtn.textContent = "Закрыть";
    closeBtn.addEventListener("click", () => {
      downloadGen += 1;
      clearNavTimer();
      if (sending) {
        sending = false;
        cancelInFlight = browser.runtime
          .sendMessage({ type: "eb:cancelActiveTelegramDownload" })
          .catch(() => {})
          .finally(() => {
            cancelInFlight = null;
          });
      }
      overlay.hidden = true;
    });
    actions.append(closeBtn);

    card.append(heading, videoTitle, contactsList, statusBox, actions);
    overlay.append(card);

    overlay.addEventListener("click", event => {
      if (event.target === overlay && !sending) {
        overlay.hidden = true;
      }
    });

    document.addEventListener("keydown", event => {
      if (event.key === "Escape" && !overlay.hidden && !sending) {
        overlay.hidden = true;
      }
    });

    document.body.append(overlay);
    overlayEl = overlay;
    return overlayEl;
  }

  async function fetchTelegramConfig() {
    try {
      const cfg = await browser.runtime.sendMessage({ type: "eb:getTelegramConfig" });
      if (cfg && typeof cfg === "object") {
        return cfg;
      }
    } catch (error) {
      console.warn("EasyBrowser YouTube->Telegram: failed to load config", error);
    }
    return { configured: false, contacts: [] };
  }

  function setModalBusy(busy) {
    sending = busy;
    if (!overlayEl) {
      return;
    }
    for (const b of overlayEl.querySelectorAll(".eb-yt-tg-contact-btn")) {
      b.disabled = busy;
    }
    const closeBtn = overlayEl.querySelector("#eb-yt-tg-close-btn");
    if (closeBtn) {
      closeBtn.disabled = false;
      closeBtn.textContent = busy ? "Отменить" : "Закрыть";
    }
  }

  async function startBotlessWebSend(target = "telegram") {
    if (sending) {
      return;
    }
    if (cancelInFlight) {
      await cancelInFlight;
    }
    const myGen = ++downloadGen;
    clearNavTimer();
    const isWhatsApp = target === "whatsapp";
    const targetName = isWhatsApp ? "Ватсап" : "Телеграм";
    const targetUrl = isWhatsApp ? WHATSAPP_WEB_URL : TELEGRAM_WEB_URL;

    const overlay = ensureOverlay();
    const heading = overlay.querySelector("#eb-yt-tg-title");
    const titleEl = overlay.querySelector("#eb-yt-tg-video-title");
    const contactsList = overlay.querySelector("#eb-yt-tg-contacts");
    if (heading) {
      heading.textContent = `Отправляем видео в ${targetName}`;
    }
    if (titleEl) {
      titleEl.textContent = getVideoTitle();
    }
    if (contactsList) {
      contactsList.textContent = "";
    }
    overlay.hidden = false;
    setModalBusy(true);
    updateModalProgress({
      phase: "preparing",
      percent: 5,
      message: "Подготавливаем видео…",
    });

    try {
      const resp = await browser.runtime.sendMessage({
        type: "eb:prepareYouTubeForTelegramWeb",
        payload: {
          url: location.href,
          title: getVideoTitle(),
          target,
        },
      });
      if (myGen !== downloadGen) {
        return;
      }
      if (resp?.ok) {
        updateModalProgress({
          phase: "ready",
          percent: 100,
          message: `Видео готово! Открываем ${targetName}…`,
        });
        setModalBusy(false);
        navTimer = setTimeout(() => {
          navTimer = null;
          if (myGen === downloadGen) {
            window.location.assign(targetUrl);
          }
        }, 350);
      } else {
        setModalBusy(false);
        updateModalProgress({
          phase: "error",
          percent: 0,
          message: resp?.error || "Не удалось скачать видео.",
        });
      }
    } catch (error) {
      if (myGen !== downloadGen) {
        return;
      }
      setModalBusy(false);
      updateModalProgress({
        phase: "error",
        percent: 0,
        message: String(error?.message || error || "Не удалось скачать видео."),
      });
    }
  }

  async function startSendToContact(contact) {
    if (sending) {
      return;
    }
    if (cancelInFlight) {
      await cancelInFlight;
    }
    const myGen = ++downloadGen;
    clearNavTimer();
    setModalBusy(true);
    updateModalProgress({
      phase: "preparing",
      percent: 5,
      message: `Подготавливаем видео для: ${contact.name}…`,
    });

    try {
      const resp = await browser.runtime.sendMessage({
        type: "eb:sendYouTubeToTelegram",
        payload: {
          url: location.href,
          title: getVideoTitle(),
          chatId: contact.chatId,
        },
      });
      if (myGen !== downloadGen) {
        return;
      }
      if (resp?.ok) {
        updateModalProgress({
          phase: "done",
          percent: 100,
          message: resp.result?.message || `Готово! Видео отправлено: ${contact.name}`,
        });
      } else {
        updateModalProgress({
          phase: "error",
          percent: 0,
          message: resp?.error || "Не удалось отправить видео.",
        });
      }
    } catch (error) {
      if (myGen !== downloadGen) {
        return;
      }
      updateModalProgress({
        phase: "error",
        percent: 0,
        message: String(error?.message || error || "Не удалось отправить видео."),
      });
    } finally {
      if (myGen === downloadGen) {
        setModalBusy(false);
      }
    }
  }

  async function openSendFlow() {
    const overlay = ensureOverlay();
    const heading = overlay.querySelector("#eb-yt-tg-title");
    const titleEl = overlay.querySelector("#eb-yt-tg-video-title");
    const contactsList = overlay.querySelector("#eb-yt-tg-contacts");
    const statusBox = overlay.querySelector("#eb-yt-tg-status-box");

    if (titleEl) {
      titleEl.textContent = getVideoTitle();
    }
    if (statusBox && !sending) {
      statusBox.hidden = true;
    }
    contactsList.textContent = "";
    overlay.hidden = false;

    const cfg = await fetchTelegramConfig();
    const contacts = Array.isArray(cfg.contacts) ? cfg.contacts : [];

    // Default zero-setup mode: no bot required -> download locally & open Telegram Web!
    if (!cfg.configured || !contacts.length) {
      await startBotlessWebSend("telegram");
      return;
    }

    if (heading) {
      heading.textContent = "Кому отправить видео?";
    }

    for (const contact of contacts) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "eb-yt-tg-contact-btn";
      btn.dataset.chatId = contact.chatId;

      const nameSpan = document.createElement("span");
      nameSpan.textContent = contact.name;
      const arrowSpan = document.createElement("span");
      arrowSpan.textContent = "Отправить →";
      arrowSpan.style.fontSize = "16px";
      arrowSpan.style.opacity = "0.75";

      btn.append(nameSpan, arrowSpan);
      btn.addEventListener("click", () => startSendToContact(contact));
      contactsList.append(btn);
    }

    // Also allow choosing any chat directly in Telegram Web without bot
    const webBtn = document.createElement("button");
    webBtn.type = "button";
    webBtn.className = "eb-yt-tg-contact-btn";
    const webName = document.createElement("span");
    webName.textContent = "Выбрать чат в Телеграме";
    const webArrow = document.createElement("span");
    webArrow.textContent = "Открыть →";
    webArrow.style.fontSize = "16px";
    webArrow.style.opacity = "0.75";
    webBtn.append(webName, webArrow);
    webBtn.addEventListener("click", () => startBotlessWebSend("telegram"));
    contactsList.append(webBtn);
  }

  function findMountTarget() {
    if (isShortsPage()) {
      return null;
    }
    const selectors = [
      "ytd-watch-flexy:not([hidden]) #above-the-fold #top-row",
      "ytd-watch-flexy:not([hidden]) ytd-watch-metadata #top-row",
      "#above-the-fold #top-row",
      "ytd-watch-metadata #top-row",
      "#above-the-fold #title",
      "ytd-watch-metadata",
    ];
    for (const sel of selectors) {
      const el = document.querySelector(sel);
      if (isVisibleElement(el)) {
        return el;
      }
    }
    return null;
  }

  function ensureSendBar() {
    if (!isVideoPage()) {
      if (barEl) {
        barEl.remove();
        barEl = null;
      }
      if (overlayEl && !sending) {
        overlayEl.hidden = true;
      }
      return;
    }

    if (!barEl) {
      const bar = document.createElement("div");
      bar.id = "eb-yt-tg-bar";

      const tgBtn = document.createElement("button");
      tgBtn.id = "eb-yt-tg-send-btn";
      tgBtn.type = "button";
      tgBtn.append(
        createTelegramSvg(),
        document.createTextNode("Отправить видео в Телеграм")
      );
      tgBtn.addEventListener("click", openSendFlow);

      const waBtn = document.createElement("button");
      waBtn.id = "eb-yt-wa-send-btn";
      waBtn.type = "button";
      waBtn.append(
        createWhatsAppSvg(),
        document.createTextNode("Отправить в Ватсап")
      );
      waBtn.addEventListener("click", () => startBotlessWebSend("whatsapp"));

      bar.append(tgBtn, waBtn);
      barEl = bar;
      applyTelegramButtonVisibility();
    } else {
      applyTelegramButtonVisibility();
    }

    const target = findMountTarget();
    if (target) {
      barEl.classList.remove("eb-yt-tg-floating");
      if (barEl.parentElement !== target.parentElement || barEl.nextSibling !== target) {
        target.parentElement.insertBefore(barEl, target);
      }
    } else if (document.body) {
      barEl.classList.add("eb-yt-tg-floating");
      if (barEl.parentElement !== document.body) {
        document.body.append(barEl);
      }
    }
  }

  browser.runtime.onMessage.addListener(message => {
    if (message?.type === "eb:telegramProgress") {
      updateModalProgress(message.progress);
    }
  });

  function sync() {
    if (location.href !== lastHref) {
      lastHref = location.href;
      downloadGen += 1;
      clearNavTimer();
    }
    ensureSendBar();
    syncTelegramAvailability();
  }

  document.addEventListener("click", onYouTubeHomeClick, true);
  window.addEventListener("yt-navigate-finish", sync);
  window.addEventListener("popstate", sync);
  window.addEventListener("focus", syncTelegramAvailability);
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) {
      syncTelegramAvailability();
    }
  });

  const isMobileYouTube = location.hostname === "m.youtube.com";
  const observer = new MutationObserver(() => {
    if (mutationTimer !== null) {
      return;
    }
    mutationTimer = setTimeout(() => {
      mutationTimer = null;
      if (!isVideoPage()) {
        if (barEl) {
          ensureSendBar();
        }
        return;
      }
      if (
        isMobileYouTube &&
        barEl &&
        document.body?.contains(barEl) &&
        barEl.classList.contains("eb-yt-tg-floating")
      ) {
        return;
      }
      if (
        !barEl ||
        !document.body?.contains(barEl) ||
        (!isShortsPage() && barEl.classList.contains("eb-yt-tg-floating")) ||
        (isShortsPage() && !barEl.classList.contains("eb-yt-tg-floating"))
      ) {
        ensureSendBar();
      }
    }, 150);
  });

  if (document.body) {
    sync();
    observer.observe(document.body, { childList: true, subtree: true });
  } else {
    document.addEventListener(
      "DOMContentLoaded",
      () => {
        sync();
        if (document.body) {
          observer.observe(document.body, { childList: true, subtree: true });
        }
      },
      { once: true }
    );
  }
})();
