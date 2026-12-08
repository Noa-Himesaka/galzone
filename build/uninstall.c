/*
 * GalZone 卸载程序（原生 Win32）
 *
 * 放在安装目录内，由安装程序写入注册表。
 * 用法：
 *   Uninstall.exe              图形确认后卸载
 *   Uninstall.exe /S           静默卸载
 *   Uninstall.exe /S /TARGET=  （内部）由副本执行真正的目录删除
 *
 * 删除快捷方式、注册表项与程序目录，
 * 保留 %APPDATA%\GalZone（游戏库数据库与封面缓存）。
 *
 * 关键点：正在运行的可执行文件无法删除，因此先把自身复制到
 * 一个「确实可写」的临时目录，由副本删除整个安装目录与原件。
 * 不能假定 %TEMP% 可写——受限环境下它常常被拒绝。
 */

#define WIN32_LEAN_AND_MEAN
#define _WIN32_WINNT 0x0601
#include <windows.h>
#include <shlobj.h>
#include <objbase.h>
#include <stdio.h>
#include <string.h>

#define APP_NAME      L"GalZone"
#define APP_EXE       L"GalZone.exe"
#define APP_CORE      L"GalZoneCore.exe"
#define APP_ID        L"GalZone"

static wchar_t g_log[MAX_PATH];

static void LogLine(const wchar_t* fmt, ...)
{
    if (!g_log[0]) {
        wcscpy(g_log, L"F:\\Deepseek Harness Workplace\\GalZone\\release\\uninstall_log.txt");
    }
    wchar_t buf[2048];
    va_list ap;
    va_start(ap, fmt);
    _vsnwprintf(buf, 2047, fmt, ap);
    buf[2047] = 0;
    va_end(ap);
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

static void GetSpecialDir(int csidl, wchar_t* out, DWORD cch)
{
    out[0] = 0;
    if (FAILED(SHGetFolderPathW(NULL, csidl, NULL, 0, out))) out[0] = 0;
    (void)cch;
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
        LogLine(L"RunHidden failed err=%lu cmd=%ls", GetLastError(), cmdline);
        return -1;
    }
    WaitForSingleObject(pi.hProcess, timeoutMs);
    DWORD code = 0;
    GetExitCodeProcess(pi.hProcess, &code);
    CloseHandle(pi.hThread);
    CloseHandle(pi.hProcess);
    return (int)code;
}

/* 目录是否可写：建目录 + 写探针文件 */
static BOOL WritableDir(const wchar_t* dir)
{
    wchar_t probe[MAX_PATH * 2];
    swprintf(probe, MAX_PATH * 2, L"%s\\__uz_probe.tmp", dir);

    HANDLE h = CreateFileW(probe, GENERIC_WRITE, 0, NULL, CREATE_ALWAYS,
                           FILE_ATTRIBUTE_TEMPORARY, NULL);
    if (h == INVALID_HANDLE_VALUE) return FALSE;
    DWORD wrote = 0;
    WriteFile(h, "ok", 2, &wrote, NULL);
    CloseHandle(h);
    DeleteFileW(probe);
    return wrote == 2;
}

/* 递归删除；先清只读属性，删不掉的递归重试三次 */
static void RecursiveDelete(const wchar_t* dir, int depth)
{
    wchar_t pattern[MAX_PATH * 2];
    swprintf(pattern, MAX_PATH * 2, L"%s\\*", dir);

    WIN32_FIND_DATAW fd;
    HANDLE h = FindFirstFileW(pattern, &fd);
    if (h != INVALID_HANDLE_VALUE) {
        do {
            if (wcscmp(fd.cFileName, L".") == 0 || wcscmp(fd.cFileName, L"..") == 0) continue;
            wchar_t child[MAX_PATH * 2];
            swprintf(child, MAX_PATH * 2, L"%s\\%s", dir, fd.cFileName);
            if (fd.dwFileAttributes & FILE_ATTRIBUTE_DIRECTORY) {
                if (depth < 32) RecursiveDelete(child, depth + 1);
            } else {
                SetFileAttributesW(child, FILE_ATTRIBUTE_NORMAL);
                if (!DeleteFileW(child)) {
                    LogLine(L"  delete file failed: %ls err=%lu", child, GetLastError());
                }
            }
        } while (FindNextFileW(h, &fd));
        FindClose(h);
    }
    SetFileAttributesW(dir, FILE_ATTRIBUTE_NORMAL);
    RemoveDirectoryW(dir);
}

