import json
import os
import shutil
import subprocess
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from patch_exe_icon import patch_exe_icon

ROOT = Path(__file__).resolve().parents[2]
DIST_ROOT = ROOT / "engine" / "obj-x86_64-pc-windows-msvc" / "dist"
PACKAGED_ZEN = DIST_ROOT / "zen"
DIST_BIN = DIST_ROOT / "bin"
RELEASE_DIR = ROOT / "dist-release"
STAGE_DIR = RELEASE_DIR / "installer-stage"
NSI_PATH = RELEASE_DIR / "installer.nsi"
ICO_PATH = ROOT / "docs" / "assets" / "easybrowser.ico"
MANIFEST_PATH = (
    ROOT
    / "src"
    / "browser"
    / "extensions"
    / "easybrowser-core"
    / "extension"
    / "manifest.json"
)


def find_makensis() -> Path:
    candidates = []
    env_path = os.environ.get("MAKENSIS")
    if env_path:
        candidates.append(Path(env_path))
    which_path = shutil.which("makensis")
    if which_path:
        candidates.append(Path(which_path))
    candidates.append(Path.home() / ".mozbuild" / "nsis" / "makensis.exe")

    for candidate in candidates:
        if candidate.is_file():
            return candidate
    raise FileNotFoundError(
        "makensis.exe not found. Set MAKENSIS env var, add NSIS to PATH, or install into ~/.mozbuild/nsis/."
    )


EXCLUDED_REL_PATHS = {
    "updater.exe",
    "updater.ini",
    "update-settings.ini",
    "maintenanceservice.exe",
    "maintenanceservice_installer.exe",
    "pingsender.exe",
    "default-browser-agent.exe",
    "private_browsing.exe",
    "private_browsing.VisualElementsManifest.xml",
    "firefox.VisualElementsManifest.xml",
    "precomplete",
    "removed-files",
    "uninstall",
    "browser/VisualElements",
    "browser/confused_fox.pdf",
    "browser/components/shell/assets/kit.gif",
}

REQUIRED_HELPERS = [
    "ciadpi.exe",
    "usque.exe",
    "sing-box.exe",
    "yt-dlp.exe",
    "deno.exe",
]

REQUIRED_CERTS = [
    "Russian_Trusted_Root_CA.cer",
    "Russian_Trusted_Sub_CA.cer",
    "Russian_Trusted_Sub_CA_2024.cer",
]

REQUIRED_VC_DLLS = [
    "vcruntime140.dll",
    "vcruntime140_1.dll",
    "vcruntime140_threads.dll",
    "msvcp140.dll",
    "msvcp140_1.dll",
    "msvcp140_2.dll",
    "concrt140.dll",
]


def copy_clean_zen(src: Path, dst: Path):
    dst.mkdir(parents=True, exist_ok=True)
    for item in src.rglob("*"):
        rel = item.relative_to(src).as_posix()
        if any(
            rel == excl or rel.startswith(excl + "/")
            for excl in EXCLUDED_REL_PATHS
        ):
            continue
        target = dst / rel
        if item.is_dir():
            target.mkdir(parents=True, exist_ok=True)
        else:
            target.parent.mkdir(parents=True, exist_ok=True)
            shutil.copy2(item, target)


