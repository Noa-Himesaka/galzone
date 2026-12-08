import { execFile } from 'child_process'
import { writeFileSync, readFileSync, unlinkSync, mkdirSync } from 'fs'
import { join } from 'path'
import { tmpdir } from 'os'

/*
 * 完整性级别（Integrity Level）。
 *
 * Windows 给每个进程打完整性标签。低完整性（Low，S-1-16-4096）的进程
 * 不能写中等完整性及以上的对象——包括用户自己的游戏目录与存档目录。
 * 一旦启动器处在这一级，它拉起的游戏就是只读身份，游戏本体随即弹
 * 「書き込み権限がなくファイル保存できません」并把存档挪去「我的文档」。
 *
 * 正常机器上这里是 Medium，不需要任何处理。启动时自检一次只为了两件事：
 * 让界面如实说明「游戏可能写不了存档」，以及在用户主动要求时提供提权入口。
 * 启动器自身永远保持 asInvoker，不写死 requireAdministrator，
 * 也不在启动路径上静默提权。
 */

export type IntegrityLevel = 'low' | 'medium' | 'high' | 'system' | 'unknown'

export interface IntegrityInfo {
  level: IntegrityLevel
  rid: number | null
  /** 低于中等完整性时不足以正常写游戏目录 */
  writable: boolean
  elevated: boolean
}

/*
 * 用绝对路径：开发机与服务环境的 PATH 里常混入 MSYS / Git 的 whoami，
 * 那个是 GNU 版本，参数语法完全不同，会直接失败。
 */
const WHOAMI =
  process.env['SystemRoot'] != null
    ? `${process.env['SystemRoot']}\\System32\\whoami.exe`
    : 'C:\\Windows\\System32\\whoami.exe'

const LEVEL_BY_RID: Record<number, IntegrityLevel> = {
  4096: 'low',
  8192: 'medium',
  12288: 'high',
  16384: 'system'
}

/** 读当前进程的完整性级别（走 whoami，避免引入原生模块） */
export function checkIntegrity(): Promise<IntegrityInfo> {
  return new Promise((resolve) => {
    execFile(
      WHOAMI,
      ['/groups', '/fo', 'csv', '/nh'],
      { windowsHide: true, timeout: 8000, encoding: 'latin1' },
      (err, stdout) => {
        if (err || !stdout) {
          resolve({ level: 'unknown', rid: null, writable: true, elevated: false })
          return
        }
        // 形如 "Mandatory Label\Low Mandatory Level","S-1-16-4096",...
        const m = /S-1-16-(\d+)/.exec(stdout)
        if (!m) {
          resolve({ level: 'unknown', rid: null, writable: true, elevated: false })
          return
        }
        const rid = Number(m[1])
        resolve({
          level: LEVEL_BY_RID[rid] ?? 'unknown',
          rid,
          writable: rid >= 8192,
          elevated: rid >= 12288
        })
      }
    )
  })
}

/**
 * 以管理员身份重启自己。
 *
 * 有两条路，先快后稳：
 *   1) 直接 Start-Process -Verb RunAs。进程自身已是中等完整性时最省事。
 *   2) 借 explorer 走一次。低完整性进程（本机 Electron GUI 就被降到了
 *      Low）会被 UAC 授权服务直接拒绝，连提权对话框都不弹；而通过
 *      explorer.exe 触发的 .cmd 继承桌面外壳的中等完整性令牌，再由它发起
 *      RunAs 就能正常走 UAC。
 * 两条路都失败时把原因带回界面，让用户自己右键「以管理员身份运行」。
 */
export interface RelaunchResult {
  started: boolean
  /** 失败原因（已压成一行），供界面提示 */
  detail?: string
}

function psScript(exePath: string, args: string[]): string {
  const quote = (s: string): string => `'${s.replace(/'/g, "''")}'`
  const argList = args.length ? `@(${args.map(quote).join(',')})` : '@()'
  return (
    `$ErrorActionPreference='Stop'; ` +
    `try { Start-Process -FilePath ${quote(exePath)} -ArgumentList ${argList} ` +
    `-Verb RunAs -ErrorAction Stop; 'GZOK' } catch { 'GZERR:' + $_.Exception.Message }`
  )
}

