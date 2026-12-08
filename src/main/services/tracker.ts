import { execFile } from 'child_process'
import { EventEmitter } from 'events'
import type { PlayState } from '@shared/types'

const POLL_MS = 2500
/** 认领窗口内的高频轮询间隔（steam:// 拉起的游戏存活窗口可能只有几秒） */
const FAST_POLL_MS = 1200
/** 由第三方客户端拉起时，等待目标进程出现的最长时间 */
const CREATE_CLAIM_MS = 45000
const PERSIST_MS = 20000
/** 启动器进程可能在首次轮询前就退出（start /b 之类），此窗口内允许「收养」新出现的子进程 */
const ADOPT_WINDOW_MS = 12000

/** 这些进程即使出现在进程树里也不应计入游玩时间 */
const IGNORED_NAMES = new Set([
  'steam.exe',
  'steamwebhelper.exe',
  'steamservice.exe',
  'gameoverlayui.exe',
  'steamerrorreporter.exe',
  'steamerrorreporter64.exe',
  'explorer.exe',
  'runtimebroker.exe',
  'searchhost.exe',
  'shellexperiencehost.exe',
  'applicationframehost.exe',
  'textinputhost.exe',
  'conhost.exe',
  'werfault.exe',
  'dwm.exe',
  'taskmgr.exe',
  'galzone.exe',
  'galzonecore.exe',
  'electron.exe',
  'node.exe',
  'crashpad_handler.exe',
  'am_delta.exe',
  'powershell.exe',
  'pwsh.exe',
  'wscript.exe',
  'cscript.exe'
])

interface ProcInfo {
  pid: number
  ppid: number
  name: string
  /** 进程创建时间（毫秒时间戳），无法获取时为 0 */
  created: number
}

interface TrackedProc {
  pid: number
  name: string
  firstSeen: number
  lastSeen: number
}

/** 当前会话 */
interface Session {
  gameId: number
  rootPids: number[]
  startedAt: number
  /** 上次结算计时的时刻 */
  lastTickAt: number
  tracked: Map<number, TrackedProc>
  manual: boolean
  /** 本会话累计秒数（单调递增，不含 lastTickAt 之后的区间） */
  elapsed: number
  /** 已经写入数据库的秒数，用于计算增量，避免重复累加 */
  persisted: number
  lastPersist: number
  /** 连续多少次轮询没有存活进程 */
  deadPolls: number
  /** 是否曾经观测到任一跟踪进程存活 */
  everAlive: boolean
  /** 期望出现的目标进程名（小写）；外壳启动时拿不到 PID，靠它认领进程 */
  expectName: string
  /** Steam 模式下的 AppID，用于读取客户端注册表的运行状态 */
  steamAppId: string
  /**
   * 启动前该 AppID 的 Running 已经为 1（上次崩溃没清干净）。
   * 此时不能用它当「已启动」的证据，必须先看到归零一次。
   */
  steamDirty: boolean
  /** 本次会话中 Running 是否归零过（用于解除 steamDirty） */
  steamSawFalse: boolean
  /** 启动方式：exe 直接跟踪；steam 由客户端拉起；manual 仅计时 */
  mode: 'exe' | 'steam' | 'manual'
  /** 进程由别的会话创建，存活判定只靠 process.kill(pid, 0)（当前启动链不再产生这种会话） */
  external: boolean
}

/** 最近一次快照失败的原因（成功时为空串），供诊断接口读取 */
export let lastSnapshotError = ''

let cachedSteamProbe: ((appId: string) => boolean | null) | null = null

/**
 * 注入 Steam 运行状态探针。
 *
 * 为什么不能只靠进程名：Steam 把游戏挂在客户端自己的作业对象下，启动器在部分
 * 环境下枚举不到这些进程（本机实测只能看到 29/344 条）。Steam 客户端会把
 * `HKCU\Software\Valve\Steam\Apps\<appid>\Running` 置 1，这个信号不依赖
 * 任何进程枚举，判定更可靠，因此 Steam 模式优先用它。
 */