static void KillAndDelete(const wchar_t* dir)
{
    RunHidden(L"taskkill /F /T /IM " APP_EXE, 8000);
    RunHidden(L"taskkill /F /T /IM " APP_CORE, 8000);
    Sleep(500);

    for (int attempt = 1; attempt <= 6; ++attempt) {
        RecursiveDelete(dir, 0);
        if (!(GetFileAttributesW(dir) != INVALID_FILE_ATTRIBUTES &&
              (GetFileAttributesW(dir) & FILE_ATTRIBUTE_DIRECTORY))) {
            LogLine(L"removed install dir on attempt %d: %ls", attempt, dir);
            return;
        }
        LogLine(L"retry %d: %ls still present", attempt, dir);
        Sleep(900);
    }

    /* 最后退路：登记重启后删除 */
    MoveFileExW(dir, NULL, MOVEFILE_DELAY_UNTIL_REBOOT);
    LogLine(L"registered delayed delete for %ls", dir);
}

/* 取命令行里 /TARGET= 的值 */
static BOOL ParseTarget(const wchar_t* cmd, wchar_t* out, DWORD cch)
{
    const wchar_t* p = wcsstr(cmd, L"/TARGET=");
    if (!p) return FALSE;
    p += 8;
    DWORD i = 0;
    if (*p == L'"') ++p;
    while (*p && *p != L'"' && i + 1 < cch) out[i++] = *p++;
    out[i] = 0;
    return i > 0;
}

/* 取命令行里 /PID= 的值 */
static DWORD ParsePid(const wchar_t* cmd)
{
    const wchar_t* p = wcsstr(cmd, L"/PID=");
    if (!p) return 0;
    return (DWORD)_wtoi(p + 5);
}

/* 找一个确实可写的落地目录：%TEMP%、%LOCALAPPDATA%、安装目录的父目录 */
static BOOL PickWorkDir(const wchar_t* installDir, wchar_t* out, DWORD cch)
{
    wchar_t buf[MAX_PATH];
    if (GetTempPathW(MAX_PATH, buf) > 0) {
        wchar_t cand[MAX_PATH * 2];
        swprintf(cand, MAX_PATH * 2, L"%sGalZoneUninstall", buf);
        CreateDirectoryW(cand, NULL);
        if (WritableDir(cand)) { wcsncpy(out, cand, cch - 1); out[cch - 1] = 0; return TRUE; }
    }
    if (SUCCEEDED(SHGetFolderPathW(NULL, CSIDL_LOCAL_APPDATA, NULL, 0, buf)) && buf[0]) {
        wchar_t cand[MAX_PATH * 2];
        swprintf(cand, MAX_PATH * 2, L"%s\\Temp\\GalZoneUninstall", buf);
        CreateDirectoryW(cand, NULL);
        if (WritableDir(cand)) { wcsncpy(out, cand, cch - 1); out[cch - 1] = 0; return TRUE; }
    }
    /* 安装目录的父目录 */
    {
        wchar_t parent[MAX_PATH * 2];
        wcsncpy(parent, installDir, MAX_PATH * 2 - 1);
        parent[MAX_PATH * 2 - 1] = 0;
        size_t n = wcslen(parent);
        while (n > 0 && parent[n - 1] != L'\\') --n;
        if (n > 0) parent[n - 1] = 0;
        if (parent[0] && WritableDir(parent)) {
            wcsncpy(out, parent, cch - 1); out[cch - 1] = 0;
            return TRUE;
        }
    }
    return FALSE;
}

