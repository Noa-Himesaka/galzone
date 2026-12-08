import { useMemo } from 'react'
import { useStore } from '../store'
import { IconPlay, IconInfo, IconStop } from './Icons'

/** 会社名称优先级：英文 → 日文 → 中文 */
export function pickDeveloper(g: {
  developerEn: string
  developer: string
}): string {
  return (g.developerEn || '').trim() || (g.developer || '').trim()
}

/** 从游戏目录路径取一个可读的目录名（去掉末尾分隔符与开头的 [社团/日期] 标记） */
export function dirLabel(gameDir: string): string {
  const norm = (gameDir || '').replace(/[\\/]+$/, '')
  const base = norm.split(/[\\/]/).pop() || ''
  return base.replace(/^\s*[[(（【][^\])）】]*[\])）】]\s*/, '').trim() || base.trim()
}

/** 中文名回退顺序：中文 → 日文 → 英文 → 目录名（保证界面上不出现空标题） */
export function pickMainTitle(g: {
  titleZh: string
  titleJa: string
  titleEn: string
  gameDir?: string
}): string {
  const named = (g.titleZh || '').trim() || (g.titleJa || '').trim() || (g.titleEn || '').trim()
  if (named) return named
  return g.gameDir ? dirLabel(g.gameDir) : ''
}

/** 多语言文本（标题/VNDB 资料）的展示优先级：中文 → 英文 → 日文 → 兜底 */
export function pickLangText(
  t: { zh?: string | null; en?: string | null; ja?: string | null },
  fallback = ''
): string {
  return (t.zh || '').trim() || (t.en || '').trim() || (t.ja || '').trim() || fallback
}

/** 副标题：会社 · 日文名（缺失部分自动隐藏，不会出现空字段） */
export function subParts(g: {
  developerEn: string
  developer: string
  titleJa: string
}): string[] {
  const dev = pickDeveloper(g)
  const ja = (g.titleJa || '').trim()
  const parts: string[] = []
  if (dev) parts.push(dev)
  if (ja && ja !== dev) parts.push(ja)
  return parts
}

export default function Hero(): React.JSX.Element {
  const { selected } = useStore()

  const subs = useMemo(() => (selected ? subParts(selected) : []), [selected])
  const mainTitle = selected ? pickMainTitle(selected) : ''
  const hasGame = Boolean(selected)

  return (
    <section className="hero">
      <div className="title-block" key={selected?.id ?? 'none'}>
        {subs.length > 0 ? (
          <div className="title-sub font-title-heavy">
            {subs.map((t, i) => (
              <span key={i} style={{ display: 'inline-flex', alignItems: 'center', gap: '0.5em' }}>
                {i > 0 ? <span className="dot">·</span> : null}
                <span className={i === 0 ? 'dev' : 'ja'}>{t}</span>
              </span>
            ))}
          </div>
        ) : null}
        <div className="title-main font-title-heavy">
          {mainTitle || (hasGame ? '未命名作品' : 'GalZone')}
        </div>
      </div>
    </section>
  )
}

/** 启动 / 资料按钮：位于右侧栈（统计卡、迷你播放器）下方的同一层 */
export function HeroActions(): React.JSX.Element {
  const { selected, launch, play, stopTiming, setInfoOpen, patchGame } = useStore()
  const playing = Boolean(selected && play && play.gameId === selected.id)
  const hasGame = Boolean(selected)
  const launchable = Boolean(selected && selected.exePath)

  return (
    <div className="hero-actions">
        {playing ? (
          <button className="hero-btn running" onClick={() => void stopTiming()} title="结束计时并保存">
            <IconStop />
            <span>结束计时</span>
          </button>
        ) : (
          <button
            className="hero-btn primary"
            disabled={!launchable}
            onClick={() => {
              if (!selected) return
              if (selected.launchMode === 'steam' && !selected.steamAppId) {
                void patchGame(selected.id, { launchMode: 'exe' })
              }
              void launch(selected.id)
            }}
            title={launchable ? '启动当前作品' : '请先添加游戏'}
          >
            <IconPlay />
            <span>启动游戏</span>
          </button>
        )}
        <button
          className="hero-btn"
          disabled={!hasGame}
          onClick={() => setInfoOpen(true)}
          title="查看作品资料"
        >
          <IconInfo />
          <span>游戏资料</span>
        </button>
    </div>
  )
}
