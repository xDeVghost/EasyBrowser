(() => {
  if (globalThis.__EASYBROWSER_GOOGLE_CLEAN_LOADED__) {
    return;
  }
  globalThis.__EASYBROWSER_GOOGLE_CLEAN_LOADED__ = true;

  const NON_TEXT_TBM = new Set(["isch", "vid", "nws", "shop", "bks"]);
  const NON_TEXT_UDM = new Set(["2", "7", "28"]);

  const AI_CONTAINER_SELECTORS = [
    '[data-attrid="SGE"]',
    "[data-mcpr]",
    'div[data-async-type="folsrch"]',
    ".YzCcne",
    ".M8OgIe",
    '[data-container-id="main-col"] [data-subtree="aimc"]',
    '[data-subtree="aimc"]',
  ];

  const AI_HEADING_PATTERN = /^(ai\s+overview|обзор\s+от\s+ии|ии-обзор|краткий\s+ответ\s+ии)$/i;

  const EXPAND_BUTTON_PATTERN =
    /^(показать\s+(ещ[её]|больше|полностью|вс[её])|развернуть|подробнее|ещ[её]|show\s+more|read\s+more|see\s+more|view\s+more)$/i;

  const SKIP_BUTTON_PATTERN =
    /(feedback|пожаловаться|оцените|полезно|поделиться|share|export|экспорт|like|dislike|сообщить|learn\s+more|подробнее\s+об)/i;

  const NOISE_TEXT_PATTERNS = [
    /^ai\s+overview$/i,
    /^обзор\s+от\s+ии$/i,
    /^ии-обзор$/i,
    /ai\s+responses\s+may\s+include\s+mistakes/i,
    /generative\s+ai\s+is\s+experimental/i,
    /ответы\s+ии\s+могут\s+содержать\s+ошибки/i,
    /экспериментальн.*ии/i,
    /скопировано\s+в\s+буфер\s+обмена/i,
    /не\s+удалось\s+скопировать/i,
    /copied\s+to\s+clipboard/i,
    /копия\s+этого\s+чата\s+будет\s+добавлена/i,
    /в\s+отзыв\s+будет\s+добавлена\s+копия/i,
    /спасибо,\s*что\s+сообщили\s+нам/i,
    /thank\s+you\s+for\s+your\s+feedback/i,
    /чтобы\s+проанализировать\s+отзыв/i,
    /политикой\s+конфиденциальности\s+и\s+условиями\s+использования/i,
    /нарушающие\s+закон,\s*запросите\s+их\s+удаление/i,
    /^перейти\s+к\s+настройкам$/i,
    /^вход\s+не\s+выполнен$/i,
    /для\s+доступа\s+к\s+истории/i,
    /преобразование\s+речи\s+в\s+текст/i,
    /^загрузка[.…]*$/i,
    /^loading[.…]*$/i,
    /^центр\s+управления\s+рекламой$/i,
    /^my\s+ad\s+center$/i,
    /^отправить\s+отзыв$/i,
    /^send\s+feedback$/i,
    /^learn\s+more$/i,
    /^подробнее[.…]*$/i,
    /^show\s+more$/i,
    /^показать\s+ещ[её]$/i,
    /^показать\s+все$/i,
    /^создать\s+общедоступную\s+ссылку$/i,
  ];

  const IGNORED_ROLES = new Set([
    "dialog",
    "alertdialog",
    "menu",
    "menuitem",
    "tooltip",
    "status",
    "alert",
    "progressbar",
    "toolbar",
  ]);

  const AD_ANCESTOR_SELECTOR =
    '#tads, #tadsb, [data-text-ad], [data-ad-slot], [aria-label="Ads"], [aria-label="Реклама"], .commercial-unit-desktop-top, .cu-container';

  const PAA_ANCESTOR_SELECTOR =
    '.related-question-pair, [jsname="Cpkphb"], [data-initq]';

  let stageEl = null;
  let restoreBtnEl = null;
  let observer = null;
  let widgetTimer = null;
  let fallbackTimer = null;
  let renderDebounceTimer = null;
  let currentMode = "loading"; // loading | ai | widget | fallback | raw
  let lastAiFingerprint = "";
  let relocatedWidget = null; // { node, placeholder }
  let userRequestedRaw = false;

  function getSearchParams() {
    try {
      return new URL(location.href).searchParams;
    } catch {
      return new URLSearchParams();
    }
  }

  function shouldCleanPage() {
    const params = getSearchParams();
    if (params.get("eb_raw") === "1") {
      return false;
    }
    const query = (params.get("q") || "").trim();
    if (!query) {
      return false;
    }
    const tbm = (params.get("tbm") || "").toLowerCase();
    const udm = (params.get("udm") || "").toLowerCase();
    if (NON_TEXT_TBM.has(tbm) || NON_TEXT_UDM.has(udm)) {
      return false;
    }
    return true;
  }

  function getTimeouts() {
    const ds = document.documentElement?.dataset || {};
    const fallbackMs = Number(ds.ebFallbackTimeoutMs) || 4500;
    const widgetMs = Number(ds.ebWidgetDelayMs) || Math.min(1800, Math.floor(fallbackMs * 0.45));
    return { fallbackMs, widgetMs };
  }

  function hasCaptchaOrBlock() {
    if (!document.body) {
      return false;
    }
    if (
      document.querySelector(
        '#captcha-form, form[action*="sorry"], iframe[src*="recaptcha"], #recaptcha'
      )
    ) {
      return true;
    }
    if (location.pathname.includes("/sorry")) {
      return true;
    }
    return false;
  }

  function restoreRelocatedWidget() {
    if (!relocatedWidget) {
      return;
    }
    const { node, placeholder } = relocatedWidget;
    relocatedWidget = null;
    try {
      if (placeholder.parentNode) {
        placeholder.parentNode.replaceChild(node, placeholder);
      }
    } catch {
      // Ignore detached DOM errors.
    }
  }

  function ensureObserver() {
    if (observer || !document.body) {
      return;
    }
    observer = new MutationObserver(() => {
      scheduleEvaluate();
    });
    observer.observe(document.body, {
      childList: true,
      subtree: true,
      characterData: true,
    });
  }

  function disableCleanMode(showRestoreButton = true) {
    currentMode = "raw";
    clearTimers();
    restoreRelocatedWidget();
    document.documentElement.classList.remove("eb-google-clean");
    if (showRestoreButton) {
      if (document.body) {
        ensureRestoreButton();
      } else {
        document.addEventListener(
          "DOMContentLoaded",
          () => {
            if (userRequestedRaw || currentMode === "raw") {
              ensureRestoreButton();
            }
          },
          { once: true }
        );
      }
    } else if (restoreBtnEl) {
      restoreBtnEl.remove();
      restoreBtnEl = null;
    }
  }

  function enableCleanMode() {
    userRequestedRaw = false;
    currentMode = "loading";
    lastAiFingerprint = "";
    clearTimers();
    document.documentElement.classList.add("eb-google-clean");
    ensureStage();
    renderLoadingState();
    ensureObserver();
    evaluatePage();
  }

  function clearTimers() {
    if (widgetTimer !== null) {
      clearTimeout(widgetTimer);
      widgetTimer = null;
    }
    if (fallbackTimer !== null) {
      clearTimeout(fallbackTimer);
      fallbackTimer = null;
    }
    if (renderDebounceTimer !== null) {
      clearTimeout(renderDebounceTimer);
      renderDebounceTimer = null;
    }
  }

  function ensureRestoreButton() {
    if (restoreBtnEl && document.body.contains(restoreBtnEl)) {
      return restoreBtnEl;
    }
    const btn = document.createElement("button");
    btn.id = "eb-restore-clean-btn";
    btn.type = "button";
    btn.textContent = "Простой вид";
    btn.addEventListener("click", () => {
      enableCleanMode();
    });
    document.body.append(btn);
    restoreBtnEl = btn;
    return btn;
  }

  function ensureStage() {
    if (stageEl && document.body && document.body.contains(stageEl)) {
      return stageEl;
    }
    if (!document.body) {
      return null;
    }
    const query = (getSearchParams().get("q") || "").trim();

    const stage = document.createElement("div");
    stage.id = "eb-google-stage";

    const form = document.createElement("form");
    form.className = "eb-search-bar";
    form.addEventListener("submit", event => {
      event.preventDefault();
      const nextQuery = input.value.trim();
      if (!nextQuery) {
        input.focus();
        return;
      }
      const nextUrl = new URL(location.href);
      nextUrl.searchParams.set("q", nextQuery);
      nextUrl.searchParams.delete("eb_raw");
      location.assign(nextUrl.href);
    });

    const input = document.createElement("input");
    input.id = "eb-search-input";
    input.className = "eb-search-input";
    input.type = "text";
    input.autocomplete = "off";
    input.value = query;
    input.placeholder = "Спросите ещё что-нибудь…";
    input.setAttribute("aria-label", "Поисковый запрос");

    const submit = document.createElement("button");
    submit.className = "eb-search-submit";
    submit.type = "submit";
    submit.textContent = "Узнать →";

    form.append(input, submit);

    const card = document.createElement("article");
    card.id = "eb-answer-card";
    card.className = "eb-answer-card";

    const footer = document.createElement("div");
    footer.className = "eb-stage-footer";

    const showAllBtn = document.createElement("button");
    showAllBtn.id = "eb-show-all-btn";
    showAllBtn.className = "eb-secondary-btn";
    showAllBtn.type = "button";
    showAllBtn.textContent = "Показать все сайты";
    showAllBtn.addEventListener("click", () => {
      userRequestedRaw = true;
      disableCleanMode(true);
    });
    footer.append(showAllBtn);

    stage.append(form, card, footer);
    document.body.prepend(stage);
    stageEl = stage;
    renderLoadingState();
    return stageEl;
  }

  function isNoiseText(text) {
    const trimmed = String(text || "").trim();
    if (!trimmed) {
      return true;
    }
    return NOISE_TEXT_PATTERNS.some(re => re.test(trimmed));
  }

  function getMeaningfulTextLength(el) {
    if (!el) {
      return 0;
    }
    return (el.textContent || "").replace(/\s+/g, " ").trim().length;
  }

  function findAiOverviewElement() {
    if (!document.body) {
      return null;
    }
    for (const selector of AI_CONTAINER_SELECTORS) {
      const candidates = document.querySelectorAll(selector);
      for (const el of candidates) {
        if (stageEl && stageEl.contains(el)) {
          continue;
        }
        if (el.closest(AD_ANCESTOR_SELECTOR)) {
          continue;
        }
        if (getMeaningfulTextLength(el) >= 30) {
          return el;
        }
      }
    }

    // Heuristic fallback: locate by "AI Overview" / "Обзор от ИИ" heading
    const headings = document.querySelectorAll('[role="heading"], h1, h2, h3, span, div');
    for (const h of headings) {
      if (stageEl && stageEl.contains(h)) {
        continue;
      }
      if (h.children.length > 2) {
        continue;
      }
      const txt = (h.textContent || "").replace(/\s+/g, " ").trim();
      if (!AI_HEADING_PATTERN.test(txt)) {
        continue;
      }
      let cur = h.parentElement;
      for (let depth = 0; depth < 6 && cur && cur !== document.body; depth++) {
        if (
          cur.id === "rso" ||
          cur.id === "search" ||
          cur.id === "rcnt" ||
          cur.id === "center_col" ||
          cur.id === "main"
        ) {
          break;
        }
        if (getMeaningfulTextLength(cur) >= 70) {
          return cur;
        }
        cur = cur.parentElement;
      }
    }
    return null;
  }

  function expandAiOverview(root) {
    if (!root) {
      return false;
    }
    let clicked = false;
    const controls = root.querySelectorAll('button, [role="button"]');
    for (const ctrl of controls) {
      if (ctrl.dataset.ebAutoExpanded === "1") {
        continue;
      }
      const label = (
        ctrl.getAttribute("aria-label") ||
        ctrl.textContent ||
        ""
      )
        .replace(/\s+/g, " ")
        .trim();
      if (SKIP_BUTTON_PATTERN.test(label)) {
        continue;
      }
      const isExpandable =
        ctrl.getAttribute("aria-expanded") === "false" ||
        EXPAND_BUTTON_PATTERN.test(label);
      if (isExpandable) {
        ctrl.dataset.ebAutoExpanded = "1";
        try {
          ctrl.click();
          clicked = true;
        } catch {
          // Ignore click errors.
        }
      }
    }
    return clicked;
  }

  function isHiddenOrOverlayNode(el) {
    if (!el || el.nodeType !== Node.ELEMENT_NODE) {
      return false;
    }
    const tag = el.tagName.toLowerCase();
    if (
      tag === "script" ||
      tag === "style" ||
      tag === "noscript" ||
      tag === "svg" ||
      tag === "button" ||
      tag === "input" ||
      tag === "textarea" ||
      tag === "select" ||
      tag === "form" ||
      tag === "footer" ||
      tag === "nav" ||
      tag === "g-snackbar" ||
      tag === "g-dialog" ||
      tag === "g-menu" ||
      tag === "g-popup" ||
      tag === "g-loading-icon"
    ) {
      return true;
    }
    if (
      el.hidden ||
      el.getAttribute("aria-hidden") === "true" ||
      el.getAttribute("aria-modal") === "true" ||
      el.hasAttribute("aria-live")
    ) {
      return true;
    }
    const role = (el.getAttribute("role") || "").toLowerCase();
    if (role === "button" || IGNORED_ROLES.has(role)) {
      return true;
    }
    if (el.hasAttribute("data-cid") || el.classList.contains("vKEkVd")) {
      return true;
    }
    const styleAttr = (el.getAttribute("style") || "").toLowerCase();
    if (
      /display\s*:\s*none/.test(styleAttr) ||
      /visibility\s*:\s*hidden/.test(styleAttr)
    ) {
      return true;
    }
    try {
      const cs = getComputedStyle(el);
      if (cs.display === "none" || cs.visibility === "hidden" || cs.opacity === "0") {
        return true;
      }
      // Screen-reader-only visually hidden spans (e.g. "[Начало выделения]")
      if (
        (cs.width === "1px" && cs.height === "1px") ||
        cs.clip === "rect(0px, 0px, 0px, 0px)" ||
        (cs.clipPath && cs.clipPath.includes("inset(50%)"))
      ) {
        return true;
      }
    } catch {
      // Ignore detached node style errors.
    }
    return false;
  }

  function stripMarkerText(text) {
    return String(text || "")
      .replace(/\[(?:начало|конец)\s+выделения\]/gi, "")
      .replace(/\[(?:highlight\s+(?:start|end)|start\s+of\s+highlight|end\s+of\s+highlight)\]/gi, "")
      .replace(/\s+([.,!?;:])/g, "$1");
  }

  function isSourceCardItem(li) {
    if (!li) {
      return false;
    }
    const fullText = (li.textContent || "").replace(/\s+/g, " ").trim();
    if (!fullText) {
      return true;
    }
    // Google AI Overview citation cards are <li> items wrapping a full <a href> card, often with favicon/image or domain+date
    const links = [...li.querySelectorAll("a[href]")].filter(a => !isHiddenOrOverlayNode(a));
    if (!links.length) {
      return false;
    }
    const linkTextLen = links.reduce(
      (sum, a) => sum + (a.textContent || "").replace(/\s+/g, " ").trim().length,
      0
    );
    if (linkTextLen / fullText.length >= 0.55) {
      return true;
    }
    if (li.querySelector("img, cite, time") && links.length >= 1) {
      return true;
    }
    return false;
  }

  function sanitizeInlineNodes(sourceNode, targetParent) {
    for (const child of sourceNode.childNodes) {
      if (child.nodeType === Node.TEXT_NODE) {
        const text = stripMarkerText(child.textContent);
        if (text) {
          targetParent.append(document.createTextNode(text));
        }
        continue;
      }
      if (child.nodeType !== Node.ELEMENT_NODE || isHiddenOrOverlayNode(child)) {
        continue;
      }
      const tag = child.tagName.toLowerCase();
      if (tag === "br") {
        targetParent.append(document.createElement("br"));
      } else if (tag === "strong" || tag === "b") {
        const strong = document.createElement("strong");
        sanitizeInlineNodes(child, strong);
        if (strong.textContent.trim()) {
          targetParent.append(strong);
        }
      } else if (tag === "em" || tag === "i") {
        const em = document.createElement("em");
        sanitizeInlineNodes(child, em);
        if (em.textContent.trim()) {
          targetParent.append(em);
        }
      } else if (tag === "a") {
        // Skip tiny citation pill links (no meaningful text or single symbol/number)
        const linkText = (child.textContent || "").trim();
        if (linkText.length >= 3 && !/^\[\d+\]$/.test(linkText)) {
          sanitizeInlineNodes(child, targetParent);
        }
      } else {
        sanitizeInlineNodes(child, targetParent);
      }
    }
  }

  function extractCleanAiContent(root) {
    const container = document.createElement("div");
    container.className = "eb-ai-content";

    const seenTexts = new Set();
    const addBlock = (tagName, sourceEl) => {
      const el = document.createElement(tagName);
      sanitizeInlineNodes(sourceEl, el);
      const normalized = el.textContent.replace(/\s+/g, " ").trim();
      if (!normalized || normalized.length < 3 || isNoiseText(normalized) || seenTexts.has(normalized)) {
        return;
      }
      seenTexts.add(normalized);
      container.append(el);
    };

    const walk = node => {
      for (const child of node.children) {
        if (isHiddenOrOverlayNode(child)) {
          continue;
        }
        const tag = child.tagName.toLowerCase();
        if (tag === "p") {
          addBlock("p", child);
        } else if (tag === "h1" || tag === "h2" || tag === "h3" || tag === "h4") {
          addBlock("h3", child);
        } else if (tag === "ul" || tag === "ol") {
          const list = document.createElement(tag);
          for (const li of child.querySelectorAll(":scope > li")) {
            if (isHiddenOrOverlayNode(li) || isSourceCardItem(li)) {
              continue;
            }
            const cleanLi = document.createElement("li");
            sanitizeInlineNodes(li, cleanLi);
            const txt = stripMarkerText(cleanLi.textContent).replace(/\s+/g, " ").trim();
            if (txt && !isNoiseText(txt) && !seenTexts.has(txt)) {
              seenTexts.add(txt);
              list.append(cleanLi);
            }
          }
          if (list.children.length) {
            container.append(list);
          }
        } else if (tag === "table") {
          const table = document.createElement("table");
          for (const tr of child.querySelectorAll("tr")) {
            if (isHiddenOrOverlayNode(tr)) {
              continue;
            }
            const cleanTr = document.createElement("tr");
            for (const cell of tr.querySelectorAll("th, td")) {
              if (isHiddenOrOverlayNode(cell)) {
                continue;
              }
              const cleanCell = document.createElement(cell.tagName.toLowerCase());
              cleanCell.textContent = (cell.textContent || "").replace(/\s+/g, " ").trim();
              cleanTr.append(cleanCell);
            }
            if (cleanTr.children.length) {
              table.append(cleanTr);
            }
          }
          if (table.children.length) {
            container.append(table);
          }
        } else if (child.children.length > 0) {
          // If this div only contains inline tags (span, strong, b, em, br), treat as paragraph
          const hasBlockChild = [...child.children].some(c =>
            ["div", "p", "ul", "ol", "h1", "h2", "h3", "h4", "section", "article", "table"].includes(
              c.tagName.toLowerCase()
            )
          );
          if (hasBlockChild) {
            walk(child);
          } else {
            addBlock("p", child);
          }
        } else {
          addBlock("p", child);
        }
      }
    };

    walk(root);

    if (!container.children.length) {
      const fallbackEl = document.createElement("p");
      sanitizeInlineNodes(root, fallbackEl);
      const rawText = fallbackEl.textContent.replace(/\s+/g, " ").trim();
      if (rawText && !isNoiseText(rawText)) {
        container.append(fallbackEl);
      }
    }

    return container;
  }

  function findWeatherWidget() {
    const weatherRoot = document.getElementById("wob_wc");
    if (!weatherRoot || (stageEl && stageEl.contains(weatherRoot))) {
      return null;
    }
    const temp = document.getElementById("wob_tm")?.textContent?.trim();
    if (!temp) {
      return { kind: "live", badge: "Погода", node: weatherRoot };
    }
    const locationText =
      document.getElementById("wob_loc")?.textContent?.trim() ||
      weatherRoot.querySelector(".BBwThe")?.textContent?.trim() ||
      "";
    const condition = document.getElementById("wob_dc")?.textContent?.trim() || "";
    const precip = document.getElementById("wob_pp")?.textContent?.trim() || "";
    const humidity = document.getElementById("wob_hm")?.textContent?.trim() || "";
    const wind = document.getElementById("wob_ws")?.textContent?.trim() || "";
    const iconSrc = document.getElementById("wob_tci")?.getAttribute("src") || "";

    return {
      kind: "weather",
      badge: "Погода",
      data: { temp, locationText, condition, precip, humidity, wind, iconSrc },
    };
  }

  function findBuiltInWidget() {
    const weather = findWeatherWidget();
    if (weather) {
      return weather;
    }

    const liveWidgetSelectors = [
      { sel: ".lu_map_section, #lu_map", badge: "Карта" },
      { sel: ".tyYmIf", badge: "Калькулятор" },
      { sel: '[data-attrid*="currency"], [data-attrid*="unit_converter"]', badge: "Конвертер" },
      { sel: "#tw-container", badge: "Перевод" },
    ];
    for (const { sel, badge } of liveWidgetSelectors) {
      const el = document.querySelector(sel);
      if (el && (!stageEl || !stageEl.contains(el)) && !el.closest(AD_ANCESTOR_SELECTOR)) {
        return { kind: "live", badge, node: el };
      }
    }

    // Featured snippet / direct instant answer
    const snippetSelectors = [
      ".IZ6rdc",
      ".Z0LcW",
      ".hgKElc",
      '[data-attrid="wa:/description"]',
      ".LGOjhe",
    ];
    for (const sel of snippetSelectors) {
      const el = document.querySelector(sel);
      if (
        el &&
        (!stageEl || !stageEl.contains(el)) &&
        !el.closest(AD_ANCESTOR_SELECTOR) &&
        getMeaningfulTextLength(el) >= 8
      ) {
        return { kind: "snippet", badge: "Быстрый ответ", node: el };
      }
    }

    return null;
  }

  function findFirstOrganicResult() {
    const searchRoot =
      document.getElementById("rso") ||
      document.getElementById("search") ||
      document.body;
    if (!searchRoot) {
      return null;
    }

    const headings = searchRoot.querySelectorAll("a[href] h3");
    for (const h3 of headings) {
      if (stageEl && stageEl.contains(h3)) {
        continue;
      }
      if (h3.closest(AD_ANCESTOR_SELECTOR) || h3.closest(PAA_ANCESTOR_SELECTOR)) {
        continue;
      }
      const link = h3.closest("a[href]");
      if (!link) {
        continue;
      }
      const rawHref = link.getAttribute("href") || "";
      let href;
      try {
        const parsed = new URL(rawHref, location.href);
        if (!["http:", "https:"].includes(parsed.protocol)) {
          continue;
        }
        if (
          parsed.hostname.includes("googleadservices.") ||
          parsed.pathname.startsWith("/aclk") ||
          (parsed.hostname.includes("google.") && parsed.pathname === "/search")
        ) {
          continue;
        }
        href = parsed.href;
      } catch {
        continue;
      }

      const title = (h3.textContent || "").replace(/\s+/g, " ").trim();
      if (!title) {
        continue;
      }

      const resultBox =
        h3.closest("div.MjjYud, div.g, [data-hveid]") || link.parentElement;
      let snippet = "";
      if (resultBox) {
        const snippetEl = resultBox.querySelector(
          '.VwiC3b, [data-sncf], .lEBKkf, .yXK7lf, [style*="-webkit-line-clamp"]'
        );
        if (snippetEl) {
          snippet = (snippetEl.textContent || "").replace(/\s+/g, " ").trim();
        }
      }

      let domain = "";
      try {
        domain = new URL(href).hostname.replace(/^www\./, "");
      } catch {
        domain = href;
      }

      return { title, url: href, domain, snippet };
    }
    return null;
  }

  function setCardHeader(card, badgeText, headingText) {
    card.textContent = "";
    const badgeRow = document.createElement("div");
    badgeRow.className = "eb-badge-row";
    const badge = document.createElement("span");
    badge.className = "eb-badge";
    badge.textContent = badgeText;
    badgeRow.append(badge);
    card.append(badgeRow);

    if (headingText) {
      const h1 = document.createElement("h1");
      h1.className = "eb-query-heading";
      h1.textContent = headingText;
      card.append(h1);
    }
  }

  function renderLoadingState() {
    const card = document.getElementById("eb-answer-card");
    if (!card) {
      return;
    }
    const query = (getSearchParams().get("q") || "").trim();
    setCardHeader(card, "Поиск ответа", query);
    const wrap = document.createElement("div");
    wrap.className = "eb-loading";
    const spinner = document.createElement("span");
    spinner.className = "eb-spinner";
    spinner.setAttribute("aria-hidden", "true");
    const label = document.createElement("span");
    label.textContent = "Ищем короткий ответ…";
    wrap.append(spinner, label);
    card.append(wrap);
    card.dataset.ebMode = "loading";
  }

  function renderAiOverview(aiRoot) {
    const card = document.getElementById("eb-answer-card");
    if (!card) {
      return false;
    }
    expandAiOverview(aiRoot);
    const contentEl = extractCleanAiContent(aiRoot);
    const fingerprint = contentEl.textContent.replace(/\s+/g, " ").trim();
    if (fingerprint.length < 20) {
      return false;
    }
    if (currentMode === "ai" && fingerprint === lastAiFingerprint) {
      return true;
    }

    restoreRelocatedWidget();
    currentMode = "ai";
    lastAiFingerprint = fingerprint;
    clearTimers();

    const query = (getSearchParams().get("q") || "").trim();
    setCardHeader(card, "Краткий ответ ИИ", query);
    card.append(contentEl);
    card.dataset.ebMode = "ai";
    return true;
  }

  function renderWidget(widget) {
    const card = document.getElementById("eb-answer-card");
    if (!card) {
      return false;
    }
    restoreRelocatedWidget();
    currentMode = "widget";
    const query = (getSearchParams().get("q") || "").trim();
    setCardHeader(card, widget.badge, widget.data?.locationText || query);

    if (widget.kind === "weather") {
      const w = widget.data;
      const box = document.createElement("div");
      box.className = "eb-weather-card";

      const main = document.createElement("div");
      main.className = "eb-weather-main";
      if (w.iconSrc) {
        const img = document.createElement("img");
        img.className = "eb-weather-icon";
        img.src = w.iconSrc;
        img.alt = w.condition || "Погода";
        main.append(img);
      }
      const tempWrap = document.createElement("div");
      const tempEl = document.createElement("div");
      tempEl.className = "eb-weather-temp";
      tempEl.textContent = w.temp.includes("°") ? w.temp : `${w.temp}°C`;
      tempWrap.append(tempEl);
      if (w.condition) {
        const condEl = document.createElement("div");
        condEl.className = "eb-weather-cond";
        condEl.textContent = w.condition;
        tempWrap.append(condEl);
      }
      main.append(tempWrap);
      box.append(main);

      const metaItems = [];
      if (w.precip) metaItems.push(`Осадки: ${w.precip}`);
      if (w.humidity) metaItems.push(`Влажность: ${w.humidity}`);
      if (w.wind) metaItems.push(`Ветер: ${w.wind}`);
      if (metaItems.length) {
        const meta = document.createElement("div");
        meta.className = "eb-weather-meta";
        for (const item of metaItems) {
          const span = document.createElement("span");
          span.textContent = item;
          meta.append(span);
        }
        box.append(meta);
      }
      card.append(box);
    } else if (widget.kind === "snippet") {
      const contentEl = extractCleanAiContent(widget.node);
      card.append(contentEl);
    } else if (widget.kind === "live" && widget.node?.parentNode) {
      const slot = document.createElement("div");
      slot.className = "eb-widget-slot";
      const placeholder = document.createComment("eb-widget-placeholder");
      widget.node.parentNode.replaceChild(placeholder, widget.node);
      slot.append(widget.node);
      relocatedWidget = { node: widget.node, placeholder };
      card.append(slot);
    }

    card.dataset.ebMode = "widget";
    return true;
  }

  function renderFallbackResult(result) {
    const card = document.getElementById("eb-answer-card");
    if (!card) {
      return false;
    }
    restoreRelocatedWidget();
    currentMode = "fallback";
    const query = (getSearchParams().get("q") || "").trim();
    setCardHeader(card, "Найденный сайт", query);

    const domain = document.createElement("div");
    domain.className = "eb-fallback-domain";
    domain.textContent = result.domain;

    const title = document.createElement("h2");
    title.className = "eb-fallback-title";
    title.textContent = result.title;

    card.append(domain, title);

    if (result.snippet) {
      const snippet = document.createElement("p");
      snippet.className = "eb-fallback-snippet";
      snippet.textContent = result.snippet;
      card.append(snippet);
    }

    const openBtn = document.createElement("a");
    openBtn.id = "eb-fallback-open-btn";
    openBtn.className = "eb-open-link-btn";
    openBtn.href = result.url;
    openBtn.textContent = "Открыть сайт →";
    card.append(openBtn);

    card.dataset.ebMode = "fallback";
    return true;
  }

  function runFallbackCheck(allowOrganic) {
    if (userRequestedRaw || currentMode === "ai" || currentMode === "raw") {
      return;
    }
    if (hasCaptchaOrBlock()) {
      disableCleanMode(false);
      return;
    }
    const aiRoot = findAiOverviewElement();
    if (aiRoot && renderAiOverview(aiRoot)) {
      return;
    }
    const widget = findBuiltInWidget();
    if (widget && renderWidget(widget)) {
      return;
    }
    if (!allowOrganic) {
      return;
    }
    const organic = findFirstOrganicResult();
    if (organic) {
      renderFallbackResult(organic);
      return;
    }
    // Never leave an empty screen if Google returned no recognizable blocks.
    disableCleanMode(false);
  }

  function evaluatePage() {
    if (userRequestedRaw) {
      return;
    }
    if (hasCaptchaOrBlock()) {
      disableCleanMode(false);
      return;
    }
    ensureStage();
    const aiRoot = findAiOverviewElement();
    if (aiRoot) {
      renderAiOverview(aiRoot);
      return;
    }

    if (currentMode === "loading" && fallbackTimer === null) {
      const { fallbackMs, widgetMs } = getTimeouts();
      widgetTimer = setTimeout(() => {
        widgetTimer = null;
        runFallbackCheck(false);
      }, widgetMs);
      fallbackTimer = setTimeout(() => {
        fallbackTimer = null;
        runFallbackCheck(true);
      }, fallbackMs);
    }
  }

  function scheduleEvaluate() {
    if (userRequestedRaw || currentMode === "raw") {
      return;
    }
    if (renderDebounceTimer !== null) {
      return;
    }
    renderDebounceTimer = setTimeout(() => {
      renderDebounceTimer = null;
      evaluatePage();
    }, 120);
  }

  function boot() {
    if (!shouldCleanPage()) {
      return;
    }
    document.documentElement.classList.add("eb-google-clean");

    // Respect user "ИИ-ответы / Сайты" toggle from Orbit home screen.
    const checkSearchMode = () => {
      if (typeof browser === "undefined" || !browser?.runtime?.sendMessage) {
        return;
      }
      browser.runtime
        .sendMessage({ type: "eb:getSearchMode" })
        .then(mode => {
          if (mode === "sites") {
            userRequestedRaw = true;
            disableCleanMode(true);
          }
        })
        .catch(() => {});
    };
    checkSearchMode();

    const startObserving = () => {
      if (!document.body || userRequestedRaw) {
        return;
      }
      ensureStage();
      evaluatePage();
      ensureObserver();
    };

    if (document.readyState === "loading") {
      document.addEventListener("DOMContentLoaded", startObserving, { once: true });
    } else {
      startObserving();
    }
  }

  boot();
})();
