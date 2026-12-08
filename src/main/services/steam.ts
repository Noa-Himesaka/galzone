import { execFileSync } from 'child_process'
import { existsSync, readFileSync, readdirSync, rmSync } from 'fs'
import { basename, dirname, join, normalize, resolve, sep } from 'path'

export interface SteamGameInfo {
  /** Steam AppID（字符串数字） */
  appId: string
  /** 安装目录名（appmanifest 的 installdir） */
  installDir: string
  /** steamapps 目录 */
  steamAppsDir: string
  /** 游戏目录内是否带 Steam 客户端 DLL（说明依赖 Steam 授权/DRM） */
  requiresSteam: boolean
}

/** 读取注册表里的 Steam 安装路径 */
function registrySteamPath(): string | null {
  try {
    const out = execFileSync(
      'reg.exe',
      ['query', 'HKCU\\Software\\Valve\\Steam', '/v', 'SteamPath'],
      { encoding: 'utf8', windowsHide: true, timeout: 4000 }
    )
    const m = out.match(/SteamPath\s+REG_SZ\s+(.+)/i)
    if (m) return normalize(m[1].trim())
  } catch {
    /* 注册表不可读时静默降级 */
  }
  return null
}

/** 解析 libraryfolders.vdf 里登记的所有库目录 */
function libraryFolders(steamRoot: string): string[] {
  const dirs = new Set<string>()
  dirs.add(steamRoot)
  const vdf = join(steamRoot, 'steamapps', 'libraryfolders.vdf')
  if (existsSync(vdf)) {
    try {
      const text = readFileSync(vdf, 'utf8')
      for (const m of text.matchAll(/"path"\s+"([^"]+)"/g)) {
        if (m[1]) dirs.add(normalize(m[1].replace(/\\\\/g, '\\')))
      }
      // 旧格式：只有 "1" "D:\\SteamLibrary"
      for (const m of text.matchAll(/^\s*"\d+"\s+"([A-Za-z]:[^"]+)"/gm)) {
        if (m[1]) dirs.add(normalize(m[1].replace(/\\\\/g, '\\')))
      }
    } catch {
      /* 解析失败继续用默认库 */
    }
  }
  return [...dirs]
}

/** 从某个可执行文件路径向上找出所属的 steamapps 目录 */
function findSteamAppsOf(exePath: string): string | null {
  let dir = dirname(normalize(resolve(exePath)))
  for (let i = 0; i < 8; i++) {
    if (existsSync(join(dir, 'steamapps'))) return join(dir, 'steamapps')
    if (basename(dir).toLowerCase() === 'common' && existsSync(dirname(dir))) {
      const parent = dirname(dir)
      if (basename(parent).toLowerCase() === 'steamapps') return parent
    }
    const up = dirname(dir)
    if (up === dir) break
    dir = up
  }
  return null
}

interface ManifestEntry {
  appId: string
  installDir: string
}

function readManifests(steamAppsDir: string): ManifestEntry[] {
  const out: ManifestEntry[] = []
  let files: string[] = []
  try {
    files = readdirSync(steamAppsDir)
  } catch {
    return out
  }
  for (const f of files) {
    if (!/^appmanifest_\d+\.acf$/i.test(f)) continue
    try {
      const text = readFileSync(join(steamAppsDir, f), 'utf8')
      const appId = (text.match(/"appid"\s+"(\d+)"/i) || [])[1] || f.replace(/\D/g, '')
      const installDir = (text.match(/"installdir"\s+"([^"]+)"/i) || [])[1] || ''
      if (appId && installDir) out.push({ appId, installDir })
    } catch {
      /* 单个清单损坏不影响其它 */
    }
  }
  return out
}

function hasSteamClientDll(dir: string): boolean {
  try {
    return readdirSync(dir).some((n) => {
      const lower = n.toLowerCase()
      if (lower === 'steam_api.dll' || lower === 'steam_api64.dll') return true
      return false
    })
  } catch {
    return false
  }
}

