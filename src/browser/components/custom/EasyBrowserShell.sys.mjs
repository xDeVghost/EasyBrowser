const lazy = {};
ChromeUtils.defineESModuleGetters(lazy, {
  Integration: "resource://gre/modules/Integration.sys.mjs",
});

const ADDON_ID = "core@easybrowser.local";
const SILENT_DENY_PERMISSION_TYPES = new Set([
  "geo",
  "desktop-notification",
  "persistent-storage",
  "midi",
  "midi-sysex",
  "storage-access",
  "pointerLock",
]);
let permissionIntegrationRegistered = false;

function registerContentPermissionPolicy() {
  if (permissionIntegrationRegistered) {
    return;
  }
  permissionIntegrationRegistered = true;
  lazy.Integration.contentPermission.register(base => ({
    createPermissionPrompt(type, request) {
      if (
        type === "speech-recognition-model-download" &&
        request?.principal?.addonId === ADDON_ID
      ) {
        return {
          prompt() {
            request.allow();
          },
        };
      }
      if (
        SILENT_DENY_PERMISSION_TYPES.has(type) &&
        request?.principal?.addonId !== ADDON_ID
      ) {
        return {
          prompt() {
            request.cancel();
          },
        };
      }
      return base.createPermissionPrompt.call(this, type, request);
    },
  }));
}

function setPrefPair(defaultPrefs, name, value) {
  if (typeof value === "boolean") {
    defaultPrefs.setBoolPref(name, value);
    Services.prefs.setBoolPref(name, value);
  } else if (typeof value === "number") {
    defaultPrefs.setIntPref(name, value);
    Services.prefs.setIntPref(name, value);
  } else if (typeof value === "string") {
    defaultPrefs.setStringPref(name, value);
    Services.prefs.setStringPref(name, value);
  }
}

const YOUTUBE_AUTOPLAY_ORIGINS = [
  "https://www.youtube.com",
  "https://m.youtube.com",
  "https://music.youtube.com",
];
let youtubeAutoplayConfigured = false;

function ensureYouTubeAutoplayPermission() {
  if (youtubeAutoplayConfigured) {
    return;
  }
  try {
    for (const origin of YOUTUBE_AUTOPLAY_ORIGINS) {
      const principal =
        Services.scriptSecurityManager.createContentPrincipalFromOrigin(origin);
      if (
        Services.perms.testExactPermissionFromPrincipal(
          principal,
          "autoplay-media"
        ) !== Services.perms.ALLOW_ACTION
      ) {
        Services.perms.addFromPrincipal(
          principal,
          "autoplay-media",
          Services.perms.ALLOW_ACTION
        );
      }
    }
    youtubeAutoplayConfigured = true;
  } catch (error) {
    console.warn("EasyBrowserShell: ensureYouTubeAutoplayPermission failed", error);
  }
}

