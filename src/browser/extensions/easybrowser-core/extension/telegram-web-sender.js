(() => {
  if (globalThis.__EASYBROWSER_TG_WEB_SENDER_LOADED__) {
    return;
  }
  globalThis.__EASYBROWSER_TG_WEB_SENDER_LOADED__ = true;

  const IS_WHATSAPP = location.hostname.includes("whatsapp");
  const CURRENT_TARGET = IS_WHATSAPP ? "whatsapp" : "telegram";

  let pendingMeta = null;
  let bannerEl = null;
  let attaching = false;
  let doneAttached = false;
  let domObserver = null;

  function stopObserving() {
    if (domObserver) {
      domObserver.disconnect();
      domObserver = null;
    }
    window.removeEventListener("hashchange", updateBannerState);
  }

  function base64ToUint8Array(base64) {
    const binary = atob(base64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    return bytes;
  }

  function findChatComposer() {
    const selectors = IS_WHATSAPP
      ? [
          'footer [contenteditable="true"][role="textbox"]',
          'footer div[contenteditable="true"]',
          '[data-testid="conversation-compose-box-input"]',
          '#main [contenteditable="true"][role="textbox"]',
        ]
      : [
          "#editable-message-text",
          '.input-message-input[contenteditable="true"]',
          '[contenteditable="true"][role="textbox"]',
          '[contenteditable="true"][data-placeholder]',
        ];
    for (const sel of selectors) {
      const el = document.querySelector(sel);
      if (el && el.offsetParent !== null) {
        return el;
      }
    }
    return null;
  }

  function findDropZone() {
    const selectors = IS_WHATSAPP
      ? ["#main", '[data-testid="conversation-panel-body"]', "footer"]
      : ["#MiddleColumn", ".MessageList", ".messages-layout", ".bubbles", ".chat-input"];
    for (const sel of selectors) {
      const el = document.querySelector(sel);
      if (el && el.offsetParent !== null) {
        return el;
      }
    }
    return findChatComposer() || document.body;
  }

  function dispatchFileToChat(file) {
    const dt = new DataTransfer();
    dt.items.add(file);

    const composer = findChatComposer();
    if (composer) {
      composer.focus();
      try {
        const pasteEvt = new ClipboardEvent("paste", {
          bubbles: true,
          cancelable: true,
          clipboardData: dt,
        });
        if (!composer.dispatchEvent(pasteEvt) || pasteEvt.defaultPrevented) {
          return;
        }
      } catch {
        // Fallback to drop / file input below.
      }
    }

    const dropTarget = findDropZone();
    if (dropTarget) {
      try {
        const dropEvt = new DragEvent("drop", {
          bubbles: true,
          cancelable: true,
          dataTransfer: dt,
        });
        if (!dropTarget.dispatchEvent(dropEvt) || dropEvt.defaultPrevented) {
          return;
        }
      } catch {
        // Ignore if DragEvent constructor restricts dataTransfer.
      }
    }

    const scopeRoot =
      document.querySelector(
        IS_WHATSAPP
          ? "#main, footer"
          : "#MiddleColumn, .chat-input, .chat-input-container"
      ) || document;
    const fileInput =
      scopeRoot.querySelector(
        'input[type="file"][accept*="video"], input[type="file"][accept*="*"], input[type="file"]'
      ) ||
      document.querySelector(
        'input[type="file"][accept*="video"], input[type="file"][accept*="*"]'
      );
    if (fileInput) {
      try {
        fileInput.files = dt.files;
        fileInput.dispatchEvent(new Event("change", { bubbles: true }));
      } catch {
        // Ignore readonly file input errors.
      }
    }
  }

  function updateBannerState() {
    if (!bannerEl || !pendingMeta || doneAttached) {
      return;
    }
    const textEl = bannerEl.querySelector("#eb-tg-web-text");
    const attachBtn = bannerEl.querySelector("#eb-tg-web-attach-btn");
    const hasChat = Boolean(findChatComposer());
    const shortTitle = pendingMeta.title
      ? `«${pendingMeta.title.slice(0, 48)}${pendingMeta.title.length > 48 ? "…" : ""}»`
      : "Видео";

    if (hasChat) {
      textEl.textContent = `${shortTitle} готово! Нажмите кнопку справа, чтобы прикрепить его в этот чат.`;
      attachBtn.disabled = attaching;
      attachBtn.textContent = attaching ? "Прикрепляем…" : "Прикрепить видео сюда →";
    } else {
      textEl.textContent = `${shortTitle} готово! Нажмите на нужный чат слева (например, Сыну или Внуку).`;
      attachBtn.disabled = true;
      attachBtn.textContent = "Сначала откройте чат";
    }
  }

  function ensureBanner() {
    if (bannerEl && document.body.contains(bannerEl)) {
      return bannerEl;
    }
    const banner = document.createElement("div");
    banner.id = "eb-tg-web-banner";
    if (IS_WHATSAPP) {
      banner.classList.add("is-whatsapp");
    }
    banner.setAttribute("role", "region");
    banner.setAttribute(
      "aria-label",
      IS_WHATSAPP ? "Отправка видео в Ватсап" : "Отправка видео в Телеграм"
    );

    const text = document.createElement("div");
    text.id = "eb-tg-web-text";
    text.className = "eb-tg-web-text";

    const actions = document.createElement("div");
    actions.className = "eb-tg-web-actions";

    const attachBtn = document.createElement("button");
    attachBtn.id = "eb-tg-web-attach-btn";
    attachBtn.type = "button";
    attachBtn.disabled = true;
    attachBtn.addEventListener("click", async () => {
      if (attaching || !pendingMeta) {
        return;
      }
      attaching = true;
      updateBannerState();
      try {
        const res = await browser.runtime.sendMessage({
          type: "eb:consumePendingTelegramVideo",
          id: pendingMeta.id,
        });
        if (!res?.ok || !res.base64) {
          attaching = false;
          text.textContent = res?.error || "Не удалось прикрепить видео.";
          return;
        }
        const bytes = base64ToUint8Array(res.base64);
        const file = new File([bytes], res.fileName || "video.mp4", {
          type: res.mimeType || "video/mp4",
        });
        dispatchFileToChat(file);
        doneAttached = true;
        pendingMeta = null;
        stopObserving();
        attachBtn.hidden = true;
        text.textContent = IS_WHATSAPP
          ? "Видео прикреплено! Нажмите зелёную кнопку отправки внизу чата."
          : "Видео прикреплено! Нажмите синюю кнопку отправки внизу чата.";
        setTimeout(() => {
          banner.hidden = true;
        }, 5000);
      } catch (error) {
        attaching = false;
        text.textContent = String(error?.message || error || "Ошибка прикрепления видео.");
      }
    });

    const cancelBtn = document.createElement("button");
    cancelBtn.id = "eb-tg-web-cancel-btn";
    cancelBtn.type = "button";
    cancelBtn.textContent = "Отмена";
    cancelBtn.addEventListener("click", () => {
      pendingMeta = null;
      stopObserving();
      banner.hidden = true;
      browser.runtime.sendMessage({ type: "eb:cancelPendingTelegramVideo" }).catch(() => {});
    });

    actions.append(attachBtn, cancelBtn);
    banner.append(text, actions);
    document.body.prepend(banner);
    bannerEl = banner;
    return bannerEl;
  }

  async function init() {
    try {
      const resp = await browser.runtime.sendMessage({ type: "eb:getPendingTelegramVideo" });
      if (!resp?.pending) {
        return;
      }
      if (resp.pending.target && resp.pending.target !== CURRENT_TARGET) {
        return;
      }
      pendingMeta = resp.pending;
      ensureBanner();
      updateBannerState();

      domObserver = new MutationObserver(() => {
        if (pendingMeta && !doneAttached) {
          updateBannerState();
        }
      });
      domObserver.observe(document.body, { childList: true, subtree: true });
      window.addEventListener("hashchange", updateBannerState);
    } catch (error) {
      console.warn("EasyBrowser messenger web sender init failed", error);
    }
  }

  if (document.body) {
    init();
  } else {
    document.addEventListener("DOMContentLoaded", init, { once: true });
  }
})();