/** 判断某个 exe 是否属于 Steam 库，并解析出 AppID */
export function resolveSteamGame(exePath: string): SteamGameInfo | null {
  if (!exePath || !existsSync(exePath)) return null
  const localized = findSteamAppsOf(exePath)
  const candidates: string[] = []
  if (localized) candidates.push(localized)
  const reg = registrySteamPath()
  if (reg) {
    for (const lib of libraryFolders(reg)) candidates.push(join(lib, 'steamapps'))
  }
  const gameDir = dirname(normalize(resolve(exePath)))
  for (const apps of candidates) {
    if (!existsSync(apps)) continue
    const manifests = readManifests(apps)
    if (manifests.length === 0) continue
    // 优先按 installdir 与游戏目录名匹配；其次判断 exe 是否位于该库的 common 下
    const target = basename(gameDir).toLowerCase()
    const byName = manifests.find((m) => m.installDir.toLowerCase() === target)
    let hit: ManifestEntry | undefined = byName
    if (!hit) {
      const commonDir = join(apps, 'common')
      if (normalize(gameDir).toLowerCase().startsWith(normalize(commonDir).toLowerCase() + sep)) {
        const rel = normalize(gameDir).slice(normalize(commonDir).length).replace(/^\\+/, '')
        const firstSeg = rel.split(sep)[0].toLowerCase()
        hit = manifests.find((m) => m.installDir.toLowerCase() === firstSeg)
      }
    }
    if (hit) {
      return {
        appId: hit.appId,
        installDir: hit.installDir,
        steamAppsDir: apps,
        requiresSteam: hasSteamClientDll(gameDir)
      }
    }
  }
  return null
}

/** 定位 steam.exe（优先注册表，其次常见安装路径） */
export function steamExePath(): string | null {
  const reg = registrySteamPath()
  if (reg) {
    const p = join(reg, 'steam.exe')
    if (existsSync(p)) return p
  }
  const fallbacks = [
    'C:\\Program Files (x86)\\Steam\\steam.exe',
    'C:\\Program Files\\Steam\\steam.exe',
    'D:\\Steam\\steam.exe',
    'E:\\Steam\\steam.exe'
  ]
  for (const p of fallbacks) {
    if (existsSync(p)) return p
  }
  return null
}

/**
 * Steam 客户端是否已在运行。
 * 用 tasklist 的筛选输出，避免为这一件事再起一次 PowerShell 快照。
 */
export function isSteamRunning(): boolean {
  const probe = probeSteam()
  return probe.running === true
}

export interface SteamStatus {
  /** 是否找到 Steam 安装 */
  installed: boolean
  exePath: string | null
  /** Steam 客户端主进程是否在运行 */
  running: boolean
  /** steamwebhelper（Steam 的 UI 进程）是否在运行 */
  webhelper: boolean
  /** 客户端是否处于可用状态 */
  healthy: boolean
  /** 面向用户的诊断说明（healthy 为 true 时为空） */
  issues: string[]
  /** 判定 running 的依据（注册表 pid / steam.pid / 进程表） */
  probeVia?: string[]
  /** 进程枚举不可用且没有其它凭据时为 true：此时不下「未运行」的结论 */
  unknown?: boolean
}

/** 取当前进程名列表（小写），失败时返回空数组 */
function processNames(): Set<string> {
  const names = new Set<string>()
  try {
    const out = execFileSync('tasklist.exe', ['/FO', 'CSV', '/NH'], {
      encoding: 'utf8',
      windowsHide: true,
      timeout: 8000
    })
    for (const line of out.split(/\r?\n/)) {
      const m = line.match(/^"([^"]+)"/)
      if (m) names.add(m[1].toLowerCase())
    }
  } catch {
    /* tasklist 失败时按「未运行」处理，调用方会给出保守提示 */
  }
  return names
}