let cachedSteamNameProbe: ((name: string) => boolean | null) | null = null

/**
 * 注册「按进程名判定 Steam 游戏是否在跑」的探针。
 *
 * 高完整性运行下进程表是完整的，进程名匹配比注册表更直接：注册表的 Running
 * 值可能残留为 1（上次崩溃遗留），而进程名只在游戏真的跑着时才会命中。
 */
export function setSteamNameProbe(fn: (name: string) => boolean | null): void {
  cachedSteamNameProbe = fn
}

export function setSteamProbe(fn: (appId: string) => boolean | null): void {
  cachedSteamProbe = fn
}

/** 一次进程快照：Get-Process 给全集与创建时间 */
function psSnapshot(): Promise<ProcInfo[]> {
  return new Promise((resolve) => {
    const cmd =
      'Get-Process -ErrorAction SilentlyContinue | ForEach-Object { $st = 0; try { $st = [int64](($_.StartTime.ToUniversalTime() - [datetime]\'1970-01-01T00:00:00Z\').TotalMilliseconds) } catch { $st = 0 }; "$($_.Id),$($_.ProcessName),$st" }'
    execFile(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', cmd],
      { windowsHide: true, timeout: 12000, maxBuffer: 16 * 1024 * 1024 },
      (err, stdout) => {
        if (err || !stdout) {
          lastSnapshotError = err ? String(err.message || err) : 'empty stdout'
          resolve([])
          return
        }
        const list: ProcInfo[] = []
        for (const line of stdout.split(/\r?\n/)) {
          const parts = line.trim().split(',')
          if (parts.length < 3) continue
          const pid = Number(parts[0])
          const name = parts[1].trim().toLowerCase()
          const created = Number(parts[2]) || 0
          if (!Number.isFinite(pid) || !name) continue
          list.push({ pid, ppid: 0, name, created })
        }
        lastSnapshotError = ''
        resolve(list)
      }
    )
  })
}

/** 父进程关系单独取；拿不到时 ppid 记为 0，只影响进程树扩散，不影响按名字认领 */
function parentMap(): Promise<Map<number, number>> {
  return new Promise((resolve) => {
    const cmd =
      'Get-CimInstance Win32_Process -ErrorAction SilentlyContinue | ForEach-Object { "$($_.ProcessId),$($_.ParentProcessId)" }'
    execFile(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', cmd],
      { windowsHide: true, timeout: 12000, maxBuffer: 16 * 1024 * 1024 },
      (err, stdout) => {
        const map = new Map<number, number>()
        if (err || !stdout) {
          resolve(map)
          return
        }
        for (const line of stdout.split(/\r?\n/)) {
          const parts = line.trim().split(',')
          if (parts.length < 2) continue
          const pid = Number(parts[0])
          const ppid = Number(parts[1])
          if (Number.isFinite(pid) && Number.isFinite(ppid)) map.set(pid, ppid)
        }
        resolve(map)
      }
    )
  })
}

export async function snapshotProcesses(): Promise<ProcInfo[]> {
  const [list, parents] = await Promise.all([psSnapshot(), parentMap()])
  for (const p of list) {
    const ppid = parents.get(p.pid)
    if (ppid) p.ppid = ppid
  }
  return list
}

export async function debugProbe(name: string): Promise<{
  count: number
  error: string
  matched: number
  sample: string[]
}> {
  const list = await snapshotProcesses()
  const target = name.toLowerCase()
  const hits = list.filter((p) => p.name === target)
  return {
    count: list.length,
    error: lastSnapshotError,
    matched: hits.length,
    sample: (hits.length ? hits : list).slice(0, 16).map((p) => `${p.pid}|${p.ppid}|${p.name}|${p.created}`)
  }
}

