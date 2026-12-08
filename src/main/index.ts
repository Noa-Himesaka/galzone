import { app, BrowserWindow, ipcMain, dialog, shell, protocol, net } from 'electron'
import { join, basename, extname, normalize } from 'path'
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  statSync,
  unlinkSync,
  writeFileSync
} from 'fs'
import { spawn, spawnSync } from 'child_process'
import { pathToFileURL } from 'url'

import {
  initDatabase,
  listGames,
  getGame,
  updateGame,
  deleteGame,
  insertGame,
  reorderGames,
  findGameByExe,
  findGameByDir,
  maxSortIndex,
  addPlaySeconds,
  insertSession,
  statusCounts,
  getSetting,
  setSetting,
  getVndbCache,
  setVndbCache,
  clearVndbCache,
  vndbCacheCount,
  listTracks,
  addTrack,
  removeTrack,
  reorderTracks,
  repairTrackPaths,
  dbStats,
  exportDatabase,
  closeDatabase,
  flushNow,
  totalSecondsAll
} from './store/database'

import { dataDir, defaultMusicDir, coverDir, backupDir, appIconPath } from './store/paths'
import { ensureUserData, userDataInfo } from './store/userData'
import { scanFolder, scanFromFile, dirNameToQuery } from './services/scanner'
import { searchVn, getVnById, identify, buildSearchKeywords, pingVndb, translateText, VndbError } from './services/vndb'
import { cacheCover, importCoverFromLocal } from './services/cover'
import {
  launchLocal,
  launchSteam,
  resolveLaunchTemp,
  revealInExplorer
} from './services/launcher'
import {
  parseAppId,
  repairSteam,
  resolveSteamGame,
  steamAppRunning,
  steamGameProcessAlive,
  steamStatus,
  verifyAppId
} from './services/steam'
import { setSteamNameProbe, setSteamProbe, tracker } from './services/tracker'
import { checkIntegrity, relaunchElevated } from './services/integrity'
import type { IntegrityInfo } from './services/integrity'

import type {
  AppInfo,
  CacheInfo,
  Game,
  GameInput,
  GamePatch,
  MetadataApplyResult,
  MusicState,
  Result,
  Settings,
  Stats,
  VndbSearchItem
} from '@shared/types'

/* 进程完整性级别：低完整性会让游戏以只读身份运行，启动时探测一次 */
let integrity: IntegrityInfo = { level: 'unknown', rid: null, writable: true, elevated: false }

/* ------------------------------------------------------------------ */
/* 兼容性开关：必须在 app ready 之前设置                                */
/* ------------------------------------------------------------------ */
/**
 * 部分 Windows 环境（安全软件注入、组策略禁用 win32k 隔离、受限容器等）下
 * Chromium 无法完成进程沙箱初始化，程序会在窗口出现前以 STATUS_BREAKPOINT
 * 立即退出，表现为“双击没反应”。这里统一关闭 Chromium 进程沙箱，
 * 保证双击 exe 即可启动；应用自身的隔离依赖 contextIsolation + 协议白名单。
 */
app.commandLine.appendSwitch('no-sandbox')
app.commandLine.appendSwitch('disable-gpu-sandbox')
/**
 * 性能：必须保留 GPU 合成。
 * 早期为规避个别老驱动在启动阶段崩溃加了 disable-gpu-compositing，
 * 结果整个界面退化为软件光栅化——液态玻璃的 backdrop-filter 与光斑动画
 * 全部落到 CPU 上逐帧重算，表现为「点一下要等很久、动画只有十几帧」。
 * 现在改为正常启用 GPU 合成，由 Chromium 自己处理驱动崩溃后的软件回退。
 */
app.commandLine.appendSwitch('enable-gpu-rasterization')
app.commandLine.appendSwitch('enable-zero-copy')
/** 窗口被遮挡或最小化时不要降频渲染，否则回到前台会有一段「补帧」卡顿。 */
app.commandLine.appendSwitch('disable-backgrounding-occluded-windows')
app.commandLine.appendSwitch('disable-renderer-backgrounding')

/* ------------------------------------------------------------------ */
/* 自定义协议：允许渲染进程安全读取本地图片与音频                       */
/* ------------------------------------------------------------------ */
protocol.registerSchemesAsPrivileged([
  {
    scheme: 'galzone',
    privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true, bypassCSP: true }
  }
])

/**
 * 在 ready 之前确定 userData 位置：默认 %APPDATA% 不可写时回退到便携目录，
 * 否则 Chromium 会在启动阶段原生崩溃（JS 无法捕获）。
 */
const USER_DATA = ensureUserData()
if (USER_DATA.mode !== 'appdata') {
  console.warn(`[galzone] userData 回退到 ${USER_DATA.mode}: ${USER_DATA.dir}`)
}

const MIME: Record<string, string> = {
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.avif': 'image/avif',
  '.mp3': 'audio/mpeg',
  '.m4a': 'audio/mp4',
  '.flac': 'audio/flac',
  '.wav': 'audio/wav',
  '.ogg': 'audio/ogg',
  '.opus': 'audio/ogg',
  '.aac': 'audio/aac',
  '.webm': 'audio/webm'
}

