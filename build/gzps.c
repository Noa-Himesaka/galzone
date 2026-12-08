// gzps.exe —— 进程列表辅助程序
//
// 为什么需要它：GalZone 的主进程在某些环境里用 tasklist / WMI / Get-Process
// 都只能看到少量进程（实测 29 条 vs 全机 344 条），导致「按进程名认领 Steam
// 拉起的游戏」永久失败、退出检测也误判。NtQuerySystemInformation 在这些环境下
// 仍返回全量列表，因此单独做成小工具常驻 resources 目录，供 tracker 调用。
//
// 输出：每行 "name,pid,ppid,created_ms"，name 为纯 ASCII（非 ASCII 字符替换为 ?，
// 取不到名字时为 ?），created_ms 取不到时为 0。整段一次性写入标准输出。

#include <windows.h>
#include <stdio.h>

typedef LONG NTSTATUS;
#define STATUS_INFO_LENGTH_MISMATCH ((NTSTATUS)0xC0000004L)
#define SystemProcessInformation 5

typedef struct _UNICODE_STRING_GZ {
    USHORT Length;
    USHORT MaximumLength;
    PWSTR Buffer;
} UNICODE_STRING_GZ;

typedef struct _SYSTEM_PROCESS_INFORMATION_GZ {
    ULONG NextEntryOffset;
    ULONG NumberOfThreads;
    LARGE_INTEGER WorkingSetPrivateSize;
    ULONG HardFaultCount;
    ULONG NumberOfThreadsHighWatermark;
    ULONGLONG CycleTime;
    LARGE_INTEGER CreateTime;
    LARGE_INTEGER UserTime;
    LARGE_INTEGER KernelTime;
    UNICODE_STRING_GZ ImageName;
    LONG BasePriority;
    HANDLE UniqueProcessId;
    HANDLE InheritedFromUniqueProcessId;
} SYSTEM_PROCESS_INFORMATION_GZ;

typedef NTSTATUS(WINAPI *PFN_NtQuerySystemInformation)(ULONG, PVOID, ULONG, PULONG);

static char *g_out = NULL;
static size_t g_len = 0;

static void append(const char *s, size_t n)
{
    if (g_len + n + 1 >= 900u * 1024u) return;
    memcpy(g_out + g_len, s, n);
    g_len += n;
    g_out[g_len] = 0;
}

/** 把宽字符名字写成 ASCII；非 ASCII 字符一律替换为 '?' */
static void appendName(const USHORT *w, USHORT bytes)
{
    char tmp[512];
    size_t k = 0;
    if (w && bytes >= 2) {
        int chars = bytes / (int)sizeof(WCHAR);
        for (int i = 0; i < chars && k < sizeof(tmp) - 1; i++) {
            WCHAR c = w[i];
            if (c == 0) break;
            tmp[k++] = (c >= 0x20 && c < 0x7F) ? (char)c : '?';
        }
    }
    if (k == 0) tmp[k++] = '?';
    // 去掉 ".exe" 后缀，便于与期望进程名直接比较
    if (k > 4 && _stricmp(tmp + k - 4, ".exe") == 0) k -= 4;
    append(tmp, k);
}

int main(void)
{
    HMODULE nt = GetModuleHandleW(L"ntdll.dll");
    if (!nt) nt = LoadLibraryW(L"ntdll.dll");
    if (!nt) return 1;
    PFN_NtQuerySystemInformation query =
        (PFN_NtQuerySystemInformation)(void *)GetProcAddress(nt, "NtQuerySystemInformation");
    if (!query) return 1;

    // 缓冲区从 1MB 起，按 STATUS_INFO_LENGTH_MISMATCH 返回的建议值扩容
    ULONG size = 1u << 20;
    PVOID buf = NULL;
    NTSTATUS st = 0;
    for (int i = 0; i < 8; i++) {
        buf = malloc(size);
        if (!buf) return 1;
        ULONG needed = 0;
        st = query(SystemProcessInformation, buf, size, &needed);
        if (st == 0) break;
        free(buf);
        buf = NULL;
        if (st != STATUS_INFO_LENGTH_MISMATCH || needed <= size) break;
        size = needed + (64u << 10);
    }
    if (!buf || st != 0) {
        if (buf) free(buf);
        return 1;
    }

    g_out = (char *)malloc(1u << 20);
    if (!g_out) {
        free(buf);
        return 1;
    }
    g_out[0] = 0;

    BYTE *p = (BYTE *)buf;
    int n = 0;
    char line[160];
    for (;;) {
        SYSTEM_PROCESS_INFORMATION_GZ *spi = (SYSTEM_PROCESS_INFORMATION_GZ *)p;
        unsigned long long pid = (unsigned long long)(ULONG_PTR)spi->UniqueProcessId;
        unsigned long long ppid = (unsigned long long)(ULONG_PTR)spi->InheritedFromUniqueProcessId;
        unsigned long long created = 0;
        if (spi->CreateTime.QuadPart > 0) {
            // 100ns since 1601-01-01 -> ms since 1970-01-01
            created = (unsigned long long)(spi->CreateTime.QuadPart / 10000ULL) - 11644473600000ULL;
        }
        appendName(spi->ImageName.Buffer, spi->ImageName.Length);
        sprintf(line, ",%llu,%llu,%llu\n", pid, ppid, created);
        append(line, strlen(line));
        fprintf(stderr, "e=%d pid=%llu len=%u nxt=%lu\n", n++, pid, (unsigned)spi->ImageName.Length, (unsigned long)spi->NextEntryOffset);
        if (spi->NextEntryOffset == 0 || n > 400) break;
        p += spi->NextEntryOffset;
    }

    HANDLE out = GetStdHandle(STD_OUTPUT_HANDLE);
    DWORD wrote = 0;
    size_t off = 0;
    while (off < g_len) {
        if (!WriteFile(out, g_out + off, (DWORD)(g_len - off), &wrote, NULL) || wrote == 0) break;
        off += wrote;
    }
    free(g_out);
    free(buf);
    return 0;
}
