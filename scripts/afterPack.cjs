/**
 * electron-builder afterPack 钩子。
 *
 * 做两件事：
 * 1. 本机为非管理员账户，electron-builder 自带的 winCodeSign 工具包内含 macOS 符号链接，
 *    解压必然失败；因此关闭 signAndEditExecutable，由本钩子用本地已解压的 rcedit 手动写入
 *    图标与版本信息，结果与内置流程一致。
 * 2. 用原生 stub 替换 Electron 主程序：真正的 Electron 改名 GalZoneCore.exe，对外暴露的
 *    GalZone.exe 是一个 C 编写的小启动器，负责以 --no-sandbox 拉起核心进程。这样用户
 *    双击 exe 即可运行，无需快捷方式参数。
 */
const { execFileSync } = require('node:child_process')
const { existsSync, readdirSync, renameSync, copyFileSync, statSync } = require('node:fs')
const { join } = require('node:path')

/** 在候选位置中找到 rcedit-x64.exe */
function findRcedit(projectDir) {
  const candidates = [
    join(projectDir, '.vendor', 'winCodeSign', 'rcedit-x64.exe'),
    join(projectDir, 'node_modules', 'app-builder-bin', 'win', 'x64', 'rcedit-x64.exe'),
    join(projectDir, 'node_modules', 'rcedit', 'bin', 'rcedit-x64.exe')
  ]
  for (const p of candidates) {
    if (existsSync(p)) return p
  }
  // 退一步：扫描 .eb-cache/winCodeSign/*/rcedit-x64.exe
  const cacheRoot = join(projectDir, '.eb-cache', 'winCodeSign')
  if (existsSync(cacheRoot)) {
    for (const d of readdirSync(cacheRoot, { withFileTypes: true })) {
      if (!d.isDirectory()) continue
      const p = join(cacheRoot, d.name, 'rcedit-x64.exe')
      if (existsSync(p)) return p
    }
  }
  return null
}

function patchExe(rcedit, exePath, iconPath, version, originalName) {
  const args = [
    exePath,
    '--set-version-string', 'FileDescription', 'GalZone',
    '--set-version-string', 'ProductName', 'GalZone',
    '--set-version-string', 'CompanyName', 'GalZone',
    '--set-version-string', 'LegalCopyright', 'Copyright © 2025 GalZone',
    '--set-version-string', 'OriginalFilename', originalName,
    '--set-file-version', version,
    '--set-product-version', version
  ]
  if (existsSync(iconPath)) args.push('--set-icon', iconPath)
  execFileSync(rcedit, args, { stdio: 'pipe' })
}

exports.default = async function afterPack(context) {
  const { appOutDir, packager } = context
  const projectDir = packager.projectDir
  const version = packager.appInfo.version
  const exeName = `${packager.appInfo.productFilename}.exe`
  const exePath = join(appOutDir, exeName)
  const corePath = join(appOutDir, 'GalZoneCore.exe')
  const stubSrc = join(projectDir, 'build', 'GalZoneStub.exe')
  const iconPath = join(projectDir, 'build', 'icon.ico')

  if (!existsSync(exePath)) {
    console.warn('[afterPack] exe not found:', exePath)
    return
  }

  const rcedit = findRcedit(projectDir)

  // 1) 给真正的 Electron 主程序写入图标与版本信息
  if (rcedit) {
    try {
      patchExe(rcedit, exePath, iconPath, version, exeName)
      console.log('[afterPack] patched icon/version:', exeName)
    } catch (e) {
      console.warn('[afterPack] rcedit failed:', e && e.message ? e.message : e)
    }
  } else {
    console.warn('[afterPack] rcedit not found, skip icon/version patching')
  }

  // 2) 换名 + 放置 stub
  if (!existsSync(stubSrc)) {
    console.warn('[afterPack] launcher stub missing:', stubSrc)
    return
  }
  try {
    if (existsSync(corePath)) require('node:fs').rmSync(corePath, { force: true })
    renameSync(exePath, corePath)
    copyFileSync(stubSrc, exePath)
    const size = statSync(exePath).size
    console.log(`[afterPack] launcher stub installed: ${exeName} (${size} B), core renamed to GalZoneCore.exe`)
  } catch (e) {
    throw new Error(`[afterPack] stub swap failed: ${e && e.message ? e.message : e}`)
  }

  // 3) 给 stub 也写入图标与版本信息（资源管理器里显示的就是它）
  if (rcedit) {
    try {
      patchExe(rcedit, exePath, iconPath, version, exeName)
      console.log('[afterPack] patched stub icon/version')
    } catch (e) {
      console.warn('[afterPack] rcedit on stub failed:', e && e.message ? e.message : e)
    }
  }
}
