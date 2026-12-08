import { readdir, stat } from 'fs/promises'
import { join, extname, basename, dirname, resolve, normalize } from 'path'
import { existsSync } from 'fs'
import type { ScanCandidate, ScanResult } from '@shared/types'

/** 明显不是游戏主程序的 exe 关键词（安装器 / 运行库 / 辅助工具） */
const NEGATIVE_KEYWORDS = [
  'unins',
  'uninst',
  'uninstall',
  'setup',
  'install',
  'installer',
  'vc_redist',
  'vcredist',
  'redist',
  'directx',
  'dxsetup',
  'dxwebsetup',
  'dxsetup',
  'dotnet',
  'netfx',
  'framework',
  'crashreport',
  'crashpad',
  'crashhandler',
  'sentry',
  'updater',
  'update',
  'patcher',
  'patch',
  'config',
  'configure',
  'setting',
  'settings',
  'launcher_setup',
  'readme',
  'help',
  'manual',
  'tool',
  'editor',
  'viewer',
  'cleanup',
  'register',
  'regsvr',
  'ams',
  'sysinfo',
  'benchmark',
  'diag',
  'log',
  'chrome',
  'electron',
  'unity',
  'unreal',
  'cmake',
  'python',
  'node',
  'notepad',
  'cmd_copy',
  'bgm',
  'sound',
  'se_',
  'voice'
]

/** 中性/可疑的引擎目录名，扫描时跳过递归的深层目录 */
const SKIP_DIRS = new Set([
  'node_modules',
  '.git',
  '.svn',
  'redist',
  'redistributable',
  'directx',
  'dxwebsetup',
  'installer',
  'setup',
  '$recycle.bin',
  'system volume information',
  'windows',
  'windowsapps',
  'saved',
  'save',
  'saves',
  'userdata',
  'usersave',
  'log',
  'logs',
  'crash',
  'crashdump',
  'cache',
  'temp',
  'tmp'
])

const POSITIVE_KEYWORDS = [
  'game',
  'start',
  'play',
  'launch',
  'run',
  'main',
  'app',
  'galgame',
  'visual',
  'novel',
  'adv',
  'stg',
  'story'
]

const SCRIPT_EXT = new Set(['.bat', '.cmd'])
const EXE_EXT = new Set(['.exe'])

interface WalkEntry {
  path: string
  rel: string
  depth: number
  ext: string
  size: number
}

async function walk(dir: string, maxDepth = 3, maxFiles = 4000): Promise<WalkEntry[]> {
  const out: WalkEntry[] = []
  const queue: Array<{ d: string; depth: number; rel: string }> = [{ d: dir, depth: 0, rel: '' }]
  let seen = 0
  while (queue.length && out.length < maxFiles) {
    const { d, depth, rel } = queue.shift()!
    let entries: import('fs').Dirent[] = []
    try {
      entries = await readdir(d, { withFileTypes: true })
    } catch {
      continue
    }
    for (const e of entries) {
      if (seen++ > maxFiles * 4) break
      const lower = e.name.toLowerCase()
      if (e.isDirectory()) {
        if (depth >= maxDepth) continue
        if (SKIP_DIRS.has(lower)) continue
        if (lower.startsWith('.')) continue
        queue.push({ d: join(d, e.name), depth: depth + 1, rel: rel ? `${rel}/${e.name}` : e.name })
      } else if (e.isFile()) {
        const ext = extname(lower)
        if (!EXE_EXT.has(ext) && !SCRIPT_EXT.has(ext)) continue
        const full = join(d, e.name)
        let size = 0
        try {
          const s = await stat(full)
          size = s.size
        } catch {
          /* ignore */
        }
        out.push({ path: full, rel: rel ? `${rel}/${e.name}` : e.name, depth, ext, size })
        if (out.length >= maxFiles) break
      }
    }
  }
  return out
}

