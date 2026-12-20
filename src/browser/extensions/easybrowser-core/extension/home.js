let hideTimer = null;
let autoSetupTriggered = false;
let triggerSetup = null;
let autoNavTimer = null;
let activeRecognition = null;
let updateIntentCallback = null;

const SVG_NS = "http://www.w3.org/2000/svg";
const LOCAL_STORAGE_KEY = "easybrowser.quickServices.v2";

const DEFAULT_CATALOG = [
  { id: "youtube", name: "Ютуб", url: "https://www.youtube.com/", color: "#ff0000", aliases: ["youtube", "ютуб", "ютюб", "ютуп", "видео", "ролики", "yt"] },
  { id: "whatsapp", name: "Ватсап", url: "https://web.whatsapp.com/", color: "#25d366", aliases: ["whatsapp", "ватсап", "вотсап", "ватсапп", "воцап", "вацап", "wa"] },
  { id: "telegram", name: "Телеграм", url: "https://web.telegram.org/", color: "#0088cc", aliases: ["telegram", "телеграм", "телеграмм", "телега", "тг", "tg"] },
  { id: "gosuslugi", name: "Госуслуги", url: "https://www.gosuslugi.ru/", color: "#0066ff", aliases: ["госуслуги", "gosuslugi", "услуги", "врач", "пенсия"] },
  { id: "vk", name: "ВК", url: "https://vk.com/", color: "#0077ff", aliases: ["вк", "vk", "вконтакте", "vkontakte", "в контакте"] },
  { id: "avito", name: "Авито", url: "https://www.avito.ru/", color: "#00aaff", aliases: ["авито", "avito", "объявления"] },
  { id: "weather", name: "Погода", url: "https://meteoinfo.ru/", color: "#f59e0b", aliases: ["погода", "прогноз", "гидрометцентр", "метео", "pogoda", "weather", "meteoinfo"] },
  { id: "mail", name: "Почта", url: "https://e.mail.ru/", color: "#005ff9", aliases: ["почта", "письма", "мейл", "майл", "мейлру", "mail.ru", "email", "mail"] },
  { id: "maps", name: "Карты", url: "https://yandex.ru/maps/", color: "#fc3f1d", aliases: ["карты", "карта", "яндекс карты", "навигатор", "maps"] },
  { id: "news", name: "Новости", url: "https://www.rbc.ru/short_news", color: "#0e7c59", aliases: ["новости", "рбк", "rbc", "news"] },
  { id: "ozon", name: "Озон", url: "https://www.ozon.ru/", color: "#005bff", aliases: ["озон", "ozon"] },
  { id: "wildberries", name: "Вайлдберриз", url: "https://www.wildberries.ru/", color: "#cb11ab", aliases: ["вайлдберриз", "вб", "wb", "wildberries"] },
  { id: "market", name: "Яндекс Маркет", url: "https://market.yandex.ru/", color: "#f5b800", aliases: ["яндекс маркет", "маркет", "market", "yandex market"] },
  { id: "sber", name: "Сбербанк", url: "https://online.sberbank.ru/", color: "#21a038", aliases: ["сбер", "сбербанк", "сбер онлайн", "sber", "sberbank"] },
  { id: "mosru", name: "Мос.ру", url: "https://www.mos.ru/", color: "#cc2222", aliases: ["мосру", "мос ру", "мос.ру", "mos.ru", "mosru", "москва"] },
  { id: "apteka", name: "Аптека", url: "https://stolichki.ru/", color: "#16a34a", aliases: ["аптека", "столички", "аптека столички", "лекарства", "apteka", "stolichki"] },
  { id: "music", name: "Музыка", url: "https://music.youtube.com/", color: "#ff0000", aliases: ["музыка", "ютуб музыка", "песни", "music", "youtube music"] },
  { id: "kinopoisk", name: "Кинопоиск", url: "https://www.kinopoisk.ru/", color: "#ff6600", aliases: ["кинопоиск", "кино", "фильмы", "kinopoisk"] },
  { id: "yandex", name: "Яндекс", url: "https://ya.ru/", color: "#fc3f1d", aliases: ["яндекс", "яндекс поиск", "yandex", "ya.ru"] },
  { id: "wikipedia", name: "Википедия", url: "https://ru.wikipedia.org/", color: "#525c6a", aliases: ["википедия", "вики", "wikipedia", "wiki"] },
  { id: "ok", name: "Одноклассники", url: "https://ok.ru/", color: "#ee8208", aliases: ["одноклассники", "ок", "ok.ru", "ok"] },
];

const DEFAULT_SERVICES = [
  { name: "Ютуб", url: "https://www.youtube.com/" },
  { name: "Ватсап", url: "https://web.whatsapp.com/" },
  { name: "Телеграм", url: "https://web.telegram.org/" },
  { name: "Госуслуги", url: "https://www.gosuslugi.ru/" },
  { name: "ВК", url: "https://vk.com/" },
  { name: "Авито", url: "https://www.avito.ru/" },
];

let currentServices = DEFAULT_SERVICES.map(s => ({ ...s }));
let serviceCatalog = DEFAULT_CATALOG.map(s => ({ ...s }));
let wheelZoomLevel = 1;
let telegramAvailable = false;

function isTelegramService(svc) {
  if (!svc) {
    return false;
  }
  if (svc.id === "telegram") {
    return true;
  }
  const lower = String(svc.name || "").trim().toLowerCase();
  if (lower === "телеграм" || lower === "telegram") {
    return true;
  }
  try {
    const host = new URL(svc.url).hostname.toLowerCase().replace(/^www\./, "");
    return host === "telegram.org" || host.endsWith(".telegram.org") || host === "t.me" || host === "telegram.me";
  } catch {
    return false;
  }
}

function getVisibleServices() {
  return telegramAvailable
    ? currentServices
    : currentServices.filter(s => !isTelegramService(s));
}

function getVisibleCatalog() {
  return telegramAvailable
    ? serviceCatalog
    : serviceCatalog.filter(s => !isTelegramService(s));
}