export const EasyBrowserShell = {
  configure() {
    const prefs = Services.prefs.getDefaultBranch("");
    prefs.setIntPref("browser.link.open_newwindow", 1);
    prefs.setIntPref("browser.link.open_newwindow.restriction", 0);
    prefs.setBoolPref("zen.urlbar.open-on-startup", false);
    prefs.setBoolPref("zen.urlbar.replace-newtab", false);
    prefs.setStringPref("startup.homepage_welcome_url", "");
    prefs.setStringPref("startup.homepage_welcome_url.additional", "");
    prefs.setStringPref("startup.homepage_override_url", "");
    prefs.setBoolPref("browser.aboutwelcome.enabled", false);
    prefs.setBoolPref("browser.shell.checkDefaultBrowser", false);
    prefs.setBoolPref("browser.translations.enable", false);

    // Ensure existing user profiles also suppress Zen welcome/whatsnew & translations popups.
    setPrefPair(prefs, "browser.startup.homepage_override.mstone", "ignore");
    setPrefPair(prefs, "zen.welcome-screen.seen", true);
    setPrefPair(prefs, "zen.workspaces.continue-where-left-off", false);
    setPrefPair(prefs, "browser.translations.automaticallyPopup", false);
    setPrefPair(prefs, "browser.startup.page", 1);
    setPrefPair(prefs, "browser.sessionstore.resume_from_crash", false);

    // Silently block scary English site permission prompts (geolocation, push notifications, etc.).
    setPrefPair(prefs, "permissions.default.geo", 2);
    setPrefPair(prefs, "permissions.default.desktop-notification", 2);
    setPrefPair(prefs, "dom.webnotifications.enabled", false);
    setPrefPair(prefs, "dom.push.enabled", false);
    setPrefPair(prefs, "permissions.default.xr", 2);
    setPrefPair(prefs, "permissions.default.shortcuts", 2);
    setPrefPair(prefs, "permissions.default.register-protocol-handler", 2);
    setPrefPair(prefs, "permissions.default.local-network", 2);
    setPrefPair(prefs, "permissions.default.loopback-network", 2);

    // Wide, classic, always-visible 28px scrollbar for elderly users.
    setPrefPair(prefs, "widget.windows.overlay-scrollbars.enabled", false);
    setPrefPair(prefs, "widget.non-native-theme.win11.scrollbar.force-overlay-style", false);
    setPrefPair(prefs, "widget.non-native-theme.win.scrollbar.use-system-size", false);
    setPrefPair(prefs, "widget.non-native-theme.scrollbar.style", 4);
    setPrefPair(prefs, "widget.non-native-theme.scrollbar.size.override", 28);

    registerContentPermissionPolicy();
  },

  openFrozenChildTab(win, rawUrl) {
    ensureYouTubeAutoplayPermission();
    if (!win || win.closed || !win.gBrowser) {
      return false;
    }
    let parsed;
    try {
      parsed = new URL(String(rawUrl || "").trim());
    } catch {
      return false;
    }
    if (!["http:", "https:"].includes(parsed.protocol)) {
      return false;
    }
    const { gBrowser } = win;
    const parentTab = gBrowser.selectedTab;
    if (parentTab?._easyBrowserReturnTab) {
      // Already inside a frozen child tab: stay at 1 level without piling up tabs.
      win.openTrustedLinkIn(parsed.href, "current");
      return true;
    }
    const childTab = gBrowser.addTrustedTab(parsed.href, {
      inBackground: true,
      skipAnimation: true,
    });
    childTab._easyBrowserReturnTab = parentTab;
    childTab._easyBrowserPendingLoad = true;
    const activeWorkspace = win.gZenWorkspaces?.activeWorkspace;
    if (activeWorkspace) {
      childTab.setAttribute("zen-workspace-id", activeWorkspace);
    }
    gBrowser.selectedTab = childTab;
    if (typeof win._easyBrowserSyncHistory === "function") {
      win._easyBrowserSyncHistory();
    }
    return true;
  },

  initWindow(win) {
    ensureYouTubeAutoplayPermission();
    const { document, gBrowser } = win;
    const create = tag => document.createElementNS("http://www.w3.org/1999/xhtml", tag);
    const createIcon = pathD => {
      const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
      svg.setAttribute("viewBox", "0 0 24 24");
      svg.setAttribute("width", "18");
      svg.setAttribute("height", "18");
      svg.setAttribute("fill", "none");
      svg.setAttribute("stroke", "currentColor");
      svg.setAttribute("stroke-width", "2.1");
      svg.setAttribute("stroke-linecap", "round");
      svg.setAttribute("stroke-linejoin", "round");
      svg.setAttribute("aria-hidden", "true");
      const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
      path.setAttribute("d", pathD);
      svg.append(path);
      return svg;
    };

    const bar = create("nav");
    bar.id = "easybrowser-navigation";
    bar.setAttribute("aria-label", "Навигация браузера");

    const hasValidReturnTab = tab =>
      Boolean(
        tab?._easyBrowserReturnTab &&
          !tab._easyBrowserReturnTab.closing &&
          [...gBrowser.tabs].includes(tab._easyBrowserReturnTab)
      );

    const cleanupFrozenTabs = keepTab => {
      const staleTabs = [...gBrowser.tabs].filter(
        t =>
          t !== keepTab &&
          !t.closing &&
          !t.hasAttribute("zen-empty-tab")
      );
      for (const stale of staleTabs) {
        if (keepTab && keepTab._easyBrowserReturnTab === stale) {
          delete keepTab._easyBrowserReturnTab;
        }
        try {
          gBrowser.removeTab(stale, { animate: false });
        } catch {
          // Ignore tab removal race.
        }
      }
      if (keepTab?._easyBrowserReturnTab) {
        delete keepTab._easyBrowserReturnTab;
      }
    };

    const getPrevHistorySpec = browser => {
      try {
        const sh = browser?.browsingContext?.sessionHistory;
        if (sh && sh.index > 0) {
          return sh.getEntryAtIndex(sh.index - 1)?.URI?.spec || "";
        }
      } catch {
        // Ignore sessionHistory access errors.
      }
      return "";
    };

    const handleBackAction = () => {
      const selBrowser = gBrowser.selectedBrowser;
      const curTab = gBrowser.selectedTab;
      if (hasValidReturnTab(curTab)) {
        const prevSpec = getPrevHistorySpec(selBrowser);
        if (
          selBrowser?.canGoBack &&
          (prevSpec.startsWith("http://") || prevSpec.startsWith("https://"))
        ) {
          gBrowser.goBack();
          return true;
        }
        const ret = curTab._easyBrowserReturnTab;
        gBrowser.selectedTab = ret;
        try {
          gBrowser.removeTab(curTab, { animate: false });
        } catch {
          // Ignore tab removal race.
        }
        syncHistory();
        return true;
      }
      if (selBrowser?.canGoBack) {
        const sh = selBrowser.browsingContext?.sessionHistory;
        const prevSpec = getPrevHistorySpec(selBrowser);
        if (prevSpec === "about:blank" && sh?.index === 1) {
          const policy = WebExtensionPolicy.getByID(ADDON_ID);
          if (policy) {
            win.openTrustedLinkIn(policy.getURL("/home.xhtml"), "current");
            return true;
          }
        }
        gBrowser.goBack();
        return true;
      }
      return false;
    };

    const back = create("button");
    back.id = "easybrowser-back-btn";
    back.append(createIcon("M15 18l-6-6 6-6"), document.createTextNode("Назад"));
    back.addEventListener("click", handleBackAction);

    const home = create("button");
    home.id = "easybrowser-home-btn";
    home.append(
      createIcon("M3 10.5L12 3l9 7.5V20a1 1 0 0 1-1 1h-5.5v-6.5h-5V21H4a1 1 0 0 1-1-1z"),
      document.createTextNode("На главный экран")
    );
    home.addEventListener("click", () => {
      cleanupFrozenTabs(gBrowser.selectedTab);
      const policy = WebExtensionPolicy.getByID("core@easybrowser.local");
      if (policy) {
        win.openTrustedLinkIn(policy.getURL("/home.xhtml"), "current");
      }
    });
    bar.append(back, home);
    document.getElementById("zen-appcontent-wrapper").prepend(bar);
    win.CustomTitlebar.allowedBy("easybrowser", false);

    const explicitAboutBlank =
      typeof win.arguments?.[0] === "string" && win.arguments[0] === "about:blank";
    let landingInFlight = false;
    let landingPending = false;
    let workspacesRestored = false;
    const isBlankOrEmptyLanding = (tab, uri) => {
      if (!tab || tab.closing || tab._easyBrowserReturnTab || tab._easyBrowserPendingLoad) {
        return false;
      }
      const isEmptyZen = Boolean(tab.hasAttribute("zen-empty-tab"));
      const isBlankPage = !explicitAboutBlank && (uri === "" || uri === "about:blank");
      if (isBlankPage && !isEmptyZen) {
        const browser = tab.linkedBrowser;
        if (browser?.webProgress?.isLoadingDocument || browser?.userTypedValue) {
          return false;
        }
      }
      return Boolean(
        isEmptyZen ||
          isBlankPage ||
          uri === "about:newtab" ||
          uri === "about:home" ||
          uri.startsWith("https://zen-browser.app/") ||
          uri.startsWith("https://www.zen-browser.app/") ||
          (uri.startsWith("about:neterror") && uri.includes("home.xhtml"))
      );
    };
    const ensureOrbitLanding = (retryCount = 0) => {
      if (win.closed) {
        return;
      }
      if (landingInFlight) {
        landingPending = true;
        return;
      }
      try {
        const tab = gBrowser.selectedTab;
        const uri = gBrowser.currentURI?.spec || "";
        if (isBlankOrEmptyLanding(tab, uri)) {
          const policy = WebExtensionPolicy.getByID(ADDON_ID);
          if (!policy) {
            if (retryCount < 25) {
              win.setTimeout(() => ensureOrbitLanding(retryCount + 1), 200);
            }
            return;
          }
          landingInFlight = true;
          landingPending = false;
          const homeUrl = policy.getURL("/home.xhtml");
          const existingHome = [...gBrowser.tabs].find(
            t =>
              !t.closing &&
              !t.hasAttribute("zen-empty-tab") &&
              t.linkedBrowser?.currentURI?.spec === homeUrl
          );
          if (existingHome && existingHome !== tab) {
            gBrowser.selectedTab = existingHome;
          } else {
            win.openTrustedLinkIn(homeUrl, "current");
          }
          win.setTimeout(() => {
            landingInFlight = false;
            if (landingPending && !win.closed) {
              landingPending = false;
              ensureOrbitLanding();
            }
          }, 120);
        }
      } catch (error) {
        landingInFlight = false;
        landingPending = false;
        console.warn("EasyBrowserShell: ensureOrbitLanding failed", error);
      }
    };

    const syncHistory = () => {
      const hasReturn = hasValidReturnTab(gBrowser.selectedTab);
      const canBack = Boolean(gBrowser.selectedBrowser?.canGoBack || hasReturn);
      back.disabled = !canBack;
      const backCmd = document.getElementById("Browser:Back");
      if (backCmd) {
        if (canBack) {
          backCmd.removeAttribute("disabled");
        } else {
          backCmd.setAttribute("disabled", "true");
        }
      }
    };
    win._easyBrowserSyncHistory = syncHistory;
    const origBrowserBack = win.BrowserCommands?.back;
    if (typeof origBrowserBack === "function") {
      win.BrowserCommands.back = function (aEvent) {
        if (handleBackAction()) {
          return;
        }
        return origBrowserBack.call(this, aEvent);
      };
    }
    const origOpenLinkIn = win.openLinkIn;
    if (typeof origOpenLinkIn === "function") {
      win.openLinkIn = function (url, where, params) {
        const nextWhere =
          where === "tab" || where === "tabshifted" ? "current" : where;
        return origOpenLinkIn.call(this, url, nextWhere, params);
      };
    }
    const onAppCommand = event => {
      if (event.command !== "Back") {
        return;
      }
      const selBrowser = gBrowser.selectedBrowser;
      const curTab = gBrowser.selectedTab;
      const shouldIntercept =
        hasValidReturnTab(curTab) ||
        (selBrowser?.canGoBack &&
          getPrevHistorySpec(selBrowser) === "about:blank" &&
          selBrowser.browsingContext?.sessionHistory?.index === 1);
      if (shouldIntercept) {
        event.preventDefault();
        event.stopPropagation();
        handleBackAction();
      }
    };
    win.addEventListener("AppCommand", onAppCommand, true);
    const onTabSelect = () => {
      syncHistory();
      ensureOrbitLanding();
    };
    const progress = {
      onLocationChange: (webProgress, request, locationURI) => {
        if (webProgress && !webProgress.isTopLevel) {
          return;
        }
        if (locationURI?.spec && locationURI.spec !== "about:blank" && gBrowser.selectedTab?._easyBrowserPendingLoad) {
          delete gBrowser.selectedTab._easyBrowserPendingLoad;
        }
        syncHistory();
        ensureOrbitLanding();
      },
    };
    const CONTEXT_RU_LABELS = {
      "context-undo": "Отменить",
      "context-redo": "Повторить",
      "context-cut": "Вырезать",
      "context-copy": "Копировать",
      "context-paste": "Вставить",
      "context-delete": "Удалить",
      "context-selectall": "Выделить всё",
      "context-copylink": "Скопировать ссылку",
      "context-copyimage-contents": "Копировать картинку",
      "context-saveimage": "Сохранить картинку",
    };
    const CONTEXT_NAV_TOOLTIPS = {
      "context-back": "Назад",
      "context-forward": "Вперёд",
      "context-reload": "Обновить страницу",
      "context-stop": "Остановить",
    };
    const contextMenu = document.getElementById("contentAreaContextMenu");
    const onContextShowing = event => {
      if (event.target !== contextMenu) {
        return;
      }
      const cm = win.gContextMenu;
      const uri = gBrowser.currentURI?.spec || "";
      const isOrbitHome = uri.endsWith("/home.xhtml");
      const isTextContext = Boolean(cm?.onTextInput || cm?.isTextSelected);

      // Hide confusing browser menu on empty Orbit home screen unless right-clicking an input or selected text.
      if (isOrbitHome && !isTextContext) {
        event.preventDefault();
        return;
      }

      // Clean navigation bar row (remove bookmark star; keep Back/Forward/Reload with Russian tooltips).
      const navGroup = document.getElementById("context-navigation");
      if (navGroup) {
        navGroup.hidden = isOrbitHome;
        for (const btn of navGroup.children) {
          if (btn.id === "context-bookmarkpage") {
            btn.hidden = true;
          } else if (CONTEXT_NAV_TOOLTIPS[btn.id]) {
            btn.removeAttribute("data-l10n-id");
            btn.setAttribute("tooltiptext", CONTEXT_NAV_TOOLTIPS[btn.id]);
            btn.setAttribute("aria-label", CONTEXT_NAV_TOOLTIPS[btn.id]);
          }
        }
      }

      // Show only simple everyday Russian actions; hide unlocalized/developer/tab/window clutter.
      for (const child of contextMenu.children) {
        if (child.tagName === "menuseparator" || child.id === "context-navigation") {
          continue;
        }
        const ruLabel = CONTEXT_RU_LABELS[child.id];
        if (!ruLabel) {
          child.hidden = true;
          continue;
        }
        child.removeAttribute("data-l10n-id");
        child.setAttribute("label", ruLabel);
      }

      // Collapse leading, trailing, and consecutive separators.
      let lastWasVisibleItem = false;
      let lastVisibleSep = null;
      for (const child of contextMenu.children) {
        if (child.tagName === "menuseparator") {
          if (!lastWasVisibleItem) {
            child.hidden = true;
          } else {
            child.hidden = false;
            lastVisibleSep = child;
            lastWasVisibleItem = false;
          }
        } else if (!child.hidden) {
          lastWasVisibleItem = true;
          lastVisibleSep = null;
        }
      }
      if (lastVisibleSep) {
        lastVisibleSep.hidden = true;
      }

      // If nothing at all is visible, cancel popup cleanly.
      const anyVisible = [...contextMenu.children].some(
        el => el.tagName !== "menuseparator" && !el.hidden
      );
      if (!anyVisible) {
        event.preventDefault();
      }
    };
    if (contextMenu) {
      contextMenu.addEventListener("popupshowing", onContextShowing);
    }

    const onWorkspacesRestored = () => {
      workspacesRestored = true;
      ensureOrbitLanding();
      win.setTimeout(() => ensureOrbitLanding(), 150);
    };
    const sessionObserver = () => {
      win.setTimeout(() => ensureOrbitLanding(), 50);
      win.setTimeout(() => ensureOrbitLanding(), 500);
    };
    let startupWatchTicks = 0;
    const startupWatchTimer = explicitAboutBlank
      ? null
      : win.setInterval(() => {
          startupWatchTicks += 1;
          ensureOrbitLanding();
          const curTab = gBrowser.selectedTab;
          const curUri = gBrowser.currentURI?.spec || "";
          const settledOnRealPage =
            curTab &&
            !curTab.hasAttribute("zen-empty-tab") &&
            (curUri.startsWith("http://") || curUri.startsWith("https://") || curUri.endsWith("/home.xhtml"));
          if (
            startupWatchTicks >= 20 ||
            (settledOnRealPage && (workspacesRestored || curUri.startsWith("http")))
          ) {
            win.clearInterval(startupWatchTimer);
          }
        }, 400);
    gBrowser.addProgressListener(progress);
    gBrowser.tabContainer.addEventListener("TabSelect", onTabSelect);
    win.addEventListener("AfterWorkspacesSessionRestore", onWorkspacesRestored);
    Services.obs.addObserver(sessionObserver, "sessionstore-windows-restored");
    win.addEventListener("unload", () => {
      if (startupWatchTimer !== null) {
        win.clearInterval(startupWatchTimer);
      }
      gBrowser.removeProgressListener(progress);
      gBrowser.tabContainer.removeEventListener("TabSelect", onTabSelect);
      win.removeEventListener("AfterWorkspacesSessionRestore", onWorkspacesRestored);
      if (contextMenu) {
        contextMenu.removeEventListener("popupshowing", onContextShowing);
      }
      if (typeof origBrowserBack === "function" && win.BrowserCommands) {
        win.BrowserCommands.back = origBrowserBack;
      }
      if (typeof origOpenLinkIn === "function") {
        win.openLinkIn = origOpenLinkIn;
      }
      win.removeEventListener("AppCommand", onAppCommand, true);
      try {
        Services.obs.removeObserver(sessionObserver, "sessionstore-windows-restored");
      } catch {
        // Already removed.
      }
    }, { once: true });
    syncHistory();

    if (win.gBrowserInit?.delayedStartupPromise) {
      win.gBrowserInit.delayedStartupPromise.then(() => {
        ensureOrbitLanding();
        win.setTimeout(() => ensureOrbitLanding(), 400);
        win.setTimeout(() => ensureOrbitLanding(), 1200);
      });
    }
  },
};