function scoreCandidate(e: WalkEntry, rootName: string): { score: number; reasons: string[] } {
  const name = basename(e.path, e.ext).toLowerCase()
  const reasons: string[] = []
  let score = 0

  // 负面关键词
  for (const kw of NEGATIVE_KEYWORDS) {
    if (name === kw || name.startsWith(`${kw}_`) || name.startsWith(`${kw}-`) || name.includes(kw)) {
      // 避免 "start" 里的 "art" 之类误判：只对明确的词命中
      if (name === kw || name.startsWith(`${kw}`) || name.endsWith(`_${kw}`) || name.includes(`_${kw}_`)) {
        score -= 60
        reasons.push(`排除：疑为辅助程序（${kw}）`)
        break
      }
    }
  }

  // 正面关键词
  for (const kw of POSITIVE_KEYWORDS) {
    if (name.includes(kw)) {
      score += 12
      reasons.push(`命名含 "${kw}"`)
      break
    }
  }

  // 与游戏目录名相似（要求足够长的重叠，避免 a.exe 因目录名含 "a" 而误判）
  const root = rootName.toLowerCase().replace(/[\s_\-.]+/g, '')
  const nm = name.replace(/[\s_\-.]+/g, '')
  if (root && nm.length >= 4) {
    const overlap = nm.includes(root) || root.includes(nm)
    const ratio = Math.min(nm.length, root.length) / Math.max(nm.length, root.length)
    if (overlap && ratio >= 0.5) {
      score += 25
      reasons.push('文件名与游戏目录名相似')
      // 完全一致最高分
      if (nm === root) {
        score += 15
        reasons.push('文件名与目录名一致')
      }
    }
  }

  // 目录层级：根目录的启动文件更可能
  if (e.depth === 0) {
    score += 20
    reasons.push('位于游戏根目录')
  } else if (e.depth === 1) {
    score += 5
  } else {
    score -= 10
    reasons.push('位于深层子目录')
  }

  // 体积：太小的多为工具/加载器
  if (e.size > 2 * 1024 * 1024) {
    score += 12
    reasons.push('文件体积较大')
  } else if (e.size < 60 * 1024) {
    score -= 20
    reasons.push('文件体积过小')
  } else if (e.size < 300 * 1024) {
    score -= 5
  }

  // 脚本启动文件：galgame 用 bat 启动是常见做法
  if (e.ext === '.bat' || e.ext === '.cmd') {
    score += 8
    reasons.push('脚本启动文件（.bat/.cmd）')
  }

  return { score, reasons }
}

/** 扫描单个目录，返回候选启动文件（按分数降序） */
export async function scanFolder(folder: string): Promise<ScanResult> {
  const root = normalize(resolve(folder))
  if (!existsSync(root)) {
    throw new Error(`目录不存在：${root}`)
  }
  const rootName = basename(root)
  const entries = await walk(root)
  const candidates: ScanCandidate[] = entries.map((e) => {
    const { score, reasons } = scoreCandidate(e, rootName)
    return {
      path: e.path,
      name: basename(e.path),
      dir: dirname(e.path),
      ext: e.ext,
      sizeBytes: e.size,
      score,
      reasons,
      confident: score >= 45
    }
  })
  candidates.sort((a, b) => b.score - a.score || a.name.localeCompare(b.name))
  markMostLikely(candidates)
  return { gameDir: root, candidates, duplicateGameId: null }
}

/**
 * 在没有任何候选达到高置信阈值时，判断「是否存在明显领先的唯一候选」。
 * 只有明显领先（分差 ≥ 8）才预选，分数接近的并列候选仍然交给用户确认。
 * 注意：这只影响向导里的预选项，用户始终能在确认界面看到并改选全部候选。
 */
function markMostLikely(candidates: ScanCandidate[]): void {
  if (candidates.length === 0) return
  if (candidates.some((c) => c.confident)) return
  const top = candidates[0]
  if (top.score < 20) return
  const second = candidates[1]
  const margin = top.score - (second ? second.score : 0)
  if (second && margin < 8) return
  top.confident = true
  top.reasons = [...top.reasons, '目录内明显最可能的启动文件']
}

/** 用户直接选了一个可执行文件：识别其所在目录并给出候选 */
export async function scanFromFile(file: string): Promise<ScanResult> {
  const full = normalize(resolve(file))
  if (!existsSync(full)) {
    throw new Error(`文件不存在：${full}`)
  }
  const dir = dirname(full)
  const result = await scanFolder(dir)
  const target = result.candidates.find(
    (c) => c.path.toLowerCase() === full.toLowerCase()
  )
  if (target) {
    // 用户选中的文件放到首位，并标记为高置信
    target.score += 30
    target.confident = true
    target.reasons = ['用户手动指定的启动文件', ...target.reasons]
    result.candidates = [target, ...result.candidates.filter((c) => c !== target)]
  } else {
    // 选中的文件不在扫描结果内（比如深度超限），补充进去
    let size = 0
    try {
      size = (await stat(full)).size
    } catch {
      /* ignore */
    }
    const ext = extname(full).toLowerCase()
    result.candidates.unshift({
      path: full,
      name: basename(full),
      dir,
      ext,
      sizeBytes: size,
      score: 100,
      reasons: ['用户手动指定的启动文件'],
      confident: true
    })
  }
  return result
}

/** 目录名清洗：去掉版本号、常见冗余词，作为 VNDB 搜索关键词 */
export function dirNameToQuery(dirName: string): string {
  let s = dirName
  s = s.replace(/\[[^\]]*\]/g, ' ')
  s = s.replace(/\([^)]*\)/g, ' ')
  s = s.replace(/（[^）]*）/g, ' ')
  s = s.replace(/【[^】]*】/g, ' ')
  s = s.replace(
    /\b(v?\d+(\.\d+)+|ver\.?\s*\d+[\d.]*|full|fandisc|fan\s*disc|hd|remaster(ed)?|patch(ed)?|crack(ed)?|repack|uncensored|jpn|eng|chs|cht|gb|kr|iso|rip|dl版|通常版|初回限定版|体験版|汉化(版)?|漢化(版)?|生肉|特典)\b/gi,
    ' '
  )
  s = s.replace(/[_\-.]+/g, ' ')
  s = s.replace(/\s+/g, ' ')
  return s.trim()
}