function runPowerShell(script: string): Promise<{ ok: boolean; out: string; detail?: string }> {
  return new Promise((resolve) => {
    execFile(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', script],
      { windowsHide: true, timeout: 90000, encoding: 'utf8' },
      (err, stdout, stderr) => {
        const out = `${stdout || ''}`
        if (out.includes('GZOK')) {
          resolve({ ok: true, out })
          return
        }
        const m = /GZERR:([^\r\n]*)/.exec(out)
        const detail = (
          (m ? m[1] : '') ||
          `${stderr || ''}`.trim() ||
          (err ? `exit ${err.code}` : '')
        )
          .replace(/\s+/g, ' ')
          .trim()
        resolve({ ok: false, out, detail: detail.slice(0, 220) || '未获得系统授权' })
      }
    )
  })
}

/**
 * 借资源管理器的中等完整性令牌跑一次带 UAC 的启动。
 *
 * @param scratch 可写目录。低完整性进程连 %TEMP% 都写不进去（EPERM），
 *                所以要由调用方挑一个确实可写的落点，别想当然用系统临时目录。
 */
function relaunchViaExplorer(
  exePath: string,
  args: string[],
  scratch: string
): Promise<RelaunchResult> {
  const stamp = `${Date.now()}-${Math.floor(Math.random() * 1e6)}`
  const cmdPath = join(scratch, `galzone-elevate-${stamp}.cmd`)
  const markPath = join(scratch, `galzone-elevate-${stamp}.txt`)
  const inner = psScript(exePath, args).replace(/"/g, '\"')
  const body = [
    '@echo off',
    `powershell -NoProfile -NonInteractive -ExecutionPolicy Bypass -Command "${inner}"`,
    `echo %ERRORLEVEL%> "${markPath}"`,
    ''
  ].join('\r\n')

  return new Promise((resolve) => {
    try {
      writeFileSync(cmdPath, body, 'utf8')
    } catch (e) {
      resolve({ started: false, detail: `无法写入临时脚本：${String(e)}` })
      return
    }
    execFile('explorer.exe', [cmdPath], { windowsHide: true, timeout: 15000 }, () => {
      /* explorer 会立刻返回，真正的结果看标记文件 */
      let waited = 0
      const tick = (): void => {
        try {
          const v = readFileSync(markPath, 'utf8').trim()
          cleanup()
          resolve(
            v === '0'
              ? { started: true }
              : { started: false, detail: 'UAC 授权被拒绝或未完成（可手动右键 GalZone → 以管理员身份运行）' }
          )
          return
        } catch {
          /* 还没写出来 */
        }
        waited += 500
        if (waited >= 20000) {
          cleanup()
          resolve({ started: false, detail: '等待授权超时，可手动右键 GalZone → 以管理员身份运行' })
          return
        }
        setTimeout(tick, 500)
      }
      const cleanup = (): void => {
        try {
          unlinkSync(cmdPath)
        } catch {
          /* ignore */
        }
        try {
          unlinkSync(markPath)
        } catch {
          /* ignore */
        }
      }
      setTimeout(tick, 800)
    })
  })
}

/**
 * 以管理员身份重启自己并退出当前实例。
 *
 * 走 PowerShell 的 Start-Process -Verb RunAs 而不是 shell.openPath：
 * 后者会丢启动参数（--no-sandbox 等），也拿不到「用户在 UAC 点了取消」。
 */
export async function relaunchElevated(
  exePath: string,
  args: string[],
  scratch?: string
): Promise<RelaunchResult> {
  const direct = await runPowerShell(psScript(exePath, args))
  if (direct.ok) return { started: true }
  const dir = scratch || tmpdir()
  try {
    mkdirSync(dir, { recursive: true })
  } catch {
    /* 建不出来就让 writeFileSync 报出真实原因 */
  }
  const viaShell = await relaunchViaExplorer(exePath, args, dir)
  if (viaShell.started) return viaShell
  return { started: false, detail: viaShell.detail || direct.detail }
}