function registerGalzoneProtocol(): void {
  protocol.handle('galzone', async (request) => {
    try {
      const url = new URL(request.url)
      const encoded = url.pathname.replace(/^\//, '')
      const filePath = normalize(decodeURIComponent(encoded))
      if (!existsSync(filePath)) {
        return new Response('not found', { status: 404 })
      }
      const st = statSync(filePath)
      if (!st.isFile()) return new Response('not a file', { status: 404 })

      const type = MIME[extname(filePath).toLowerCase()] ?? 'application/octet-stream'
      const range = request.headers.get('range')
      const data = readFileSync(filePath)

      if (range) {
        const m = /bytes=(\d*)-(\d*)/.exec(range)
        if (m) {
          const start = m[1] ? Number(m[1]) : 0
          const end = m[2] ? Number(m[2]) : data.length - 1
          const slice = data.subarray(start, Math.min(end + 1, data.length))
          return new Response(slice, {
            status: 206,
            headers: {
              'Content-Type': type,
              'Content-Range': `bytes ${start}-${Math.min(end, data.length - 1)}/${data.length}`,
              'Accept-Ranges': 'bytes',
              'Content-Length': String(slice.length),
              'Cache-Control': 'no-cache'
            }
          })
        }
      }

      return new Response(data, {
        status: 200,
        headers: {
          'Content-Type': type,
          'Content-Length': String(data.length),
          'Accept-Ranges': 'bytes',
          'Cache-Control': 'public, max-age=3600'
        }
      })
    } catch (e) {
      return new Response(`error: ${(e as Error).message}`, { status: 500 })
    }
  })
}

/* ------------------------------------------------------------------ */
/* 工具                                                                */
/* ------------------------------------------------------------------ */
function ok<T>(data: T): Result<T> {
  return { ok: true, data }
}
function fail(error: unknown): Result<never> {
  const message =
    error instanceof VndbError
      ? error.message
      : error instanceof Error
        ? error.message
        : String(error)
  return { ok: false, error: message }
}

/** 包一层统一错误处理，避免异常击穿 IPC */
function handle<T>(channel: string, fn: (...args: never[]) => Promise<Result<T>> | Result<T>): void {
  ipcMain.handle(channel, async (_e, ...args) => {
    try {
      return await fn(...(args as never[]))
    } catch (e) {
      console.error(`[ipc] ${channel} failed:`, e)
      return fail(e)
    }
  })
}

/* ------------------------------------------------------------------ */
/* 设置                                                                */
/* ------------------------------------------------------------------ */
const DEFAULT_SETTINGS: Settings = {
  musicEnabled: false,
  musicVolume: 0.55,
  musicDir: '',
  vndbAutoUpdate: true,
  translateEnabled: false,
  translateEndpoint: '',
  translateTargetLang: 'zh',
  lastGameId: null,
  steamSkipVerify: false
}

function getSettings(): Settings {
  return {
    musicEnabled: getSetting('music_enabled') === '1',
    musicVolume: Number(getSetting('music_volume') ?? DEFAULT_SETTINGS.musicVolume),
    musicDir: getSetting('music_dir') ?? '',
    vndbAutoUpdate: getSetting('vndb_auto_update') !== '0',
    translateEnabled: getSetting('translate_enabled') === '1',
    translateEndpoint: getSetting('translate_endpoint') ?? '',
    translateTargetLang: getSetting('translate_lang') ?? 'zh',
    lastGameId: getSetting('last_game_id') ? Number(getSetting('last_game_id')) : null,
    steamSkipVerify: getSetting('steam_skip_verify') === '1'
  }
}

function saveSettings(patch: Partial<Settings>): Settings {
  if (patch.musicEnabled !== undefined) setSetting('music_enabled', patch.musicEnabled ? '1' : '0')
  if (patch.musicVolume !== undefined) setSetting('music_volume', String(patch.musicVolume))
  if (patch.musicDir !== undefined) {
    setSetting('music_dir', patch.musicDir)
    repairTracks()
  }
  if (patch.vndbAutoUpdate !== undefined) setSetting('vndb_auto_update', patch.vndbAutoUpdate ? '1' : '0')
  if (patch.translateEnabled !== undefined) setSetting('translate_enabled', patch.translateEnabled ? '1' : '0')
  if (patch.translateEndpoint !== undefined) setSetting('translate_endpoint', patch.translateEndpoint)
  if (patch.translateTargetLang !== undefined) setSetting('translate_lang', patch.translateTargetLang)
  if (patch.steamSkipVerify !== undefined)
    setSetting('steam_skip_verify', patch.steamSkipVerify ? '1' : '0')
  if (patch.lastGameId !== undefined)
    setSetting('last_game_id', patch.lastGameId == null ? '' : String(patch.lastGameId))
  flushNow()
  return getSettings()
}

/* ------------------------------------------------------------------ */
/* 音乐                                                                */
/* ------------------------------------------------------------------ */
const DEFAULT_TRACK_NAME = 'Dear Moments(instrumental version)——松本文紀.mp3'

/**
 * 解析内置曲目在当前安装位置的真实路径。
 * 默认曲目以前按绝对路径登记，覆盖安装或换目录后旧路径失效，这里按文件名回查。
 */
function resolveBundledTrack(name: string): string | null {
  const home = getSetting('music_dir') || defaultMusicDir()
  if (home) {
    const inHome = join(home, name)
    if (existsSync(inHome)) return inHome
  }
  const bundled = join(defaultMusicDir(), name)
  return existsSync(bundled) ? bundled : null
}

function repairTracks(): void {
  const fixed = repairTrackPaths((name) => resolveBundledTrack(name))
  if (fixed) flushNow()
}

function ensureDefaultTrack(): void {
  const dir = getSetting('music_dir') || defaultMusicDir()
  if (!dir) return
  const p = join(dir, DEFAULT_TRACK_NAME)
  if (existsSync(p)) {
    const existing = listTracks().some((t) => normalize(t.path).toLowerCase() === normalize(p).toLowerCase())
    if (!existing) addTrack(p, basename(p, extname(p)), true)
  }
}

function musicState(): MusicState {
  const tracks = listTracks().map((t) => ({
    id: t.id,
    path: t.path,
    title: t.title,
    sortIndex: t.sortIndex,
    isDefault: t.isDefault,
    missing: !existsSync(t.path)
  }))
  const s = getSettings()
  const curId = getSetting('music_current')
  const current = tracks.find((t) => String(t.id) === String(curId)) ?? tracks[0] ?? null
  return {
    enabled: s.musicEnabled,
    volume: s.musicVolume,
    currentTrackId: current ? current.id : null,
    currentTime: Number(getSetting('music_time') ?? '0'),
    playing: false,
    tracks,
    defaultDir: defaultMusicDir(),
    customDir: s.musicDir
  }
}

/* ------------------------------------------------------------------ */
/* 元数据应用                                                          */
/* ------------------------------------------------------------------ */
async function applyVndbToGame(gameId: number, item: VndbSearchItem): Promise<MetadataApplyResult> {
  const game = getGame(gameId)
  if (!game) throw new Error('游戏不存在')
  const locked = new Set(game.lockedFields)
  const skipped: string[] = []
  const patch: GamePatch = {}

  const setIfFree = (field: string, value: string | undefined): void => {
    if (locked.has(field)) {
      skipped.push(field)
      return
    }
    if (value !== undefined) (patch as Record<string, unknown>)[field] = value
  }

  setIfFree('titleZh', item.titles.zh || game.titleZh || item.titles.ja || item.title)
  setIfFree('titleJa', item.titles.ja || '')
  setIfFree('titleEn', item.titles.en || '')
  setIfFree('developer', item.developer || '')
  setIfFree('developerEn', item.developerEn || '')
  setIfFree('vndbId', item.id)
  setIfFree('vndbUrl', item.id ? `https://vndb.org/${item.id}` : '')
  if (!locked.has('vndbTags')) (patch as Record<string, unknown>).vndbTags = item.tags

  // 简介：优先中文；无中文则尝试翻译，失败保留原文
  let description = item.description
  let translated = false
  if (description) {
    if (/[\u4e00-\u9fa5]/.test(description)) {
      translated = false
    } else {
      const t = await translateText(description)
      if (t) {
        description = t
        translated = true
      }
    }
  }
  if (!locked.has('description')) {
    patch.description = description
    patch.descriptionTranslated = translated
  } else {
    skipped.push('description')
  }

  // 主题图：默认取搜索结果第一张有效图
  let coverPath = game.coverPath
  if (item.imageUrl) {
    try {
      coverPath = await cacheCover(item.imageUrl, `${item.id}-${gameId}`)
    } catch (e) {
      console.warn('[cover] cache failed:', (e as Error).message)
    }
  }
  if (!locked.has('coverPath')) patch.coverPath = coverPath

  updateGame(gameId, patch as Record<string, unknown>)
  flushNow()
  return { coverPath, description: patch.description ?? game.description, descriptionTranslated: translated, skipped }
}

/* ------------------------------------------------------------------ */
/* 窗口                                                                */
/* ------------------------------------------------------------------ */
let mainWindow: BrowserWindow | null = null

function createWindow(): void {
  mainWindow = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 1100,
    minHeight: 680,
    show: false,
    frame: false,
    backgroundColor: '#0d0f14',
    autoHideMenuBar: true,
    icon: appIconPath(),
    webPreferences: {
      preload: join(__dirname, '../preload/index.cjs'),
      sandbox: false,
      contextIsolation: true,
      nodeIntegration: false,
      webSecurity: true,
      spellcheck: false,
      /* 后台不降频，切窗口回来不会掉帧 */
      backgroundThrottling: false
    }
  })

  mainWindow.on('ready-to-show', () => mainWindow?.show())

  mainWindow.on('maximize', () => mainWindow?.webContents.send('window:maximized', true))
  mainWindow.on('unmaximize', () => mainWindow?.webContents.send('window:maximized', false))

  // 外部链接交给系统浏览器
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('http://') || url.startsWith('https://')) void shell.openExternal(url)
    return { action: 'deny' }
  })

  if (process.env['ELECTRON_RENDERER_URL']) {
    void mainWindow.loadURL(process.env['ELECTRON_RENDERER_URL'])
  } else {
    void mainWindow.loadFile(join(__dirname, '../renderer/index.html'))
  }
}

