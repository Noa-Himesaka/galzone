# GalZone 图标自检
#
# 用途：安装完成后验证「exe 里真正带的是不是新图标」，以及「Explorer 缓存的
#       图标是否与资源一致」。它回答一个具体问题：图标没变，是文件里就没换，
#       还是外壳缓存没刷新。
#
# 用法（PowerShell）：
#   powershell -ExecutionPolicy Bypass -File verify_icon.ps1
#   powershell -ExecutionPolicy Bypass -File verify_icon.ps1 -InstallDir "E:\Galgame\GalZone"

param(
    [string]$InstallDir = "",
    [string]$IconIco = ""
)

$ErrorActionPreference = "Stop"
Add-Type -AssemblyName System.Drawing

Add-Type @"
using System;
using System.Runtime.InteropServices;
[StructLayout(LayoutKind.Sequential, CharSet=CharSet.Unicode)]
public struct SHFILEINFO {
  public IntPtr hIcon; public int iIcon; public uint dwAttributes;
  [MarshalAs(UnmanagedType.ByValTStr, SizeConst=260)] public string szDisplayName;
  [MarshalAs(UnmanagedType.ByValTStr, SizeConst=80)] public string szTypeName;
}
public class GZIcon {
  [DllImport("user32.dll", CharSet=CharSet.Unicode)]
  public static extern uint PrivateExtractIcons(string f, int idx, int cx, int cy, IntPtr[] h, uint[] id, uint n, uint flags);
  [DllImport("shell32.dll", CharSet=CharSet.Unicode)]
  public static extern IntPtr SHGetFileInfo(string p, uint a, ref SHFILEINFO fi, uint cb, uint f);
  [DllImport("user32.dll")] public static extern bool DestroyIcon(IntPtr h);
}
"@

function Get-ResourceIcon([string]$exe, [int]$size) {
    $h = New-Object IntPtr[] 1
    $id = New-Object uint32[] 1
    $n = [GZIcon]::PrivateExtractIcons($exe, 0, $size, $size, $h, $id, 1, 0)
    if ($n -eq 0 -or $h[0] -eq [IntPtr]::Zero) { return $null }
    $bmp = [System.Drawing.Icon]::FromHandle($h[0]).ToBitmap()
    [GZIcon]::DestroyIcon($h[0]) | Out-Null
    return $bmp
}

function Get-ShellIcon([string]$path) {
    $fi = New-Object SHFILEINFO
    $sz = [System.Runtime.InteropServices.Marshal]::SizeOf($fi)
    $r = [GZIcon]::SHGetFileInfo($path, 0, [ref]$fi, [uint32]$sz, 0x100)
    if ($r -eq [IntPtr]::Zero) { return $null }
    $bmp = [System.Drawing.Icon]::FromHandle($fi.hIcon).ToBitmap()
    [GZIcon]::DestroyIcon($fi.hIcon) | Out-Null
    return $bmp
}

function Compare-Icon($a, $b) {
    if ($null -eq $a -or $null -eq $b) { return "N/A" }
    if ($a.Width -ne $b.Width -or $a.Height -ne $b.Height) { return "SIZE-MISMATCH" }
    $diff = 0
    $worst = 0
    for ($y = 0; $y -lt $a.Height; $y++) {
        for ($x = 0; $x -lt $a.Width; $x++) {
            $pa = $a.GetPixel($x, $y); $pb = $b.GetPixel($x, $y)
            $d = [Math]::Max([Math]::Abs($pa.R - $pb.R), [Math]::Max([Math]::Abs($pa.G - $pb.G), [Math]::Abs($pa.B - $pb.B)))
            if ($d -gt 8 -or [Math]::Abs($pa.A - $pb.A) -gt 8) { $diff++ }
            if ($d -gt $worst) { $worst = $d }
        }
    }
    $total = $a.Width * $a.Height
    if ($diff -le ($total * 0.01)) { return "MATCH (diff $diff/$total)" }
    return "MISMATCH (diff $diff/$total, worst $worst)"
}

if (-not $InstallDir) {
    $k = "HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\GalZone"
    if (Test-Path $k) { $InstallDir = (Get-ItemProperty $k).InstallLocation }
}
if (-not $InstallDir -or -not (Test-Path $InstallDir)) {
    Write-Host "找不到安装目录，请用 -InstallDir 指定。" -ForegroundColor Yellow
    exit 1
}

$exe = Join-Path $InstallDir "GalZone.exe"
$core = Join-Path $InstallDir "GalZoneCore.exe"
$unin = Join-Path $InstallDir "Uninstall.exe"

if (-not $IconIco) {
    $here = Split-Path -Parent $MyInvocation.MyCommand.Path
    foreach ($c in @((Join-Path $here "..\build\icon.ico"), (Join-Path $here "build\icon.ico"), (Join-Path $here "icon.ico"))) {
        if (Test-Path $c) { $IconIco = (Resolve-Path $c).Path; break }
    }
}

Write-Host ""
Write-Host "安装目录: $InstallDir"
Write-Host "参考图标: $(if ($IconIco) { $IconIco } else { '(未找到 build/icon.ico，跳过参考对比)' })"
Write-Host ""

$ref32 = $null
if ($IconIco) {
    $ico = New-Object System.Drawing.Icon($IconIco, 32, 32)
    $ref32 = $ico.ToBitmap()
}

foreach ($item in @($exe, $core, $unin)) {
    if (-not (Test-Path $item)) { Write-Host ("  {0,-16} 不存在" -f (Split-Path $item -Leaf)) -ForegroundColor DarkGray; continue }
    $name = Split-Path $item -Leaf
    $res32 = Get-ResourceIcon $item 32
    $res256 = Get-ResourceIcon $item 256
    $sh32 = Get-ShellIcon $item
    $f = Get-Item $item
    Write-Host ("  {0}" -f $name)
    Write-Host ("     size {0}  mtime {1:yyyy-MM-dd HH:mm:ss}" -f $f.Length, $f.LastWriteTime)
    Write-Host ("     资源图标 32px : {0}" -f $(if ($res32) { "$($res32.Width)x$($res32.Height)" } else { "无" }))
    Write-Host ("     资源图标 256px: {0}" -f $(if ($res256) { "$($res256.Width)x$($res256.Height)" } else { "无（该 exe 只带了小尺寸）" }))
    if ($ref32) { Write-Host ("     资源 vs 设计稿: {0}" -f (Compare-Icon $res32 $ref32)) -ForegroundColor Cyan }
    Write-Host ("     Explorer 缓存 : {0}" -f (Compare-Icon $res32 $sh32))
    Write-Host ""
}

$d = [Environment]::GetFolderPath('Desktop')
$lnk = Join-Path $d "GalZone.lnk"
if (Test-Path $lnk) {
    Write-Host "桌面快捷方式: $lnk"
    $shIcon = Get-ShellIcon $lnk
    Write-Host ("  外壳图标 vs 设计稿: {0}" -f (Compare-Icon $ref32 $shIcon))
} else {
    Write-Host "桌面快捷方式: 不存在（安装程序会创建；若已删除，重跑安装程序即可）"
}
Write-Host ""
Write-Host "判定："
Write-Host "  '资源 vs 设计稿' MISMATCH  -> 安装目录里是旧版本文件，重装新包。"
Write-Host "  '资源 vs 设计稿' MATCH 且 'Explorer 缓存' MISMATCH -> 只是缓存脏，运行 刷新图标缓存.bat。"