const ICON_PATHS = {
  youtube: [
    {
      tag: "path",
      d: "M23.498 6.186a3.016 3.016 0 0 0-2.122-2.136C19.505 3.545 12 3.545 12 3.545s-7.505 0-9.377.505A3.017 3.017 0 0 0 .502 6.186C0 8.07 0 12 0 12s0 3.93.502 5.814a3.016 3.016 0 0 0 2.122 2.136c1.871.505 9.376.505 9.376.505s7.505 0 9.377-.505a3.015 3.015 0 0 0 2.122-2.136C24 15.93 24 12 24 12s0-3.93-.502-5.814zM9.545 15.568V8.432L15.818 12l-6.273 3.568z",
    },
  ],
  whatsapp: [
    {
      tag: "path",
      "fill-rule": "evenodd",
      "clip-rule": "evenodd",
      d: "M12.04 2C6.58 2 2.13 6.45 2.13 11.91c0 1.75.46 3.45 1.32 4.95L2.05 22l5.25-1.38c1.45.79 3.08 1.21 4.74 1.21 5.46 0 9.91-4.45 9.91-9.91S17.5 2 12.04 2Zm5.78 14.01c-.24.68-1.41 1.3-1.97 1.38-.5.08-1.14.11-1.84-.11-.42-.14-.97-.32-1.66-.62-2.93-1.26-4.84-4.21-4.99-4.41-.15-.2-1.19-1.58-1.19-3.02s.75-2.14 1.02-2.44c.27-.29.58-.36.78-.36h.56c.18.01.42-.07.66.5.24.58.83 2.02.9 2.17.07.15.12.32.02.51-.1.2-.15.32-.29.49l-.44.51c-.15.15-.3.3-.13.6.17.29.76 1.25 1.62 2.02 1.12.99 2.06 1.3 2.35 1.45.29.15.46.12.63-.07.17-.2.73-.85.92-1.14.2-.29.39-.24.66-.15.27.1 1.7.8 1.99.95.29.15.49.22.56.34.07.12.07.7-.17 1.38Z",
    },
  ],
  telegram: [
    {
      tag: "path",
      d: "M11.944 0A12 12 0 0 0 0 12a12 12 0 0 0 12 12 12 12 0 0 0 12-12A12 12 0 0 0 12 0a12 12 0 0 0-.056 0zm4.962 7.224c.1-.002.321.023.465.14a.506.506 0 0 1 .171.325c.016.093.036.306.02.472-.18 1.898-.962 6.502-1.36 8.627-.168.9-.499 1.201-.82 1.23-.696.065-1.225-.46-1.9-.902-1.056-.693-1.653-1.124-2.678-1.8-1.185-.78-.417-1.21.258-1.91.177-.184 3.247-2.977 3.307-3.23.007-.032.014-.15-.056-.212s-.174-.041-.249-.024c-.106.024-1.793 1.14-5.061 3.345-.48.33-.913.49-1.302.48-.428-.008-1.252-.241-1.865-.44-.752-.245-1.349-.374-1.297-.789.027-.216.325-.437.893-.663 3.498-1.524 5.83-2.529 6.998-3.014 3.332-1.386 4.025-1.627 4.476-1.635z",
    },
  ],
  gosuslugi: [
    {
      tag: "path",
      "fill-rule": "evenodd",
      "clip-rule": "evenodd",
      d: "M12.516 2.17a.75.75 0 0 0-1.032 0 11.209 11.209 0 0 1-7.877 3.08.75.75 0 0 0-.722.515A12.74 12.74 0 0 0 2.25 9.75c0 5.942 4.064 10.933 9.563 12.348a.749.749 0 0 0 .374 0c5.499-1.415 9.563-6.406 9.563-12.348 0-1.39-.223-2.73-.635-3.985a.75.75 0 0 0-.722-.516l-.143.001c-2.996 0-5.717-1.17-7.734-3.08z",
      fill: "#0066ff",
    },
    {
      tag: "path",
      d: "M12 13.5h8.9c-.9 4.2-4.2 7.5-8.9 8.6v-8.6Z",
      fill: "#e63946",
    },
  ],
  vk: [
    {
      tag: "path",
      d: "M12.9 17.6c-6.2 0-9.7-4.3-9.9-11.4h3.1c.1 5.2 2.4 7.4 4.2 7.9V6.2h2.9v4.5c1.8-.2 3.7-2.2 4.3-4.5h2.9c-.5 2.8-2.6 4.8-4 5.7 1.5.7 3.8 2.5 4.7 5.7h-3.2c-.7-2.1-2.4-3.8-4.7-4v4h-.3z",
    },
  ],
  avito: [
    { tag: "circle", cx: "8.2", cy: "8.2", r: "3.2", fill: "#97cf26" },
    { tag: "circle", cx: "16.5", cy: "7.8", r: "4.6", fill: "#00aaff" },
    { tag: "circle", cx: "8.4", cy: "16.6", r: "4.8", fill: "#a169f7" },
    { tag: "circle", cx: "16.8", cy: "16.4", r: "3.0", fill: "#ff6163" },
  ],
  ozon: [
    {
      tag: "path",
      "fill-rule": "evenodd",
      "clip-rule": "evenodd",
      d: "M12 2.5a9.5 9.5 0 1 0 0 19 9.5 9.5 0 0 0 0-19Zm0 4.6a4.9 4.9 0 1 1 0 9.8 4.9 4.9 0 0 1 0-9.8Z",
      fill: "#005bff",
    },
    {
      tag: "path",
      d: "M18.6 5.2a9.5 9.5 0 0 1 2.8 5.4l-4.5.7a4.9 4.9 0 0 0-1.5-2.8l3.2-3.3Z",
      fill: "#f91155",
    },
  ],
  wildberries: [
    {
      tag: "path",
      "fill-rule": "evenodd",
      "clip-rule": "evenodd",
      d: "M1.2 6.5h2.5l1.3 7 1.6-7h2.2l1.6 7 1.3-7h2.5l-2.3 11H9.5L7.7 10.8 5.9 17.5H3.5l-2.3-11Zm14.2 0h4.1c1.9 0 3.2 1.1 3.2 2.8 0 1.1-.6 1.9-1.5 2.3 1.2.4 1.8 1.3 1.8 2.7 0 2-1.4 3.2-3.5 3.2h-4.1v-11Zm2.5 4.3h1.3c.7 0 1.1-.4 1.1-1.1s-.4-1.1-1.1-1.1h-1.3v2.2Zm0 4.5h1.5c.8 0 1.2-.4 1.2-1.2 0-.8-.4-1.2-1.2-1.2h-1.5v2.4Z",
    },
  ],
  market: [
    {
      tag: "path",
      d: "M8.5 7.5V5.8a3.5 3.5 0 0 1 7 0v1.7",
      fill: "none",
      stroke: "#fc3f1d",
      "stroke-width": "2.2",
      "stroke-linecap": "round",
    },
    {
      tag: "path",
      d: "M4.2 7.6h15.6l1.3 11.9A2.2 2.2 0 0 1 18.9 22H5.1a2.2 2.2 0 0 1-2.2-2.5l1.3-11.9Z",
      fill: "#f5b800",
    },
    {
      tag: "path",
      d: "M8.6 13.4c.9 1.6 2 2.4 3.4 2.4s2.5-.8 3.4-2.4",
      fill: "none",
      stroke: "#fc3f1d",
      "stroke-width": "2.2",
      "stroke-linecap": "round",
    },
  ],
  weather: [
    { tag: "circle", cx: "15.8", cy: "8.2", r: "4.2", fill: "#f59e0b" },
    {
      tag: "path",
      d: "M15.8 1.8v1.5M22.2 8.2h-1.5M20.3 3.7l-1.1 1.1M11.3 3.7l1.1 1.1",
      fill: "none",
      stroke: "#f59e0b",
      "stroke-width": "1.8",
      "stroke-linecap": "round",
    },
    {
      tag: "path",
      d: "M6.8 20.5h10.8a3.9 3.9 0 0 0 .5-7.75A5.4 5.4 0 0 0 7.6 11.4a4.6 4.6 0 0 0-.8 9.1Z",
      fill: "#38bdf8",
    },
  ],
  news: [
    { tag: "path", d: "M3 3h16.2L3 19.2V3Z", fill: "#34c785" },
    { tag: "path", d: "M21 21H4.8L21 4.8V21Z", fill: "#0e7c59" },
  ],
  mail: [
    {
      tag: "path",
      "fill-rule": "evenodd",
      "clip-rule": "evenodd",
      d: "M12 2.2C6.6 2.2 2.2 6.6 2.2 12s4.4 9.8 9.8 9.8c2.2 0 4.2-.7 5.9-1.9a1.25 1.25 0 1 0-1.5-2c-1.2.9-2.8 1.4-4.4 1.4-4 0-7.3-3.3-7.3-7.3S8 4.7 12 4.7s7.3 3.3 7.3 7.3c0 1.4-.5 2.4-1.3 2.4-.6 0-.9-.4-.9-1.2V8.4a1.2 1.2 0 0 0-2.4 0v.6a4.7 4.7 0 1 0 1 6.7c.7.7 1.6 1.1 2.6 1.1 2.2 0 3.5-2 3.5-4.8 0-5.4-4.4-9.8-9.8-9.8Zm0 12.2a2.4 2.4 0 1 1 0-4.8 2.4 2.4 0 0 1 0 4.8Z",
    },
  ],
  maps: [
    {
      tag: "path",
      "fill-rule": "evenodd",
      "clip-rule": "evenodd",
      d: "M12 2a7.2 7.2 0 0 0-7.2 7.2c0 5.3 7.2 12.8 7.2 12.8s7.2-7.5 7.2-12.8A7.2 7.2 0 0 0 12 2Zm0 9.8a2.7 2.7 0 1 1 0-5.4 2.7 2.7 0 0 1 0 5.4Z",
    },
  ],
  sber: [
    {
      tag: "path",
      d: "M21.4 10.2A9.5 9.5 0 1 1 17.7 4.4l-2 1.9A7 7 0 1 0 19 12c0-.6-.1-1.2-.2-1.8h2.6Z",
    },
    {
      tag: "path",
      d: "M20.8 5.2 12 13.7 8.4 10.3a1.3 1.3 0 0 0-1.8 1.9l4.5 4.2a1.3 1.3 0 0 0 1.8 0l9.7-9.3a1.3 1.3 0 0 0-1.8-1.9Z",
    },
  ],
  mosru: [
    {
      tag: "path",
      "fill-rule": "evenodd",
      "clip-rule": "evenodd",
      d: "M12 2.2 4 5.2v6.6c0 5.1 3.4 9.2 8 10.5 4.6-1.3 8-5.4 8-10.5V5.2l-8-3Zm0 3.7 2 3.3h-1v2.2h1.5v5.8h-5v-5.8H11V9.2h-1l2-3.3Z",
    },
  ],
  apteka: [
    {
      tag: "path",
      d: "M10 3a1.5 1.5 0 0 0-1.5 1.5v4h-4A1.5 1.5 0 0 0 3 10v4a1.5 1.5 0 0 0 1.5 1.5h4v4A1.5 1.5 0 0 0 10 21h4a1.5 1.5 0 0 0 1.5-1.5v-4h4A1.5 1.5 0 0 0 21 14v-4a1.5 1.5 0 0 0-1.5-1.5h-4v-4A1.5 1.5 0 0 0 14 3h-4Z",
    },
  ],
  music: [
    {
      tag: "path",
      "fill-rule": "evenodd",
      "clip-rule": "evenodd",
      d: "M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20Zm0 3.6a6.4 6.4 0 1 1 0 12.8 6.4 6.4 0 0 1 0-12.8Zm0 1.3a5.1 5.1 0 1 0 0 10.2 5.1 5.1 0 0 0 0-10.2ZM10 9.1l5.2 2.9L10 14.9V9.1Z",
    },
  ],
  kinopoisk: [
    {
      tag: "path",
      d: "M4 4h3.4v16H4V4Zm5.2 5.4L15.6 4H20l-8.1 6.7 8.1-2v3l-8.1.3 8.1.3v3l-8.1-2L20 20h-4.4l-6.4-5.4V9.4Z",
    },
  ],
  yandex: [
    {
      tag: "path",
      "fill-rule": "evenodd",
      "clip-rule": "evenodd",
      d: "M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20Zm3.5 16h-2.3v-4.6h-1.2l-2.3 4.6H7.2l2.6-5.1c-1.3-.6-2.1-1.7-2.1-3.3 0-2.3 1.6-3.8 4.4-3.8h3.4V18Zm-2.3-10.3h-1.1c-1.3 0-2.1.7-2.1 1.9s.8 1.9 2.1 1.9h1.1V7.7Z",
    },
  ],
  wikipedia: [
    {
      tag: "path",
      d: "M2.5 5.5h3.2l2.6 8.5 2.4-7.2h2.6l2.4 7.2 2.6-8.5h3.2l-4.3 13h-2.8L12 11.4 9.6 18.5H6.8l-4.3-13Z",
    },
  ],
  ok: [
    {
      tag: "path",
      "fill-rule": "evenodd",
      "clip-rule": "evenodd",
      d: "M12 2.5a4.6 4.6 0 1 0 0 9.2 4.6 4.6 0 0 0 0-9.2Zm0 2.4a2.2 2.2 0 1 1 0 4.4 2.2 2.2 0 0 1 0-4.4Z",
    },
    {
      tag: "path",
      d: "M16.9 12.6a1.3 1.3 0 0 0-1.8-.3 5.5 5.5 0 0 1-6.2 0 1.3 1.3 0 0 0-1.5 2.1c1 .7 2.2 1.2 3.4 1.4l-2.7 3.2a1.3 1.3 0 1 0 2 1.7l1.9-2.2 1.9 2.2a1.3 1.3 0 1 0 2-1.7l-2.7-3.2c1.2-.2 2.4-.7 3.4-1.4a1.3 1.3 0 0 0 .3-1.8Z",
    },
  ],
  default: [
    { tag: "circle", cx: "12", cy: "12", r: "9", fill: "none", stroke: "currentColor", "stroke-width": "2.1" },
    { tag: "ellipse", cx: "12", cy: "12", rx: "4.2", ry: "9", fill: "none", stroke: "currentColor", "stroke-width": "1.9" },
    { tag: "line", x1: "3.5", y1: "12", x2: "20.5", y2: "12", stroke: "currentColor", "stroke-width": "1.9" },
  ],
};

