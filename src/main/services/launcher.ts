import { spawn } from 'child_process'
import { existsSync, mkdirSync, writeFileSync, unlinkSync } from 'fs'
import { basename, dirname, extname, join, normalize, resolve } from 'path'
import { tmpdir } from 'os'
import { app, shell } from 'electron'
import { parseAppId, probeSteam, startSteamEscaped, steamExePath, steamStatus } from './steam'

/*
 * 游戏启动器。
 *
 * 职责只有一件事：按记录下来的路径和工作目录，把这个游戏以正确的权限拉起，
 * 然后把进程号交回去给计时器。
 *
 * 不写游戏目录、不改游戏配置文件、不替游戏决定存档位置。
 * 存档是游戏自己的事：KiriKiri 读自己的 .cf，RPGMaker 读自己的配置，
 * 启动器插手就会破坏它们的解析（曾经把 .cf 写坏导致游戏启动即静默退出）。
 * 存档写不进原目录的真正原因是进程权限，修在权限上，不修在游戏文件上。
 */

export interface LaunchResult {
  pid: number | null
  mode: 'exe' | 'steam'
  /** 期望出现的目标进程名（小写，含扩展名），供计时器按名字认领进程 */
  exeName?: string
  /** 启动过程中的非致命告警（例如 Steam 客户端组件异常），供界面展示 */
  warning?: string
}

function assertLaunchable(file: string): void {
  if (!file) throw new Error('没有记录游戏启动文件，请先到设置里为这部作品指定启动程序')
  const ext = extname(file).toLowerCase()
  if (ext !== '.exe' && ext !== '.bat' && ext !== '.cmd') {
    throw new Error(`不支持的文件类型：${ext || '(无扩展名)'}，只能启动 .exe / .bat / .cmd`)
  }
  if (!existsSync(file)) {
    throw new Error(`启动文件不存在：${file}\n可能已被移动或删除，请到设置里重新指定`)
  }
}

function resolveWorkDir(workDir: string, file: string): string {
  if (workDir && existsSync(workDir)) return normalize(resolve(workDir))
  return dirname(normalize(resolve(file)))
}

/** 目录是否可写（建目录 + 写探针文件 + 删除）。只用于挑临时目录，不碰游戏目录。 */
function isWritable(dir: string): boolean {
  try {
    mkdirSync(dir, { recursive: true })
    const probe = join(dir, `.__gz_write_test_${process.pid}`)
    writeFileSync(probe, 'x')
    unlinkSync(probe)
    return true
  } catch {
    return false
  }
}

let cachedTemp: string | null = null

/**
 * 选择一个游戏进程确实可写的临时目录。
 *
 * KiriKiri 等引擎启动时会在 %TEMP% 下创建 krkr_<hash>_<pid> 目录并解包插件 DLL，
 * 一旦该目录不可写就直接抛 `Cannot open storage .../.dll` 并退出。
 * 系统 %TEMP% 在某些受限账户、受管设备或被安全软件接管时会出现这种拒绝，
 * 因此先探测系统临时目录，不可写就退到应用数据目录下的私有临时目录。
 */
export function resolveLaunchTemp(): string | null {
  if (cachedTemp) return cachedTemp
  const sys = tmpdir()
  if (isWritable(sys)) {
    cachedTemp = sys
    return cachedTemp
  }
  const candidates = [join(app.getPath('userData'), 'gametmp'), join(app.getPath('temp'), 'GalZone')]
  for (const dir of candidates) {
    if (isWritable(dir)) {
      cachedTemp = dir
      return cachedTemp
    }
  }
  return null
}

/** 为游戏进程构造干净的环境：修正 TEMP/TMP，剔除会干扰子进程的 Electron 变量 */
function launchEnv(temp: string | null): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { ...process.env }
  delete env.ELECTRON_RUN_AS_NODE
  delete env.ELECTRON_NO_ATTACH_CONSOLE
  if (temp) {
    env.TEMP = temp
    env.TMP = temp
  }
  return env
}

/**
 * 本地启动（.exe / .bat / .cmd）。
 *
 * 进程以登录用户的正常令牌创建，与在资源管理器里双击等价。
 * 若启动器本身被降权（低完整性），游戏也会继承同一级别、写不了自己的存档目录——
 * 这不是启动能补救的，所以应用启动时就会检测级别并提示提权，
 * 这里只负责老实启动，不再尝试用别的身份绕路。
 */
export function launchLocal(exePath: string, workDir: string): LaunchResult {
  assertLaunchable(exePath)
  const file = normalize(resolve(exePath))
  const cwd = resolveWorkDir(workDir, file)
  const ext = extname(file).toLowerCase()
  const name = basename(file).toLowerCase()
  const env = launchEnv(resolveLaunchTemp())

  if (ext === '.bat' || ext === '.cmd') {
    /*
     * cmd /s /c 会把命令行「首尾各一个引号」剥掉，路径含空格时会被拆散。
     * 因此必须写成双层引号：""完整路径"" —— 外层被 /s 规则剥离，内层保留为真正的引用。
     */
    const child = spawn(process.env.ComSpec || 'cmd.exe', ['/d', '/s', '/c', `""${file}""`], {
      cwd,
      detached: true,
      stdio: 'ignore',
      windowsVerbatimArguments: true,
      env
    })
    child.on('error', () => undefined)
    child.unref()
    return { pid: child.pid ?? null, mode: 'exe', exeName: name }
  }

  const child = spawn(file, [], {
    cwd,
    detached: true,
    stdio: 'ignore',
    windowsHide: false,
    env
  })
  let spawnError: Error | null = null
  child.on('error', (e) => {
    spawnError = e
  })
  child.unref()
  if (spawnError) throw spawnError
  return { pid: child.pid ?? null, mode: 'exe', exeName: name }
}

