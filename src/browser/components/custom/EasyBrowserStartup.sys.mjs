const lazy = {};
ChromeUtils.defineESModuleGetters(lazy, {
  EasyBrowserCerts: "moz-src:///browser/components/custom/EasyBrowserCerts.sys.mjs",
  EasyBrowserConfig: "moz-src:///browser/components/custom/EasyBrowserConfig.sys.mjs",
  EasyBrowserZapret: "moz-src:///browser/components/custom/EasyBrowserZapret.sys.mjs",
  SearchService: "moz-src:///toolkit/components/search/SearchService.sys.mjs",
});

async function ensureDefaultSearchGoogle() {
  await lazy.SearchService.init();
  const google =
    lazy.SearchService.getEngineById("google") ||
    lazy.SearchService.getEngineByName("Google");
  if (!google) {
    console.warn("EasyBrowser: Google search engine not found");
    return;
  }
  const current = await lazy.SearchService.getDefault();
  if (current?.id !== google.id) {
    await lazy.SearchService.setDefault(
      google,
      lazy.SearchService.CHANGE_REASON.CONFIG
    );
  }
}

export const EasyBrowserStartup = {
  init() {
    Promise.allSettled([
      lazy.EasyBrowserConfig.getQuickServices().catch(error => {
        console.error("EasyBrowser config init failed", error);
        throw error;
      }),
      ensureDefaultSearchGoogle().catch(error => {
        console.error("EasyBrowser search init failed", error);
        throw error;
      }),
      lazy.EasyBrowserCerts.ensureInstalled().catch(error => {
        console.error("EasyBrowser certs init failed", error);
        throw error;
      }),
      lazy.EasyBrowserZapret.init().catch(error => {
        console.error("EasyBrowser zapret init failed", error);
        throw error;
      }),
    ]).then(results => {
      if (results.every(r => r.status === "fulfilled")) {
        Services.console.logStringMessage("EasyBrowser: startup ready");
      }
    });
  },
};
