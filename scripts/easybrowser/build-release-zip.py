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
APP_DIR = RELEASE_DIR / "EasyBrowser"
ZIP_PATH = RELEASE_DIR / "EasyBrowser-Windows-x64.zip"
ICO_PATH = ROOT / "docs" / "assets" / "easybrowser.ico"


def find_seven_zip() -> Path:
    candidates = []
    env_path = os.environ.get("SEVEN_Z")
    if env_path:
        candidates.append(Path(env_path))
    for name in ("7z", "7zz"):
        which_path = shutil.which(name)
        if which_path:
            candidates.append(Path(which_path))
    candidates.append(Path.home() / ".mozbuild" / "7zz" / "7zz.exe")

    for candidate in candidates:
        if candidate.is_file():
            return candidate
    raise FileNotFoundError(
        "7z.exe / 7zz.exe not found. Set SEVEN_Z env var, add 7-Zip to PATH, or install into ~/.mozbuild/7zz/."
    )


def main():
    seven_z = find_seven_zip()
    assert PACKAGED_ZEN.exists(), f"Run ./mach package first! Missing {PACKAGED_ZEN}"
    assert ICO_PATH.exists(), f"Missing {ICO_PATH}"

    if APP_DIR.exists():
        shutil.rmtree(APP_DIR)
    RELEASE_DIR.mkdir(parents=True, exist_ok=True)

    print("Copying packaged browser from", PACKAGED_ZEN, "->", APP_DIR, flush=True)
    shutil.copytree(PACKAGED_ZEN, APP_DIR, symlinks=False)

    # Copy bundled helper binaries (ciadpi, usque, sing-box, yt-dlp, deno, optional zapret)
    src_helpers = DIST_BIN / "easybrowser"
    dst_helpers = APP_DIR / "easybrowser"
    if dst_helpers.exists():
        shutil.rmtree(dst_helpers)
    print("Copying helper binaries from", src_helpers, flush=True)
    shutil.copytree(src_helpers, dst_helpers, symlinks=False)

    # Ensure Russian Trusted CA certificates are present
    src_certs = DIST_BIN / "browser" / "easybrowser" / "certs"
    dst_certs = APP_DIR / "browser" / "easybrowser" / "certs"
    if src_certs.exists():
        dst_certs.mkdir(parents=True, exist_ok=True)
        for cer in src_certs.glob("*.cer"):
            shutil.copy2(cer, dst_certs / cer.name)
        print("Verified certs:", [p.name for p in dst_certs.glob("*.cer")], flush=True)

    # Copy custom ICO to app root & chrome/icons/default
    shutil.copy2(ICO_PATH, APP_DIR / "easybrowser.ico")
    default_icons = APP_DIR / "browser" / "chrome" / "icons" / "default"
    default_icons.mkdir(parents=True, exist_ok=True)
    shutil.copy2(ICO_PATH, default_icons / "default.ico")
    shutil.copy2(ICO_PATH, default_icons / "main-window.ico")

    # Patch packaged zen.exe PE icon resources
    patch_exe_icon(APP_DIR / "zen.exe", ICO_PATH)

    # Create friendly 1-click Russian Desktop shortcut script (UTF-8 with single CRLF line endings)
    shortcut_cmd = APP_DIR / "Создать ярлык на рабочем столе.cmd"
    shortcut_text = (
        "@echo off\r\n"
        "chcp 65001 >nul\r\n"
        "set \"EB_SCRIPT=%~f0\"\r\n"
        "powershell -NoProfile -ExecutionPolicy Bypass -Command \""
        "$dir = Split-Path -Parent $env:EB_SCRIPT; "
        "$ws = New-Object -ComObject WScript.Shell; "
        "$desk = [Environment]::GetFolderPath('Desktop'); "
        "$lnk = $ws.CreateShortcut((Join-Path $desk 'Интернет (EasyBrowser).lnk')); "
        "$lnk.TargetPath = Join-Path $dir 'zen.exe'; "
        "$lnk.WorkingDirectory = $dir; "
        "$lnk.IconLocation = (Join-Path $dir 'easybrowser.ico') + ',0'; "
        "$lnk.Description = 'EasyBrowser — простой браузер для интернета'; "
        "$lnk.Save(); "
        "Write-Host 'Готово! Ярлык «Интернет (EasyBrowser)» создан на рабочем столе.'\"\r\n"
        "pause\r\n"
    )
    shortcut_cmd.write_bytes(shortcut_text.encode("utf-8"))

    readme = APP_DIR / "Прочитай меня.txt"
    readme_text = (
        "EasyBrowser — простой браузер для Windows (x64)\r\n"
        "================================================\r\n\r\n"
        "Как запустить на новом компьютере:\r\n"
        "1. Распакуйте всю папку EasyBrowser в любое удобное место (например, на диск C: или на Рабочий стол).\r\n"
        "2. Запустите файл zen.exe (с голубой иконкой WWW).\r\n"
        "   Или один раз нажмите «Создать ярлык на рабочем столе.cmd» — на рабочем столе появится ярлык «Интернет (EasyBrowser)».\r\n\r\n"
        "Что работает автоматически (без прав администратора):\r\n"
        "- Ютуб, Ватсап и Google — через встроенный обход ByeDPI.\r\n"
        "- Госуслуги, Сбербанк, ВК, Авито, Озон и др. — напрямую (сертификаты Минцифры ставятся автоматически).\r\n"
        "- Кнопка «Не работает интернет» (слева сверху) — быстрая проверка и автоисправление.\r\n"
        "- Кнопка «Ввести свой ключ ВПН» (справа сверху) — встроенный WARP или ваш ключ vless:// / trojan:// / ss:// / socks5://.\r\n"
    )
    readme.write_bytes(readme_text.encode("utf-8"))

    # Bundle x64 VC++ Runtime DLLs so the portable build runs on a clean Windows PC without VC++ Redistributable
    sys32 = Path(r"C:\Windows\System32")
    required_vc_dlls = [
        "vcruntime140.dll",
        "vcruntime140_1.dll",
        "vcruntime140_threads.dll",
        "msvcp140.dll",
        "msvcp140_1.dll",
        "msvcp140_2.dll",
        "concrt140.dll",
    ]
    copied_vc = []
    for dll in required_vc_dlls:
        src_dll = sys32 / dll
        dst_dll = APP_DIR / dll
        if src_dll.exists() and not dst_dll.exists():
            shutil.copy2(src_dll, dst_dll)
            copied_vc.append(dll)
    print("Bundled VC++ DLLs:", copied_vc, flush=True)

    # Force existing Windows profiles to invalidate old startupCache once after upgrade
    purge_marker = APP_DIR / "browser" / ".purgecaches"
    purge_marker.write_text("", encoding="utf-8")
    print("Created one-shot startupCache invalidation marker: browser/.purgecaches", flush=True)

    # Build clean standard ZIP archive
    if ZIP_PATH.exists():
        ZIP_PATH.unlink()
    print("Creating ZIP archive:", ZIP_PATH, flush=True)
    subprocess.run(
        [str(seven_z), "a", "-tzip", "-mx=5", str(ZIP_PATH), "EasyBrowser"],
        cwd=str(RELEASE_DIR),
        check=True,
    )
    size_mb = ZIP_PATH.stat().st_size / (1024 * 1024)
    print(f"DONE! Created {ZIP_PATH} ({size_mb:.1f} MB)", flush=True)


if __name__ == "__main__":
    main()