def compute_size_kb(folder: Path) -> int:
    total = sum(p.stat().st_size for p in folder.rglob("*") if p.is_file())
    return max(1, (total + 1023) // 1024)


def build_nsi_script(version: str, out_exe: Path, size_kb: int) -> str:
    ico = str(ICO_PATH)
    stage = str(STAGE_DIR)
    out_file = str(out_exe)
    return f"""; EasyBrowser NSIS Installer Script (auto-generated)
Unicode True
SetCompressor /SOLID lzma
SetCompressorDictSize 32

!include "MUI2.nsh"

Name "EasyBrowser {version}"
OutFile "{out_file}"
InstallDir "$LOCALAPPDATA\\EasyBrowser"
InstallDirRegKey HKCU "Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\EasyBrowser" "InstallLocation"
RequestExecutionLevel user
ShowInstDetails nevershow
ShowUninstDetails nevershow

VIProductVersion "{version}.0"
VIAddVersionKey /LANG=1049 "ProductName" "EasyBrowser"
VIAddVersionKey /LANG=1049 "FileDescription" "Установщик EasyBrowser — простого браузера для интернета"
VIAddVersionKey /LANG=1049 "CompanyName" "EasyBrowser"
VIAddVersionKey /LANG=1049 "FileVersion" "{version}.0"
VIAddVersionKey /LANG=1049 "ProductVersion" "{version}"
VIAddVersionKey /LANG=1049 "LegalCopyright" "EasyBrowser"

!define MUI_ICON "{ico}"
!define MUI_UNICON "{ico}"
!define MUI_ABORTWARNING
!define MUI_FINISHPAGE_RUN "$INSTDIR\\zen.exe"
!define MUI_FINISHPAGE_RUN_TEXT "Запустить EasyBrowser"

!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_DIRECTORY
!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_PAGE_FINISH

!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES

!insertmacro MUI_LANGUAGE "Russian"

Section "EasyBrowser" SecMain
  SetShellVarContext current

  ; Close running browser/helper processes cleanly before overwrite
  nsExec::ExecToStack 'cmd /C taskkill /IM zen.exe /T >nul 2>&1 & ping -n 2 127.0.0.1 >nul & taskkill /F /IM zen.exe /IM ciadpi.exe /IM usque.exe /IM sing-box.exe /T >nul 2>&1'
  Pop $0
  Pop $1

  SetOutPath "$INSTDIR"
  File /r "{stage}\\*.*"

  WriteUninstaller "$INSTDIR\\Uninstall.exe"

  CreateDirectory "$SMPROGRAMS\\EasyBrowser"
  CreateShortcut "$DESKTOP\\Интернет (EasyBrowser).lnk" "$INSTDIR\\zen.exe" "" "$INSTDIR\\easybrowser.ico" 0 SW_SHOWNORMAL "" "EasyBrowser — простой браузер для интернета"
  CreateShortcut "$SMPROGRAMS\\EasyBrowser\\Интернет (EasyBrowser).lnk" "$INSTDIR\\zen.exe" "" "$INSTDIR\\easybrowser.ico" 0 SW_SHOWNORMAL "" "EasyBrowser — простой браузер для интернета"
  CreateShortcut "$SMPROGRAMS\\EasyBrowser\\Удалить EasyBrowser.lnk" "$INSTDIR\\Uninstall.exe" "" "$INSTDIR\\easybrowser.ico" 0

  WriteRegStr HKCU "Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\EasyBrowser" "DisplayName" "EasyBrowser"
  WriteRegStr HKCU "Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\EasyBrowser" "DisplayVersion" "{version}"
  WriteRegStr HKCU "Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\EasyBrowser" "Publisher" "EasyBrowser"
  WriteRegStr HKCU "Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\EasyBrowser" "InstallLocation" "$INSTDIR"
  WriteRegStr HKCU "Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\EasyBrowser" "DisplayIcon" "$INSTDIR\\easybrowser.ico"
  WriteRegStr HKCU "Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\EasyBrowser" "UninstallString" '"$INSTDIR\\Uninstall.exe"'
  WriteRegStr HKCU "Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\EasyBrowser" "QuietUninstallString" '"$INSTDIR\\Uninstall.exe" /S'
  WriteRegDWORD HKCU "Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\EasyBrowser" "NoModify" 1
  WriteRegDWORD HKCU "Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\EasyBrowser" "NoRepair" 1
  WriteRegDWORD HKCU "Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\EasyBrowser" "EstimatedSize" {size_kb}
SectionEnd

Section "Uninstall"
  SetShellVarContext current

  nsExec::ExecToStack 'cmd /C taskkill /IM zen.exe /T >nul 2>&1 & ping -n 2 127.0.0.1 >nul & taskkill /F /IM zen.exe /IM ciadpi.exe /IM usque.exe /IM sing-box.exe /T >nul 2>&1'
  Pop $0
  Pop $1

  Delete "$DESKTOP\\Интернет (EasyBrowser).lnk"
  RMDir /r "$SMPROGRAMS\\EasyBrowser"
  DeleteRegKey HKCU "Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\EasyBrowser"

  SetOutPath "$TEMP"
  RMDir /r "$INSTDIR"
SectionEnd
"""


def main():
    makensis = find_makensis()
    assert PACKAGED_ZEN.exists(), f"Missing {PACKAGED_ZEN}. Run ./mach package first."
    assert ICO_PATH.exists(), f"Missing {ICO_PATH}"
    assert MANIFEST_PATH.exists(), f"Missing {MANIFEST_PATH}"

    manifest = json.loads(MANIFEST_PATH.read_text(encoding="utf-8"))
    version = str(manifest["version"]).strip()
    out_exe = RELEASE_DIR / f"EasyBrowser-Setup-{version}-x64.exe"

    if STAGE_DIR.exists():
        shutil.rmtree(STAGE_DIR)
    RELEASE_DIR.mkdir(parents=True, exist_ok=True)

    print(f"Staging clean EasyBrowser {version} -> {STAGE_DIR}", flush=True)
    copy_clean_zen(PACKAGED_ZEN, STAGE_DIR)

    # Copy strictly the 5 required helper binaries (no zapret / WinDivert64.sys)
    src_helpers = DIST_BIN / "easybrowser"
    dst_helpers = STAGE_DIR / "easybrowser"
    dst_helpers.mkdir(parents=True, exist_ok=True)
    for helper in REQUIRED_HELPERS:
        src_bin = src_helpers / helper
        assert src_bin.exists(), f"Missing required helper binary: {src_bin}"
        shutil.copy2(src_bin, dst_helpers / helper)
    print("Staged helpers:", REQUIRED_HELPERS, flush=True)

    # Copy Russian Trusted CA certificates
    src_certs = DIST_BIN / "browser" / "easybrowser" / "certs"
    dst_certs = STAGE_DIR / "browser" / "easybrowser" / "certs"
    dst_certs.mkdir(parents=True, exist_ok=True)
    for cert_name in REQUIRED_CERTS:
        src_cert = src_certs / cert_name
        assert src_cert.exists(), f"Missing certificate: {src_cert}"
        shutil.copy2(src_cert, dst_certs / cert_name)
    print("Staged certs:", REQUIRED_CERTS, flush=True)

    # Copy custom ICO & patch zen.exe PE icons
    shutil.copy2(ICO_PATH, STAGE_DIR / "easybrowser.ico")
    default_icons = STAGE_DIR / "browser" / "chrome" / "icons" / "default"
    default_icons.mkdir(parents=True, exist_ok=True)
    shutil.copy2(ICO_PATH, default_icons / "default.ico")
    shutil.copy2(ICO_PATH, default_icons / "main-window.ico")

    patch_exe_icon(STAGE_DIR / "zen.exe", ICO_PATH)

    # Bundle x64 VC++ Runtime DLLs
    sys32 = Path(r"C:\Windows\System32")
    copied_vc = []
    for dll in REQUIRED_VC_DLLS:
        src_dll = sys32 / dll
        dst_dll = STAGE_DIR / dll
        if src_dll.exists() and not dst_dll.exists():
            shutil.copy2(src_dll, dst_dll)
            copied_vc.append(dll)
    print("Staged VC++ DLLs:", copied_vc, flush=True)

    # Create one-shot startupCache invalidation marker
    (STAGE_DIR / "browser" / ".purgecaches").write_bytes(b"")

    size_kb = compute_size_kb(STAGE_DIR)
    print(f"Total clean staged size: {size_kb / 1024:.1f} MB ({size_kb} KB)", flush=True)

    # Write UTF-8 with BOM .nsi for NSIS Unicode support
    nsi_text = build_nsi_script(version, out_exe, size_kb)
    NSI_PATH.write_bytes(nsi_text.encode("utf-8-sig"))

    if out_exe.exists():
        out_exe.unlink()

    print(f"Running makensis -> {out_exe}", flush=True)
    subprocess.run([str(makensis), "/V3", str(NSI_PATH)], check=True)
    assert out_exe.exists(), f"Installer was not produced at {out_exe}"

    # Clean up temporary staging & script
    shutil.rmtree(STAGE_DIR, ignore_errors=True)
    NSI_PATH.unlink(missing_ok=True)

    size_mb = out_exe.stat().st_size / (1024 * 1024)
    print(f"DONE! Built clean installer: {out_exe} ({size_mb:.1f} MB)", flush=True)


if __name__ == "__main__":
    main()
