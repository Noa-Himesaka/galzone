/*
 * GalZone launcher stub.
 *
 * 职责只有两件事，全部与「怎么把核心进程拉起来」有关：
 *
 * 1. Chromium 在部分 Windows 环境（受限容器 / 组策略禁用 win32k 隔离 /
 *    安全软件注入）下无法完成渲染进程沙箱初始化，表现为双击 exe 后
 *    进程立刻以 0x80000003 (STATUS_BREAKPOINT) 退出。该崩溃发生在
 *    Electron 执行任何 JavaScript 之前，因此无法在应用内部通过
 *    app.commandLine.appendSwitch 规避。所以这里补上 --no-sandbox。
 *
 * 2. 转发命令行参数（单实例、深链接、调试开关等都靠它）。
 *
 * 明确不做的事：不请求提权、不改写环境、不碰游戏文件。
 *
 * 为什么不提权
 * ------------
 * 早期版本在检测到自身处于低完整性（Low，S-1-16-4096）时会用
 * ShellExecuteEx 的 runas 动词重启自己，目的是让游戏能把存档写回
 * 安装目录。这个做法有三个代价：
 *
 *   - 每次双击都可能弹 UAC，用户不知道自己在授权什么；
 *   - 提权后拉起的游戏以高完整性运行，存档文件属主变成 Administrators，
 *     之后的 Steam 云同步、覆盖层、甚至游戏自身的写回都可能出问题；
 *   - 在正常机器上低完整性根本不会出现，这段代码是纯粹的负担。
 *
 * 真实的因果是：**启动器是什么令牌，游戏就是什么令牌**。在正常的
 * Windows 10/11 上，用户双击 Explorer 里图标是 Medium(S-1-16-8192)，
 * 从这里启动也一样是 Medium，游戏写自己的目录完全没问题——和双击没有区别。
 * 只有被外部策略强制降级的机器（本项目的开发机就是）才需要用户自己决定
 * 是否以管理员身份重启，这个选择交给界面上的提示条，由用户点。
 */

#include <windows.h>
#include <stdio.h>
#include <wchar.h>

#define CORE_NAME L"GalZoneCore.exe"

static void ShowError(const wchar_t* message, DWORD err)
{
    wchar_t buf[1024];
    if (err)
        _snwprintf(buf, 1023, L"%ls\n\n错误代码: %lu", message, err);
    else
        _snwprintf(buf, 1023, L"%ls", message);
    buf[1023] = 0;
    MessageBoxW(NULL, buf, L"GalZone 启动失败", MB_OK | MB_ICONERROR);
}

/* 取原始命令行中「可执行文件路径之后」的部分，用于转发给核心进程 */
static const wchar_t* ArgsAfterExe(const wchar_t* cmd)
{
    const wchar_t* p = cmd;
    if (*p == L'"') {
        p++;
        while (*p && *p != L'"') p++;
        if (*p == L'"') p++;
    } else {
        while (*p && *p != L' ' && *p != L'\t') p++;
    }
    while (*p == L' ' || *p == L'\t') p++;
    return p;
}

int WINAPI wWinMain(HINSTANCE hInst, HINSTANCE hPrev, PWSTR lpCmdLine, int nCmdShow)
{
    (void)hInst; (void)hPrev; (void)lpCmdLine; (void)nCmdShow;

    wchar_t self[MAX_PATH];
    DWORD len = GetModuleFileNameW(NULL, self, MAX_PATH);
    if (len == 0 || len >= MAX_PATH) {
        ShowError(L"无法定位 GalZone 安装目录。", GetLastError());
        return 1;
    }

    /* 目录 = self 去掉文件名部分 */
    wchar_t dir[MAX_PATH];
    wcsncpy(dir, self, MAX_PATH - 1);
    dir[MAX_PATH - 1] = 0;
    wchar_t* slash = wcsrchr(dir, L'\\');
    if (slash) *(slash + 1) = 0;

    wchar_t core[MAX_PATH];
    _snwprintf(core, MAX_PATH - 1, L"%ls%ls", dir, CORE_NAME);
    core[MAX_PATH - 1] = 0;

    if (GetFileAttributesW(core) == INVALID_FILE_ATTRIBUTES) {
        ShowError(L"安装文件不完整：找不到 GalZoneCore.exe。\n请重新安装 GalZone。", 0);
        return 1;
    }

    const wchar_t* extra = ArgsAfterExe(GetCommandLineW());

    /* 命令行："<core>" --no-sandbox <原始参数> */
    size_t need = wcslen(core) + wcslen(extra) + 64;
    wchar_t* cmd = (wchar_t*)HeapAlloc(GetProcessHeap(), HEAP_ZERO_MEMORY, need * sizeof(wchar_t));
    if (!cmd) {
        ShowError(L"内存不足，无法启动 GalZone。", 0);
        return 1;
    }
    _snwprintf(cmd, need - 1, L"\"%ls\" --no-sandbox %ls", core, extra);

    /* 双保险：环境变量方式同样会关闭 Chromium 沙箱 */
    SetEnvironmentVariableW(L"ELECTRON_DISABLE_SANDBOX", L"1");
    SetEnvironmentVariableW(L"ELECTRON_RUN_AS_NODE", NULL);

    STARTUPINFOW si;
    PROCESS_INFORMATION pi;
    ZeroMemory(&si, sizeof(si));
    si.cb = sizeof(si);
    ZeroMemory(&pi, sizeof(pi));

    BOOL ok = CreateProcessW(core, cmd, NULL, NULL, FALSE, 0, NULL, dir, &si, &pi);
    DWORD err = ok ? 0 : GetLastError();
    HeapFree(GetProcessHeap(), 0, cmd);

    if (!ok) {
        ShowError(L"无法启动 GalZoneCore.exe。", err);
        return 1;
    }

    CloseHandle(pi.hThread);
    CloseHandle(pi.hProcess);
    return 0;
}
