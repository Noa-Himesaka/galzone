import { net } from 'electron'
import { getSetting } from '../store/database'
import { dirNameToQuery } from './scanner'
import type { VndbSearchItem, VndbTitleInfo } from '@shared/types'

const API_ROOT = 'https://api.vndb.org/kana'

const FIELDS = [
  'id',
  'title',
  'alttitle',
  'titles.lang',
  'titles.title',
  'titles.latin',
  'titles.official',
  'titles.main',
  'developers.id',
  'developers.name',
  'developers.original',
  'developers.type',
  'image.url',
  'image.sexual',
  'image.violence',
  'description',
  'released',
  'rating',
  'votecount',
  'tags.id',
  'tags.name',
  'tags.rating',
  'tags.spoiler',
  'tags.category'
].join(',')

/* --------------------------- 限流 --------------------------- */
/**
 * VNDB API 限制约为 200 请求 / 5 分钟（官方文档）。
 * 这里做串行队列 + 最小间隔节流，避免触发 429。
 */
const MIN_INTERVAL_MS = 1200
let lastRequestAt = 0
let chain: Promise<unknown> = Promise.resolve()

function schedule<T>(fn: () => Promise<T>): Promise<T> {
  const run = async (): Promise<T> => {
    const now = Date.now()
    const wait = Math.max(0, MIN_INTERVAL_MS - (now - lastRequestAt))
    if (wait > 0) await new Promise((r) => setTimeout(r, wait))
    lastRequestAt = Date.now()
    return fn()
  }
  const p = chain.then(run, run)
  chain = p.catch(() => undefined)
  return p as Promise<T>
}

/* --------------------------- HTTP --------------------------- */
export class VndbError extends Error {
  constructor(
    message: string,
    public status?: number,
    public retryable = false
  ) {
    super(message)
    this.name = 'VndbError'
  }
}

function httpsPost(url: string, body: unknown, timeoutMs = 15000): Promise<string> {
  return new Promise((resolve, reject) => {
    let settled = false
    const done = (fn: () => void): void => {
      if (settled) return
      settled = true
      fn()
    }
    const request = net.request({ method: 'POST', url })
    request.setHeader('Content-Type', 'application/json')
    request.setHeader('Accept', 'application/json')
    // VNDB 要求可识别的 User-Agent
    request.setHeader('User-Agent', 'GalZone/1.0 (desktop launcher)')
    const timer = setTimeout(() => {
      try {
        request.abort()
      } catch {
        /* ignore */
      }
      done(() => reject(new VndbError('请求超时', undefined, true)))
    }, timeoutMs)

    request.on('response', (response) => {
      const chunks: Buffer[] = []
      response.on('data', (c: Buffer) => chunks.push(c))
      response.on('end', () => {
        clearTimeout(timer)
        const text = Buffer.concat(chunks).toString('utf8')
        const status = response.statusCode
        if (status && status >= 200 && status < 300) {
          done(() => resolve(text))
        } else if (status === 429) {
          done(() => reject(new VndbError('请求过于频繁（429），请稍后重试', 429, true)))
        } else {
          done(() => reject(new VndbError(`VNDB 返回 ${status}：${text.slice(0, 200)}`, status)))
        }
      })
      response.on('error', (e: Error) => {
        clearTimeout(timer)
        done(() => reject(new VndbError(`响应错误：${e.message}`, undefined, true)))
      })
    })
    request.on('error', (e: Error) => {
      clearTimeout(timer)
      done(() => reject(new VndbError(`网络错误：${e.message}`, undefined, true)))
    })
    request.write(JSON.stringify(body))
    request.end()
  })
}

async function query(path: string, payload: unknown): Promise<unknown> {
  return schedule(async () => {
    const text = await httpsPost(`${API_ROOT}${path}`, payload)
    try {
      return JSON.parse(text)
    } catch {
      throw new VndbError('VNDB 返回了无法解析的数据')
    }
  })
}