/* ------------------------------------------------------------------ */
/* IPC 注册                                                            */
/* ------------------------------------------------------------------ */
function registerIpc(): void {
  handle('app:integrity', () => ok(integrity))

  /*
   * 低完整性时的一键提权重启。
   * 传给新实例的参数沿用当前进程，保证 --no-sandbox 等开关不丢。
   */
  handle('app:relaunchElevated', async () => {
    const args = process.argv.slice(1).filter((a) => !a.startsWith('--remote-debugging'))
    /*
     * 低完整性下 %TEMP% 写不进去，提权用的临时脚本要落到自己确认可写的目录。
     * 直接给数据目录下的私有临时目录，并在传下去之前建好。
     */
    const scratch = join(app.getPath('userData'), 'gametmp')
    const r = await relaunchElevated(process.execPath, args, scratch)
    if (r.started) setTimeout(() => app.quit(), 400)
    return ok(r)
  })

  /* ---- 应用信息 ---- */
  handle('app:info', async (): Promise<Result<AppInfo>> => {
    const vndbAvailable = await pingVndb()
    return ok({
      version: app.getVersion(),
      electron: process.versions.electron,
      dataDir: dataDir(),
      defaultMusicDir: defaultMusicDir(),
      vndbAvailable,
      integrity
    })
  })

  /* ---- 设置 ---- */
  handle('settings:get', (): Result<Settings> => ok(getSettings()))
  handle('settings:set', (patch: Partial<Settings>): Result<Settings> => ok(saveSettings(patch)))

  /* ---- 游戏库 ---- */
  handle('games:list', (): Result<Game[]> => ok(listGames()))
  handle('games:get', (id: number): Result<Game | null> => ok(getGame(id)))

  handle('games:stats', (): Result<Stats> =>
    ok({
      totalGames: listGames().length,
      statusCounts: statusCounts(),
      totalSeconds: totalSecondsAll()
    })
  )

  handle('games:scanFolder', async (folder: string): Promise<Result<import('@shared/types').ScanResult>> => {
    const r = await scanFolder(folder)
    const dup = findGameByDir(r.gameDir)
    r.duplicateGameId = dup ? dup.id : null
    return ok(r)
  })

  handle('games:scanFile', async (file: string): Promise<Result<import('@shared/types').ScanResult>> => {
    const r = await scanFromFile(file)
    const dup = findGameByExe(file) ?? findGameByDir(r.gameDir)
    r.duplicateGameId = dup ? dup.id : null
    return ok(r)
  })

  handle('games:add', (input: GameInput): Result<Game> => {
    const exe = input.exePath
    if (findGameByExe(exe)) throw new Error('该启动文件已存在于游戏库中')
    const now = new Date().toISOString()
    const id = insertGame({
      titleZh: input.titleZh ?? '',
      titleJa: input.titleJa ?? '',
      titleEn: input.titleEn ?? '',
      developer: input.developer ?? '',
      developerEn: input.developerEn ?? '',
      coverPath: input.coverPath ?? '',
      description: input.description ?? '',
      descriptionTranslated: input.descriptionTranslated ?? false,
      vndbId: input.vndbId ?? '',
      vndbUrl: input.vndbUrl ?? '',
      vndbTags: input.vndbTags ?? [],
      gameDir: input.gameDir,
      exePath: exe,
      workDir: input.workDir || input.gameDir,
      launchMode: input.launchMode ?? 'exe',
      steamAppId: input.steamAppId ?? '',
      status: input.status ?? '暂未开始',
      userTags: input.userTags ?? [],
      totalSeconds: 0,
      lastPlayedAt: null,
      sortIndex: maxSortIndex() + 1,
      createdAt: now,
      updatedAt: now,
      lockedFields: []
    })
    flushNow()
    const g = getGame(id)
    if (!g) throw new Error('写入游戏失败')
    return ok(g)
  })

  handle('games:update', (id: number, patch: GamePatch): Result<Game> => {
    const game = getGame(id)
    if (!game) throw new Error('游戏不存在')
    const locked = new Set(game.lockedFields)
    const patchRec = patch as Record<string, unknown>
    // 只有用户真的改动了某个文字字段才锁定它，避免「改会社名顺带锁死标题/简介」
    for (const f of ['titleZh', 'titleJa', 'titleEn', 'developer', 'developerEn', 'description']) {
      if (patchRec[f] === undefined) continue
      const before = (game as unknown as Record<string, unknown>)[f]
      if (patchRec[f] !== before) locked.add(f)
    }
    if (patch.coverPath !== undefined && patch.coverPath !== game.coverPath) locked.add('coverPath')
    updateGame(id, { ...patchRec, lockedFields: [...locked] })
    flushNow()
    return ok(getGame(id)!)
  })

  handle('games:delete', (id: number): Result<boolean> => {
    deleteGame(id)
    flushNow()
    return ok(true)
  })

  handle('games:reorder', (ids: number[]): Result<boolean> => {
    reorderGames(ids)
    flushNow()
    return ok(true)
  })

  handle('games:reveal', (id: number): Result<boolean> => {
    const g = getGame(id)
    if (g) revealInExplorer(g.exePath)
    return ok(true)
  })

  /* ---- VNDB ---- */
  handle('vndb:search', async (keyword: string): Promise<Result<VndbSearchItem[]>> => {
    const cacheKey = `search:${keyword.trim().toLowerCase()}`
    const cached = getVndbCache(cacheKey, 1000 * 60 * 60 * 24 * 3)
    if (cached) {
      try {
        return ok(JSON.parse(cached) as VndbSearchItem[])
      } catch {
        /* fallthrough */
      }
    }
    const items = await searchVn(keyword, 15)
    setVndbCache(cacheKey, JSON.stringify(items))
    flushNow()
    return ok(items)
  })

  handle('vndb:byId', async (id: string): Promise<Result<VndbSearchItem | null>> => {
    const item = await getVnById(id)
    return ok(item)
  })

  handle('vndb:identify', async (seeds: string[]): Promise<Result<VndbSearchItem[]>> => {
    const keywords = buildSearchKeywords(seeds)
    if (!keywords.length) return ok([])
    const items = await identify(keywords)
    return ok(items)
  })

  handle('vndb:apply', async (gameId: number, item: VndbSearchItem): Promise<Result<MetadataApplyResult>> => {
    const r = await applyVndbToGame(gameId, item)
    return ok(r)
  })

  handle('vndb:keywords', (seeds: string[]): Result<string[]> => ok(buildSearchKeywords(seeds)))

  handle('vndb:dirQuery', (dir: string): Result<string> => ok(dirNameToQuery(dir)))

  /* ---- 封面 ---- */
  handle(
    'cover:setFromUrl',
    async (gameId: number, url: string): Promise<Result<string>> => {
      const path = await cacheCover(url, `manual-${gameId}-${Date.now()}`)
      const g = getGame(gameId)
      if (g) {
        const locked = new Set([...g.lockedFields, 'coverPath'])
        updateGame(gameId, { coverPath: path, lockedFields: [...locked] })
        flushNow()
      }
      return ok(path)
    }
  )

  handle('cover:setFromFile', async (gameId: number, src: string): Promise<Result<string>> => {
    const path = await importCoverFromLocal(src, `manual-${gameId}`)
    const g = getGame(gameId)
    if (g) {
      const locked = new Set([...g.lockedFields, 'coverPath'])
      updateGame(gameId, { coverPath: path, lockedFields: [...locked] })
      flushNow()
    }
    return ok(path)
  })

  /* ---- 启动与计时 ---- */
  handle(
    'game:launch',
    async (
      id: number,
      force = false
    ): Promise<
      Result<{
        mode: string
        elapsedReset: boolean
        warning?: string
        /** 需要用户二次确认：AppID 校验未通过 */
        needConfirm?: { appId: string; reason: string; name?: string }
      }>
    > => {
      const g = getGame(id)
      if (!g) throw new Error('游戏不存在')
      if (tracker.isActive()) {
        const st = tracker.getState()
        if (st) tracker.stop('switch')
      }
      // Steam 库内的游戏：若目录里带 steam_api.dll 等客户端组件，直接跑 exe 会触发
      // 「Steam 注册表路径不可写 / 未授权」，必须交给 Steam 客户端启动。
      let steamAppId = g.steamAppId || ''
      if (!steamAppId && g.exePath) {
        const info = resolveSteamGame(g.exePath)
        if (info && info.requiresSteam) {
          steamAppId = info.appId
          updateGame(id, { steamAppId, launchMode: 'steam' })
        }
      }
      let pids: Array<number | null> = []
      let mode: 'exe' | 'steam' | 'manual' = 'exe'
      let expectName: string | undefined
      let warning: string | undefined
      let steamDirty = false
      if ((g.launchMode === 'steam' || steamAppId) && steamAppId) {
        /*
         * AppID 解析：允许用户填纯数字、Steam 商店链接或 steam:// 协议链接，
         * 统一归一化成数字再交给 steam://rungameid/。
         */
        const parsed = parseAppId(steamAppId)
        if (parsed === null) {
          throw new Error(
            'Steam 启动需要有效的 AppID：请填纯数字，或粘贴 Steam 商店链接 / steam://rungameid/ 链接'
          )
        }
        steamAppId = String(parsed)
        if (g.steamAppId !== steamAppId) updateGame(id, { steamAppId })
        // AppID 是手输的：先做一次轻量校验，拦住「输错一位就启动到别的游戏」。
        // 网络不可用时 verifyAppId 会降级放行 —— 校验是防手误，不是鉴权。
        if (!force && !getSettings().steamSkipVerify) {
          const v = await verifyAppId(parsed)
          if (!v.ok) {
            return ok({
              mode: 'steam',
              elapsedReset: false,
              needConfirm: { appId: steamAppId, reason: v.reason || 'AppID 校验未通过', name: v.name }
            })
          }
        }
        // 上次异常退出可能把 Running 留在 1，这种脏值不能当成本次启动的证据
        steamDirty = steamAppRunning(steamAppId) === true
        const r = await launchSteam(steamAppId)
        warning = r.warning
        mode = 'steam'
        // Steam 由客户端拉起游戏主进程，这里记下目标进程名，交给计时器认领
        if (g.exePath) expectName = basename(g.exePath).toLowerCase()
      } else if (g.launchMode === 'manual') {
        // 仅计时：由用户自己在启动器之外启动游戏，这里只开始计时，不执行任何程序
        mode = 'manual'
      } else {
        const r = await launchLocal(g.exePath, g.workDir || g.gameDir)
        pids = [r.pid]
        expectName = r.exeName
        /*
         * 拿不到 PID 说明是「系统外壳代理启动」：进程不在本进程的作业对象里，
         * 枚举也看不到它，靠进程树判断存活会立刻把会话判死、把时长记成 0。
         * 这种情形改为手动计时（与「仅计时」一致），由用户点「结束计时」收尾。
         */
        mode = r.pid === null ? 'manual' : 'exe'
        warning = r.warning
      }
      tracker.start(id, pids, mode, expectName, steamAppId, steamDirty)
      updateGame(id, { lastPlayedAt: new Date().toISOString() })
      setSetting('last_game_id', String(id))
      flushNow()
      return ok({ mode, elapsedReset: true, warning })
    }
  )

  /**
   * 解析并校验用户输入的 AppID（设置页 / 启动前确认用）。
   * 接受纯数字、商店链接、steam:// 链接；校验失败会带上原因，网络异常则 offline=true 放行。
   */
  handle('steam:resolve', async (input: string) => {
    const appId = parseAppId(input)
    if (appId === null) {
      return ok({
        appId: '',
        ok: false as boolean,
        name: '',
        type: '',
        reason: '无法识别 AppID：请填纯数字、Steam 商店链接或 steam://rungameid/ 链接',
        offline: false
      })
    }
    const v = await verifyAppId(appId)
    return ok({
      appId: String(appId),
      ok: v.ok,
      name: v.name,
      type: v.type,
      reason: v.reason,
      offline: v.offline === true
    })
  })

  handle('game:stopTiming', (): Result<boolean> => {
    // tracker.stop() 会 emit 'stop'，由 bindTracker 统一入账（增量 + 明细），此处不再重复记账
    tracker.stop('manual')
    flushNow()
    return ok(true)
  })

  handle('game:playState', (): Result<import('@shared/types').PlayState | null> => ok(tracker.getState()))

  /* ---- 音乐 ---- */
  handle('music:state', (): Result<MusicState> => ok(musicState()))

  handle('music:addFiles', (paths: string[]): Result<MusicState> => {
    for (const p of paths) {
      if (!existsSync(p)) continue
      addTrack(p, basename(p, extname(p)))
    }
    flushNow()
    repairTracks()
    ensureDefaultTrack()
    flushNow()
    return ok(musicState())
  })

  handle('music:remove', (id: number): Result<MusicState> => {
    removeTrack(id)
    flushNow()
    return ok(musicState())
  })

  handle('music:reorder', (ids: number[]): Result<MusicState> => {
    reorderTracks(ids)
    flushNow()
    return ok(musicState())
  })

  handle('music:setEnabled', (enabled: boolean): Result<MusicState> => {
    saveSettings({ musicEnabled: enabled })
    return ok(musicState())
  })

  handle('music:setVolume', (v: number): Result<MusicState> => {
    saveSettings({ musicVolume: Math.max(0, Math.min(1, v)) })
    return ok(musicState())
  })

  handle('music:setCurrent', (id: number | null): Result<MusicState> => {
    setSetting('music_current', id == null ? '' : String(id))
    setSetting('music_time', '0')
    flushNow()
    return ok(musicState())
  })

  handle('music:saveTime', (t: number): Result<boolean> => {
    setSetting('music_time', String(Math.max(0, Math.round(t))))
    return ok(true)
  })

  handle('music:pickFiles', async (): Promise<Result<string[]>> => {
    const r = await dialog.showOpenDialog(mainWindow!, {
      title: '选择音乐文件',
      properties: ['openFile', 'multiSelections'],
      filters: [{ name: '音频', extensions: ['mp3', 'flac', 'wav', 'm4a', 'ogg', 'opus', 'aac'] }]
    })
    return ok(r.canceled ? [] : r.filePaths)
  })

  /* ---- 对话框 ---- */
  handle('dialog:pickFolder', async (): Promise<Result<string | null>> => {
    const r = await dialog.showOpenDialog(mainWindow!, {
      title: '选择游戏文件夹',
      properties: ['openDirectory']
    })
    return ok(r.canceled || !r.filePaths[0] ? null : r.filePaths[0])
  })

  handle('dialog:pickExe', async (): Promise<Result<string | null>> => {
    const r = await dialog.showOpenDialog(mainWindow!, {
      title: '选择游戏启动文件',
      properties: ['openFile'],
      filters: [
        { name: '可执行文件', extensions: ['exe', 'bat', 'cmd'] },
        { name: '所有文件', extensions: ['*'] }
      ]
    })
    return ok(r.canceled || !r.filePaths[0] ? null : r.filePaths[0])
  })

  handle('dialog:pickImage', async (): Promise<Result<string | null>> => {
    const r = await dialog.showOpenDialog(mainWindow!, {
      title: '选择主题图',
      properties: ['openFile'],
      filters: [{ name: '图片', extensions: ['jpg', 'jpeg', 'png', 'webp', 'gif', 'avif'] }]
    })
    return ok(r.canceled || !r.filePaths[0] ? null : r.filePaths[0])
  })

  handle('dialog:pickMusicDir', async (): Promise<Result<string | null>> => {
    const r = await dialog.showOpenDialog(mainWindow!, {
      title: '选择音乐目录',
      properties: ['openDirectory']
    })
    return ok(r.canceled || !r.filePaths[0] ? null : r.filePaths[0])
  })

  handle('music:scanDir', (dir: string): Result<string[]> => {
    if (!dir || !existsSync(dir)) return ok([])
    const exts = new Set(['.mp3', '.flac', '.wav', '.m4a', '.ogg', '.opus', '.aac'])
    try {
      return ok(
        readdirSync(dir)
          .filter((f) => exts.has(extname(f).toLowerCase()))
          .map((f) => join(dir, f))
      )
    } catch {
      return ok([])
    }
  })

  /* ---- 缓存与维护 ---- */
  handle('cache:info', (): Result<CacheInfo> => {
    const s = dbStats()
    const cachedCovers = new Set(listGames().map((g) => g.coverPath).filter(Boolean))
    let bytes = 0
    for (const p of cachedCovers) {
      try {
        if (existsSync(p)) bytes += statSync(p).size
      } catch {
        /* ignore */
      }
    }
    return ok({
      coverCount: s.coverCount,
      coverBytes: s.coverBytes,
      vndbCount: vndbCacheCount(),
      dbBytes: s.dbBytes,
      dbPath: s.dbPath,
      coverDir: s.coverDir
    })
  })

  handle('cache:clearVndb', (): Result<number> => ok(clearVndbCache()))

  handle('cache:clearOrphans', (): Result<number> => {
    const dir = coverDir()
    const used = new Set(listGames().map((g) => normalize(g.coverPath).toLowerCase()))
    let removed = 0
    try {
      for (const f of readdirSync(dir)) {
        const full = join(dir, f)
        if (!used.has(normalize(full).toLowerCase())) {
          try {
            unlinkSync(full)
            removed++
          } catch {
            /* ignore */
          }
        }
      }
    } catch {
      /* ignore */
    }
    const s = dbStats()
    return ok(removed)
  })

  handle('cache:updateAll', async (log?: boolean): Promise<Result<{ updated: number; failed: number }>> => {
    const games = listGames().filter((g) => g.vndbId)
    let updated = 0
    let failed = 0
    for (const g of games) {
      try {
        const item = await getVnById(g.vndbId)
        if (item) {
          await applyVndbToGame(g.id, item)
          updated++
        }
      } catch {
        failed++
      }
    }
    void log
    return ok({ updated, failed })
  })

  /* ---- 备份 ---- */
  handle('backup:export', async (): Promise<Result<string | null>> => {
    const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19)
    const target = join(backupDir(), `galzone-${stamp}.sqlite`)
    exportDatabase(target)
    const r = await dialog.showSaveDialog(mainWindow!, {
      title: '保存备份',
      defaultPath: join(app.getPath('documents'), `galzone-backup-${stamp}.sqlite`),
      filters: [{ name: 'SQLite 数据库', extensions: ['sqlite'] }]
    })
    if (r.canceled || !r.filePath) return ok(target)
    copyFileSync(target, r.filePath)
    return ok(r.filePath)
  })

  handle('backup:restore', async (): Promise<Result<boolean>> => {
    const r = await dialog.showOpenDialog(mainWindow!, {
      title: '选择备份文件',
      properties: ['openFile'],
      filters: [{ name: 'SQLite 数据库', extensions: ['sqlite', 'db', 'sqlite3'] }]
    })
    if (r.canceled || !r.filePaths[0]) return ok(false)
    const src = r.filePaths[0]
    flushNow()
    const target = dbStats().dbPath
    copyFileSync(target, `${target}.before-restore-${Date.now()}`)
    copyFileSync(src, target)
    app.relaunch()
    app.exit(0)
    return ok(true)
  })

  /* ---- 诊断：进程快照 ---- */
  handle('debug:proc', async (name: string): Promise<Result<unknown>> => {
    const { debugProbe } = await import('./services/tracker')
    return ok(await debugProbe(name))
  })

  /* ---- Steam 客户端健康检查 ---- */
  handle('steam:status', (): Result<unknown> => ok(steamStatus()))

  handle(
    'debug:steam',
    (appId: string): Result<{ probe: boolean | null; installed: boolean; running: boolean; webhelper: boolean }> => {
      const st = steamStatus()
      return ok({
        probe: steamAppRunning(String(appId || '')),
        installed: st.installed,
        running: st.running,
        webhelper: st.webhelper
      })
    }
  )


  handle('data:openDir', async (): Promise<Result<boolean>> => {
    await shell.openPath(dataDir())
    return ok(true)
  })

  /* ---- 窗口控制 ---- */
  ipcMain.handle('window:minimize', () => mainWindow?.minimize())
  ipcMain.handle('window:maximize', () => {
    if (!mainWindow) return false
    if (mainWindow.isMaximized()) mainWindow.unmaximize()
    else mainWindow.maximize()
    return mainWindow.isMaximized()
  })
  ipcMain.handle('window:close', () => mainWindow?.close())
  ipcMain.handle('window:isMaximized', () => mainWindow?.isMaximized() ?? false)
  ipcMain.handle('shell:openExternal', async (_e, url: string) => {
    if (/^https?:\/\//i.test(url) || url.startsWith('steam://')) {
      await shell.openExternal(url)
      return true
    }
    return false
  })
}

