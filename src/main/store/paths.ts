import { app } from 'electron'
import { join, dirname } from 'path'
import { existsSync, mkdirSync } from 'fs'

/**
 * 统一路径解析：开发环境与打包环境都能定位到资源。
 * 打包后资源放在 process.resourcesPath 下；开发时在项目根目录。
 */
function firstExisting(list: string[]): string {
  for (const p of list) {
    if (p && existsSync(p)) return p
  }
  return list[0]
}

export function projectRoot(): string {
  // out/main/index.js -> ../../../  (项目根)
  const fromOut = join(app.getAppPath(), '..')
  if (existsSync(join(app.getAppPath(), 'resources'))) return app.getAppPath()
  if (existsSync(join(fromOut, 'resources'))) return fromOut
  return app.getAppPath()
}

export function dataDir(): string {
  // ensureUserData() 已把 userData 指向 ...\GalZoneData（或 .udata / GalZoneData 目录），
  // 这里不能再拼一层 'GalZoneData'，否则会出现 GalZoneData\GalZoneData 的嵌套目录。
  const dir = app.getPath('userData')
  if (!existsSync(dir)) mkdirSync(dir, { recursive: true })
  const covers = join(dir, 'covers')
  if (!existsSync(covers)) mkdirSync(covers, { recursive: true })
  return dir
}

export function dbPath(): string {
  return join(dataDir(), 'galzone.sqlite')
}

export function coverDir(): string {
  return join(dataDir(), 'covers')
}

export function backupDir(): string {
  const dir = join(dataDir(), 'backups')
  if (!existsSync(dir)) mkdirSync(dir, { recursive: true })
  return dir
}

/** 默认音乐目录：优先 resources/music，其次项目根 Music */
export function defaultMusicDir(): string {
  const candidates = [
    join(process.resourcesPath || '', 'music'),
    join(app.getAppPath(), 'resources', 'music'),
    join(projectRoot(), 'resources', 'music'),
    join(projectRoot(), 'Music'),
    join(dirname(app.getPath('exe')), 'Music')
  ]
  return firstExisting(candidates.filter(Boolean))
}

/** 窗口图标：打包后在 resources/icon.png，开发时在项目根 resources/icon.png */
export function appIconPath(): string {
  const candidates = [
    join(process.resourcesPath || '', 'icon.png'),
    join(app.getAppPath(), 'resources', 'icon.png'),
    join(projectRoot(), 'resources', 'icon.png')
  ]
  return firstExisting(candidates.filter(Boolean))
}

export function sqlWasmPath(): string {
  const candidates = [
    join(process.resourcesPath || '', 'sql-wasm.wasm'),
    join(app.getAppPath(), 'resources', 'sql-wasm.wasm'),
    join(projectRoot(), 'resources', 'sql-wasm.wasm'),
    join(app.getAppPath(), 'node_modules', 'sql.js', 'dist', 'sql-wasm.wasm'),
    join(projectRoot(), 'node_modules', 'sql.js', 'dist', 'sql-wasm.wasm')
  ]
  return firstExisting(candidates.filter(Boolean))
}