/* --------------------------- 解析 --------------------------- */
interface RawTitle {
  lang?: string
  title?: string
  latin?: string
  official?: boolean
  main?: boolean
}
interface RawDev {
  id?: string
  name?: string
  original?: string
  type?: string
}
interface RawVn {
  id?: string
  title?: string
  alttitle?: string
  titles?: RawTitle[]
  developers?: RawDev[]
  image?: { url?: string; sexual?: number; violence?: number }
  description?: string
  released?: string
  rating?: number
  votecount?: number
  tags?: Array<{ name?: string; rating?: number; spoiler?: number; category?: string }>
}

function pickTitles(vn: RawVn): VndbTitleInfo {
  const titles = vn.titles ?? []
  const byLang = (...langs: string[]): string => {
    for (const lang of langs) {
      const hit = titles.find((t) => (t.lang ?? '').toLowerCase() === lang.toLowerCase())
      if (hit?.title) return hit.title
    }
    return ''
  }
  // 中文：zh-Hans / zh-Hant / zh
  const zh = byLang('zh-Hans', 'zh-Hant', 'zh')
  const ja = byLang('ja')
  const en = byLang('en')
  return {
    zh: zh || '',
    ja: ja || vn.alttitle || '',
    en: en || '',
  }
}

function pickDeveloper(vn: RawVn): { name: string; en: string } {
  const devs = vn.developers ?? []
  const company = devs.find((d) => (d.type ?? '') === 'co') ?? devs[0]
  if (!company) return { name: '', en: '' }
  // VNDB: name 为拉丁字母名，original 为日文原名。英文优先用于展示。
  return {
    name: company.original ?? company.name ?? '',
    en: company.name ?? company.original ?? ''
  }
}

function pickDescription(vn: RawVn): string {
  const raw = vn.description ?? ''
  return raw
    .replace(/\[url=([^\]]+)\]([^[]*)\[\/url\]/gi, '$2')
    .replace(/\[([^\]]*)\]/g, '')
    .replace(/\r\n/g, '\n')
    .trim()
}