function createWatermarkSvg(iconId) {
  const shapes = ICON_PATHS[iconId] || ICON_PATHS.default;
  const svg = document.createElementNS(SVG_NS, "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("fill", "currentColor");
  svg.setAttribute("aria-hidden", "true");
  for (const spec of shapes) {
    const el = document.createElementNS(SVG_NS, spec.tag);
    for (const [k, v] of Object.entries(spec)) {
      if (k !== "tag") {
        el.setAttribute(k, v);
      }
    }
    svg.append(el);
  }
  return svg;
}

function clearHideTimer() {
  if (hideTimer !== null) {
    clearTimeout(hideTimer);
    hideTimer = null;
  }
}

function clearAutoNavTimer() {
  if (autoNavTimer !== null) {
    clearTimeout(autoNavTimer);
    autoNavTimer = null;
  }
  const bar = document.getElementById("auto-progress");
  if (bar) {
    bar.classList.remove("active");
  }
}

function renderNetworkStatus(status) {
  const overlay = document.getElementById("network-setup-overlay");
  const title = document.getElementById("network-setup-title");
  const subtitle = document.getElementById("network-setup-subtitle");
  const fill = document.getElementById("network-progress-fill");
  const percentEl = document.getElementById("network-progress-percent");
  const retryBtn = document.getElementById("network-retry-btn");
  const closeBtn = document.getElementById("network-close-btn");

  if (!overlay || !status) {
    return;
  }

  if (status.uiDismissed && status.phase !== "testing") {
    overlay.hidden = true;
    return;
  }

  const pct = Math.max(0, Math.min(100, Number(status.percent) || 0));
  fill.style.width = `${pct}%`;
  percentEl.textContent = `${pct}%`;
  clearHideTimer();

  if (
    status.phase === "needs-setup" &&
    !status.autoSetupAttempted &&
    !autoSetupTriggered &&
    triggerSetup
  ) {
    autoSetupTriggered = true;
    triggerSetup();
    return;
  }

  if (status.phase === "testing" || (status.phase === "needs-setup" && !status.autoSetupAttempted)) {
    overlay.hidden = false;
    title.textContent = "Настраиваем доступ к YouTube и сайтам";
    subtitle.textContent = "Подождите немного, это нужно сделать один раз…";
    retryBtn.hidden = true;
    closeBtn.hidden = true;
    return;
  }

  if (status.phase === "ready" || status.phase === "external-active") {
    if (!overlay.hidden) {
      title.textContent = "Готово! Всё настроено";
      subtitle.textContent =
        status.phase === "external-active"
          ? "На компьютере уже работает обход блокировок."
          : "Доступ к сервисам успешно настроен.";
      retryBtn.hidden = true;
      closeBtn.hidden = false;
      hideTimer = setTimeout(() => {
        overlay.hidden = true;
      }, 1500);
    }
    return;
  }

  if (status.phase === "needs-admin" || status.phase === "failed") {
    overlay.hidden = false;
    title.textContent = "Не удалось настроить автоматически";
    subtitle.textContent =
      status.phase === "needs-admin"
        ? "Для настройки обхода сети запустите браузер от имени администратора."
        : "Проверьте подключение к интернету и попробуйте снова.";
    retryBtn.hidden = false;
    closeBtn.hidden = false;
  }
}

function normalizeHost(rawUrl) {
  try {
    return new URL(rawUrl).hostname.toLowerCase().replace(/^(?:www|m)\./, "");
  } catch {
    return "";
  }
}

function findCatalogMatch(service) {
  const lowerName = service.name.trim().toLowerCase();
  const exact = serviceCatalog.find(
    item =>
      item.url === service.url || item.name.trim().toLowerCase() === lowerName
  );
  if (exact) {
    return exact;
  }
  const host = normalizeHost(service.url);
  if (!host) {
    return null;
  }
  return serviceCatalog.find(item => normalizeHost(item.url) === host) || null;
}

function createServiceCircle(service, isMid) {
  const link = document.createElement("a");
  link.className = isMid ? "orbit-circle orbit-circle-mid" : "orbit-circle";
  link.href = service.url;

  const match = findCatalogMatch(service);
  if (match?.color) {
    link.style.setProperty("--service-color", match.color);
  }

  const watermark = document.createElement("span");
  watermark.className = "bubble-watermark";
  watermark.setAttribute("aria-hidden", "true");
  watermark.append(createWatermarkSvg(match?.id));

  const label = document.createElement("span");
  label.className = "bubble-label";
  label.textContent = service.name;

  link.append(watermark, label);
  return link;
}

function applyWatchPhysics(activeEl) {
  const bubbles = document.querySelectorAll("#orbit-nav .orbit-circle");
  const activeRect = activeEl.getBoundingClientRect();
  const ax = activeRect.left + activeRect.width / 2;
  const ay = activeRect.top + activeRect.height / 2;

  for (const el of bubbles) {
    if (el === activeEl) {
      el.style.setProperty("--bubble-shift-x", "0px");
      el.style.setProperty("--bubble-shift-y", "0px");
      el.style.setProperty("--bubble-scale", (1.12 * wheelZoomLevel).toFixed(3));
      el.style.zIndex = "15";
      continue;
    }
    const rect = el.getBoundingClientRect();
    const bx = rect.left + rect.width / 2;
    const by = rect.top + rect.height / 2;
    const dx = bx - ax;
    const dy = by - ay;
    const dist = Math.hypot(dx, dy) || 1;
    if (dist < 280) {
      const push = (1 - dist / 280) * 12;
      el.style.setProperty("--bubble-shift-x", `${((dx / dist) * push).toFixed(1)}px`);
      el.style.setProperty("--bubble-shift-y", `${((dy / dist) * push).toFixed(1)}px`);
      el.style.setProperty("--bubble-scale", (0.96 * wheelZoomLevel).toFixed(3));
    } else {
      el.style.setProperty("--bubble-shift-x", "0px");
      el.style.setProperty("--bubble-shift-y", "0px");
      el.style.setProperty("--bubble-scale", wheelZoomLevel.toFixed(3));
    }
    el.style.zIndex = "5";
  }
}

function resetWatchPhysics() {
  for (const el of document.querySelectorAll("#orbit-nav .orbit-circle")) {
    el.style.setProperty("--bubble-shift-x", "0px");
    el.style.setProperty("--bubble-shift-y", "0px");
    el.style.setProperty("--bubble-scale", wheelZoomLevel.toFixed(3));
    el.style.zIndex = "5";
  }
}

function renderOrbitServices() {
  const topArc = document.getElementById("orbit-top");
  const bottomArc = document.getElementById("orbit-bottom");
  const addBtn = document.getElementById("orbit-add-btn");
  if (!topArc || !bottomArc || !addBtn) {
    return;
  }

  topArc.textContent = "";
  for (const existing of bottomArc.querySelectorAll("a")) {
    existing.remove();
  }

  const visibleServices = getVisibleServices();
  const totalCircles = visibleServices.length + 1;
  const topCount = Math.min(visibleServices.length, Math.ceil(totalCircles / 2));
  const topList = visibleServices.slice(0, topCount);
  const bottomList = visibleServices.slice(topCount);

  const isArcMid = (idx, len) => {
    if (len < 3) {
      return false;
    }
    if (len % 2 === 1) {
      return idx === Math.floor(len / 2);
    }
    return idx === len / 2 - 1 || idx === len / 2;
  };

  topList.forEach((service, idx) => {
    const el = createServiceCircle(service, isArcMid(idx, topList.length));
    el.addEventListener("mouseenter", () => applyWatchPhysics(el));
    el.addEventListener("mouseleave", resetWatchPhysics);
    topArc.append(el);
  });

  const bottomTotal = bottomList.length + 1;
  bottomList.forEach((service, idx) => {
    const el = createServiceCircle(service, isArcMid(idx, bottomTotal));
    el.addEventListener("mouseenter", () => applyWatchPhysics(el));
    el.addEventListener("mouseleave", resetWatchPhysics);
    bottomArc.insertBefore(el, addBtn);
  });

  addBtn.classList.toggle("orbit-circle-mid", isArcMid(bottomList.length, bottomTotal));
  resetWatchPhysics();
}

async function persistQuickServices(next) {
  try {
    if (typeof browser?.easyBrowser?.saveQuickServices === "function") {
      return await browser.easyBrowser.saveQuickServices(next);
    }
  } catch (error) {
    console.warn("EasyBrowser: saveQuickServices failed, using local fallback", error);
  }
  try {
    localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage quota / private mode errors.
  }
  return next;
}

function normalizeCustomUrl(raw) {
  const trimmed = String(raw || "").trim();
  if (!trimmed || /\s/.test(trimmed)) {
    return null;
  }
  const withScheme = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  try {
    const parsed = new URL(withScheme);
    if (!["http:", "https:"].includes(parsed.protocol)) {
      return null;
    }
    if (!parsed.hostname || (!parsed.hostname.includes(".") && parsed.hostname !== "localhost")) {
      return null;
    }
    return parsed.href;
  } catch {
    return null;
  }
}

function renderCatalogGrid() {
  const grid = document.getElementById("catalog-grid");
  if (!grid) {
    return;
  }
  grid.textContent = "";

  const entries = getVisibleCatalog().map(item => ({
    id: item.id,
    name: item.name,
    url: item.url,
    color: item.color || "#007aff",
  }));

  for (const svc of currentServices) {
    if (!telegramAvailable && isTelegramService(svc)) {
      continue;
    }
    const inCatalog = entries.some(
      item =>
        item.url === svc.url ||
        item.name.trim().toLowerCase() === svc.name.trim().toLowerCase()
    );
    if (!inCatalog) {
      const hostMatch = findCatalogMatch(svc);
      entries.push({
        id: hostMatch?.id || "default",
        name: svc.name,
        url: svc.url,
        color: hostMatch?.color || "#007aff",
      });
    }
  }

  for (const item of entries) {
    const activeIndex = currentServices.findIndex(
      s => s.url === item.url || s.name.trim().toLowerCase() === item.name.trim().toLowerCase()
    );
    const isAdded = activeIndex !== -1;

    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "catalog-item";
    btn.setAttribute("aria-pressed", String(isAdded));
    btn.style.setProperty("--item-color", item.color);

    const main = document.createElement("span");
    main.className = "catalog-item-main";
    const icon = document.createElement("span");
    icon.className = "catalog-icon";
    icon.setAttribute("aria-hidden", "true");
    icon.append(createWatermarkSvg(item.id));
    const label = document.createElement("span");
    label.className = "catalog-label";
    label.textContent = item.name;
    main.append(icon, label);

    const mark = document.createElement("span");
    mark.className = "catalog-mark";
    mark.textContent = isAdded ? "✓" : "+";
    btn.append(main, mark);

    btn.addEventListener("click", async () => {
      const next = isAdded
        ? currentServices.filter((_, idx) => idx !== activeIndex)
        : [...currentServices, { name: item.name, url: item.url }];
      currentServices = await persistQuickServices(next);
      renderOrbitServices();
      renderCatalogGrid();
    });

    grid.append(btn);
  }
}

function initOrbitMotion() {
  const stage = document.querySelector(".orbit-stage");
  const addBtn = document.getElementById("orbit-add-btn");
  if (!stage) {
    return;
  }

  if (addBtn) {
    addBtn.addEventListener("mouseenter", () => applyWatchPhysics(addBtn));
    addBtn.addEventListener("mouseleave", resetWatchPhysics);
  }

  stage.addEventListener(
    "wheel",
    event => {
      const anyModalOpen = [...document.querySelectorAll(".overlay")].some(
        el => !el.hidden
      );
      if (anyModalOpen) {
        return;
      }
      const delta = event.deltaY < 0 ? 0.05 : -0.05;
      wheelZoomLevel = Math.min(1.16, Math.max(0.86, wheelZoomLevel + delta));
      resetWatchPhysics();
    },
    { passive: true }
  );

  stage.addEventListener("mousedown", event => {
    if (event.button === 1) {
      event.preventDefault();
      wheelZoomLevel = 1;
      resetWatchPhysics();
    }
  });
}

function initIntentCapsule() {
  const form = document.getElementById("intent-form");
  const input = document.getElementById("intent-input");
  const clearBtn = document.getElementById("clear-btn");
  const submitLabel = document.getElementById("submit-label");
  const hint = document.getElementById("intent-hint");
  const nav = document.getElementById("orbit-nav");
  const autoProgress = document.getElementById("auto-progress");
  const router = globalThis.EasyBrowserIntentRouter;
  if (!form || !input || !submitLabel || !hint || !router) {
    return;
  }

  const updateIntentUI = allowAutoNav => {
    clearAutoNavTimer();
    const hasText = input.value.length > 0;
    if (clearBtn) {
      clearBtn.hidden = !hasText;
    }
    if (nav) {
      nav.classList.toggle("is-typing", input.value.trim().length > 0);
    }

    const intent = router.classifyIntent(
      input.value,
      getVisibleServices(),
      getVisibleCatalog()
    );
    if (intent.type === "service") {
      submitLabel.textContent = "Открыть";
      hint.textContent = `Открываем ${intent.service.name}…`;
      if (allowAutoNav && intent.autoNavigate) {
        const targetUrl = intent.service.url;
        if (autoProgress) {
          requestAnimationFrame(() => autoProgress.classList.add("active"));
        }
        autoNavTimer = setTimeout(() => {
          window.location.assign(targetUrl);
        }, 550);
      }
      return intent;
    }
    if (intent.type === "url") {
      submitLabel.textContent = "Перейти";
      hint.textContent = `Открыть сайт ${intent.label}`;
      return intent;
    }
    if (intent.type === "search") {
      submitLabel.textContent = "Узнать";
      hint.textContent = "Найдём короткий ответ";
      return intent;
    }
    submitLabel.textContent = "Узнать";
    hint.textContent = "";
    return intent;
  };
  updateIntentCallback = updateIntentUI;

  input.addEventListener("input", () => updateIntentUI(true));

  clearBtn?.addEventListener("click", () => {
    input.value = "";
    updateIntentUI(false);
    input.focus();
  });

  form.addEventListener("submit", event => {
    event.preventDefault();
    clearAutoNavTimer();
    const intent = updateIntentUI(false);
    const targetUrl = intent?.service?.url || intent?.url;
    if (targetUrl) {
      window.location.assign(targetUrl);
    } else {
      input.focus();
    }
  });
}

async function initAdaptiveVoice() {
  const voiceBtn = document.getElementById("voice-btn");
  const input = document.getElementById("intent-input");
  const hint = document.getElementById("intent-hint");
  if (!voiceBtn || !input) {
    return;
  }

  const setListeningState = listening => {
    voiceBtn.classList.toggle("listening", listening);
    voiceBtn.setAttribute("aria-pressed", String(listening));
    voiceBtn.title = listening ? "Нажмите, чтобы остановить" : "Нажмите и говорите";
  };

  if (browser?.easyBrowser?.onSpeechProgress?.addListener) {
    browser.easyBrowser.onSpeechProgress.addListener(progress => {
      if (!hint || !progress) {
        return;
      }
      if (!progress.done) {
        const pct = Number(progress.percent) || 0;
        hint.textContent =
          pct > 0
            ? `Подготавливаем голосовой ввод… ${pct}%`
            : "Подготавливаем голосовой ввод…";
      } else if (progress.ok) {
        hint.textContent = "Голосовой ввод готов — говорите!";
      } else {
        hint.textContent = "Не удалось подготовить голосовой ввод. Попробуйте позже.";
        setListeningState(false);
      }
    });
  }

  const updateMicVisibility = async () => {
    try {
      if (!navigator.mediaDevices?.enumerateDevices) {
        voiceBtn.hidden = true;
        return;
      }
      const devices = await navigator.mediaDevices.enumerateDevices();
      const hasMic = devices.some(device => device.kind === "audioinput");
      voiceBtn.hidden = !hasMic;
    } catch {
      voiceBtn.hidden = true;
    }
  };

  await updateMicVisibility();
  navigator.mediaDevices?.addEventListener?.("devicechange", updateMicVisibility);

  voiceBtn.addEventListener("click", () => {
    if (activeRecognition) {
      const recToStop = activeRecognition;
      activeRecognition = null;
      setListeningState(false);
      try {
        recToStop.stop();
      } catch {
        // Ignore stop race.
      }
      if (hint && hint.textContent.startsWith("Слушаю")) {
        hint.textContent = "";
      }
      return;
    }

    const Recognition =
      window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!Recognition) {
      if (hint) {
        hint.textContent = "Голосовой ввод пока не поддерживается на этом компьютере";
      }
      input.focus();
      return;
    }

    clearAutoNavTimer();
    const rec = new Recognition();
    rec.lang = "ru-RU";
    rec.interimResults = true;
    rec.continuous = false;
    activeRecognition = rec;
    setListeningState(true);
    if (hint) {
      hint.textContent = "Слушаю… говорите";
    }

    let finalTranscript = "";

    rec.onresult = ev => {
      let interim = "";
      for (let i = ev.resultIndex; i < ev.results.length; i++) {
        const part = ev.results[i]?.[0]?.transcript || "";
        if (ev.results[i].isFinal) {
          finalTranscript += part;
        } else {
          interim += part;
        }
      }
      const combined = (finalTranscript + interim).trim();
      if (combined) {
        input.value = combined;
        updateIntentCallback?.(Boolean(finalTranscript.trim()));
      }
    };

    rec.onend = () => {
      if (activeRecognition === rec) {
        activeRecognition = null;
      }
      setListeningState(false);
      if (finalTranscript.trim()) {
        input.value = finalTranscript.trim();
        updateIntentCallback?.(true);
      } else if (hint && hint.textContent.startsWith("Слушаю")) {
        hint.textContent = "";
      }
    };

    rec.onerror = ev => {
      if (activeRecognition === rec) {
        activeRecognition = null;
      }
      setListeningState(false);
      if (!hint) {
        return;
      }
      const code = ev?.error;
      if (code === "no-speech") {
        hint.textContent = "Ничего не слышно. Нажмите на кнопку и повторите.";
      } else if (code === "not-allowed" || code === "service-not-allowed") {
        hint.textContent = "Нет доступа к микрофону. Проверьте подключение микрофона.";
      } else if (code !== "aborted") {
        hint.textContent = "Не удалось распознать речь. Попробуйте ещё раз.";
      }
    };

    try {
      rec.start();
    } catch {
      activeRecognition = null;
      setListeningState(false);
    }
  });
}