/**
 * 确保 Steam 客户端已启动。
 *
 * 若客户端没在跑就直接发 steam:// 协议，Windows 会临时拉起一个由本进程派生的 Steam，
 * 它继承启动器的句柄与临时目录，容易出现「注册表路径不可写 / 授权失败」这类客户端内部错误。
 * 因此先按用户习惯把客户端单独拉起，等它真正进入运行状态后再发协议。
 *
 * @returns true 表示本次调用新启动了客户端，false 表示客户端本来就在运行（或无法确定，直接继续）
 */
export async function ensureSteamRunning(timeoutMs = 45000): Promise<boolean> {
  // running===null 表示当前环境读不到 Steam 的运行凭据（进程表被限制）。
  // 这种情况下不能断定客户端没开——贸然再启一个客户端会产生第二个实例，反而更糟，
  // 因此维持原状，直接发协议让系统自己分派。
  const probe = probeSteam()
  if (probe.running !== false) return false
  const r = startSteamEscaped()
  if (!r.started) return false
  const started = Date.now()
  while (Date.now() - started < timeoutMs) {
    await new Promise((res) => setTimeout(res, 1000))
    if (probeSteam().running === true) {
      // 客户端进程出现后仍需一点时间完成登录态恢复，过早发 rungameid 会被丢弃
      await new Promise((res) => setTimeout(res, 2500))
      return true
    }
  }
  return false
}

/**
 * Steam 游戏：通过官方 steam:// 协议启动，交由客户端处理授权与 DRM。
 * Steam 自己会拉起游戏主进程，因此这里只负责唤起客户端。
 */
export async function launchSteam(appId: string): Promise<LaunchResult> {
  const parsed = parseAppId(appId)
  if (parsed === null) {
    throw new Error('Steam AppID 无效：请填写纯数字 AppID，或粘贴 Steam 商店链接 / steam://rungameid/ 链接')
  }
  const st = steamStatus()
  if (!st.installed) throw new Error('没有找到 Steam 客户端，Steam 版游戏无法启动')
  await ensureSteamRunning()
  const url = `steam://rungameid/${parsed}`

  /*
   * 三级启动，逐级降级：
   * 1. shell.openExternal —— 走系统协议处理器，最干净
   * 2. cmd /c start "" <uri> —— 协议注册在当前用户下但 ShellExecute 被拦时的备用路径
   * 3. <steam.exe> -applaunch <id> —— 直接请求客户端启动，绕过协议解析
   * 三层都不行才报错，避免把「协议没注册」误当成「Steam 没装」。
   */
  let launched = false
  const errors: string[] = []
  try {
    await shell.openExternal(url)
    launched = true
  } catch (e) {
    errors.push(`协议处理器失败：${(e as Error).message}`)
  }

  if (!launched) {
    try {
      const child = spawn(process.env.ComSpec || 'cmd.exe', ['/d', '/s', '/c', `start "" "${url}"`], {
        detached: true,
        stdio: 'ignore',
        windowsVerbatimArguments: true
      })
      child.on('error', () => undefined)
      child.unref()
      launched = true
    } catch (e) {
      errors.push(`start 失败：${(e as Error).message}`)
    }
  }

  if (!launched) {
    const exe = steamExePath()
    if (exe) {
      try {
        const child = spawn(exe, ['-applaunch', String(parsed)], {
          cwd: dirname(exe),
          detached: true,
          stdio: 'ignore'
        })
        child.on('error', () => undefined)
        child.unref()
        launched = true
      } catch (e) {
        errors.push(`-applaunch 失败：${(e as Error).message}`)
      }
    } else {
      errors.push('找不到 steam.exe')
    }
  }

  if (!launched) {
    throw new Error(`无法唤起 Steam 客户端（${errors.join('；')}），请确认已安装并已登录 Steam`)
  }

  const after = steamStatus()
  const warning =
    after.issues.length > 0
      ? `Steam 客户端当前状态异常：${after.issues.join('；')}。游戏可能需要 Steam 授权才能启动，请到设置里执行「检查 / 修复 Steam」。`
      : undefined
  return { pid: null, mode: 'steam', warning }
}

/** 打开文件所在目录 */
export function revealInExplorer(target: string): void {
  if (!target) return
  if (existsSync(target)) {
    shell.showItemInFolder(normalize(resolve(target)))
  } else {
    const dir = dirname(target)
    if (existsSync(dir)) void shell.openPath(dir)
  }
}