function normalizeForCompare(s: string): string {
  return s
    .toLowerCase()
    .replace(/[\s_\-·:：!！?？.,，、'"“”‘’()（）\[\]【】~～]+/g, '')
    .replace(/[Ａ-Ｚａ-ｚ０-９]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0xfee0))
}

function similarity(a: string, b: string): number {
  const x = normalizeForCompare(a)
  const y = normalizeForCompare(b)
  if (!x || !y) return 0
  if (x === y) return 1
  if (x.includes(y) || y.includes(x)) {
    return Math.min(x.length, y.length) / Math.max(x.length, y.length) * 0.9 + 0.1
  }
  // Dice 系数（二元组）
  const bigrams = (s: string): Map<string, number> => {
    const m = new Map<string, number>()
    for (let i = 0; i < s.length - 1; i++) {
      const g = s.slice(i, i + 2)
      m.set(g, (m.get(g) ?? 0) + 1)
    }
    return m
  }
  const ma = bigrams(x)
  const mb = bigrams(y)
  let inter = 0
  for (const [g, c] of ma) {
    const o = mb.get(g)
    if (o) inter += Math.min(c, o)
  }
  const total = Math.max(1, x.length - 1) + Math.max(1, y.length - 1)
  return (2 * inter) / total
}

function mapItem(vn: RawVn, query: string): VndbSearchItem {
  const titles = pickTitles(vn)
  const dev = pickDeveloper(vn)
  const tags = (vn.tags ?? [])
    .filter((t) => (t.rating ?? 0) >= 2 && (t.spoiler ?? 0) === 0)
    .sort((a, b) => (b.rating ?? 0) - (a.rating ?? 0))
    .slice(0, 12)
    .map((t) => t.name ?? '')
    .filter(Boolean)

  const candidatesForSim = [titles.zh, titles.ja, titles.en, vn.title ?? '', vn.alttitle ?? ''].filter(Boolean)
  const sim = Math.max(0, ...candidatesForSim.map((t) => similarity(query, t)))

  return {
    id: vn.id ?? '',
    title: vn.title ?? titles.ja ?? '',
    alttitle: vn.alttitle ?? '',
    titles,
    developer: dev.name,
    developerEn: dev.en,
    imageUrl: vn.image?.url ?? '',
    description: pickDescription(vn),
    tags,
    released: vn.released ?? '',
    score: vn.rating ?? 0,
    similarity: Math.round(sim * 100) / 100
  }
}

/* --------------------------- 对外接口 --------------------------- */

/** 关键词搜索 VNDB 视觉小说 */
export async function searchVn(keyword: string, limit = 12): Promise<VndbSearchItem[]> {
  const q = keyword.trim()
  if (!q) return []
  const payload = {
    filters: ['search', '=', q],
    fields: FIELDS,
    sort: 'searchrank',
    results: Math.min(25, Math.max(1, limit))
  }
  const raw = (await query('/vn', payload)) as { results?: RawVn[] }
  return (raw.results ?? []).map((vn) => mapItem(vn, q))
}

/** 按 VNDB ID 精确获取 */
export async function getVnById(id: string): Promise<VndbSearchItem | null> {
  const clean = id.trim().toLowerCase().replace(/^v/, '')
  if (!/^\d+$/.test(clean)) throw new VndbError('VNDB ID 格式不正确，应为 v12345 或 12345')
  const payload = {
    filters: ['id', '=', `v${clean}`],
    fields: FIELDS,
    results: 1
  }
  const raw = (await query('/vn', payload)) as { results?: RawVn[] }
  const first = (raw.results ?? [])[0]
  return first ? mapItem(first, first.title ?? '') : null
}

/** 本地关键词清洗：用于 VNDB 搜索的候选关键词列表（从宽到窄） */
/** 把路径/文件名清洗成可用于 VNDB 搜索的关键词候选 */
export function sanitizeSeed(seed: string): string {
  let s = seed.trim()
  if (!s) return ''
  // 路径：只保留最后一段，并去掉可执行文件扩展名
  if (/[\\/]/.test(s)) {
    const parts = s.split(/[\\/]+/).filter(Boolean)
    s = parts[parts.length - 1] ?? ''
  }
  s = s.replace(/\.(exe|bat|cmd|lnk|url|iso|rar|zip|7z)$/i, ' ')
  return dirNameToQuery(s)
}

export function buildSearchKeywords(seeds: string[]): string[] {
  const out: string[] = []
  const push = (s: string): void => {
    const t = s.trim()
    if (t && t.length >= 2 && !out.includes(t)) out.push(t)
  }
  for (const raw of seeds) {
    if (!raw) continue
    const seed = sanitizeSeed(raw)
    if (!seed) continue
    push(seed)
    // 去掉括号内容
    push(seed.replace(/[\[(（【][^\])）】]*[\])）】]/g, ' ').replace(/\s+/g, ' '))
    // 以空格/下划线切分：取「前两段」作为作品名主干（绝大多数 VN 名的核心词在前部，
    // 例如 Summer Pockets REFLECTION BLUE → Summer Pockets），再取最长片段兜底。
    const parts = seed.split(/[\s_\-.·]+/).filter((p) => p.length >= 2)
    if (parts.length > 2) push(parts.slice(0, 2).join(' '))
    const longest = parts.filter((p) => p.length >= 3).sort((a, b) => b.length - a.length)[0]
    // 过长片段才值得单独搜（避免 REFLECTION 这类通用词把完整作品名挤掉）；
    // 但中文/日文片段永远是高价值线索，直接保留。
    if (longest && (/[\u3040-\u30ff\u4e00-\u9fff]/.test(longest) || longest.length >= Math.max(4, seed.length * 0.5))) {
      push(longest)
    }
    const cjk = parts.find((p) => /[\u3040-\u30ff\u4e00-\u9fff]/.test(p))
    if (cjk) push(cjk)
  }
  return out.slice(0, 4)
}