function initCatalogDialog() {
  const catalogOverlay = document.getElementById("catalog-overlay");
  const addBtn = document.getElementById("orbit-add-btn");
  const catalogClose = document.getElementById("catalog-close-btn");
  const customForm = document.getElementById("custom-site-form");
  const nameInput = document.getElementById("custom-site-name");
  const urlInput = document.getElementById("custom-site-url");
  const errorEl = document.getElementById("custom-site-error");

  const closeCatalog = () => {
    if (catalogOverlay) {
      catalogOverlay.hidden = true;
    }
    if (errorEl) {
      errorEl.textContent = "";
    }
  };

  addBtn?.addEventListener("click", () => {
    clearAutoNavTimer();
    renderCatalogGrid();
    if (errorEl) {
      errorEl.textContent = "";
    }
    if (catalogOverlay) {
      catalogOverlay.hidden = false;
    }
  });

  catalogClose?.addEventListener("click", closeCatalog);

  catalogOverlay?.addEventListener("click", event => {
    if (event.target === catalogOverlay) {
      closeCatalog();
    }
  });

  document.addEventListener("keydown", event => {
    if (event.key === "Escape" && catalogOverlay && !catalogOverlay.hidden) {
      closeCatalog();
    }
  });

  customForm?.addEventListener("submit", async event => {
    event.preventDefault();
    if (errorEl) {
      errorEl.textContent = "";
    }
    const name = (nameInput?.value || "").trim();
    const rawUrl = (urlInput?.value || "").trim();

    if (!name) {
      if (errorEl) {
        errorEl.textContent = "Введите название сайта.";
      }
      nameInput?.focus();
      return;
    }

    const normalizedUrl = normalizeCustomUrl(rawUrl);
    if (!normalizedUrl) {
      if (errorEl) {
        errorEl.textContent = "Введите адрес сайта, например mail.ru";
      }
      urlInput?.focus();
      return;
    }

    if (!telegramAvailable && isTelegramService({ name, url: normalizedUrl })) {
      if (errorEl) {
        errorEl.textContent =
          "Телеграм появится автоматически после включения своего ключа ВПН (меню справа сверху).";
      }
      return;
    }

    const exists = currentServices.some(
      s => s.url === normalizedUrl || s.name.trim().toLowerCase() === name.toLowerCase()
    );
    if (exists) {
      if (errorEl) {
        errorEl.textContent = "Такой сайт уже есть на главном экране.";
      }
      return;
    }

    const next = [...currentServices, { name, url: normalizedUrl }];
    currentServices = await persistQuickServices(next);
    renderOrbitServices();
    renderCatalogGrid();
    if (nameInput) {
      nameInput.value = "";
    }
    if (urlInput) {
      urlInput.value = "";
    }
    nameInput?.focus();
  });
}