/* ------------------------------------------------------------------ */
/* 计时落库                                                            */
/* ------------------------------------------------------------------ */
function bindTracker(): void {
  // Steam 模式下用客户端注册表信号代替（不可靠的）进程枚举判定存活
  setSteamProbe((appId) => steamAppRunning(appId))
  // 进程表在管理员权限下是完整的，进程名比注册表脏值更可信
  setSteamNameProbe((name) => steamGameProcessAlive(name))

  tracker.on('stop', (payload: { gameId: number; seconds: number; delta: number; endedAt: string }) => {
    // delta 才是尚未入库的增量；seconds 是本次会话总时长，用于明细表
    if (payload.delta > 0) addPlaySeconds(payload.gameId, payload.delta, payload.endedAt)
    if (payload.seconds > 0) {
      insertSession(
        payload.gameId,
        new Date(Date.now() - payload.seconds * 1000).toISOString(),
        payload.endedAt,
        payload.seconds
      )
      flushNow()
    }
    mainWindow?.webContents.send('playtime:stopped', payload)
  })

  // Steam 没能拉起游戏：会话转手动计时，界面提示用户手动结束
  tracker.on('fallback', (payload: { gameId: number; reason: string }) => {
    mainWindow?.webContents.send('playtime:fallback', payload)
  })

  // 定期把进行中的时长写库，避免异常退出丢失（flushProgress 只返回尚未入库的增量）
  tracker.on('tick', (payload: { gameId: number; seconds: number }) => {
    if (payload.seconds > 0) {
      const flushed = tracker.flushProgress()
      if (flushed && flushed.seconds > 0) {
        addPlaySeconds(flushed.gameId, flushed.seconds, new Date().toISOString())
        flushNow()
      }
    }
    mainWindow?.webContents.send('playtime:tick', tracker.getState())
  })
}

