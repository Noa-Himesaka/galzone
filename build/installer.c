/*
 * GalZone 安装程序（原生 Win32）
 *
 * 背景：本机 NSIS(makensis 3.04) 在压缩数据块超过约 35MB 时必然报
 *       "error creating mmap"，无法产出 130MB 级别的安装包。
 *       因此改用自建安装器：把已经压好的 payload.7z 与 7za.exe
 *       直接附加在本 exe 尾部，运行时按 trailer 表定位并释放。
 *
 * 文件布局：
 *   [本 PE 镜像][payload.7z][7za.exe][trailer 48 字节]
 *   trailer = "GZSETUP1" + u64 payloadOff + u64 payloadSize
 *                      + u64 helperOff  + u64 helperSize + u32 flags
 *
 * 行为：
 *   默认（无参数）→ 显示窗口，点击「开始安装」后执行安装。
 *   /S 静默安装；/D=<路径> 指定安装目录。
 */

#define WIN32_LEAN_AND_MEAN
#define _WIN32_WINNT 0x0601
#include <windows.h>
#include <shlobj.h>
#include <commctrl.h>
#include <objbase.h>
#include <stdio.h>
#include <string.h>
#include <stdarg.h>
#include <wchar.h>

#define APP_NAME      L"GalZone"
#define APP_VERSION   L"1.0.0"
#define APP_PUBLISHER L"GalZone"
#define APP_EXE       L"GalZone.exe"
#define APP_CORE      L"GalZoneCore.exe"
#define APP_ID        L"GalZone"
#define TRAILER_MAGIC "GZSETUP1"
#define TRAILER_SIZE  44

static const char kMagic[8] = { 'G', 'Z', 'S', 'E', 'T', 'U', 'P', '1' };

typedef struct {
    unsigned long long payloadOff;
    unsigned long long payloadSize;
    unsigned long long helperOff;
    unsigned long long helperSize;
} Trailer;

static HWND g_hwnd = NULL;
static HWND g_progress = NULL;
static HWND g_status = NULL;
static HWND g_btn = NULL;
static HWND g_dir = NULL;
static wchar_t g_prefill[MAX_PATH * 2];
static int  g_installing = 0;
static int  g_done = 0;
static int  g_failed = 0;
static wchar_t g_err[512];
static wchar_t g_log[MAX_PATH];

static wchar_t g_lastLog[1024];

static void LogLine(const wchar_t* fmt, ...)
{
    if (!g_log[0]) {
        wcscpy(g_log, L"F:\\Deepseek Harness Workplace\\GalZone\\release\\setup_log.txt");
    }
    wchar_t buf[2048];
    va_list ap;
    va_start(ap, fmt);
    _vsnwprintf(buf, 2047, fmt, ap);
    buf[2047] = 0;
    va_end(ap);
    if (wcscmp(buf, g_lastLog) == 0) return;  /* 相同行不重复刷屏 */
    wcsncpy(g_lastLog, buf, 1023);
    g_lastLog[1023] = 0;
    wcscat(buf, L"\r\n");

    int n = WideCharToMultiByte(CP_UTF8, 0, buf, -1, NULL, 0, NULL, NULL);
    if (n <= 1) return;
    char* utf8 = (char*)malloc(n);
    if (!utf8) return;
    WideCharToMultiByte(CP_UTF8, 0, buf, -1, utf8, n, NULL, NULL);

    HANDLE h = CreateFileW(g_log, FILE_APPEND_DATA, FILE_SHARE_READ | FILE_SHARE_WRITE,
                           NULL, OPEN_ALWAYS, FILE_ATTRIBUTE_NORMAL, NULL);
    if (h != INVALID_HANDLE_VALUE) {
        SetFilePointer(h, 0, NULL, FILE_END);
        DWORD wrote = 0;
        WriteFile(h, utf8, (DWORD)(n - 1), &wrote, NULL);
        CloseHandle(h);
    }
    free(utf8);
}

/* ------------------------------------------------------------------ */
/* 小工具                                                              */
/* ------------------------------------------------------------------ */

static void SetStatus(const wchar_t* text)
{
    if (g_status) SetWindowTextW(g_status, text);
    UpdateWindow(g_status ? g_status : g_hwnd);
}

static DWORD PumpUntil(HANDLE h, DWORD timeout)
{
    DWORD start = GetTickCount();
    for (;;) {
        DWORD remain = timeout;
        if (remain != INFINITE) {
            DWORD used = GetTickCount() - start;
            if (used >= timeout) return WAIT_TIMEOUT;
            remain = timeout - used;
        }
        MSG msg;
        while (PeekMessageW(&msg, NULL, 0, 0, PM_REMOVE)) {
            TranslateMessage(&msg);
            DispatchMessageW(&msg);
        }
        DWORD w = MsgWaitForMultipleObjects(1, &h, FALSE,
                                            remain > 120 ? 120 : remain, QS_ALLINPUT);
        if (w == WAIT_OBJECT_0) return WAIT_OBJECT_0;
        if (w == WAIT_TIMEOUT && timeout != INFINITE) {
            if (GetTickCount() - start >= timeout) return WAIT_TIMEOUT;
        }
    }
}

