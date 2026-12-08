import { net } from 'electron'
import { createHash } from 'crypto'
import { createWriteStream, existsSync, mkdirSync, unlinkSync } from 'fs'
import { join, extname } from 'path'
import { coverDir } from '../store/paths'

const MAX_BYTES = 12 * 1024 * 1024

function extFromUrl(url: string): string {
  const clean = url.split('?')[0]
  const ext = extname(clean).toLowerCase()
  if (['.jpg', '.jpeg', '.png', '.webp', '.gif', '.avif'].includes(ext)) return ext
  return '.jpg'
}

/**
 * 下载主题图并缓存到本地。返回本地绝对路径。
 * 已缓存则直接复用，不重复请求。
 */
export async function cacheCover(url: string, gameKey: string): Promise<string> {
  if (!url) return ''
  const dir = coverDir()
  if (!existsSync(dir)) mkdirSync(dir, { recursive: true })

  const hash = createHash('sha1').update(`${gameKey}|${url}`).digest('hex').slice(0, 16)
  const ext = extFromUrl(url)
  const target = join(dir, `cover-${hash}${ext}`)
  if (existsSync(target)) return target

  const buf = await downloadImage(url)
  if (!buf || buf.length === 0) throw new Error('主题图下载失败')
  if (buf.length > MAX_BYTES) throw new Error('主题图体积异常，已取消缓存')

  const tmp = `${target}.part`
  await new Promise<void>((resolve, reject) => {
    const ws = createWriteStream(tmp)
    ws.on('error', reject)
    ws.on('finish', () => resolve())
    ws.end(buf)
  })
  // 校验图片头，避免把 HTML 错误页当成图片
  const head = buf.subarray(0, 12)
  const isImg =
    (head[0] === 0xff && head[1] === 0xd8) ||
    (head[0] === 0x89 && head[1] === 0x50) ||
    (head.toString('ascii', 0, 4) === 'RIFF') ||
    (head.toString('ascii', 0, 3) === 'GIF')
  if (!isImg) {
    try {
      unlinkSync(tmp)
    } catch {
      /* ignore */
    }
    throw new Error('下载内容不是有效图片')
  }
  const { renameSync } = await import('fs')
  renameSync(tmp, target)
  return target
}

function downloadImage(url: string): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    let settled = false
    const finish = (fn: () => void): void => {
      if (settled) return
      settled = true
      fn()
    }
    const req = net.request({ method: 'GET', url })
    req.setHeader('User-Agent', 'GalZone/1.0 (desktop launcher)')
    req.setHeader('Referer', 'https://vndb.org/')
    const timer = setTimeout(() => {
      try {
        req.abort()
      } catch {
        /* ignore */
      }
      finish(() => reject(new Error('主题图下载超时')))
    }, 25000)
    req.on('response', (res) => {
      const status = res.statusCode ?? 0
      if (status >= 400) {
        clearTimeout(timer)
        finish(() => reject(new Error(`主题图下载失败：HTTP ${status}`)))
        return
      }
      const chunks: Buffer[] = []
      let total = 0
      res.on('data', (c: Buffer) => {
        total += c.length
        if (total > MAX_BYTES) {
          try {
            req.abort()
          } catch {
            /* ignore */
          }
          clearTimeout(timer)
          finish(() => reject(new Error('主题图体积过大')))
          return
        }
        chunks.push(c)
      })
      res.on('end', () => {
        clearTimeout(timer)
        finish(() => resolve(Buffer.concat(chunks)))
      })
      res.on('error', (e: Error) => {
        clearTimeout(timer)
        finish(() => reject(e))
      })
    })
    req.on('error', (e: Error) => {
      clearTimeout(timer)
      finish(() => reject(e))
    })
    req.end()
  })
}

/** 用户手动指定本地图片时，复制一份到缓存目录 */
export async function importCoverFromLocal(srcPath: string, gameKey: string): Promise<string> {
  const { copyFileSync } = await import('fs')
  const dir = coverDir()
  if (!existsSync(dir)) mkdirSync(dir, { recursive: true })
  const ext = extname(srcPath).toLowerCase() || '.jpg'
  const hash = createHash('sha1').update(`${gameKey}|local|${Date.now()}`).digest('hex').slice(0, 16)
  const target = join(dir, `cover-${hash}${ext}`)
  copyFileSync(srcPath, target)
  return target
}
