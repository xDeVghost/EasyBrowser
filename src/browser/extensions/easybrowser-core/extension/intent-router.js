(() => {
  const EN_TO_RU_MAP = {
    q: "й", w: "ц", e: "у", r: "к", t: "е", y: "н", u: "г", i: "ш", o: "щ", p: "з", "[": "х", "]": "ъ",
    a: "ф", s: "ы", d: "в", f: "а", g: "п", h: "р", j: "о", k: "л", l: "д", ";": "ж", "'": "э",
    z: "я", x: "ч", c: "с", v: "м", b: "и", n: "т", m: "ь", ",": "б", ".": "ю", "`": "ё",
  };

  const RU_TO_EN_MAP = Object.fromEntries(
    Object.entries(EN_TO_RU_MAP).map(([en, ru]) => [ru, en])
  );

  const COMMAND_PREFIXES = [
    "зайди в ",
    "зайди на ",
    "зайти в ",
    "зайти на ",
    "перейди в ",
    "перейди на ",
    "хочу в ",
    "хочу на ",
    "go to ",
    "открой ",
    "открыть ",
    "включи ",
    "включить ",
    "покажи ",
    "показать ",
    "запусти ",
    "запустить ",
    "давай ",
    "open ",
    "show ",
  ];

  const QUESTION_PREFIXES = [
    "как ",
    "где ",
    "когда ",
    "почему ",
    "зачем ",
    "сколько ",
    "кто ",
    "что ",
    "какая ",
    "какой ",
    "какие ",
    "какое ",
    "можно ли ",
    "нужно ли ",
    "рецепт ",
    "курс ",
    "расписание ",
    "погода в ",
    "погода на ",
    "погода завтра",
  ];

  function mapLayout(str, table) {
    let out = "";
    for (const ch of String(str || "").toLowerCase()) {
      out += table[ch] ?? ch;
    }
    return out;
  }

  function fixKeyboardLayout(input) {
    return {
      enToRu: mapLayout(input, EN_TO_RU_MAP),
      ruToEn: mapLayout(input, RU_TO_EN_MAP),
    };
  }

  function normalizeText(s) {
    return String(s || "")
      .toLowerCase()
      .replace(/ё/g, "е")
      .replace(/\s+/g, " ")
      .replace(/^[!?:;()\-–—"'«»]+|[!?:;()\-–—"'«»]+$/g, "")
      .trim();
  }

  function stemRussian(word) {
    if (word.length < 5) {
      return word;
    }
    const twoChar = ["ах", "ях", "ом", "ем", "ой", "ей", "ов", "ев", "ии", "ия", "ию"];
    for (const end of twoChar) {
      if (word.endsWith(end) && word.length - end.length >= 4) {
        return word.slice(0, -end.length);
      }
    }
    const oneChar = ["а", "я", "у", "ю", "е", "и", "ы", "о"];
    for (const end of oneChar) {
      if (word.endsWith(end) && word.length - 1 >= 4) {
        return word.slice(0, -1);
      }
    }
    return word;
  }

  function levenshtein(a, b) {
    if (a === b) {
      return 0;
    }
    if (!a.length) {
      return b.length;
    }
    if (!b.length) {
      return a.length;
    }
    const prev = Array.from({ length: b.length + 1 }, (_, i) => i);
    const curr = new Array(b.length + 1);
    for (let i = 1; i <= a.length; i++) {
      curr[0] = i;
      for (let j = 1; j <= b.length; j++) {
        const cost = a[i - 1] === b[j - 1] ? 0 : 1;
        curr[j] = Math.min(
          prev[j] + 1,
          curr[j - 1] + 1,
          prev[j - 1] + cost
        );
      }
      for (let j = 0; j <= b.length; j++) {
        prev[j] = curr[j];
      }
    }
    return prev[b.length];
  }

  function buildCandidates(userServices, catalog) {
    const byUrl = new Map();
    const catalogByKey = new Map();
    for (const entry of catalog || []) {
      catalogByKey.set(normalizeText(entry.name), entry);
      catalogByKey.set(entry.url, entry);
    }

    const candidates = [];
    const addCandidate = (service, extraAliases = []) => {
      const url = service.url;
      if (!url || byUrl.has(url)) {
        return;
      }
      const matchedCatalog =
        catalogByKey.get(url) || catalogByKey.get(normalizeText(service.name));
      const aliasList = [
        service.name,
        ...(service.aliases || []),
        ...(matchedCatalog?.aliases || []),
        ...extraAliases,
      ];
      const aliases = new Set();
      const stems = new Set();
      for (const raw of aliasList) {
        const norm = normalizeText(raw);
        if (!norm) {
          continue;
        }
        aliases.add(norm);
        if (!norm.includes(" ")) {
          stems.add(stemRussian(norm));
        }
      }
      const item = {
        name: service.name,
        url,
        aliases,
        stems,
      };
      byUrl.set(url, item);
      candidates.push(item);
    };

    for (const svc of userServices || []) {
      addCandidate(svc);
    }
    for (const svc of catalog || []) {
      addCandidate(svc);
    }
    return candidates;
  }

  function matchExactOrStem(probe, candidates) {
    if (!probe) {
      return null;
    }
    for (const cand of candidates) {
      if (cand.aliases.has(probe)) {
        return cand;
      }
    }
    if (!probe.includes(" ")) {
      const stemmed = stemRussian(probe);
      for (const cand of candidates) {
        if (cand.stems.has(stemmed)) {
          return cand;
        }
      }
    }
    return null;
  }

  function matchFuzzy(probe, candidates) {
    if (!probe || probe.includes(" ") || probe.length < 4) {
      return null;
    }
    const maxDist = probe.length >= 6 ? 2 : 1;
    let bestCand = null;
    let bestDist = Infinity;
    let tie = false;

    for (const cand of candidates) {
      let candDist = Infinity;
      for (const alias of cand.aliases) {
        if (alias.includes(" ") || Math.abs(alias.length - probe.length) > maxDist) {
          continue;
        }
        const d = levenshtein(probe, alias);
        if (d < candDist) {
          candDist = d;
        }
      }
      if (candDist <= maxDist) {
        if (candDist < bestDist) {
          bestDist = candDist;
          bestCand = cand;
          tie = false;
        } else if (candDist === bestDist && bestCand !== cand) {
          tie = true;
        }
      }
    }
    return tie ? null : bestCand;
  }

  function matchServiceForms(rawVariant, candidates, allowFuzzy) {
    const norm = normalizeText(rawVariant);
    if (!norm) {
      return null;
    }
    const exact = matchExactOrStem(norm, candidates);
    if (exact) {
      return { candidate: exact, confidence: "exact" };
    }
    if (allowFuzzy) {
      const fuzzy = matchFuzzy(norm, candidates);
      if (fuzzy) {
        return { candidate: fuzzy, confidence: "fuzzy" };
      }
    }
    return null;
  }

  function searchResult(query) {
    return {
      type: "search",
      query,
      url: "https://www.google.com/search?q=" + encodeURIComponent(query),
      autoNavigate: false,
    };
  }

  function classifyIntent(rawInput, userServices = [], catalog = []) {
    const trimmed = String(rawInput || "").trim();
    if (!trimmed) {
      return { type: "empty", autoNavigate: false };
    }

    if (/^https?:\/\//i.test(trimmed)) {
      return {
        type: "url",
        url: trimmed,
        label: trimmed,
        autoNavigate: false,
      };
    }

    if (!/\s/.test(trimmed) && /^(?:[a-z0-9-]+\.)+[a-z]{2,}$/i.test(trimmed)) {
      return {
        type: "url",
        url: "https://" + trimmed,
        label: trimmed,
        autoNavigate: false,
      };
    }

    const candidates = buildCandidates(userServices, catalog);
    const { enToRu, ruToEn } = fixKeyboardLayout(trimmed);
    const normOrig = normalizeText(trimmed);
    const normEnToRu = normalizeText(enToRu);
    const normRuToEn = normalizeText(ruToEn);

    if (
      trimmed.includes("?") ||
      QUESTION_PREFIXES.some(
        prefix => normOrig.startsWith(prefix) || normEnToRu.startsWith(prefix)
      )
    ) {
      return searchResult(trimmed);
    }

    for (const variant of [normOrig, normEnToRu]) {
      for (const prefix of COMMAND_PREFIXES) {
        if (variant.startsWith(prefix)) {
          const rest = variant.slice(prefix.length).trim();
          const matched = matchServiceForms(rest, candidates, true);
          if (matched) {
            return {
              type: "service",
              service: {
                name: matched.candidate.name,
                url: matched.candidate.url,
              },
              confidence: "command",
              autoNavigate: true,
            };
          }
        }
      }
    }

    const wordCount = normOrig ? normOrig.split(" ").length : 0;
    if (wordCount <= 2) {
      for (const variant of [normOrig, normEnToRu, normRuToEn]) {
        const matched = matchServiceForms(variant, candidates, wordCount === 1);
        if (matched) {
          const isShortAlias = normOrig.length <= 2 && variant.length <= 2;
          return {
            type: "service",
            service: {
              name: matched.candidate.name,
              url: matched.candidate.url,
            },
            confidence: matched.confidence,
            autoNavigate: !isShortAlias,
          };
        }
      }
    }

    return searchResult(trimmed);
  }

  globalThis.EasyBrowserIntentRouter = {
    fixKeyboardLayout,
    normalizeText,
    levenshtein,
    classifyIntent,
  };
})();