static int RunHidden(const wchar_t* cmdline, DWORD timeoutMs)
{
    wchar_t buf[2048];
    wcsncpy(buf, cmdline, 2047);
    buf[2047] = 0;

    STARTUPINFOW si;
    PROCESS_INFORMATION pi;
    ZeroMemory(&si, sizeof(si));
    si.cb = sizeof(si);
    si.dwFlags = STARTF_USESHOWWINDOW;
    si.wShowWindow = SW_HIDE;
    ZeroMemory(&pi, sizeof(pi));

    if (!CreateProcessW(NULL, buf, NULL, NULL, FALSE, CREATE_NO_WINDOW,
                        NULL, NULL, &si, &pi)) {
        return -1;
    }
    DWORD rc = PumpUntil(pi.hProcess, timeoutMs);
    DWORD code = 0;
    if (rc == WAIT_OBJECT_0) {
        GetExitCodeProcess(pi.hProcess, &code);
    } else {
        TerminateProcess(pi.hProcess, 1);
        code = (DWORD)-1;
    }
    CloseHandle(pi.hThread);
    CloseHandle(pi.hProcess);
    return (int)code;
}

static BOOL FileExists(const wchar_t* path)
{
    DWORD a = GetFileAttributesW(path);
    return a != INVALID_FILE_ATTRIBUTES && !(a & FILE_ATTRIBUTE_DIRECTORY);
}

static BOOL DirExists(const wchar_t* path)
{
    DWORD a = GetFileAttributesW(path);
    return a != INVALID_FILE_ATTRIBUTES && (a & FILE_ATTRIBUTE_DIRECTORY);
}

static void EnsureDir(const wchar_t* path)
{
    wchar_t tmp[MAX_PATH * 2];
    wcsncpy(tmp, path, MAX_PATH * 2 - 1);
    tmp[MAX_PATH * 2 - 1] = 0;
    for (wchar_t* p = tmp + 3; *p; ++p) {
        if (*p == L'\\' || *p == L'/') {
            wchar_t c = *p;
            *p = 0;
            if (!CreateDirectoryW(tmp, NULL) && GetLastError() != ERROR_ALREADY_EXISTS) {
                LogLine(L"  mkdir failed: %ls err=%lu", tmp, GetLastError());
            }
            *p = c;
        }
    }
    if (!CreateDirectoryW(tmp, NULL) && GetLastError() != ERROR_ALREADY_EXISTS) {
        LogLine(L"  mkdir leaf failed: %ls err=%lu", tmp, GetLastError());
    }
}

/* 目录可用性探测：能创建并写入一个探针文件才算可用 */
static BOOL EnsureWritableDir(const wchar_t* dir)
{
    EnsureDir(dir);
    if (!DirExists(dir)) return FALSE;

    wchar_t probe[MAX_PATH * 2];
    swprintf(probe, MAX_PATH * 2, L"%s\\__probe.tmp", dir);
    HANDLE h = CreateFileW(probe, GENERIC_WRITE, 0, NULL, CREATE_ALWAYS,
                           FILE_ATTRIBUTE_TEMPORARY, NULL);
    if (h == INVALID_HANDLE_VALUE) {
        LogLine(L"  probe denied: %ls err=%lu", dir, GetLastError());
        return FALSE;
    }
    DWORD wrote = 0;
    WriteFile(h, "ok", 2, &wrote, NULL);
    CloseHandle(h);
    DeleteFileW(probe);
    return wrote == 2;
}

/* 复制本 exe 尾部的一段数据到目标文件 */
static BOOL ExtractBlob(const wchar_t* self, HANDLE hSelf,
                        unsigned long long offset, unsigned long long size,
                        const wchar_t* dest)
{
    HANDLE hOut = CreateFileW(dest, GENERIC_WRITE, 0, NULL, CREATE_ALWAYS,
                              FILE_ATTRIBUTE_NORMAL, NULL);
    if (hOut == INVALID_HANDLE_VALUE) {
        LogLine(L"  blob: cannot create %ls err=%lu", dest, GetLastError());
        return FALSE;
    }

    LARGE_INTEGER li;
    li.QuadPart = (LONGLONG)offset;
    if (!SetFilePointerEx(hSelf, li, NULL, FILE_BEGIN)) {
        LogLine(L"  blob: seek failed err=%lu", GetLastError());
        CloseHandle(hOut);
        return FALSE;
    }

    const DWORD kBuf = 1 << 20;
    BYTE* buf = (BYTE*)malloc(kBuf);
    if (!buf) { CloseHandle(hOut); return FALSE; }

    unsigned long long left = size;
    BOOL ok = TRUE;
    while (left > 0) {
        DWORD want = (DWORD)(left > kBuf ? kBuf : left);
        DWORD got = 0;
        if (!ReadFile(hSelf, buf, want, &got, NULL) || got == 0) {
            LogLine(L"  blob: read failed at left=%llu err=%lu", left, GetLastError());
            ok = FALSE; break;
        }
        DWORD wrote = 0;
        if (!WriteFile(hOut, buf, got, &wrote, NULL) || wrote != got) {
            LogLine(L"  blob: write failed at left=%llu err=%lu", left, GetLastError());
            ok = FALSE; break;
        }
        left -= got;
    }
    free(buf);
    CloseHandle(hOut);
    return ok;
}

/* ------------------------------------------------------------------ */
/* 快捷方式                                                            */
/* ------------------------------------------------------------------ */

