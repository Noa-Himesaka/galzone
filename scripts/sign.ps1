# GalZone 代码签名脚本（Windows / PowerShell）
#
# 用途：给 GalZone.exe、GalZoneCore.exe、Uninstall.exe 和安装包打上
#       Authenticode 签名 —— 这是消除 SmartScreen「未知发布者」拦截的
#       唯一正规手段（详见 docs/SIGNING.md）。
#
# 用法：
#   # 1) 构建出免安装目录后先签里面的 exe（必须在组装安装包之前，
#   #    否则打进去的 payload 里还是未签名的文件）
#   powershell -ExecutionPolicy Bypass -File scripts/sign.ps1 -Stage dir
#   python scripts/mk_setup.py
#   # 2) 再签安装包本体
#   powershell -ExecutionPolicy Bypass -File scripts/sign.ps1 -Stage setup
#
# 参数：
#   -Stage dir|setup|all   签名范围（默认 all）
#   -Pfx <path>            .pfx 证书（云签名 / 硬件令牌请改用 -Thumbprint）
#   -PfxPassword <string>  .pfx 密码（也可用环境变量 GALZONE_PFX_PASS）
#   -Thumbprint <hash>     证书指纹，从「当前用户\个人」证书存储里按指纹挑证书
#   -TimestampUrl <url>    时间戳服务器，默认 DigiCert
#
# 说明：免费的自签名证书（New-SelfSignedCertificate）对 SmartScreen
#       完全无效，只会把「未知发布者」变成「未知发布者」并且更容易被拦。
#       必须是 CA 签发的代码签名证书。

param(
  [ValidateSet('dir', 'setup', 'all')]
  [string]$Stage = 'all',
  [string]$Pfx,
  [string]$PfxPassword = $env:GALZONE_PFX_PASS,
  [string]$Thumbprint,
  [string]$TimestampUrl = 'http://timestamp.digicert.com'
)

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot

function Find-SignTool {
  $candidates = @()
  $kits = 'C:\Program Files (x86)\Windows Kits\10\bin'
  if (Test-Path $kits) {
    $candidates += Get-ChildItem $kits -Recurse -Filter signtool.exe -ErrorAction SilentlyContinue |
      Where-Object { $_.FullName -match '\\x64\\' } | Sort-Object FullName -Descending |
      Select-Object -ExpandProperty FullName
  }
  $sdk = Get-ChildItem 'C:\Program Files (x86)\Windows Kits' -Recurse -Filter signtool.exe -ErrorAction SilentlyContinue |
    Sort-Object FullName -Descending | Select-Object -First 1 -ExpandProperty FullName
  if ($sdk) { $candidates += $sdk }
  $onPath = Get-Command signtool.exe -ErrorAction SilentlyContinue
  if ($onPath) { $candidates += $onPath.Source }
  return $candidates | Select-Object -First 1
}

if (-not $Pfx -and -not $Thumbprint) {
  throw '需要 -Pfx <证书文件> 或 -Thumbprint <指纹> 之一'
}

$signtool = Find-SignTool
if (-not $signtool) {
  throw '找不到 signtool.exe：请安装 Windows SDK（Windows 10/11 SDK 的「签名工具」组件）'
}

$common = @('sign', '/fd', 'SHA256', '/tr', $TimestampUrl, '/td', 'SHA256')
if ($Pfx) {
  if (-not (Test-Path $Pfx)) { throw "证书不存在：$Pfx" }
  $common += @('/f', (Resolve-Path $Pfx).Path)
  if ($PfxPassword) { $common += @('/p', $PfxPassword) }
} else {
  $common += @('/sha1', $Thumbprint)
}

$targets = @()
if ($Stage -in @('dir', 'all')) {
  $dir = Join-Path $root 'release\win-unpacked'
  foreach ($n in 'GalZone.exe', 'GalZoneCore.exe', 'Uninstall.exe') {
    $p = Join-Path $dir $n
    if (Test-Path $p) { $targets += $p } else { Write-Warning "跳过（不存在）：$p" }
  }
}
if ($Stage -in @('setup', 'all')) {
  $setup = Get-ChildItem (Join-Path $root 'release') -Filter '*-Setup.exe' -ErrorAction SilentlyContinue
  if ($setup) { $targets += $setup.FullName } else { Write-Warning '跳过（未找到安装包）：release\*-Setup.exe' }
}

if (-not $targets) { throw '没有可签名的目标' }

foreach ($t in $targets) {
  Write-Host "sign: $t"
  & $signtool @common $t
  if ($LASTEXITCODE -ne 0) { throw "签名失败（exit $LASTEXITCODE）：$t" }
  $sig = Get-AuthenticodeSignature $t
  Write-Host "  status=$($sig.Status)  subject=$($sig.SignerCertificate.Subject)"
}

Write-Host '完成。验证：'
Write-Host '  Get-AuthenticodeSignature release\win-unpacked\GalZone.exe | Format-List'
Write-Host '注意：新证书同样需要「积累信誉」，首次发布仍可能被 SmartScreen 提示，'
Write-Host '      见 docs/SIGNING.md 的「信誉积累」一节。'