/* ------------------------------------------------------------------ */
/* 生命周期                                                            */
/* ------------------------------------------------------------------ */
const gotLock = app.requestSingleInstanceLock()
if (!gotLock) {
  app.quit()
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore()
      mainWindow.focus()
    }
  })

  app.whenReady().then(async () => {
    registerGalzoneProtocol()
    await initDatabase()
    registerIpc()
    bindTracker()
    repairTracks()
    ensureDefaultTrack()
    // 音乐默认关闭
    if (getSetting('music_enabled') === null) setSetting('music_enabled', '0')
    flushNow()

    /*
     * 启动前自检完整性级别。
     * 低完整性下游戏会以只读身份运行，存档写不进游戏目录，现象看起来像
     * 「启动器读不到原存档」，实际是令牌级别不够。这里只记录级别，
     * 提示交给界面上的常驻提示条——不阻塞启动，也不会被无桌面环境吞掉。
     */
    integrity = await checkIntegrity()
    console.log('[galzone] 完整性级别:', integrity.level, 'rid=', integrity.rid)

    createWindow()
  })

  app.on('window-all-closed', () => {
    app.quit()
  })

  app.on('before-quit', () => {
    // 退出前保存游玩进度
    const flushed = tracker.flushProgress()
    if (flushed && flushed.seconds > 0) {
      addPlaySeconds(flushed.gameId, flushed.seconds, new Date().toISOString())
    }
    closeDatabase()
  })

  process.on('SIGINT', () => {
    closeDatabase()
    app.quit()
  })
}
