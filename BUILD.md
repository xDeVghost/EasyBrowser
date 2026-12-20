# Сборка и разработка EasyBrowser (Windows x64)

EasyBrowser построен поверх **Zen Browser** (форк Firefox `161.0.1`).  
Вся пользовательская логика EasyBrowser реализована на **JS (`.sys.mjs`, `.js`), CSS, XHTML и JSON** — без правок C++/Rust, поэтому после первичной сборки доработка фич занимает ~20 секунд.

---

## Где лежат файлы EasyBrowser

| Путь | Назначение |
| --- | --- |
| `src/browser/components/custom/` | 8 системных `.sys.mjs` модулей: `EasyBrowserStartup`, `EasyBrowserShell`, `EasyBrowserConfig`, `EasyBrowserRouting`, `EasyBrowserProcesses` (WARP / `sing-box`), `EasyBrowserZapret` (ByeDPI), `EasyBrowserTelegram` (YouTube → WhatsApp/Telegram), `EasyBrowserCerts` (сертификаты Минцифры), а также `certs/` и `zapret/strategies.json`. |
| `src/browser/extensions/easybrowser-core/extension/` | Встроенное расширение: главный экран «Орбита» (`home.xhtml`, `home.js`, `orbit.css`), Intent Router (`intent-router.js`), очистка Google AI (`google-clean.js`, `google-clean.css`), отправка YouTube (`youtube-telegram.js`, `youtube-telegram.css`, `telegram-web-sender.js`, `telegram-web-sender.css`), широкий скроллбар (`scrollbar-wide.css`), Experiment API (`api.js`, `schema.json`, `background.js`). |
| `src/zen/common/styles/zen-browser-ui.css` | Скрытие лишних панелей Zen и стилизация кнопок «Назад» и «На главный экран». |
| `src/browser/components/BrowserComponents-manifest.patch` | Регистрация системных модулей EasyBrowser. |
| `src/browser/components/moz-build.patch` | Подключение `custom/` в сборку Firefox. |
| `src/browser/extensions/moz-build.patch` | Подключение `easybrowser-core` в сборку Firefox. |
| `scripts/easybrowser/` | Скрипты упаковки портативного ZIP (`build-release-zip.py`), NSIS-установщика (`build-installer.py`) и патчинга иконки `zen.exe` (`patch_exe_icon.py`). |

---

## Требования (Windows x64)

- **Node.js** 22+ и **npm**
- **Python** 3.12+
- **Rust** (версия указана в `rust-toolchain.toml`)
- **MozillaBuild** 4.x
- **Visual Studio 2022 Build Tools** + **Windows 11 SDK** (либо установка через `./mach bootstrap`)
- Для сборки установщика: **NSIS 3** (`makensis.exe`, обычно ставится в `~/.mozbuild/nsis/`) и **7-Zip** (`7z.exe` / `7zz.exe`)

---

## Первичная сборка

1. Установите зависимости JS-инструментария (`surfer`):
   ```powershell
   npm install
   ```
2. Скачайте исходники Firefox `161.0.1` в `engine/` и примените патчи Zen + EasyBrowser:
   ```powershell
   npm run download
   npm run import
   ```
3. Создайте локальный файл `mozconfig` в корне репозитория (он добавлен в `.gitignore`):
   ```sh
   # Локальная конфигурация Windows (не коммитится в git)
   ac_add_options --disable-tests
   ac_add_options --disable-crashreporter

   # Опционально: укажите локальный sccache и WINSYSROOT, если используете переносную установку VS
   # export WINSYSROOT="C:/path/to/.mozbuild/vs"
   # ac_add_options --with-ccache="C:/path/to/sccache.exe"
   # mk_add_options 'export RUSTC_WRAPPER=C:/path/to/sccache.exe'
   ```
4. В оболочке **MozillaBuild bash** выполните полную сборку:
   ```bash
   cd engine && ./mach build
   ```

---

## Быстрая разработка фич (~20 сек)

После правок файлов в `src/` (и синхронизации изменённых файлов в `engine/` или `npm run import`) полная пересборка не нужна — достаточно:

```bash
cd engine && ./mach build faster
```

Запуск собранного браузера с изолированным профилем и сбросом кеша:

```powershell
.\engine\obj-x86_64-pc-windows-msvc\dist\bin\zen.exe --purgecaches -profile .dev-profile -no-remote
```

---

## Внешние утилиты (не хранятся в git)

Чтобы работали встроенный обход ByeDPI, WARP/свой ВПН и скачивание видео с YouTube, положите официальные Windows x64 бинарники в папку `engine/obj-x86_64-pc-windows-msvc/dist/bin/easybrowser/`:

- `ciadpi.exe` — [ByeDPI](https://github.com/hufrea/byedpi) (user-space обход DPI без прав администратора)
- `usque.exe` — [usque](https://github.com/Diniboy1123/usque) (клиент Cloudflare WARP over MASQUE)
- `sing-box.exe` — [sing-box](https://github.com/SagerNet/sing-box) (для пользовательских ключей `vless://`, `trojan://`, `ss://`)
- `yt-dlp.exe` — [yt-dlp](https://github.com/yt-dlp/yt-dlp) (скачивание роликов YouTube)
- `deno.exe` — [Deno](https://github.com/denoland/deno) (JS-рантайм для `yt-dlp`)

---

## Сборка релиза (ZIP и NSIS-установщик)

```bash
cd engine && ./mach package
```

Затем из корня репозитория (PowerShell):

```powershell
# Портативный архив -> dist-release/EasyBrowser-Windows-x64.zip
python scripts/easybrowser/build-release-zip.py

# Чистый установщик без прав администратора -> dist-release/EasyBrowser-Setup-<version>-x64.exe
python scripts/easybrowser/build-installer.py
```

Скрипты автоматически подставляют пути относительно корня репозитория, ищут `makensis.exe` / `7z.exe` через `PATH` (или переменные окружения `MAKENSIS` / `SEVEN_Z` / `~/.mozbuild/`), патчат иконку `zen.exe`, копируют VC++ Runtime DLL и создают одноразовый маркер `browser/.purgecaches`.

---

## Конфиденциальность и локальные данные

Все пользовательские конфиги, токены и ключи ВПН хранятся исключительно в папке профиля браузера (`<profile>/easybrowser/config.json`, `usque-config.json`, `sing-box*.json`) и не попадают в репозиторий.
