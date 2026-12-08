import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useStore } from '../store'
import { api } from '../api'
import { pickLangText } from './Hero'
import { PROGRESS_STATUSES } from '@shared/types'
import type { Game, ProgressStatus } from '@shared/types'
import { IconCheck, IconFolder, IconTrash, IconRefresh } from './Icons'

interface Props {
  x: number
  y: number
  game: Game
  onClose(): void
  onChanged(): void
}

const MENU_W = 178
const PAD = 14

export default function ContextMenu({ x, y, game, onClose, onChanged }: Props): React.JSX.Element {
  const { setStatus, removeGame, toast, identifyVndb, applyVndb, select, setInfoOpen } = useStore()
  const ref = useRef<HTMLDivElement | null>(null)
  const [pos, setPos] = useState({ left: x, top: y })
  const [confirmDel, setConfirmDel] = useState(false)

  useLayoutEffect(() => {
    const h = ref.current?.offsetHeight ?? 300
    const w = ref.current?.offsetWidth ?? MENU_W
    let left = x - w / 2
    let top = y - h - 10
    if (left < PAD) left = PAD
    if (left + w > window.innerWidth - PAD) left = window.innerWidth - w - PAD
    if (top < PAD) top = Math.min(y + 14, window.innerHeight - h - PAD)
    setPos({ left, top })
  }, [x, y])

  useEffect(() => {
    const onDown = (e: MouseEvent): void => {
      if (ref.current && !ref.current.contains(e.target as Node)) onClose()
    }
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') onClose()
    }
    const onScroll = (): void => onClose()
    window.addEventListener('mousedown', onDown)
    window.addEventListener('keydown', onKey)
    window.addEventListener('wheel', onScroll, { passive: true })
    return () => {
      window.removeEventListener('mousedown', onDown)
      window.removeEventListener('keydown', onKey)
      window.removeEventListener('wheel', onScroll)
    }
  }, [onClose])

  const apply = async (s: ProgressStatus): Promise<void> => {
    try {
      await setStatus(game.id, s)
      onChanged()
      toast(`已标记为「${s}」`, 'success')
    } catch (e) {
      toast((e as Error).message, 'error')
    }
    onClose()
  }

  const reIdentify = async (): Promise<void> => {
    onClose()
    try {
      const seeds = [game.gameDir, game.exePath, game.titleZh, game.titleJa]
      const items = await identifyVndb(seeds)
      if (!items.length) {
        toast('VNDB 未找到匹配作品，请在资料面板中手动搜索', 'error')
        return
      }
      // 把握不足时不擅自写入，交给用户在资料面板里确认，
      // 避免「Summer Pockets REFLECTION BLUE」被匹配成无关的「Reflection」
      if ((items[0].mainSimilarity ?? 0) < 0.5) {
        select(game.id)
        setInfoOpen(true)
        toast(`自动匹配把握不足（最接近：${items[0].title}），请在资料面板中确认`, 'error')
        onChanged()
        return
      }
      await applyVndb(game.id, items[0])
      onChanged()
      toast(`已匹配 VNDB：${pickLangText(items[0].titles, items[0].title)}`, 'success')
    } catch (e) {
      toast(`VNDB 更新失败：${(e as Error).message}`, 'error')
    }
  }

  return (
    <div
      className="ctx-menu"
      ref={ref}
      style={{ left: pos.left, top: pos.top }}
      onClick={(e) => e.stopPropagation()}
      onContextMenu={(e) => e.preventDefault()}
    >
      <div className="ctx-title">进度标签</div>
      {PROGRESS_STATUSES.map((s) => (
        <button
          key={s}
          className={`ctx-item${game.status === s ? ' on' : ''}`}
          onClick={() => void apply(s)}
        >
          <span className="swatch" style={{ background: 'transparent' }} />
          {s}
          <IconCheck className="tick" />
        </button>
      ))}

      <div className="ctx-sep" />

      <button className="ctx-item" onClick={() => void reIdentify()}>
        <IconRefresh />
        从 VNDB 重新识别
      </button>
      <button
        className="ctx-item"
        onClick={() => {
          onClose()
          void api.revealGame(game.id)
        }}
      >
        <IconFolder />
        打开所在目录
      </button>

      <div className="ctx-sep" />

      <button
        className="ctx-item danger"
        onClick={() => {
          if (!confirmDel) {
            setConfirmDel(true)
            return
          }
          onClose()
          void removeGame(game.id)
        }}
      >
        <IconTrash />
        {confirmDel ? '确认从库中移除？' : '从游戏库移除'}
      </button>
    </div>
  )
}