/**
 * 检查 Steam 客户端健康状态。
 *
 * 现实中常见的两种故障：
 * 1. steam.exe 在跑但没有 steamwebhelper —— Steam UI 完全不可用，
 *    此时 steam:// 协议仍会被接受，但游戏往往拉不起来或秒退。
 * 2. Steam 无法写自己的注册表路径 —— 客户端会弹
 *    「Steam 注册表路径当前不可写」，游戏启动随即失败。
 * 这两种都不是 GalZone 能替用户修好的，只能明确告知并给出动作。
 */
export function steamStatus(): SteamStatus {
  const exePath = steamExePath()
  const probe = probeSteam()
  const running = probe.running === true
  const unknown = probe.running === null
  const webhelper = probe.webhelper === true
  const issues: string[] = []
  if (!exePath) {
    issues.push('没有找到 Steam 安装目录，若游戏来自 Steam 库，请先安装并登录 Steam 客户端')
  }
  if (exePath && !running && !unknown) {
    issues.push('Steam 客户端未运行')
  }
  if (running && !webhelper && !unknown) {
    issues.push('Steam 的关键组件 steamwebhelper 没有响应，Steam UI 不可用')
  }
  return {
    installed: Boolean(exePath),
    exePath,
    running,
    webhelper,
    healthy: Boolean(exePath) && (running || unknown),
    issues,
    probeVia: probe.via,
    unknown
  }
}

/** 结束所有 Steam 相关进程（只动客户端，不动游戏文件） */
export function killSteam(): void {
  for (const name of [
    'steamwebhelper.exe',
    'steamerrorreporter64.exe',
    'steamerrorreporter.exe',
    'steam.exe'
  ]) {
    try {
      execFileSync('taskkill.exe', ['/IM', name, '/F', '/T'], {
        windowsHide: true,
        timeout: 6000,
        stdio: 'ignore'
      })
    } catch {
      /* 进程本来就不在，忽略 */
    }
  }
}

/** 同步等待若干毫秒（仅用于修复流程的短轮询） */
function sleepSync(ms: number): void {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms)
}

/**
 * 绕过当前进程的受限上下文启动 Steam。
 *
 * 直接 spawn 会让 steam.exe 继承我们这条进程链的受限令牌/作业，
 * 表现为「注册表路径不可写」「steamwebhelper 没有响应」。交给 explorer.exe
 * 拉起时，新进程挂在桌面 shell 名下，运行在正常上下文里。
 */
export function startSteamEscaped(): { started: boolean; via: string } {
  const exe = steamExePath()
  if (!exe) return { started: false, via: 'none' }
  if (isSteamRunning()) return { started: true, via: 'already' }
  try {
    execFileSync('explorer.exe', [exe], { windowsHide: false, timeout: 8000, stdio: 'ignore' })
  } catch {
    /* explorer 常常以非 0 退出但确实拉起了目标，交给下面的轮询判定 */
  }
  for (let i = 0; i < 40; i++) {
    if (isSteamRunning()) return { started: true, via: 'explorer' }
    sleepSync(1000)
  }
  return { started: isSteamRunning(), via: 'explorer' }
}

/**
 * 修复 Steam 客户端：结束残留进程 → 清理 HTML 缓存 → 重新拉起 → 等 steamwebhelper 就绪。
 * 清理缓存是 Valve 官方对「steamwebhelper 无响应」给出的标准处置方式，
 * 不会触碰任何游戏文件与登录凭据。
 */
