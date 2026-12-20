import ctypes
import struct
from ctypes import wintypes
from pathlib import Path


def patch_exe_icon(exe_path: Path, ico_path: Path):
    """Replace primary RT_GROUP_ICON & RT_ICON resources in a Windows PE executable using Win32 UpdateResource."""
    RT_ICON = 3
    RT_GROUP_ICON = 14
    kernel32 = ctypes.WinDLL("kernel32", use_last_error=True)

    kernel32.LoadLibraryExW.argtypes = [wintypes.LPCWSTR, wintypes.HANDLE, wintypes.DWORD]
    kernel32.LoadLibraryExW.restype = wintypes.HMODULE
    kernel32.FreeLibrary.argtypes = [wintypes.HMODULE]
    kernel32.FreeLibrary.restype = wintypes.BOOL
    kernel32.BeginUpdateResourceW.argtypes = [wintypes.LPCWSTR, wintypes.BOOL]
    kernel32.BeginUpdateResourceW.restype = wintypes.HANDLE
    kernel32.UpdateResourceW.argtypes = [
        wintypes.HANDLE,
        ctypes.c_void_p,
        ctypes.c_void_p,
        wintypes.WORD,
        ctypes.c_void_p,
        wintypes.DWORD,
    ]
    kernel32.UpdateResourceW.restype = wintypes.BOOL
    kernel32.EndUpdateResourceW.argtypes = [wintypes.HANDLE, wintypes.BOOL]
    kernel32.EndUpdateResourceW.restype = wintypes.BOOL

    ENUM_RES_NAME_PROC = ctypes.WINFUNCTYPE(
        wintypes.BOOL, wintypes.HMODULE, ctypes.c_void_p, ctypes.c_void_p, ctypes.c_void_p
    )
    ENUM_RES_LANG_PROC = ctypes.WINFUNCTYPE(
        wintypes.BOOL, wintypes.HMODULE, ctypes.c_void_p, ctypes.c_void_p, wintypes.WORD, ctypes.c_void_p
    )
    kernel32.EnumResourceNamesW.argtypes = [wintypes.HMODULE, ctypes.c_void_p, ENUM_RES_NAME_PROC, ctypes.c_void_p]
    kernel32.EnumResourceNamesW.restype = wintypes.BOOL
    kernel32.EnumResourceLanguagesW.argtypes = [
        wintypes.HMODULE,
        ctypes.c_void_p,
        ctypes.c_void_p,
        ENUM_RES_LANG_PROC,
        ctypes.c_void_p,
    ]
    kernel32.EnumResourceLanguagesW.restype = wintypes.BOOL

    LOAD_LIBRARY_AS_DATAFILE = 0x00000002
    hmod = kernel32.LoadLibraryExW(str(exe_path), None, LOAD_LIBRARY_AS_DATAFILE)
    if not hmod:
        raise OSError(f"LoadLibraryExW failed: {ctypes.get_last_error()}")

    group_ids = []

    def _on_name(_hmod, _type, name, _lparam):
        if name < 0x10000:
            group_ids.append(int(name))
        else:
            group_ids.append(ctypes.wstring_at(name))
        return True

    kernel32.EnumResourceNamesW(hmod, ctypes.c_void_p(RT_GROUP_ICON), ENUM_RES_NAME_PROC(_on_name), None)

    group_langs = {}
    for gid in group_ids:
        langs = []

        def _on_lang(_hmod, _type, _name, lang, _lparam):
            langs.append(int(lang))
            return True

        name_arg = ctypes.c_void_p(gid) if isinstance(gid, int) else ctypes.cast(ctypes.c_wchar_p(gid), ctypes.c_void_p)
        kernel32.EnumResourceLanguagesW(hmod, ctypes.c_void_p(RT_GROUP_ICON), name_arg, ENUM_RES_LANG_PROC(_on_lang), None)
        group_langs[gid] = langs

    icon_ids = []

    def _on_icon(_hmod, _type, name, _lparam):
        if name < 0x10000:
            icon_ids.append(int(name))
        return True

    kernel32.EnumResourceNamesW(hmod, ctypes.c_void_p(RT_ICON), ENUM_RES_NAME_PROC(_on_icon), None)
    kernel32.FreeLibrary(hmod)

    print(f"PE {exe_path.name}: existing group_ids={group_ids}, langs={group_langs}, icon_count={len(icon_ids)}")

    ico_data = ico_path.read_bytes()
    reserved, img_type, count = struct.unpack_from("<HHH", ico_data, 0)
    assert reserved == 0 and img_type == 1 and count > 0, "Invalid ICO header"

    entries = []
    for i in range(count):
        w, h, color_count, resv, planes, bit_count, bytes_in_res, img_offset = struct.unpack_from(
            "<BBBBHHII", ico_data, 6 + i * 16
        )
        entries.append(
            (w, h, color_count, resv, planes or 1, bit_count or 32, bytes_in_res, ico_data[img_offset : img_offset + bytes_in_res])
        )

    base_icon_id = max(icon_ids, default=100) + 100
    first_langs = group_langs.get(group_ids[0], [1033]) if group_ids else [1033]
    primary_lang = first_langs[0] if first_langs else 1033

    hupdate = kernel32.BeginUpdateResourceW(str(exe_path), False)
    if not hupdate:
        raise OSError(f"BeginUpdateResourceW failed: {ctypes.get_last_error()}")

    try:
        grp_buf = bytearray(struct.pack("<HHH", 0, 1, len(entries)))
        for idx, (w, h, cc, resv, planes, bpp, _size, img_bytes) in enumerate(entries):
            rid = base_icon_id + idx
            buf = ctypes.create_string_buffer(img_bytes, len(img_bytes))
            ok = kernel32.UpdateResourceW(
                hupdate,
                ctypes.c_void_p(RT_ICON),
                ctypes.c_void_p(rid),
                wintypes.WORD(primary_lang),
                ctypes.cast(buf, ctypes.c_void_p),
                wintypes.DWORD(len(img_bytes)),
            )
            if not ok:
                raise OSError(f"UpdateResourceW RT_ICON {rid} failed: {ctypes.get_last_error()}")
            grp_buf.extend(struct.pack("<BBBBHHIH", w, h, cc, 0, planes, bpp, len(img_bytes), rid))

        targets = group_ids if group_ids else [1]
        grp_raw = bytes(grp_buf)
        grp_cbuf = ctypes.create_string_buffer(grp_raw, len(grp_raw))
        for gid in targets:
            name_arg = ctypes.c_void_p(gid) if isinstance(gid, int) else ctypes.cast(ctypes.c_wchar_p(gid), ctypes.c_void_p)
            for lang_id in (group_langs.get(gid) or [primary_lang]):
                ok = kernel32.UpdateResourceW(
                    hupdate,
                    ctypes.c_void_p(RT_GROUP_ICON),
                    name_arg,
                    wintypes.WORD(lang_id),
                    ctypes.cast(grp_cbuf, ctypes.c_void_p),
                    wintypes.DWORD(len(grp_raw)),
                )
                if not ok:
                    raise OSError(f"UpdateResourceW RT_GROUP_ICON {gid} lang={lang_id} failed: {ctypes.get_last_error()}")

        if not kernel32.EndUpdateResourceW(hupdate, False):
            raise OSError(f"EndUpdateResourceW failed: {ctypes.get_last_error()}")
        print(f"Patched icon resource in {exe_path} successfully (groups={targets}, lang={primary_lang})")
    except Exception:
        kernel32.EndUpdateResourceW(hupdate, True)
        raise