int wWinMain(HINSTANCE hi, HINSTANCE prev, LPWSTR cmdline, int show)
{
    (void)hi;
    (void)prev;
    (void)show;

    int silent = wcsstr(cmdline, L"/S") || wcsstr(cmdline, L"/s");
    LogLine(L"START silent=%d cmd=%ls", silent, cmdline);

    wchar_t self[MAX_PATH * 2];
    if (!GetModuleFileNameW(NULL, self, MAX_PATH * 2)) return 1;

    /* 副本模式：命令行自带目标目录，直接删除 */
    wchar_t target[MAX_PATH * 2];
    if (ParseTarget(cmdline, target, MAX_PATH * 2)) {
        LogLine(L"copy mode target=%ls", target);
        /* 等原进程退出：它的 exe 映像未释放前，删除会得到 ERROR_ACCESS_DENIED */
        DWORD parentPid = ParsePid(cmdline);
        if (parentPid) {
            HANDLE hp = OpenProcess(SYNCHRONIZE, FALSE, parentPid);
            if (hp) {
                WaitForSingleObject(hp, 20000);
                CloseHandle(hp);
                LogLine(L"parent %lu exited", parentPid);
            }
        }
        Sleep(500);
        KillAndDelete(target);
        /* 删除自身副本 */
        wchar_t tmp[MAX_PATH];
        GetTempPathW(MAX_PATH, tmp);
        wchar_t cmd[MAX_PATH * 3];
        swprintf(cmd, MAX_PATH * 3,
                 L"cmd.exe /d /s /c \"ping -n 3 127.0.0.1 >nul & del /f /q \"\"%s\"\"\"", self);
        RunHidden(cmd, 12000);
        return 0;
    }

    /* 自身所在目录即安装目录 */
    wchar_t dir[MAX_PATH * 2];
    wcsncpy(dir, self, MAX_PATH * 2 - 1);
    dir[MAX_PATH * 2 - 1] = 0;
    for (wchar_t* p = dir + wcslen(dir); p > dir; --p) {
        if (*p == L'\\') { *p = 0; break; }
    }

    if (!silent) {
        wchar_t msg[1200];
        swprintf(msg, 1200,
                 L"确定要卸载 %ls 吗？\n\n将删除：\n  %ls\n\n"
                 L"游戏库数据保存在 %%APPDATA%%\\%ls，不会被删除。",
                 APP_NAME, dir, APP_ID);
        if (MessageBoxW(NULL, msg, L"GalZone 卸载", MB_ICONQUESTION | MB_YESNO) != IDYES) {
            return 1;
        }
    }

    /* 杀掉正在运行的程序，避免目录被占用 */
    RunHidden(L"taskkill /F /T /IM " APP_EXE, 8000);
    RunHidden(L"taskkill /F /T /IM " APP_CORE, 8000);
    Sleep(400);

    /* 快捷方式 */
    wchar_t desktop[MAX_PATH], programs[MAX_PATH];
    GetSpecialDir(CSIDL_DESKTOPDIRECTORY, desktop, MAX_PATH);
    GetSpecialDir(CSIDL_PROGRAMS, programs, MAX_PATH);

    wchar_t path[MAX_PATH * 2];
    if (desktop[0]) {
        swprintf(path, MAX_PATH * 2, L"%s\\" APP_NAME L".lnk", desktop);
        DeleteFileW(path);
    }
    if (programs[0]) {
        wchar_t group[MAX_PATH * 2];
        swprintf(group, MAX_PATH * 2, L"%s\\" APP_NAME, programs);
        swprintf(path, MAX_PATH * 2, L"%s\\" APP_NAME L".lnk", group);
        DeleteFileW(path);
        swprintf(path, MAX_PATH * 2, L"%s\\卸载 " APP_NAME L".lnk", group);
        DeleteFileW(path);
        RemoveDirectoryW(group);
    }

    /* 注册表 */
    RegDeleteKeyW(HKEY_CURRENT_USER,
                  L"Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\" APP_ID);
    RegDeleteKeyW(HKEY_CURRENT_USER, L"Software\\" APP_ID);

    /* 复制自身到一个确实可写的目录，由副本删除整个安装目录 */
    wchar_t work[MAX_PATH * 2];
    if (!PickWorkDir(dir, work, MAX_PATH * 2)) {
        LogLine(L"no writable work dir, deleting in place without self");
        /* 退路：原地删除除自身以外的所有内容 */
        RecursiveDelete(dir, 0);
        if (!silent) {
            MessageBoxW(NULL,
                        L"安装目录已清空，但卸载程序本身需要在下次重启后手动删除。",
                        L"GalZone 卸载", MB_ICONINFORMATION);
        }
        return 0;
    }
    LogLine(L"workDir=%ls", work);

    wchar_t copy[MAX_PATH * 2];
    swprintf(copy, MAX_PATH * 2, L"%s\\GalZoneUninstall_%lu.exe", work, GetCurrentProcessId());
    if (!CopyFileW(self, copy, FALSE)) {
        LogLine(L"copy self failed err=%lu dst=%ls", GetLastError(), copy);
        RecursiveDelete(dir, 0);
        return 0;
    }

    /* 启动副本：/S /TARGET="<dir>" */
    wchar_t cmd[MAX_PATH * 6];
    swprintf(cmd, MAX_PATH * 6, L"\"%s\" /S /TARGET=\"%s\" /PID=%lu",
             copy, dir, GetCurrentProcessId());

    STARTUPINFOW si;
    PROCESS_INFORMATION pi;
    ZeroMemory(&si, sizeof(si));
    si.cb = sizeof(si);
    ZeroMemory(&pi, sizeof(pi));
    if (CreateProcessW(NULL, cmd, NULL, NULL, FALSE, 0, NULL, NULL, &si, &pi)) {
        /* 不等待：本进程必须先退出，副本才能删除本进程的可执行文件 */
        CloseHandle(pi.hThread);
        CloseHandle(pi.hProcess);
        LogLine(L"copy process spawned, exiting");
    } else {
        LogLine(L"spawn copy failed err=%lu", GetLastError());
        RecursiveDelete(dir, 0);
    }

    return 0;
}