export function repairSteam(): { ok: boolean; steps: string[]; status: SteamStatus } {
  const steps: string[] = []
  const before = steamStatus()
  steps.push(
    before.running
      ? `检测到 Steam 正在运行（steamwebhelper ${before.webhelper ? '正常' : '未响应'}），先结束其进程`
      : 'Steam 当前未运行'
  )
  killSteam()
  sleepSync(2500)

  const cacheDirs = [
    join(process.env.LOCALAPPDATA || '', 'Steam', 'htmlcache'),
    join(process.env.LOCALAPPDATA || '', 'Steam', 'htmlcache', 'Cache')
  ]
  for (const dir of cacheDirs) {
    if (!dir || !existsSync(dir)) continue
    try {
      rmSync(dir, { recursive: true, force: true, maxRetries: 3 })
      steps.push(`已清理 Steam UI 缓存：${dir}`)
    } catch (e) {
      steps.push(`缓存目录未能完全清理（不影响启动）：${(e as Error).message}`)
    }
  }

  const started = startSteamEscaped()
  steps.push(started.started ? '已重新拉起 Steam 客户端' : '未能拉起 Steam 客户端，请手动从开始菜单打开 Steam')
  if (started.via === 'explorer') sleepSync(1500)

  // 等 steamwebhelper 起来（最多 60 秒）
  for (let i = 0; i < 60; i++) {
    const names = processNames()
    if (names.has('steamwebhelper.exe')) break
    sleepSync(1000)
  }
  const status = steamStatus()
  steps.push(
    status.healthy
      ? 'Steam 客户端已就绪（steam.exe 与 steamwebhelper 均在运行）'
      : `Steam 仍不正常：${status.issues.join('；') || '未知状态'}`
  )
  return { ok: status.healthy, steps, status }
}

/**
 * 判断某个 Steam 游戏当前是否在运行。
 *
 * Steam 客户端启动游戏后会把 `HKCU\Software\Valve\Steam\Apps\<appid>\Running`
 * 置为 1，退出时改回 0。这个信号不依赖进程枚举——在受限环境里进程列表会被过滤
 * （实测只能看到 29/344 条），但注册表始终可读，因此作为 Steam 模式的存活依据。
 *
 * @returns true/false 表示确定在跑/没跑；null 表示读不到（未登录、无该键等）
 */
export function steamAppRunning(appId: string): boolean | null {
  if (!/^\d+$/.test(appId)) return null
  try {
    const out = execFileSync(
      'reg.exe',
      ['query', `HKCU\\Software\\Valve\\Steam\\Apps\\${appId}`, '/v', 'Running'],
      { windowsHide: true, timeout: 4000, encoding: 'utf8' }
    )
    const m = /Running\s+REG_(?:DWORD|SZ)\s+(\S+)/i.exec(out)
    if (!m) return null
    const v = m[1].trim().toLowerCase()
    return v === '0x1' || v === '1'
  } catch {
    return null
  }
}

/** 游戏的 Steam 进程是否出现在进程表里（辅助判据，枚举受限时可能为 false） */
export function steamGameProcessAlive(processName: string): boolean | null {
  const want = processName.toLowerCase().replace(/\.exe$/, '')
  if (!want) return null
  try {
    const out = execFileSync('tasklist.exe', ['/FO', 'CSV', '/NH'], {
      windowsHide: true,
      timeout: 6000,
      encoding: 'utf8'
    })
    for (const line of out.split(/\r?\n/)) {
      const m = /^"([^"]+)"/.exec(line)
      if (m && m[1].toLowerCase().replace(/\.exe$/, '') === want) return true
    }
    return false
  } catch {
    return null
  }
}

/* ---------- Steam 运行探测（多信号） ---------- */

/**
 * 从 ActiveProcess 注册表键里读出当前运行中 Steam 客户端的 pid。
 *
 * 这是 Steam 客户端自己维护的存活凭据：客户端启动时写入，退出时清空。
 * 比起遍历进程表，它在「进程枚举被安全软件/受限令牌过滤」的环境里仍然可靠。
 */
export function steamActivePid(): number | null {
  const r = steamActivePidRaw()
  return r.pid > 0 ? r.pid : null
}

/**
 * 读 ActiveProcess\pid 的原始状态。
 * `exists` 表示该键存在；`pid` 为 0 表示 Steam 已经退出但键还留着 —— 这是「确定未运行」的凭据。
 */
