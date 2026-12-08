import { app } from 'electron'
import { existsSync, mkdirSync, writeFileSync, unlinkSync } from 'fs'
import { join, dirname } from 'path'

/**
 * 确定并锁定 userData 目录。
 *
 * 背景（实测结论）：Chromium 在首次调用 `app.getPath('userData')` 时才尝试创建
 * 用户数据目录；若该目录不可写（受限账户、组策略、绿色部署、父进程沙箱），
 * 进程会直接原生崩溃（rc 0xFFFF7003 / STATUS_BREAKPOINT），JS 完全抓不到。
 *
 * 因此这里**绝不**先读 `app.getPath('userData')`：
 *   1) 用安全的 `app.getPath('appData')` + `app.getName()` 推导默认位置并探测写权限
 *   2) 可写 → `setPath('userData', 默认位置)`（显式设定，避免内部创建失败）
 *   3) 不可写 → 回退「可执行文件同级 GalZoneData」便携目录
 *   4) 再不可写 → 回退系统临时目录下的 GalZone
 * 必须在 `app.whenReady()` 之前调用。
 */
export type UserDataMode = 'appdata' | 'portable' | 'temp'

function tryWritable(dir: string): boolean {
  try {
    if (!existsSync(dir)) mkdirSync(dir, { recursive: true })
    const probe = join(dir, `.write-probe-${process.pid}`)
    writeFileSync(probe, 'ok')
    unlinkSync(probe)
    return true
  } catch {
    return false
  }
}

let resolvedMode: UserDataMode = 'appdata'
let resolvedDir = ''

export function ensureUserData(): { mode: UserDataMode; dir: string } {
  let appData = ''
  try {
    appData = app.getPath('appData')
  } catch {
    appData = ''
  }

  const candidates: Array<{ mode: UserDataMode; dir: string }> = []

  // 开发环境：数据放在项目根的 .udata，避免污染 %APPDATA% 也便于清理
  if (!app.isPackaged) {
    candidates.push({ mode: 'portable', dir: join(process.cwd(), '.udata') })
  }
  if (appData) {
    candidates.push({ mode: 'appdata', dir: join(appData, app.getName()) })
  }
  try {
    candidates.push({ mode: 'portable', dir: join(dirname(app.getPath('exe')), 'GalZoneData') })
  } catch {
    /* getPath('exe') 不可用时跳过 */
  }
  try {
    candidates.push({ mode: 'temp', dir: join(app.getPath('temp'), 'GalZone') })
  } catch {
    /* 同上 */
  }

  /**
   * 已有游戏库的目录优先。
   * 用户换安装位置、或在「绿色便携」与「%APPDATA%」之间漂移时，
   * 单纯按写权限挑第一个候选会让库看起来「突然空了」，这里先找已有 galzone.sqlite 的目录。
   */
  const withDb = candidates.filter((c) => existsSync(join(c.dir, 'galzone.sqlite')))
  const ordered = [...withDb, ...candidates.filter((c) => !withDb.includes(c))]

  for (const c of ordered) {
    if (tryWritable(c.dir)) {
      try {
        app.setPath('userData', c.dir)
        resolvedMode = c.mode
        resolvedDir = c.dir
        return { mode: resolvedMode, dir: resolvedDir }
      } catch (e) {
        console.error('[galzone] setPath(userData) 失败:', c.dir, e)
      }
    }
  }
  // 全部失败：仍显式设定一个路径，让后续 getPath 不再触发内部创建崩溃
  const last = candidates[candidates.length - 1]
  resolvedMode = last?.mode ?? 'temp'
  resolvedDir = last?.dir ?? process.cwd()
  return { mode: resolvedMode, dir: resolvedDir }
}

export function userDataInfo(): { mode: UserDataMode; dir: string } {
  return { mode: resolvedMode, dir: resolvedDir }
}