/** 这些名字出现在跟踪集合里也不代表游戏在跑 */
function isIgnored(name: string): boolean {
  if (!name) return false
  return IGNORED_NAMES.has(name.toLowerCase())
}

/**
 * 游玩时长跟踪。
 *
 * 设计要点：
 * 1. 以「启动器拿到的 PID」为根，按父子关系扩散成进程树——很多 galgame 是
 *    启动器 + 主进程两段式，最初 spawn 的那个进程几十毫秒就退了。
 * 2. 根进程立刻消失（start /b 之类）时无法扩树，因此在启动后的一小段窗口里
 *    「收养」新出现的进程；若已知目标进程名（steam:// 方式），在更长窗口里
 *    按名字 + 创建时间认领。
 * 3. Steam 客户端、资源管理器、运行时宿主等一律忽略，避免把客户端时长算进游戏。
 * 4. 时间以墙钟推进而不是累加轮询间隔，进程突然消失也不会漏秒。
 */
class PlaytimeTracker extends EventEmitter {
  private session: Session | null = null
  private pollTimer: NodeJS.Timeout | null = null
  private polling = false

  isActive(): boolean {
    return this.session !== null
  }

  getState(): PlayState | null {
    if (!this.session) return null
    return {
      gameId: this.session.gameId,
      startedAt: this.session.startedAt,
      // 以墙钟推进，避免轮询间隔内的时间丢失
      elapsedSeconds: this.liveElapsed(this.session),
      pids: [...this.session.tracked.keys()],
      manual: this.session.manual
    }
  }

  /**
   * 会话真实已游玩秒数（已结算 + 本次未结算区间）。
   *
   * 只有确实观测到游戏进程存活后才开始累计：steam:// 启动后游戏可能几十秒
   * 才出现，或根本没能启动（未登录、未安装等）。若不做这个闸门，等待期间的
   * 时间会被当成游玩时长记进数据库，等于给用户凭空加时长。
   * 「仅计时」模式由用户手动开始/结束，不设闸门。
   */
  private liveElapsed(s: Session): number {
    if (!s.manual && !s.everAlive) return 0
    return s.elapsed + Math.max(0, (Date.now() - s.lastTickAt) / 1000)
  }

  /**
   * 开始计时。
   * @param pids 启动器拿到的主进程 PID（可能为 null，例如 steam:// 方式）
   * @param mode 'exe' 自动跟踪进程树；'steam' / 'manual' 采用手动结束模式
   */
  start(
    gameId: number,
    pids: (number | null)[],
    mode: Session['mode'],
    expectName?: string,
    steamAppId?: string,
    steamDirty = false,
    external = false
  ): PlayState {
    if (this.session) this.stop('switch')
    const tracked = new Map<number, TrackedProc>()
    const now = Date.now()
    const roots = pids.filter((p): p is number => typeof p === 'number' && p > 0)
    for (const pid of roots) {
      tracked.set(pid, { pid, name: '', firstSeen: now, lastSeen: now })
    }
    this.session = {
      gameId,
      external,
      rootPids: roots,
      startedAt: now,
      lastTickAt: now,
      tracked,
      /*
       * 手动模式只用于「仅计时」。steam:// 启动拿不到 PID，但只要有 AppID 就能
       * 读客户端注册表的 Running 值判定存活（进程枚举在受限环境下不可靠），
       * 因此 steam 模式不算手动；只有「既没有 PID、也没有进程名、也没有 AppID」
       * 时才退化为纯手动计时。
       */
      manual:
        mode === 'manual' ||
        (roots.length === 0 && !expectName && !(mode === 'steam' && steamAppId)),
      elapsed: 0,
      persisted: 0,
      lastPersist: now,
      deadPolls: 0,
      everAlive: false,
      expectName: expectName ? expectName.toLowerCase() : '',
      steamAppId: steamAppId && /^\d+$/.test(steamAppId) ? steamAppId : '',
      steamDirty,
      steamSawFalse: false,
      mode
    }
    this.startPolling()
    void this.poll()
    this.emit('start', this.getState())
    return this.getState() as PlayState
  }