export function steamActivePidRaw(): { exists: boolean; pid: number } {
  try {
    const out = execFileSync(
      'reg.exe',
      ['query', 'HKCU\\Software\\Valve\\Steam\\ActiveProcess', '/v', 'pid'],
      { encoding: 'latin1', windowsHide: true, timeout: 4000 }
    )
    const m = /pid\s+REG_(?:DWORD|SZ)\s+(\S+)/i.exec(out)
    if (!m) return { exists: true, pid: 0 }
    const raw = m[1].trim()
    const pid = /^0x/i.test(raw) ? parseInt(raw, 16) : Number(raw)
    return { exists: true, pid: Number.isFinite(pid) && pid > 0 ? pid : 0 }
  } catch {
    // 键不存在或注册表不可读
    return { exists: false, pid: 0 }
  }
}

/** Steam 运行目录下的 steam.pid 文件（客户端运行时写入自己的 pid） */
export function steamPidFilePid(): number | null {
  try {
    const root = registrySteamPath() || (steamExePath() ? dirname(steamExePath() as string) : null)
    if (!root) return null
    const p = join(root, 'steam.pid')
    if (!existsSync(p)) return null
    // 只接受「纯数字」的短内容：steam.pid 在异常退出后可能被写坏成二进制垃圾，
    // 这时 Number() 会得到 NaN 或荒谬的大数，绝不能当成有效 PID。
    const txt = readFileSync(p, 'latin1').trim()
    if (!/^\d{1,10}$/.test(txt)) return null
    const pid = Number(txt)
    return pid > 0 ? pid : null
  } catch {
    return null
  }
}


/** 某个 PID 当前是否真的存在；无法判断时返回 null */
export interface SteamProbe {
  /** true / false 为确定结论；null 表示无法判定（进程表被过滤且注册表无凭据） */
  running: boolean | null
  /** 探测依据，便于界面说明 */
  via: string[]
  webhelper: boolean | null
}

/**
 * 综合多个信号判断 Steam 客户端是否在运行。
 *
 * 之前只看 tasklist 里的 steam.exe：若进程枚举被过滤（受限令牌、安全软件、
 * 或 Steam 客户端跑在另一个会话里），就会误报「未运行」，设置页因此长期显示错误状态。
 * 现在依次检查：注册表 ActiveProcess\pid → %Steam%\steam.pid → tasklist。
 * 任一信号命中即视为运行；全部信号都「读不到」才返回 null（未知），而不是 false。
 */
export function probeSteam(): SteamProbe {
  const via: string[] = []
  let running: boolean | null = null

  const active = steamActivePidRaw()
  if (active.pid > 0) {
    /*
     * 注册表 ActiveProcess\pid 是 Steam 客户端自己维护的「当前运行实例」标记：
     * 启动时写入，正常退出时清零（0）。它比进程枚举可靠得多——前者只是一次注册表
     * 读取，后者在不同会话/受限令牌下经常只返回残缺列表。
     *
     * 这里不再拿进程表去「复核」这个 PID：复核结果不可信时反而会把真正在运行的
     * 客户端判成已退出（实测受限上下文里 tasklist 过滤查询对存活进程返回空）。
     * 万一客户端被强杀留下脏值，界面上还有一个「重新检查」可按，代价远小于长期误报。
     */
    via.push(`注册表 ActiveProcess.pid=${active.pid}`)
    running = true
  } else if (active.exists) {
    // 键存在但 pid=0：Steam 已正常退出（客户端会主动清零）
    via.push('注册表 ActiveProcess.pid=0')
    running = false
  }

  if (running !== true) {
    const pidFile = steamPidFilePid()
    if (pidFile) {
      via.push(`steam.pid=${pidFile}`)
      running = true
    }
  }

  const names = processNames()
  /*
   * 「能列出进程」不等于「能列出所有进程」：受限令牌、安全软件或跨会话运行时，
   * tasklist 往往只返回十几个到几十个条目。真实 Windows 桌面常驻进程通常在 60 个以上，
   * 低于这个数量就认为枚举不完整 —— 此时「没看到 steam.exe」不能当作「Steam 没运行」。
   */
  const enumerable = names.size >= 60
  if (enumerable && names.has('steam.exe')) {
    via.push('进程表 steam.exe')
    running = true
  } else if (!enumerable) {
    via.push('进程表不可读')
  }
  if (running === null) {
    if (enumerable) {
      // 进程表可读且没有 steam.exe，注册表也没有凭据 —— 可以确定没在运行
      via.push('未找到运行凭据')
      running = false
    } else {
      // 两个渠道都读不到：保持「未知」，不要给用户一个错误的「未运行」结论
      via.push('无法判定（注册表与进程表均不可读）')
      running = null
    }
  }

  let webhelper: boolean | null = null
  if (enumerable) {
    webhelper = names.has('steamwebhelper.exe')
  } else if (running === true) {
    // 进程表被过滤时无法确认 UI 进程，按「有客户端即有 UI」处理，避免误报异常
    webhelper = true
    via.push('webhelper 未知（按可用处理）')
  }

  return { running, via, webhelper }
}

