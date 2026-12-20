const CERTS = [
  { file: "Russian_Trusted_Root_CA.cer", trust: "CT,CT,", isRoot: true },
  { file: "Russian_Trusted_Sub_CA.cer", trust: ",,", isRoot: false },
  { file: "Russian_Trusted_Sub_CA_2024.cer", trust: ",,", isRoot: false },
];

function pemToBase64(pem) {
  return pem
    .replace(/-----BEGIN CERTIFICATE-----/g, "")
    .replace(/-----END CERTIFICATE-----/g, "")
    .replace(/\s+/g, "");
}

async function resolveCertPath(fileName) {
  for (const dirKey of ["GreD", "XCurProcD"]) {
    try {
      const dir = Services.dirsvc.get(dirKey, Ci.nsIFile);
      const path = PathUtils.join(dir.path, "easybrowser", "certs", fileName);
      if (await IOUtils.exists(path)) {
        return path;
      }
      const browserPath = PathUtils.join(
        dir.path,
        "browser",
        "easybrowser",
        "certs",
        fileName
      );
      if (await IOUtils.exists(browserPath)) {
        return browserPath;
      }
    } catch {
      // Try next directory key
    }
  }
  return null;
}

export const EasyBrowserCerts = {
  async ensureInstalled() {
    const certDB = Cc["@mozilla.org/security/x509certdb;1"].getService(
      Ci.nsIX509CertDB
    );
    const result = { installed: [], skipped: [], failed: [] };

    for (const entry of CERTS) {
      try {
        const path = await resolveCertPath(entry.file);
        if (!path) {
          console.warn(`EasyBrowser: certificate file not found: ${entry.file}`);
          result.failed.push(entry.file);
          continue;
        }
        const pem = await IOUtils.readUTF8(path);
        const b64 = pemToBase64(pem);
        const cert = certDB.constructX509FromBase64(b64);

        if (
          entry.isRoot &&
          certDB.isCertTrusted(
            cert,
            Ci.nsIX509Cert.CA_CERT,
            Ci.nsIX509CertDB.TRUSTED_SSL
          )
        ) {
          result.skipped.push(entry.file);
          continue;
        }

        certDB.addCertFromBase64(b64, entry.trust);
        result.installed.push(entry.file);
      } catch (error) {
        console.error(`EasyBrowser: failed to install ${entry.file}`, error);
        result.failed.push(entry.file);
      }
    }
    return result;
  },
};
