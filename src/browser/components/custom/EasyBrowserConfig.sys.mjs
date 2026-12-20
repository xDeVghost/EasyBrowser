const SERVICE_CATALOG = [
  {
    id: "youtube",
    name: "Ютуб",
    url: "https://www.youtube.com/",
    color: "#e63946",
    aliases: ["youtube", "ютуб", "ютюб", "ютуп", "видео", "ролики", "yt"],
  },
  {
    id: "whatsapp",
    name: "Ватсап",
    url: "https://web.whatsapp.com/",
    color: "#25d366",
    aliases: ["whatsapp", "ватсап", "вотсап", "ватсапп", "воцап", "вацап", "wa"],
  },
  {
    id: "telegram",
    name: "Телеграм",
    url: "https://web.telegram.org/",
    color: "#229ed9",
    aliases: ["telegram", "телеграм", "телеграмм", "телега", "тг", "tg"],
  },
  {
    id: "gosuslugi",
    name: "Госуслуги",
    url: "https://www.gosuslugi.ru/",
    color: "#0066ff",
    aliases: ["госуслуги", "gosuslugi", "услуги", "врач", "пенсия"],
  },
  {
    id: "vk",
    name: "ВК",
    url: "https://vk.com/",
    color: "#0077ff",
    aliases: ["вк", "vk", "вконтакте", "vkontakte", "в контакте"],
  },
  {
    id: "avito",
    name: "Авито",
    url: "https://www.avito.ru/",
    color: "#00aaff",
    aliases: ["авито", "avito", "объявления"],
  },
  {
    id: "weather",
    name: "Погода",
    url: "https://meteoinfo.ru/",
    color: "#f59e0b",
    aliases: ["погода", "прогноз", "гидрометцентр", "метео", "pogoda", "weather", "meteoinfo"],
  },
  {
    id: "mail",
    name: "Почта",
    url: "https://e.mail.ru/",
    color: "#005ff9",
    aliases: ["почта", "письма", "мейл", "майл", "мейлру", "mail.ru", "email", "mail"],
  },
  {
    id: "maps",
    name: "Карты",
    url: "https://yandex.ru/maps/",
    color: "#fc3f1d",
    aliases: ["карты", "карта", "яндекс карты", "навигатор", "maps"],
  },
  {
    id: "news",
    name: "Новости",
    url: "https://www.rbc.ru/short_news",
    color: "#0e7c59",
    aliases: ["новости", "рбк", "rbc", "news"],
  },
  {
    id: "ozon",
    name: "Озон",
    url: "https://www.ozon.ru/",
    color: "#005bff",
    aliases: ["озон", "ozon"],
  },
  {
    id: "wildberries",
    name: "Вайлдберриз",
    url: "https://www.wildberries.ru/",
    color: "#cb11ab",
    aliases: ["вайлдберриз", "вб", "wb", "wildberries"],
  },
  {
    id: "market",
    name: "Яндекс Маркет",
    url: "https://market.yandex.ru/",
    color: "#f5b800",
    aliases: ["яндекс маркет", "маркет", "market", "yandex market"],
  },
  {
    id: "sber",
    name: "Сбербанк",
    url: "https://online.sberbank.ru/",
    color: "#21a038",
    aliases: ["сбер", "сбербанк", "сбер онлайн", "sber", "sberbank"],
  },
  {
    id: "mosru",
    name: "Мос.ру",
    url: "https://www.mos.ru/",
    color: "#cc2222",
    aliases: ["мосру", "мос ру", "мос.ру", "mos.ru", "mosru", "москва"],
  },
  {
    id: "apteka",
    name: "Аптека",
    url: "https://stolichki.ru/",
    color: "#16a34a",
    aliases: ["аптека", "столички", "аптека столички", "лекарства", "apteka", "stolichki"],
  },
  {
    id: "music",
    name: "Музыка",
    url: "https://music.youtube.com/",
    color: "#ff0000",
    aliases: ["музыка", "ютуб музыка", "песни", "music", "youtube music"],
  },
  {
    id: "kinopoisk",
    name: "Кинопоиск",
    url: "https://www.kinopoisk.ru/",
    color: "#ff6600",
    aliases: ["кинопоиск", "кино", "фильмы", "kinopoisk"],
  },
  {
    id: "yandex",
    name: "Яндекс",
    url: "https://ya.ru/",
    color: "#fc3f1d",
    aliases: ["яндекс", "яндекс поиск", "yandex", "ya.ru"],
  },
  {
    id: "wikipedia",
    name: "Википедия",
    url: "https://ru.wikipedia.org/",
    color: "#525c6a",
    aliases: ["википедия", "вики", "wikipedia", "wiki"],
  },
  {
    id: "ok",
    name: "Одноклассники",
    url: "https://ok.ru/",
    color: "#ee8208",
    aliases: ["одноклассники", "ок", "ok.ru", "ok"],
  },
];