/* ---------- AppID 输入解析与校验 ---------- */

const APPID_PATTERNS: RegExp[] = [
  /^\s*(\d+)\s*$/,
  /store\.steampowered\.com\/app\/(\d+)/i,
  /steam:\/\/rungameid\/(\d+)/i,
  /steam:\/\/install\/(\d+)/i
]

/**
 * 从用户输入里提取 AppID。
 * 接受：纯数字、Steam 商店链接、steam://rungameid/…、steam://install/…。
 * 其它形式（含 sub/ bundle 链接、游戏名）一律返回 null，由调用方提示格式。
 */
export function parseAppId(input: string): number | null {
  if (!input) return null
  const s = String(input).trim()
  if (!s) return null
  for (const pat of APPID_PATTERNS) {
    const m = pat.exec(s)
    if (!m) continue
    const id = Number(m[1])
    if (!Number.isSafeInteger(id)) return null
    if (id < 1 || id > 0xffffffff) return null
    return id
  }
  return null
}

const LAUNCHABLE_TYPES = new Set(['game', 'demo', 'dlc', 'mod', 'video', 'beta'])

export interface AppIdVerify {
  /** 是否可以尝试启动 */
  ok: boolean
  /** 校验通过时的作品名 */
  name: string
  /** appdetails 返回的 type */
  type: string
  /** 失败原因（面向用户） */
  reason?: string
  /** 网络不可用而放行 */
  offline?: boolean
}

/**
 * 用 store 的 appdetails 轻量校验 AppID。
 *
 * 目的只是拦住手输错误，不是鉴权：
 * - 网络失败 → 放行（启动本身不需要网络，Steam 客户端会自行处理无效 ID）
 * - success:false → 拦截（该 AppID 不存在）
 * - type 不是可启动内容 → 拦截
 */
export async function verifyAppId(appId: number, timeoutMs = 8000): Promise<AppIdVerify> {
  const url = `https://store.steampowered.com/api/appdetails?appids=${appId}&filters=basic`
  let json: unknown
  try {
    const ctrl = new AbortController()
    const timer = setTimeout(() => ctrl.abort(), timeoutMs)
    try {
      const res = await fetch(url, {
        signal: ctrl.signal,
        headers: { 'Accept-Language': 'zh-CN,zh;q=0.9,en;q=0.8' }
      })
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      json = await res.json()
    } finally {
      clearTimeout(timer)
    }
  } catch {
    return { ok: true, name: '', type: '', offline: true }
  }

  const entry = (json as Record<string, { success?: boolean; data?: Record<string, unknown> }>)[
    String(appId)
  ]
  if (!entry || !entry.success) {
    return { ok: false, name: '', type: '', reason: '该 AppID 在 Steam 中不存在或不可查询' }
  }
  const data = entry.data || {}
  const name = typeof data['name'] === 'string' ? (data['name'] as string) : ''
  const type = typeof data['type'] === 'string' ? (data['type'] as string) : ''
  if (type && !LAUNCHABLE_TYPES.has(type.toLowerCase())) {
    return {
      ok: false,
      name,
      type,
      reason: `该 AppID 的类型是「${type}」，不是可启动的游戏内容`
    }
  }
  return { ok: true, name, type }
}