/**
 * 自动识别：多关键词合并去重。
 *
 * 关键：**排名的基准是「主关键词」**（清洗后的完整作品名，keywords[0]），
 * 而不是每个候选被哪次检索捞到的那次相似度。否则像
 * `Summer Pockets REFLECTION BLUE` 这种名字里带通用词的作品，会被
 * 从 `REFLECTION` 这个碎片词命中、标题恰为 "Reflection" 的无关作品
 * 拿到满分 similarity=1 而顶到第一位。
 */
export async function identify(keywords: string[]): Promise<VndbSearchItem[]> {
  const merged = new Map<string, VndbSearchItem>()
  for (const kw of keywords) {
    let list: VndbSearchItem[] = []
    try {
      list = await searchVn(kw, 12)
    } catch (e) {
      if (e instanceof VndbError && e.status === 429) throw e
      continue
    }
    for (const item of list) {
      const prev = merged.get(item.id)
      if (!prev || item.similarity > prev.similarity) merged.set(item.id, item)
    }
    if (merged.size >= 8) break
  }

  const primary = keywords[0] ?? ''
  const ranked = [...merged.values()].map((it) => {
    const names = [it.title, it.alttitle, it.titles.zh, it.titles.ja, it.titles.en].filter(
      (s): s is string => Boolean(s && s.trim())
    )
    let main = 0
    for (const n of names) main = Math.max(main, similarity(primary, n))
    // 主名相似度为主，碎片关键词的最好成绩只作为弱权重（占比 25%），
    // 保证「完整作品名对得上」的结果永远压过「只撞上某个通用词」的结果。
    const final = main * 0.75 + it.similarity * 0.25
    return { ...it, similarity: Math.round(final * 100) / 100, mainSimilarity: Math.round(main * 100) / 100 }
  })
  return ranked.sort((a, b) => b.similarity - a.similarity || b.score - a.score)
}

/** 连通性探测（不抛异常） */
export async function pingVndb(): Promise<boolean> {
  try {
    await query('/vn', { filters: ['id', '=', 'v17'], fields: 'id,title', results: 1 })
    return true
  } catch {
    return false
  }
}

/** 供外部读取配置 */
export function translateConfig(): { enabled: boolean; endpoint: string; target: string } {
  return {
    enabled: getSetting('translate_enabled') === '1',
    endpoint: getSetting('translate_endpoint') ?? '',
    target: getSetting('translate_lang') ?? 'zh'
  }
}

/**
 * 可配置翻译服务（LibreTranslate / 兼容 POST {q, source, target, format} 的端点）。
 * 未配置或失败时返回 null，由调用方保留原文。
 */
export async function translateText(text: string): Promise<string | null> {
  const cfg = translateConfig()
  if (!cfg.enabled || !cfg.endpoint) return null
  const body = JSON.stringify({
    q: text,
    source: 'auto',
    target: cfg.target,
    format: 'text'
  })
  try {
    const resp = await schedule(
      () =>
        new Promise<string>((resolve, reject) => {
          const req = net.request({ method: 'POST', url: cfg.endpoint })
          req.setHeader('Content-Type', 'application/json')
          const timer = setTimeout(() => {
            try {
              req.abort()
            } catch {
              /* ignore */
            }
            reject(new Error('翻译请求超时'))
          }, 20000)
          req.on('response', (res) => {
            const chunks: Buffer[] = []
            res.on('data', (c: Buffer) => chunks.push(c))
            res.on('end', () => {
              clearTimeout(timer)
              resolve(Buffer.concat(chunks).toString('utf8'))
            })
            res.on('error', (e: Error) => {
              clearTimeout(timer)
              reject(e)
            })
          })
          req.on('error', (e: Error) => {
            clearTimeout(timer)
            reject(e)
          })
          req.write(body)
          req.end()
        })
    )
    const json = JSON.parse(resp) as { translatedText?: string }
    const out = (json.translatedText ?? '').trim()
    return out || null
  } catch {
    return null
  }
}