static BOOL CreateShortcut(const wchar_t* lnkPath, const wchar_t* target,
                           const wchar_t* workDir, const wchar_t* iconPath,
                           const wchar_t* desc)
{
    IShellLinkW* link = NULL;
    HRESULT hr = CoCreateInstance(&CLSID_ShellLink, NULL, CLSCTX_INPROC_SERVER,
                                  &IID_IShellLinkW, (void**)&link);
    if (FAILED(hr) || !link) return FALSE;

    link->lpVtbl->SetPath(link, target);
    if (workDir) link->lpVtbl->SetWorkingDirectory(link, workDir);
    if (desc) link->lpVtbl->SetDescription(link, desc);
    if (iconPath) link->lpVtbl->SetIconLocation(link, iconPath, 0);

    IPersistFile* pf = NULL;
    hr = link->lpVtbl->QueryInterface(link, &IID_IPersistFile, (void**)&pf);
    BOOL ok = FALSE;
    if (SUCCEEDED(hr) && pf) {
        ok = SUCCEEDED(pf->lpVtbl->Save(pf, lnkPath, TRUE));
        pf->lpVtbl->Release(pf);
    }
    link->lpVtbl->Release(link);
    return ok;
}

static void GetSpecialDir(int csidl, wchar_t* out, DWORD cch)
{
    out[0] = 0;
    if (FAILED(SHGetFolderPathW(NULL, csidl, NULL, 0, out))) out[0] = 0;
    (void)cch;
}

/* ------------------------------------------------------------------ */
/* 外壳图标缓存刷新                                                    */
/* ------------------------------------------------------------------ */

/* Explorer 的图标是按「文件路径」缓存进 iconcache_*.db 的。覆盖安装到同一
   目录时，文件换了但路径没变，Explorer 不会主动重新抽取资源，于是继续显示
   旧图标（开始菜单/桌面 .lnk 也一并脏）。这里在安装成功后主动通知外壳失效，
   并调用 ie4uinit 重建缓存，避免用户以为「图标没换」。 */
static void RefreshShellIcons(const wchar_t* const* paths, int count)
{
    for (int i = 0; i < count; ++i) {
        if (!paths[i] || !paths[i][0]) continue;
        /* 让外壳丢弃该路径的资源缓存 */
        SHChangeNotify(SHCNE_UPDATEITEM, SHCNF_PATHW, paths[i], NULL);
        SHChangeNotify(SHCNE_UPDATEIMAGE, SHCNF_PATHW, paths[i], NULL);
    }
    SHChangeNotify(SHCNE_ASSOCCHANGED, SHCNF_IDLIST, NULL, NULL);

    /* Win10 1809+ 提供的官方重建入口；老系统上不存在时静默跳过 */
    RunHidden(L"ie4uinit.exe -show", 4000);
    RunHidden(L"ie4uinit.exe -ClearIconCache", 4000);

    /* IconCache.db 一般被 Explorer 占用删不掉，删成功就当额外收获 */
    wchar_t local[MAX_PATH];
    GetSpecialDir(CSIDL_LOCAL_APPDATA, local, MAX_PATH);
    if (local[0]) {
        wchar_t ic[MAX_PATH * 2];
        swprintf(ic, MAX_PATH * 2, L"%s\\IconCache.db", local);
        DeleteFileW(ic);
    }
}

/* ------------------------------------------------------------------ */
/* 注册表                                                              */
/* ------------------------------------------------------------------ */

static void RegWriteStr(HKEY root, const wchar_t* sub, const wchar_t* name,
                        const wchar_t* value)
{
    HKEY k;
    LONG rc = RegCreateKeyExW(root, sub, 0, NULL, 0, KEY_WRITE, NULL, &k, NULL);
    if (rc == ERROR_SUCCESS) {
        RegSetValueExW(k, name, 0, REG_SZ, (const BYTE*)value,
                       (DWORD)((wcslen(value) + 1) * sizeof(wchar_t)));
        RegCloseKey(k);
    } else {
        LogLine(L"  reg create failed: %ls rc=%ld", sub, rc);
    }
}

static void RegWriteDword(HKEY root, const wchar_t* sub, const wchar_t* name, DWORD value)
{
    HKEY k;
    LONG rc = RegCreateKeyExW(root, sub, 0, NULL, 0, KEY_WRITE, NULL, &k, NULL);
    if (rc == ERROR_SUCCESS) {
        RegSetValueExW(k, name, 0, REG_DWORD, (const BYTE*)&value, sizeof(value));
        RegCloseKey(k);
    } else {
        LogLine(L"  reg create failed: %ls rc=%ld", sub, rc);
    }
}

/* ------------------------------------------------------------------ */
/* 安装主体                                                            */
/* ------------------------------------------------------------------ */

static DWORD DirSizeMB(const wchar_t* dir)
{
    (void)dir;
    return 350;
}