const LEGACY_DEFAULT_URLS = [
  ["https://www.youtube.com/", "https://web.telegram.org/", "https://web.whatsapp.com/"],
  [
    "https://www.youtube.com/",
    "https://web.whatsapp.com/",
    "https://web.telegram.org/",
    "https://yandex.ru/pogoda/",
    "https://dzen.ru/news",
  ],
  [
    "https://www.youtube.com/",
    "https://web.whatsapp.com/",
    "https://web.telegram.org/",
    "https://www.gosuslugi.ru/",
    "https://vk.com/",
  ],
];

const defaults = {
  schemaVersion: 1,
  quickServices: [
    { name: "Ютуб", url: "https://www.youtube.com/" },
    { name: "Ватсап", url: "https://web.whatsapp.com/" },
    { name: "Телеграм", url: "https://web.telegram.org/" },
    { name: "Госуслуги", url: "https://www.gosuslugi.ru/" },
    { name: "ВК", url: "https://vk.com/" },
    { name: "Авито", url: "https://www.avito.ru/" },
  ],
  telegramContacts: [],
  routing: {},
};

function isLegacyDefaultServices(services) {
  const urls = services.map(s => s.url);
  return LEGACY_DEFAULT_URLS.some(
    legacy =>
      legacy.length === urls.length && legacy.every((url, idx) => urls[idx] === url)
  );
}

function validService(service) {
  if (
    typeof service?.name !== "string" ||
    !service.name.trim() ||
    typeof service.url !== "string"
  ) {
    return false;
  }
  try {
    return ["https:", "http:"].includes(new URL(service.url).protocol);
  } catch {
    return false;
  }
}

function getConfigPaths() {
  const directory = PathUtils.join(PathUtils.profileDir, "easybrowser");
  return {
    directory,
    path: PathUtils.join(directory, "config.json"),
  };
}

let loadedFromCorruptFile = false;

async function load() {
  const { directory, path } = getConfigPaths();
  loadedFromCorruptFile = false;
  let config;
  try {
    config = JSON.parse(await IOUtils.readUTF8(path));
  } catch (error) {
    if (error.name === "NotFoundError") {
      await IOUtils.makeDirectory(directory);
      await IOUtils.writeJSON(path, defaults, {
        tmpPath: path + ".tmp",
        mode: "create",
      });
      return structuredClone(defaults);
    }
    if (!(error instanceof SyntaxError)) {
      throw error;
    }
  }

  if (
    config?.schemaVersion !== 1 ||
    !Array.isArray(config.quickServices) ||
    !config.quickServices.every(validService) ||
    !Array.isArray(config.telegramContacts) ||
    !config.routing ||
    typeof config.routing !== "object" ||
    Array.isArray(config.routing)
  ) {
    loadedFromCorruptFile = true;
    console.warn(
      "EasyBrowser: invalid or unsupported config.json; using defaults for this session."
    );
    return structuredClone(defaults);
  }
  if (!config.quickServicesCustomized && isLegacyDefaultServices(config.quickServices)) {
    config = {
      ...config,
      quickServices: structuredClone(defaults.quickServices),
    };
    try {
      await IOUtils.writeJSON(path, config, {
        tmpPath: path + ".tmp",
        mode: "overwrite",
      });
    } catch (error) {
      console.warn("EasyBrowser: failed to migrate legacy defaults", error);
    }
  }
  return config;
}

let loading;
function getConfig() {
  loading ??= load().catch(error => {
    loading = undefined;
    throw error;
  });
  return loading;
}

let writeQueue = Promise.resolve();

async function persistConfig(nextConfig, { skipIfCorrupt = false } = {}) {
  if (skipIfCorrupt && loadedFromCorruptFile) {
    loading = Promise.resolve(nextConfig);
    return nextConfig;
  }
  const { directory, path } = getConfigPaths();
  await IOUtils.makeDirectory(directory);
  const uniqueTmp = `${path}.${Date.now()}.${Math.random().toString(36).slice(2, 6)}.tmp`;
  await IOUtils.writeJSON(path, nextConfig, {
    tmpPath: uniqueTmp,
    mode: "overwrite",
  });
  loadedFromCorruptFile = false;
  loading = Promise.resolve(nextConfig);
  return nextConfig;
}

function enqueueConfigMutation(mutator, options = {}) {
  const job = writeQueue.then(async () => {
    const current = await getConfig();
    const nextConfig = await mutator(current);
    return persistConfig(nextConfig, options);
  });
  writeQueue = job.catch(() => {});
  return job;
}