async function hydrateServicesFromConfig() {
  const api = browser?.easyBrowser;

  if (typeof api?.getServiceCatalog === "function") {
    try {
      const catalog = await api.getServiceCatalog();
      if (Array.isArray(catalog) && catalog.length) {
        serviceCatalog = catalog;
      }
    } catch (error) {
      console.warn("EasyBrowser: getServiceCatalog fallback", error);
    }
  }

  let loadedFromApi = false;
  if (typeof api?.getQuickServices === "function") {
    try {
      const services = await api.getQuickServices();
      if (Array.isArray(services)) {
        currentServices = services;
        loadedFromApi = true;
      }
    } catch (error) {
      console.warn("EasyBrowser: getQuickServices fallback", error);
    }
  }

  if (!loadedFromApi) {
    try {
      const raw = localStorage.getItem(LOCAL_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          currentServices = parsed;
        }
      }
    } catch {
      // Keep default services.
    }
  }

  renderOrbitServices();
}

async function initNetworkUI() {
  const retryBtn = document.getElementById("network-retry-btn");
  const closeBtn = document.getElementById("network-close-btn");
  const overlay = document.getElementById("network-setup-overlay");
  const api = browser?.easyBrowser;
  if (!api?.onNetworkProgress || typeof api.getNetworkStatus !== "function") {
    return;
  }

  const dismissNotice = () => {
    clearHideTimer();
    if (overlay) {
      overlay.hidden = true;
    }
    if (typeof api.dismissNetworkNotice === "function") {
      api.dismissNetworkNotice().catch(() => {});
    }
  };

  api.onNetworkProgress.addListener(renderNetworkStatus);

  const startSetup = () => {
    autoSetupTriggered = true;
    renderNetworkStatus({ phase: "testing", percent: 0, uiDismissed: false });
    api
      .runNetworkSetup()
      .then(renderNetworkStatus)
      .catch(error => {
        console.error("EasyBrowser network setup", error);
        renderNetworkStatus({ phase: "failed", percent: 100, uiDismissed: false });
      });
  };
  triggerSetup = startSetup;

  retryBtn?.addEventListener("click", startSetup);
  closeBtn?.addEventListener("click", dismissNotice);

  window.addEventListener("pagehide", () => {
    if (overlay && !overlay.hidden && closeBtn && !closeBtn.hidden) {
      if (typeof api.dismissNetworkNotice === "function") {
        api.dismissNetworkNotice().catch(() => {});
      }
    }
  });

  const initial = await api.getNetworkStatus();
  if (initial?.uiDismissed) {
    return;
  }
  if (initial?.phase === "needs-setup" && !initial.autoSetupAttempted) {
    startSetup();
  } else if (
    initial?.phase === "testing" ||
    initial?.phase === "needs-admin" ||
    initial?.phase === "failed"
  ) {
    renderNetworkStatus(initial);
  }
}