  /**
   * 结束会话。
   * @returns seconds = 本次会话总秒数（用于 play_sessions 明细）；
   *          delta   = 尚未写入数据库的增量（用于累加到 total_seconds，避免重复累加）
   */
  stop(reason: string): { gameId: number; seconds: number; delta: number; endedAt: string } | null {
    const s = this.session
    this.session = null
    this.stopPolling()
    if (!s) return null
    const total = Math.max(0, Math.round(this.liveElapsed(s)))
    const delta = Math.max(0, total - s.persisted)
    const payload = { gameId: s.gameId, seconds: total, delta, endedAt: new Date().toISOString() }
    this.emit('stop', { ...payload, reason })
    return payload
  }

  /**
   * 进行中落盘：返回自上次落盘以来新增的秒数，并把该增量标记为已写入。
   * 不重置 elapsed，保证会话总时长单调递增，供最终结算使用。
   */
  flushProgress(): { gameId: number; seconds: number; total: number } | null {
    const s = this.session
    if (!s) return null
    const total = Math.max(0, Math.round(this.liveElapsed(s)))
    const delta = Math.max(0, total - s.persisted)
    if (delta <= 0) return null
    s.persisted = total
    s.lastPersist = Date.now()
    return { gameId: s.gameId, seconds: delta, total }
  }

  private startPolling(): void {
    this.stopPolling()
    this.schedulePoll()
  }

  /**
   * 自适应轮询：steam:// 由客户端拉起游戏，进程可能在启动后几十秒才出现、且存活窗口短，
   * 固定 5 秒间隔容易整个错过。认领窗口内（或尚未观测到存活时）缩短到 2 秒。
   */
  private schedulePoll(): void {
    const s = this.session
    if (!s) return
    const claiming = !s.everAlive && Date.now() - s.startedAt < (s.expectName ? CREATE_CLAIM_MS : POLL_MS * 3)
    const wait = claiming ? FAST_POLL_MS : POLL_MS
    this.pollTimer = setTimeout(() => {
      this.pollTimer = null
      void this.poll().finally(() => {
        if (this.session === s) this.schedulePoll()
      })
    }, wait)
  }

  private stopPolling(): void {
    if (this.pollTimer) {
      clearTimeout(this.pollTimer)
      this.pollTimer = null
    }
  }