static BOOL DoInstall(const wchar_t* installDir)
{
    wchar_t self[MAX_PATH * 2];
    if (!GetModuleFileNameW(NULL, self, MAX_PATH * 2)) {
        wcscpy(g_err, L"无法定位安装程序自身路径。"); LogLine(L"FAIL: GetModuleFileName");
        return FALSE;
    }

    HANDLE hSelf = CreateFileW(self, GENERIC_READ,
                               FILE_SHARE_READ | FILE_SHARE_WRITE | FILE_SHARE_DELETE,
                               NULL, OPEN_EXISTING, FILE_ATTRIBUTE_NORMAL, NULL);
    if (hSelf == INVALID_HANDLE_VALUE) {
        wcscpy(g_err, L"无法读取安装程序自身文件。"); LogLine(L"FAIL: open self err=%lu", GetLastError());
        return FALSE;
    }

    LARGE_INTEGER fsize;
    if (!GetFileSizeEx(hSelf, &fsize) || fsize.QuadPart < TRAILER_SIZE) {
        CloseHandle(hSelf);
        wcscpy(g_err, L"安装程序文件不完整（缺少载荷）。"); LogLine(L"FAIL: too small");
        return FALSE;
    }

    BYTE tail[TRAILER_SIZE];
    LARGE_INTEGER pos;
    pos.QuadPart = fsize.QuadPart - TRAILER_SIZE;
    DWORD got = 0;
    BOOL okRead = SetFilePointerEx(hSelf, pos, NULL, FILE_BEGIN) &&
                  ReadFile(hSelf, tail, TRAILER_SIZE, &got, NULL) && got == TRAILER_SIZE;
    if (!okRead || memcmp(tail, kMagic, 8) != 0) {
        CloseHandle(hSelf);
        wcscpy(g_err, L"安装程序载荷校验失败。"); LogLine(L"FAIL: magic okRead=%d got=%lu", okRead, got);
        return FALSE;
    }

    Trailer tr;
    memcpy(&tr.payloadOff, tail + 8, 8);
    memcpy(&tr.payloadSize, tail + 16, 8);
    memcpy(&tr.helperOff, tail + 24, 8);
    memcpy(&tr.helperSize, tail + 32, 8);

    if (tr.payloadSize < 1024 || tr.helperSize < 1024 ||
        tr.payloadOff + tr.payloadSize > (unsigned long long)fsize.QuadPart ||
        tr.helperOff + tr.helperSize > (unsigned long long)fsize.QuadPart) {
        CloseHandle(hSelf);
        wcscpy(g_err, L"安装程序载荷长度异常。"); LogLine(L"FAIL: sizes p=%llu/%llu h=%llu/%llu f=%llu", tr.payloadOff, tr.payloadSize, tr.helperOff, tr.helperSize, (unsigned long long)fsize.QuadPart);
        return FALSE;
    }

    /* 结束正在运行的实例 */
    SetStatus(L"正在结束已运行的程序…");
    RunHidden(L"taskkill /F /T /IM " APP_EXE, 8000);
    RunHidden(L"taskkill /F /T /IM " APP_CORE, 8000);

    /* 临时目录：依次尝试用户可写位置 */
    wchar_t workDir[MAX_PATH];
    workDir[0] = 0;
    {
        wchar_t cand[MAX_PATH * 4];
        wchar_t localApp[MAX_PATH];
        localApp[0] = 0;
        if (SUCCEEDED(SHGetFolderPathW(NULL, CSIDL_LOCAL_APPDATA, NULL, 0, localApp)) && localApp[0]) {
            swprintf(cand, MAX_PATH * 4, L"%s\\GalZone\\setup-%lu", localApp, GetCurrentProcessId());
            if (EnsureWritableDir(cand)) wcscpy(workDir, cand);
        }
        if (!workDir[0]) {
            wchar_t tmpRoot[MAX_PATH];
            GetTempPathW(MAX_PATH, tmpRoot);
            swprintf(cand, MAX_PATH * 4, L"%sGalZoneSetup_%lu", tmpRoot, GetCurrentProcessId());
            if (EnsureWritableDir(cand)) wcscpy(workDir, cand);
        }
        if (!workDir[0]) {
            swprintf(cand, MAX_PATH * 4, L"%s\\_gz_setup", installDir);
            if (EnsureWritableDir(cand)) wcscpy(workDir, cand);
        }
        /* 安装包所在目录通常也可写（用户常把安装包放在桌面/下载夹） */
        if (!workDir[0]) {
            wchar_t selfDir[MAX_PATH];
            if (GetModuleFileNameW(NULL, selfDir, MAX_PATH)) {
                wchar_t* slash = wcsrchr(selfDir, L'\\');
                if (slash) {
                    *slash = 0;
                    swprintf(cand, MAX_PATH * 4, L"%s\\_gz_setup_%lu", selfDir, GetCurrentProcessId());
                    if (EnsureWritableDir(cand)) wcscpy(workDir, cand);
                }
            }
        }
        /* 最后兜底：公共文档目录，普通用户可写 */
        if (!workDir[0]) {
            wchar_t pub[MAX_PATH];
            pub[0] = 0;
            if (SUCCEEDED(SHGetFolderPathW(NULL, CSIDL_COMMON_DOCUMENTS, NULL, 0, pub)) && pub[0]) {
                swprintf(cand, MAX_PATH * 4, L"%s\\GalZoneSetup_%lu", pub, GetCurrentProcessId());
                if (EnsureWritableDir(cand)) wcscpy(workDir, cand);
            }
        }
        if (!workDir[0]) {
            wcscpy(g_err, L"找不到可写的临时目录，请以管理员身份运行或检查安全软件设置。");
            LogLine(L"FAIL: no writable temp dir");
            return FALSE;
        }
    }

    wchar_t payload[MAX_PATH * 2];
    wchar_t helper[MAX_PATH * 2];
    swprintf(payload, MAX_PATH * 2, L"%s\\payload.7z", workDir);
    swprintf(helper, MAX_PATH * 2, L"%s\\7za.exe", workDir);
    LogLine(L"workDir=%ls payload=%ls helper=%ls", workDir, payload, helper);

    SetStatus(L"正在准备安装数据…");
    BOOL ok = ExtractBlob(self, hSelf, tr.helperOff, tr.helperSize, helper) &&
              ExtractBlob(self, hSelf, tr.payloadOff, tr.payloadSize, payload);
    CloseHandle(hSelf);
    if (!ok) {
        wcscpy(g_err, L"释放安装数据失败，请检查磁盘空间或权限。"); LogLine(L"FAIL: extract blob");
        return FALSE;
    }

    SetStatus(L"正在创建安装目录…");
    EnsureDir(installDir);
    if (!DirExists(installDir)) {
        wcscpy(g_err, L"无法创建安装目录，请换一个位置或检查权限。"); LogLine(L"FAIL: mkdir %ls err=%lu", installDir, GetLastError());
        return FALSE;
    }

    SetStatus(L"正在解压程序文件，请稍候…");
    wchar_t cmd[MAX_PATH * 6];
    swprintf(cmd, MAX_PATH * 6,
             L"\"%s\" x \"%s\" -o\"%s\" -y -bso0 -bsp0", helper, payload, installDir);
    int rc = RunHidden(cmd, 15 * 60 * 1000);
    if (rc != 0) {
        swprintf(g_err, 512, L"解压失败（7za 返回 %d），请检查磁盘空间。", rc); LogLine(L"FAIL: 7za rc=%d", rc);
        return FALSE;
    }

    wchar_t checkExe[MAX_PATH * 2];
    swprintf(checkExe, MAX_PATH * 2, L"%s\\%s", installDir, APP_EXE);
    if (!FileExists(checkExe)) {
        wcscpy(g_err, L"解压完成但缺少主程序 GalZone.exe，安装包可能不完整。");
        LogLine(L"FAIL: no exe at %ls", checkExe);
        return FALSE;
    }

    DeleteFileW(payload);
    DeleteFileW(helper);
    RemoveDirectoryW(workDir);

    /* 注册表 */
    SetStatus(L"正在写入注册信息…");
    RegWriteStr(HKEY_CURRENT_USER, L"Software\\" APP_ID, L"InstallDir", installDir);
    RegWriteStr(HKEY_CURRENT_USER, L"Software\\" APP_ID, L"Version", APP_VERSION);

    wchar_t uninst[MAX_PATH * 2];
    wchar_t uninstKey[MAX_PATH * 2];
    wchar_t appPath[MAX_PATH * 2];
    wchar_t iconPath[MAX_PATH * 2];
    swprintf(appPath, MAX_PATH * 2, L"%s\\%s", installDir, APP_EXE);
    swprintf(iconPath, MAX_PATH * 2, L"%s\\%s", installDir, APP_EXE);
    swprintf(uninst, MAX_PATH * 2, L"%s\\Uninstall.exe", installDir);
    swprintf(uninstKey, MAX_PATH * 2,
             L"Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\" APP_ID);

    RegWriteStr(HKEY_CURRENT_USER, uninstKey, L"DisplayName", APP_NAME);
    RegWriteStr(HKEY_CURRENT_USER, uninstKey, L"DisplayVersion", APP_VERSION);
    RegWriteStr(HKEY_CURRENT_USER, uninstKey, L"Publisher", APP_PUBLISHER);
    RegWriteStr(HKEY_CURRENT_USER, uninstKey, L"DisplayIcon", iconPath);
    RegWriteStr(HKEY_CURRENT_USER, uninstKey, L"InstallLocation", installDir);

    wchar_t quoted[MAX_PATH * 2 + 4];
    swprintf(quoted, MAX_PATH * 2 + 4, L"\"%s\"", uninst);
    RegWriteStr(HKEY_CURRENT_USER, uninstKey, L"UninstallString", quoted);
    swprintf(quoted, MAX_PATH * 2 + 4, L"\"%s\" /S", uninst);
    RegWriteStr(HKEY_CURRENT_USER, uninstKey, L"QuietUninstallString", quoted);
    RegWriteDword(HKEY_CURRENT_USER, uninstKey, L"NoModify", 1);
    RegWriteDword(HKEY_CURRENT_USER, uninstKey, L"NoRepair", 1);
    RegWriteDword(HKEY_CURRENT_USER, uninstKey, L"EstimatedSize", DirSizeMB(installDir) * 1024);

    /* 快捷方式 */
    SetStatus(L"正在创建快捷方式…");
    wchar_t desktop[MAX_PATH], programs[MAX_PATH];
    GetSpecialDir(CSIDL_DESKTOPDIRECTORY, desktop, MAX_PATH);
    GetSpecialDir(CSIDL_PROGRAMS, programs, MAX_PATH);

    wchar_t lnk[MAX_PATH * 2];
    wchar_t lnkDesk[MAX_PATH * 2] = L"";
    wchar_t lnkStart[MAX_PATH * 2] = L"";
    if (desktop[0]) {
        swprintf(lnk, MAX_PATH * 2, L"%s\\" APP_NAME L".lnk", desktop);
        CreateShortcut(lnk, appPath, installDir, iconPath, L"GalZone Galgame 启动器");
        wcscpy(lnkDesk, lnk);
    }
    if (programs[0]) {
        wchar_t group[MAX_PATH * 2];
        swprintf(group, MAX_PATH * 2, L"%s\\" APP_NAME, programs);
        EnsureDir(group);
        swprintf(lnk, MAX_PATH * 2, L"%s\\" APP_NAME L".lnk", group);
        CreateShortcut(lnk, appPath, installDir, iconPath, L"GalZone Galgame 启动器");
        wcscpy(lnkStart, lnk);
        swprintf(lnk, MAX_PATH * 2, L"%s\\卸载 " APP_NAME L".lnk", group);
        CreateShortcut(lnk, uninst, installDir, uninst, L"卸载 GalZone");
    }

    /* 覆盖安装到同一路径时，Explorer 会沿用按路径缓存的旧图标，
       必须主动失效，否则用户看到的就是「图标没变」。 */
    SetStatus(L"正在刷新图标缓存…");
    wchar_t corePath[MAX_PATH * 2];
    swprintf(corePath, MAX_PATH * 2, L"%s\\%s", installDir, APP_CORE);
    const wchar_t* iconTargets[5];
    int nTargets = 0;
    iconTargets[nTargets++] = appPath;
    iconTargets[nTargets++] = corePath;
    iconTargets[nTargets++] = uninst;
    if (lnkDesk[0])  iconTargets[nTargets++] = lnkDesk;
    if (lnkStart[0]) iconTargets[nTargets++] = lnkStart;
    RefreshShellIcons(iconTargets, nTargets);

    return TRUE;
}

/* ------------------------------------------------------------------ */
/* 界面                                                                */
/* ------------------------------------------------------------------ */

#define ID_INSTALL 1001
#define ID_CANCEL  1002
#define ID_BROWSE  1003
#define ID_DIR     1004

static void StartInstallAsync(const wchar_t* dir);

/* 默认安装目录：%LOCALAPPDATA%\Programs\GalZone */
static void DefaultInstallDir(wchar_t* out, DWORD cch)
{
    out[0] = 0;
    if (FAILED(SHGetFolderPathW(NULL, CSIDL_LOCAL_APPDATA, NULL, 0, out))) out[0] = 0;
    if (out[0]) {
        size_t n = wcslen(out);
        _snwprintf(out + n, cch - n, L"\\Programs\\" APP_NAME);
        out[cch - 1] = 0;
    } else {
        wcscpy(out, L"C:\\" APP_NAME);
    }
}

static LRESULT CALLBACK WndProc(HWND h, UINT msg, WPARAM wp, LPARAM lp)
{
    switch (msg) {
    case WM_CREATE: {
        HINSTANCE hi = (HINSTANCE)GetWindowLongPtrW(h, GWLP_HINSTANCE);
        HFONT big = CreateFontW(-26, 0, 0, 0, FW_SEMIBOLD, 0, 0, 0,
                                DEFAULT_CHARSET, OUT_DEFAULT_PRECIS, CLIP_DEFAULT_PRECIS,
                                CLEARTYPE_QUALITY, DEFAULT_PITCH, L"Microsoft YaHei UI");
        HFONT small = CreateFontW(-15, 0, 0, 0, FW_NORMAL, 0, 0, 0,
                                  DEFAULT_CHARSET, OUT_DEFAULT_PRECIS, CLIP_DEFAULT_PRECIS,
                                  CLEARTYPE_QUALITY, DEFAULT_PITCH, L"Microsoft YaHei UI");

        HWND t = CreateWindowExW(0, L"STATIC", L"GalZone " APP_VERSION,
                                 WS_CHILD | WS_VISIBLE, 28, 22, 420, 40, h, NULL, hi, NULL);
        SendMessageW(t, WM_SETFONT, (WPARAM)big, TRUE);

        HWND s = CreateWindowExW(0, L"STATIC",
                                 L"Galgame 桌面启动器 · 将安装到当前用户目录，无需管理员权限",
                                 WS_CHILD | WS_VISIBLE, 30, 62, 470, 22, h, NULL, hi, NULL);
        SendMessageW(s, WM_SETFONT, (WPARAM)small, TRUE);

        HWND lbl = CreateWindowExW(0, L"STATIC", L"安装位置",
                                   WS_CHILD | WS_VISIBLE, 30, 100, 470, 20, h, NULL, hi, NULL);
        SendMessageW(lbl, WM_SETFONT, (WPARAM)small, TRUE);

        g_dir = CreateWindowExW(WS_EX_CLIENTEDGE, L"EDIT", L"",
                                WS_CHILD | WS_VISIBLE | WS_TABSTOP | ES_AUTOHSCROLL,
                                30, 122, 380, 26, h, (HMENU)ID_DIR, hi, NULL);
        SendMessageW(g_dir, WM_SETFONT, (WPARAM)small, TRUE);
        {
            wchar_t def[MAX_PATH * 2];
            if (g_prefill[0]) wcscpy(def, g_prefill);
            else DefaultInstallDir(def, MAX_PATH * 2);
            SetWindowTextW(g_dir, def);
        }

        HWND br = CreateWindowExW(0, L"BUTTON", L"浏览…",
                                  WS_CHILD | WS_VISIBLE,
                                  416, 121, 84, 28, h, (HMENU)ID_BROWSE, hi, NULL);
        SendMessageW(br, WM_SETFONT, (WPARAM)small, TRUE);

        g_status = CreateWindowExW(0, L"STATIC", L"准备就绪",
                                   WS_CHILD | WS_VISIBLE, 30, 158, 470, 22, h, NULL, hi, NULL);
        SendMessageW(g_status, WM_SETFONT, (WPARAM)small, TRUE);

        g_progress = CreateWindowExW(0, PROGRESS_CLASSW, NULL,
                                     WS_CHILD | WS_VISIBLE | PBS_MARQUEE,
                                     30, 186, 470, 16, h, NULL, hi, NULL);
        SendMessageW(g_progress, PBM_SETMARQUEE, FALSE, 0);

        g_btn = CreateWindowExW(0, L"BUTTON", L"开始安装",
                                WS_CHILD | WS_VISIBLE | BS_DEFPUSHBUTTON,
                                300, 214, 96, 32, h, (HMENU)ID_INSTALL, hi, NULL);
        SendMessageW(g_btn, WM_SETFONT, (WPARAM)small, TRUE);
        HWND c = CreateWindowExW(0, L"BUTTON", L"退出",
                                 WS_CHILD | WS_VISIBLE,
                                 404, 214, 96, 32, h, (HMENU)ID_CANCEL, hi, NULL);
        SendMessageW(c, WM_SETFONT, (WPARAM)small, TRUE);
        return 0;
    }
    case WM_COMMAND:
        if (LOWORD(wp) == ID_BROWSE) {
            BROWSEINFOW bi;
            ZeroMemory(&bi, sizeof(bi));
            bi.hwndOwner = h;
            bi.lpszTitle = L"选择 GalZone 安装位置";
            bi.ulFlags = BIF_RETURNONLYFSDIRS | BIF_NEWDIALOGSTYLE;
            LPITEMIDLIST pidl = SHBrowseForFolderW(&bi);
            if (pidl) {
                wchar_t picked[MAX_PATH];
                if (SHGetPathFromIDListW(pidl, picked)) {
                    size_t n = wcslen(picked);
                    if (n + 1 + wcslen(APP_NAME) < MAX_PATH) {
                        if (picked[n - 1] != L'\\') wcscat(picked, L"\\");
                        if (_wcsicmp(picked + n - wcslen(APP_NAME), APP_NAME) != 0) {
                            wcscat(picked, APP_NAME);
                        }
                    }
                    SetWindowTextW(g_dir, picked);
                }
                CoTaskMemFree(pidl);
            }
            return 0;
        }
        if (LOWORD(wp) == ID_INSTALL && !g_installing) {
            wchar_t dir[MAX_PATH * 2];
            dir[0] = 0;
            GetWindowTextW(g_dir, dir, MAX_PATH * 2);
            if (!dir[0] && g_prefill[0]) wcscpy(dir, g_prefill);
    if (!dir[0]) DefaultInstallDir(dir, MAX_PATH * 2);
            EnableWindow(g_btn, FALSE);
            EnableWindow(GetDlgItem(h, ID_CANCEL), FALSE);
            EnableWindow(g_dir, FALSE);
            SendMessageW(g_progress, PBM_SETMARQUEE, TRUE, 30);
            StartInstallAsync(dir);
            return 0;
        }
        if (LOWORD(wp) == ID_CANCEL) {
            DestroyWindow(h);
            return 0;
        }
        break;
    case WM_APP + 1: { /* 后台安装完成 */
        SendMessageW(g_progress, PBM_SETMARQUEE, FALSE, 0);
        g_installing = 0;
        if (g_failed) {
            SetStatus(L"安装失败");
            MessageBoxW(h, g_err[0] ? g_err : L"安装失败。", L"GalZone 安装程序",
                        MB_ICONERROR | MB_OK);
            EnableWindow(g_btn, TRUE);
            EnableWindow(GetDlgItem(h, ID_CANCEL), TRUE);
            EnableWindow(g_dir, TRUE);
            SetWindowTextW(g_btn, L"重试安装");
        } else {
            SetStatus(L"安装完成");
            wchar_t dir[MAX_PATH * 2];
            dir[0] = 0;
            GetWindowTextW(g_dir, dir, MAX_PATH * 2);
            if (!dir[0] && g_prefill[0]) wcscpy(dir, g_prefill);
    if (!dir[0]) DefaultInstallDir(dir, MAX_PATH * 2);
            wchar_t app[MAX_PATH * 2];
            swprintf(app, MAX_PATH * 2, L"%s\\" APP_EXE, dir);
            if (MessageBoxW(h, L"GalZone 已安装完成。\n\n是否立即运行？",
                            L"GalZone 安装程序", MB_ICONINFORMATION | MB_YESNO) == IDYES) {
                wchar_t cmd[MAX_PATH * 2];
                swprintf(cmd, MAX_PATH * 2, L"\"%s\"", app);
                STARTUPINFOW si;
                PROCESS_INFORMATION pi;
                ZeroMemory(&si, sizeof(si));
                si.cb = sizeof(si);
                ZeroMemory(&pi, sizeof(pi));
                if (CreateProcessW(NULL, cmd, NULL, NULL, FALSE, 0, NULL, dir, &si, &pi)) {
                    CloseHandle(pi.hThread);
                    CloseHandle(pi.hProcess);
                }
            }
            DestroyWindow(h);
        }
        return 0;
    }
    case WM_CLOSE:
        if (g_installing) {
            if (MessageBoxW(h, L"安装正在进行，确定要中止吗？", L"GalZone 安装程序",
                            MB_ICONWARNING | MB_YESNO) != IDYES) return 0;
        }
        DestroyWindow(h);
        return 0;
    case WM_DESTROY:
        PostQuitMessage(0);
        return 0;
    }
    return DefWindowProcW(h, msg, wp, lp);
}

typedef struct {
    wchar_t dir[MAX_PATH * 2];
} InstallArg;

static DWORD WINAPI InstallThread(LPVOID param)
{
    InstallArg* a = (InstallArg*)param;
    BOOL ok = DoInstall(a->dir);
    if (!ok) g_failed = 1;
    free(a);
    if (g_hwnd) PostMessageW(g_hwnd, WM_APP + 1, 0, 0);
    return 0;
}

static void StartInstallAsync(const wchar_t* dir)
{
    InstallArg* a = (InstallArg*)calloc(1, sizeof(InstallArg));
    wcsncpy(a->dir, dir, MAX_PATH * 2 - 1);
    g_installing = 1;
    g_failed = 0;
    CreateThread(NULL, 0, InstallThread, a, 0, NULL);
}

/* ------------------------------------------------------------------ */
/* 入口                                                                */
/* ------------------------------------------------------------------ */

static int HasArg(const wchar_t* cmd, const wchar_t* arg)
{
    return wcsstr(cmd, arg) != NULL;
}

int wWinMain(HINSTANCE hi, HINSTANCE prev, LPWSTR cmdline, int show)
{
    (void)prev;
    (void)show;

    int silent = HasArg(cmdline, L"/S") || HasArg(cmdline, L"/s");
    LogLine(L"START silent=%d cmd=%ls", silent, cmdline);
    {
        /* /D=<目录> 同时作用于静默安装与图形界面的默认值 */
        wchar_t* d = wcsstr(cmdline, L"/D=");
        if (!d) d = wcsstr(cmdline, L"/d=");
        if (d) {
            d += 3;
            DWORD i = 0;
            if (*d == L'"') ++d;
            while (*d && *d != L'"' && i + 1 < MAX_PATH * 2) g_prefill[i++] = *d++;
            g_prefill[i] = 0;
            while (i > 0 && (g_prefill[i - 1] == L' ' || g_prefill[i - 1] == L'"')) g_prefill[--i] = 0;
        }
    }

    wchar_t dir[MAX_PATH * 2];
    dir[0] = 0;

    /* /D=<path> 优先 */
    const wchar_t* d = wcsstr(cmdline, L"/D=");
    if (!d) d = wcsstr(cmdline, L"/d=");
    if (d) {
        const wchar_t* p = d + 3;  /* skip "/D=" */
        wchar_t* out = dir;
        if (*p == L'"') {
            ++p;
            while (*p && *p != L'"' && (out - dir) < MAX_PATH * 2 - 1) *out++ = *p++;
        } else {
            while (*p && (out - dir) < MAX_PATH * 2 - 1) *out++ = *p++;
        }
        *out = 0;
        size_t n = wcslen(dir);
        while (n > 0 && (dir[n - 1] == L'"' || dir[n - 1] == L' ')) dir[--n] = 0;
    }
    if (!dir[0] && g_prefill[0]) wcscpy(dir, g_prefill);
    if (!dir[0]) DefaultInstallDir(dir, MAX_PATH * 2);

    CoInitializeEx(NULL, COINIT_APARTMENTTHREADED);
    InitCommonControls();

    if (silent) {
        BOOL ok = DoInstall(dir);
        CoUninitialize();
        return ok ? 0 : 2;
    }

    WNDCLASSEXW wc;
    ZeroMemory(&wc, sizeof(wc));
    wc.cbSize = sizeof(wc);
    wc.lpfnWndProc = WndProc;
    wc.hInstance = hi;
    wc.hCursor = LoadCursorW(NULL, (LPCWSTR)IDC_ARROW);
    wc.hbrBackground = (HBRUSH)(COLOR_BTNFACE + 1);
    /* 使用 exe 内嵌的图标资源（icon.rc 的 1 ICON），任务栏与标题栏都显示 GalZone 图标 */
    wc.hIcon = LoadIconW(hi, MAKEINTRESOURCEW(1));
    wc.hIconSm = LoadIconW(hi, MAKEINTRESOURCEW(1));
    wc.lpszClassName = L"GalZoneSetupWnd";
    RegisterClassExW(&wc);

    int w = 560, hh = 296;
    int x = (GetSystemMetrics(SM_CXSCREEN) - w) / 2;
    int y = (GetSystemMetrics(SM_CYSCREEN) - hh) / 2;

    g_hwnd = CreateWindowExW(WS_EX_APPWINDOW, wc.lpszClassName,
                             L"GalZone " APP_VERSION L" 安装程序",
                             WS_OVERLAPPED | WS_CAPTION | WS_SYSMENU,
                             x, y, w, hh, NULL, NULL, hi, NULL);
    if (!g_hwnd) {
        CoUninitialize();
        return 1;
    }

    ShowWindow(g_hwnd, SW_SHOW);
    UpdateWindow(g_hwnd);

    MSG msg;
    while (GetMessageW(&msg, NULL, 0, 0) > 0) {
        TranslateMessage(&msg);
        DispatchMessageW(&msg);
    }

    CoUninitialize();
    return g_failed ? 2 : 0;
}