export const EasyBrowserConfig = {
  async getQuickServices() {
    const { quickServices } = await getConfig();
    return quickServices.map(({ name, url }) => ({ name, url }));
  },

  getServiceCatalog() {
    return structuredClone(SERVICE_CATALOG);
  },

  async saveQuickServices(services) {
    if (!Array.isArray(services) || !services.every(validService)) {
      throw new Error("EasyBrowser: services must be an array of valid services");
    }
    const seen = new Set();
    const cleaned = [];
    for (const entry of services) {
      const name = entry.name.trim();
      const url = entry.url.trim();
      if (seen.has(url)) {
        continue;
      }
      seen.add(url);
      cleaned.push({ name, url });
    }
    const nextConfig = await enqueueConfigMutation(current => ({
      ...current,
      quickServicesCustomized: true,
      quickServices: cleaned,
    }));
    return nextConfig.quickServices.map(({ name, url }) => ({ name, url }));
  },

  async getHelpConfig() {
    const cfg = await getConfig();
    return {
      telegramContacts: structuredClone(cfg.telegramContacts || []),
      help: structuredClone(cfg.help || {}),
    };
  },

  async getTelegramConfig() {
    const internal = await this.getTelegramInternalConfig();
    return {
      configured: Boolean(internal.botToken),
      contacts: internal.contacts,
      maxFileSizeMb: internal.maxFileSizeMb,
    };
  },

  async getTelegramInternalConfig() {
    const cfg = await getConfig();
    const tg = cfg.telegram && typeof cfg.telegram === "object" ? cfg.telegram : {};
    const rawContacts = Array.isArray(cfg.telegramContacts) ? cfg.telegramContacts : [];
    const contacts = rawContacts
      .filter(
        c =>
          c &&
          typeof c.name === "string" &&
          c.name.trim() &&
          (typeof c.chatId === "string" || typeof c.chatId === "number") &&
          String(c.chatId).trim()
      )
      .map(c => ({
        name: c.name.trim(),
        chatId: String(c.chatId).trim(),
      }));
    const maxFileSizeMb = Math.max(
      5,
      Math.min(49, Number(tg.maxFileSizeMb) || 48)
    );
    return {
      botToken: typeof tg.botToken === "string" ? tg.botToken.trim() : "",
      apiBaseUrl:
        typeof tg.apiBaseUrl === "string" && tg.apiBaseUrl.trim()
          ? tg.apiBaseUrl.trim().replace(/\/+$/, "")
          : "https://api.telegram.org",
      ytDlpPath: typeof tg.ytDlpPath === "string" ? tg.ytDlpPath.trim() : "",
      ytDlpArgsPrefix: Array.isArray(tg.ytDlpArgsPrefix)
        ? tg.ytDlpArgsPrefix.filter(a => typeof a === "string")
        : [],
      maxFileSizeMb,
      contacts,
    };
  },

  async saveTelegramConfig(patch) {
    if (!patch || typeof patch !== "object" || Array.isArray(patch)) {
      throw new Error("EasyBrowser: telegram patch must be an object");
    }
    await enqueueConfigMutation(current => {
      const prevTg =
        current.telegram && typeof current.telegram === "object"
          ? current.telegram
          : {};
      const nextTg = { ...prevTg };
      if (typeof patch.botToken === "string") {
        nextTg.botToken = patch.botToken.trim();
      }
      if (typeof patch.apiBaseUrl === "string") {
        nextTg.apiBaseUrl = patch.apiBaseUrl.trim();
      }
      if (typeof patch.ytDlpPath === "string") {
        nextTg.ytDlpPath = patch.ytDlpPath.trim();
      }
      if (Number.isFinite(Number(patch.maxFileSizeMb))) {
        nextTg.maxFileSizeMb = Math.max(5, Math.min(49, Number(patch.maxFileSizeMb)));
      }
      let nextContacts = current.telegramContacts;
      if (Array.isArray(patch.contacts)) {
        nextContacts = patch.contacts
          .filter(
            c =>
              c &&
              typeof c.name === "string" &&
              c.name.trim() &&
              (typeof c.chatId === "string" || typeof c.chatId === "number") &&
              String(c.chatId).trim()
          )
          .map(c => ({
            name: c.name.trim(),
            chatId: String(c.chatId).trim(),
          }));
      }
      return {
        ...current,
        telegram: nextTg,
        telegramContacts: nextContacts,
      };
    });
    return this.getTelegramConfig();
  },

  async getRouting() {
    return structuredClone((await getConfig()).routing);
  },

  async getSearchMode() {
    const cfg = await getConfig();
    return cfg.searchMode === "sites" ? "sites" : "ai";
  },

  async setSearchMode(mode) {
    const normalized = mode === "sites" ? "sites" : "ai";
    await enqueueConfigMutation(current => ({
      ...current,
      searchMode: normalized,
    }));
    return normalized;
  },

  async updateRouting(patch) {
    if (!patch || typeof patch !== "object" || Array.isArray(patch)) {
      throw new Error("EasyBrowser: routing patch must be an object");
    }
    const nextConfig = await enqueueConfigMutation(
      current => {
        const nextRouting = {
          ...current.routing,
          ...patch,
        };
        if (
          patch.zapret &&
          typeof patch.zapret === "object" &&
          !Array.isArray(patch.zapret)
        ) {
          const prevZapret =
            current.routing?.zapret && typeof current.routing.zapret === "object"
              ? current.routing.zapret
              : {};
          nextRouting.zapret = {
            ...prevZapret,
            ...patch.zapret,
          };
        }
        return {
          ...current,
          routing: nextRouting,
        };
      },
      { skipIfCorrupt: true }
    );
    return structuredClone(nextConfig.routing);
  },
};