  private async poll(): Promise<void> {
    const s = this.session
    if (!s || this.polling) return
    this.polling = true
    try {
      const procs = await snapshotProcesses()
      // 轮询期间会话可能已经切换或结束
      if (!this.session || this.session !== s) return
      /*
       * Steam 模式优先用客户端注册表判定存活。
       * Steam 把游戏进程挂在自己的作业对象下，启动器在部分环境下枚举不到
       * （本机实测只能看到 29/344 条），靠进程名认领会永远失败。
       * HKCU\\Software\\Valve\\Steam\\Apps\\<appid>\\Running 不依赖枚举：
       *   1  -> 游戏正在运行
       *   0  -> 游戏已退出
       *   null -> 读不到（未登录 / 无该键），退回进程判定
       */
      const steamProbe =
        s.mode === 'steam' && s.steamAppId && cachedSteamProbe ? cachedSteamProbe(s.steamAppId) : null
      if (steamProbe === false) s.steamSawFalse = true
      /*
       * 进程名判定：只要游戏自己的 exe 出现在进程表里就是活的。
       * 它不受注册表脏值影响，因此排在注册表判定之前。
       */
      const nameProbe =
        s.mode === 'steam' && s.expectName && cachedSteamNameProbe
          ? cachedSteamNameProbe(s.expectName)
          : null
      if (nameProbe === true) {
        s.everAlive = true
        s.deadPolls = 0
        s.steamSawFalse = true
        this.tick()
        return
      }
      const probeUsable = steamProbe === true && (!s.steamDirty || s.steamSawFalse)
      const dbg = process.env['GZ_TRACK_DEBUG'] === '1'
      if (dbg) console.log('[track]', JSON.stringify({ probe: steamProbe, name: nameProbe, usable: probeUsable, dirty: s.steamDirty, sawFalse: s.steamSawFalse, procs: procs.length, everAlive: s.everAlive, mode: s.mode, expect: s.expectName }))
      if (probeUsable) {
        s.everAlive = true
        s.deadPolls = 0
        this.tick()
        return
      }
      if (steamProbe === false && s.everAlive) {
        // 注册表明确报告退出：不必等进程消失（本来就枚举不到）
        this.tick()
        this.stop('exit')
        return
      }

      /*
       * 外部会话启动（计划任务 / WMI）：进程不挂在启动器的作业对象下，
       * 进程树和父子关系都用不上，只能靠 kill(0) 直接探活；
       * 没有 PID 的（直接动作模式）退化为按进程名认领，认不到就转手动计时。
       */
      if (s.external) {
        let aliveExt = 0
        if (s.rootPids.length > 0) {
          const states = s.rootPids.map((pid) => pidAliveNow(pid))
          aliveExt = states.some((x) => x !== false) ? 1 : 0
        } else if (s.expectName) {
          const hit = procs.find((p) => p.name === s.expectName)
          if (hit) {
            s.tracked.set(hit.pid, { pid: hit.pid, name: hit.name, firstSeen: Date.now(), lastSeen: Date.now() })
            aliveExt = 1
          }
        }
        if (aliveExt > 0) {
          s.everAlive = true
          s.deadPolls = 0
          this.tick()
          return
        }
        if (!s.everAlive) {
          // 还没观测到存活就先别判死：外部会话启动需要 1~3 秒
          if (s.rootPids.length === 0 && Date.now() - s.startedAt >= CREATE_CLAIM_MS) {
            s.manual = true
            s.everAlive = true
            this.emit('fallback', { gameId: s.gameId, reason: 'external-no-pid' })
            this.tick()
          }
          return
        }
        s.deadPolls++
        if (s.deadPolls >= 2) {
          this.tick()
          this.stop('exit')
        }
        return
      }

      if (procs.length === 0) {
        this.tick()
        return
      }
      const byPid = new Map<number, ProcInfo>()
      for (const p of procs) byPid.set(p.pid, p)

      // 按父子关系扩散进程树（多轮，应对子进程再生子进程）
      let grew = true
      let guard = 0
      while (grew && guard++ < 8) {
        grew = false
        for (const p of procs) {
          if (s.tracked.has(p.pid)) continue
          if (s.tracked.has(p.ppid) && !isIgnored(p.name)) {
            s.tracked.set(p.pid, { pid: p.pid, name: p.name, firstSeen: Date.now(), lastSeen: Date.now() })
            grew = true
          }
        }
      }

      // 统计仍然存活的被跟踪进程（忽略辅助进程）
      let alive = 0
      for (const [pid, info] of s.tracked) {
        const p = byPid.get(pid)
        if (p && (!info.name || p.name === info.name)) {
          info.lastSeen = Date.now()
          info.name = p.name
          if (!isIgnored(p.name)) alive++
        }
      }
      if (alive > 0) s.everAlive = true

      /*
       * 收养窗口：启动器进程可能在首次轮询前就退出（bat 里 start /b、单实例
       * 转发器等），这时进程树断了。窗口期内把新出现的进程认领进来。
       * 已知目标进程名时不看父进程——Steam 拉起的游戏往往挂在客户端名下。
       */
      const adoptWindow = s.expectName ? ADOPT_WINDOW_MS * 3 : ADOPT_WINDOW_MS
      const inAdoptWindow = Date.now() - s.startedAt < adoptWindow
      if (alive === 0 && inAdoptWindow && !s.manual) {
        let adopted = 0
        for (const p of procs) {
          if (adopted >= 8) break
          if (s.tracked.has(p.pid)) continue
          if (p.pid === process.pid) continue
          if (isIgnored(p.name)) continue
          if (!p.created) continue
          // 排除会话开始之前就在跑的老进程
          if (s.expectName) {
            if (p.name !== s.expectName) continue
            if (p.created && p.created < s.startedAt - 3000) continue
            s.tracked.set(p.pid, { pid: p.pid, name: p.name, firstSeen: Date.now(), lastSeen: Date.now() })
            alive++
            adopted++
            s.everAlive = true
            continue
          }
          // steam 模式只认已知进程名，绝不盲收养：客户端拉起的进程挂在它自己的
          // 作业对象下，父进程关系往往对不上，盲收养会把无关进程算进游玩时长
          if (s.mode === 'steam') continue
          if (p.created < s.startedAt - 1500) continue
          const parentAlive = byPid.has(p.ppid)
          if (parentAlive && !s.tracked.has(p.ppid)) continue
          s.tracked.set(p.pid, { pid: p.pid, name: p.name, firstSeen: Date.now(), lastSeen: Date.now() })
          alive++
          adopted++
          s.everAlive = true
        }
      }

      if (s.manual) {
        this.tick()
        return
      }

      /*
       * Steam 兜底：认领窗口结束仍未看到任何进程，说明客户端没能把游戏拉起来
       * （未登录、组件故障、授权失败等）。此时转为手动计时并通知界面，让用户
       * 自行决定何时点「结束计时」，而不是静默丢掉整段时长。
       */
      if (alive === 0 && !s.everAlive && s.mode === 'steam' && Date.now() - s.startedAt >= CREATE_CLAIM_MS) {
        s.manual = true
        s.everAlive = true
        this.emit('fallback', { gameId: s.gameId, reason: 'steam-no-process' })
        this.tick()
        return
      }

      if (alive === 0) {
        s.deadPolls++
        const need = s.everAlive ? 2 : 3
        const graceOk = s.everAlive
          ? Date.now() - s.startedAt > POLL_MS * 2
          : Date.now() - s.startedAt > (s.expectName ? adoptWindow : POLL_MS * 3)
        if (s.deadPolls >= need && graceOk) {
          this.tick()
          this.stop('exit')
          return
        }
      } else {
        s.deadPolls = 0
        this.tick()
      }
    } catch (e) {
      if (process.env['GZ_TRACK_DEBUG'] === '1') console.log('[track] poll error', String(e))
    } finally {
      this.polling = false
    }
  }

  /** 累加计时：accum 保存已结算秒数，lastTickAt 标记上次结算时刻 */
  private tick(): void {
    const s = this.session
    if (!s) return
    const now = Date.now()
    s.elapsed += (now - s.lastTickAt) / 1000
    s.lastTickAt = now
    if (now - s.lastPersist > PERSIST_MS) {
      s.lastPersist = now
      this.emit('tick', { gameId: s.gameId, seconds: Math.round(s.elapsed) })
    }
  }
}

/**
 * 探测单个 PID 是否还活着。
 * process.kill(pid, 0) 只做权限检查，不真的发信号：
 *   ESRCH  -> 进程已退出
 *   EPERM  -> 进程存在但属于别人（受限环境下常见）
 * 这条路不依赖任何进程枚举，因此在受限上下文里比 tasklist 可靠。
 */
function pidAliveNow(pid: number): boolean | null {
  try {
    process.kill(pid, 0)
    return true
  } catch (e) {
    const code = (e as NodeJS.ErrnoException).code
    if (code === 'ESRCH') return false
    // EPERM 表示进程存在、只是不归我们管，仍然算活着
    if (code === 'EPERM') return true
    return null
  }
}

export const tracker = new PlaytimeTracker()