async function initTopControls() {
  const api = browser?.easyBrowser;

  // 1. AI answers / Sites search mode toggle
  const aiBtn = document.getElementById("mode-ai-btn");
  const sitesBtn = document.getElementById("mode-sites-btn");

  const applySearchModeUI = mode => {
    const isSites = mode === "sites";
    aiBtn?.classList.toggle("is-active", !isSites);
    aiBtn?.setAttribute("aria-pressed", String(!isSites));
    sitesBtn?.classList.toggle("is-active", isSites);
    sitesBtn?.setAttribute("aria-pressed", String(isSites));
  };

  const setSearchMode = async nextMode => {
    applySearchModeUI(nextMode);
    if (typeof api?.setSearchMode === "function") {
      try {
        const saved = await api.setSearchMode(nextMode);
        applySearchModeUI(saved);
      } catch (error) {
        console.warn("EasyBrowser: setSearchMode failed", error);
      }
    }
  };

  aiBtn?.addEventListener("click", () => setSearchMode("ai"));
  sitesBtn?.addEventListener("click", () => setSearchMode("sites"));

  if (typeof api?.getSearchMode === "function") {
    try {
      applySearchModeUI(await api.getSearchMode());
    } catch {
      applySearchModeUI("ai");
    }
  }

  // 2. VPN dropdown & custom key form
  const toggleBtn = document.getElementById("vpn-toggle-btn");
  const toggleLabel = document.getElementById("vpn-toggle-label");
  const popover = document.getElementById("vpn-popover");
  const dot = document.getElementById("vpn-dot");
  const statusDot = document.getElementById("vpn-status-dot");
  const statusText = document.getElementById("vpn-status-text");
  const savedCard = document.getElementById("vpn-saved-card");
  const savedName = document.getElementById("vpn-saved-name");
  const savedBadge = document.getElementById("vpn-saved-badge");
  const savedSub = document.getElementById("vpn-saved-sub");
  const savedMasked = document.getElementById("vpn-saved-masked");
  const powerBtn = document.getElementById("vpn-power-btn");
  const deleteBtn = document.getElementById("vpn-delete-btn");
  const form = document.getElementById("vpn-key-form");
  const keyInput = document.getElementById("vpn-key-input");
  const applyBtn = document.getElementById("vpn-apply-btn");
  const resetBtn = document.getElementById("vpn-reset-btn");
  const retryBtn = document.getElementById("vpn-retry-btn");
  const feedback = document.getElementById("vpn-feedback");

  let lastVpnStatus = null;

  const setVpnControlsBusy = busy => {
    for (const btn of [applyBtn, powerBtn, deleteBtn, resetBtn, retryBtn]) {
      if (btn) {
        btn.disabled = Boolean(busy);
      }
    }
  };

  const applyVpnStatusUI = st => {
    if (!st) {
      return;
    }
    lastVpnStatus = st;
    const isPaused = st.mode === "off" && st.hasCustomKey;
    const isCustomActive = st.mode === "custom" && st.hasCustomKey;
    const isEnabled = isCustomActive || Boolean(st.customVpnEnabled);

    const stateClass = st.connecting
      ? "is-connecting"
      : st.active
        ? "is-active"
        : isPaused || st.mode === "custom"
          ? "is-error"
          : st.hasDpiBypass
            ? "is-connecting"
            : "is-error";
    for (const d of [dot, statusDot]) {
      if (!d) continue;
      d.classList.remove("is-active", "is-connecting", "is-error");
      d.classList.add(stateClass);
    }
    if (statusText) {
      statusText.textContent = st.message || (st.active ? "Подключено" : "Не подключено");
    }
    if (toggleLabel) {
      toggleLabel.textContent =
        isCustomActive && st.active
          ? "ВПН включён"
          : isPaused
            ? "ВПН отключён"
            : "Ввести свой ключ ВПН";
    }

    const showSavedCard = Boolean(st.hasCustomKey && st.customKeyInfo);
    if (savedCard) {
      savedCard.hidden = !showSavedCard;
      if (showSavedCard) {
        const info = st.customKeyInfo;
        if (savedName) {
          savedName.textContent = info.name || info.label || "Мой ключ ВПН";
        }
        if (savedBadge) {
          savedBadge.textContent = st.connecting
            ? "Подключение…"
            : isEnabled && st.active
              ? "Включён"
              : isEnabled
                ? "Ошибка"
                : "Отключён";
          savedBadge.classList.toggle("is-paused", !isEnabled || !st.active);
        }
        if (savedSub) {
          savedSub.textContent = `${info.protocol} • ${info.server}`;
        }
        if (savedMasked) {
          savedMasked.textContent = info.maskedUri || "";
        }
        if (powerBtn) {
          powerBtn.textContent = isEnabled ? "Отключить" : "Включить";
        }
      }
    }

    if (applyBtn) {
      applyBtn.textContent = showSavedCard ? "Заменить ключ" : "Применить";
    }

    if (resetBtn) {
      resetBtn.hidden = !(st.mode === "custom" || (st.mode === "off" && st.hasCustomKey));
    }
    if (retryBtn) {
      retryBtn.hidden = st.mode !== "warp" || Boolean(st.active) || Boolean(st.connecting);
    }

    const nextTgAvailable = Boolean(st.telegramAvailable);
    if (nextTgAvailable !== telegramAvailable) {
      telegramAvailable = nextTgAvailable;
      renderOrbitServices();
      renderCatalogGrid();
      updateIntentCallback?.(false);
    }
  };

  const setPopoverOpen = open => {
    if (!popover || !toggleBtn) {
      return;
    }
    popover.hidden = !open;
    toggleBtn.setAttribute("aria-expanded", String(open));
    if (open && keyInput) {
      keyInput.focus();
    }
  };

  toggleBtn?.addEventListener("click", event => {
    event.stopPropagation();
    setPopoverOpen(Boolean(popover?.hidden));
  });

  document.addEventListener("click", event => {
    if (
      popover &&
      !popover.hidden &&
      !popover.contains(event.target) &&
      event.target !== toggleBtn &&
      !toggleBtn?.contains(event.target)
    ) {
      setPopoverOpen(false);
    }
  });

  document.addEventListener("keydown", event => {
    if (event.key === "Escape" && popover && !popover.hidden) {
      setPopoverOpen(false);
    }
  });

  form?.addEventListener("submit", async event => {
    event.preventDefault();
    const uri = (keyInput?.value || "").trim();
    if (!uri) {
      if (feedback) {
        feedback.textContent = "Вставьте ключ vless://, trojan://, ss:// или socks5://";
        feedback.classList.add("is-error");
      }
      keyInput?.focus();
      return;
    }
    setVpnControlsBusy(true);
    if (feedback) {
      feedback.textContent = "Подключаем ваш ключ…";
      feedback.classList.remove("is-error");
    }
    try {
      const res = await api.setCustomVpnKey(uri);
      if (res?.ok) {
        applyVpnStatusUI(res.status);
        if (keyInput && res.status?.active) {
          keyInput.value = "";
        }
        if (feedback) {
          feedback.textContent = res.status?.active
            ? "Ключ применён! Телеграм и Ватсап работают через ваш ВПН."
            : res.status?.message || "Не удалось подключить ключ ВПН.";
          feedback.classList.toggle("is-error", !res.status?.active);
        }
      } else if (feedback) {
        feedback.textContent = res?.error || "Не удалось применить ключ.";
        feedback.classList.add("is-error");
      }
    } catch (error) {
      if (feedback) {
        feedback.textContent = String(error?.message || error || "Ошибка применения ключа.");
        feedback.classList.add("is-error");
      }
    } finally {
      setVpnControlsBusy(false);
    }
  });

  const runWarpReconnect = async triggerBtn => {
    setVpnControlsBusy(true);
    if (feedback) {
      feedback.textContent = "Пробуем подключить встроенный WARP…";
      feedback.classList.remove("is-error");
    }
    try {
      const res = await api.resetVpnToWarp();
      if (res?.ok) {
        applyVpnStatusUI(res.status);
        if (feedback) {
          feedback.textContent =
            triggerBtn === resetBtn && res.status?.hasCustomKey
              ? res.status?.active
                ? "Включён встроенный WARP (ваш ключ сохранён в карточке)."
                : res.status?.message || "Переключено на WARP (ваш ключ сохранён в карточке)."
              : res.status?.message || "Включён встроенный WARP.";
          feedback.classList.toggle("is-error", !res.status?.active);
        }
      }
    } finally {
      setVpnControlsBusy(false);
    }
  };

  powerBtn?.addEventListener("click", async () => {
    if (!api?.setCustomVpnEnabled) return;
    const currentlyEnabled =
      lastVpnStatus?.mode === "custom" || Boolean(lastVpnStatus?.customVpnEnabled);
    const nextEnabled = !currentlyEnabled;
    setVpnControlsBusy(true);
    if (feedback) {
      feedback.textContent = nextEnabled ? "Включаем ваш ВПН…" : "Отключаем ваш ВПН…";
      feedback.classList.remove("is-error");
    }
    try {
      const res = await api.setCustomVpnEnabled(nextEnabled);
      if (res?.ok) {
        applyVpnStatusUI(res.status);
        if (feedback) {
          if (nextEnabled && !res.status?.active) {
            feedback.textContent = res.status?.message || "Не удалось подключить ключ ВПН.";
            feedback.classList.add("is-error");
          } else {
            feedback.textContent = nextEnabled
              ? "Ваш ВПН включён! Телеграм и Ватсап работают через ваш ключ."
              : "ВПН отключён. Ключ сохранён — его можно включить в любой момент.";
            feedback.classList.remove("is-error");
          }
        }
      } else if (feedback) {
        feedback.textContent = res?.error || "Не удалось переключить ВПН.";
        feedback.classList.add("is-error");
      }
    } finally {
      setVpnControlsBusy(false);
    }
  });

  deleteBtn?.addEventListener("click", async () => {
    if (!api?.deleteCustomVpnKey) return;
    setVpnControlsBusy(true);
    if (feedback) {
      feedback.textContent = "Удаляем сохранённый ключ…";
      feedback.classList.remove("is-error");
    }
    try {
      const res = await api.deleteCustomVpnKey();
      if (res?.ok) {
        applyVpnStatusUI(res.status);
        if (feedback) {
          feedback.textContent = "Ключ удалён.";
          feedback.classList.remove("is-error");
        }
      } else if (feedback) {
        feedback.textContent = res?.error || "Не удалось удалить ключ.";
        feedback.classList.add("is-error");
      }
    } finally {
      setVpnControlsBusy(false);
    }
  });

  resetBtn?.addEventListener("click", () => runWarpReconnect(resetBtn));
  retryBtn?.addEventListener("click", () => runWarpReconnect(retryBtn));

  if (api?.onVpnStatus?.addListener) {
    api.onVpnStatus.addListener(applyVpnStatusUI);
  }
  if (typeof api?.getVpnStatus === "function") {
    try {
      applyVpnStatusUI(await api.getVpnStatus());
    } catch {
      // Ignore if API unavailable.
    }
  }

  // 3. "Не работает интернет" quick auto-diagnosis & repair
  const netHelpBtn = document.getElementById("net-help-btn");
  const diagOverlay = document.getElementById("net-diag-overlay");
  const diagTitle = document.getElementById("net-diag-title");
  const diagSubtitle = document.getElementById("net-diag-subtitle");
  const diagProgress = document.getElementById("net-diag-progress");
  const diagList = document.getElementById("net-diag-list");
  const diagVpnBtn = document.getElementById("net-diag-vpn-btn");
  const diagRerunBtn = document.getElementById("net-diag-rerun-btn");
  const diagCloseBtn = document.getElementById("net-diag-close-btn");

  let diagRunning = false;

  const renderDiagSteps = steps => {
    if (!diagList) return;
    diagList.textContent = "";
    const icons = { ok: "✓", fixed: "✓", warn: "!", error: "✕" };
    for (const step of steps || []) {
      const li = document.createElement("li");
      const kind = ["ok", "fixed", "warn", "error"].includes(step.status) ? step.status : "warn";
      li.className = `net-diag-item is-${kind}`;

      const badge = document.createElement("span");
      badge.className = "net-diag-badge";
      badge.textContent = icons[kind] || "•";

      const body = document.createElement("div");
      body.className = "net-diag-item-body";
      const title = document.createElement("span");
      title.className = "net-diag-item-title";
      title.textContent = step.title || "";
      const detail = document.createElement("span");
      detail.className = "net-diag-item-detail";
      detail.textContent = step.detail || "";
      body.append(title, detail);

      li.append(badge, body);
      diagList.append(li);
    }
    diagList.hidden = false;
  };

  const runDiagnosis = async () => {
    if (diagRunning || !diagOverlay) return;
    diagRunning = true;
    diagOverlay.hidden = false;
    if (diagTitle) diagTitle.textContent = "Проверяем интернет…";
    if (diagSubtitle) diagSubtitle.textContent = "Ищем неполадки и пробуем исправить автоматически.";
    if (diagProgress) diagProgress.hidden = false;
    if (diagList) diagList.hidden = true;
    if (diagVpnBtn) diagVpnBtn.hidden = true;
    if (diagRerunBtn) diagRerunBtn.hidden = true;
    if (diagCloseBtn) {
      diagCloseBtn.textContent = "Проверяем…";
      diagCloseBtn.disabled = true;
    }

    try {
      const result =
        typeof api?.diagnoseAndFixNetwork === "function"
          ? await api.diagnoseAndFixNetwork()
          : {
              ok: false,
              summary: "Модуль диагностики недоступен",
              steps: [],
            };
      if (diagProgress) diagProgress.hidden = true;
      if (diagTitle) diagTitle.textContent = result.summary || "Проверка завершена";
      if (diagSubtitle) {
        diagSubtitle.textContent = result.ok
          ? "Можете снова открыть нужный сайт."
          : "Посмотрите подробности ниже и попробуйте повторить проверку.";
      }
      renderDiagSteps(result.steps || []);
      if (diagVpnBtn) diagVpnBtn.hidden = !result.suggestCustomVpn;
      if (diagRerunBtn) diagRerunBtn.hidden = false;
      if (diagCloseBtn) diagCloseBtn.textContent = "Готово";
      if (typeof api?.getVpnStatus === "function") {
        api.getVpnStatus().then(applyVpnStatusUI).catch(() => {});
      }
    } catch (error) {
      if (diagProgress) diagProgress.hidden = true;
      if (diagTitle) diagTitle.textContent = "Не удалось выполнить проверку";
      if (diagSubtitle) diagSubtitle.textContent = String(error?.message || error || "");
      if (diagRerunBtn) diagRerunBtn.hidden = false;
    } finally {
      diagRunning = false;
      if (diagCloseBtn) {
        diagCloseBtn.disabled = false;
        if (diagCloseBtn.textContent === "Проверяем…") {
          diagCloseBtn.textContent = "Закрыть";
        }
      }
    }
  };

  netHelpBtn?.addEventListener("click", () => {
    if (diagRunning && diagOverlay) {
      diagOverlay.hidden = false;
      return;
    }
    runDiagnosis();
  });
  diagRerunBtn?.addEventListener("click", () => {
    runDiagnosis();
  });
  diagCloseBtn?.addEventListener("click", () => {
    if (!diagRunning && diagOverlay) diagOverlay.hidden = true;
  });
  diagVpnBtn?.addEventListener("click", () => {
    if (diagOverlay) diagOverlay.hidden = true;
    setPopoverOpen(true);
  });
  diagOverlay?.addEventListener("click", event => {
    if (event.target === diagOverlay && !diagRunning) {
      diagOverlay.hidden = true;
    }
  });
  document.addEventListener("keydown", event => {
    if (event.key === "Escape" && diagOverlay && !diagOverlay.hidden && !diagRunning) {
      diagOverlay.hidden = true;
    }
  });
}

renderOrbitServices();
initCatalogDialog();
initOrbitMotion();
initIntentCapsule();
initTopControls().catch(error => console.error("EasyBrowser top controls", error));
initAdaptiveVoice().catch(error => console.error("EasyBrowser voice UI", error));
hydrateServicesFromConfig().catch(error => console.error("EasyBrowser orbit UI", error));
initNetworkUI().catch(error => console.error("EasyBrowser network UI", error));
