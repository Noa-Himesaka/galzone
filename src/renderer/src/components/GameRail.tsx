import { useCallback, useEffect, useRef, useState } from 'react'
import { useStore } from '../store'
import GameCard from './GameCard'
import ContextMenu from './ContextMenu'
import { IconGamepad } from './Icons'
import type { Game } from '@shared/types'

interface MenuState {
  x: number
  y: number
  game: Game
}

export default function GameRail(): React.JSX.Element {
  const { games, filtered, selectedId, select, reorder, play, launch, setAddOpen, refresh, statusFilter } =
    useStore()
  const railRef = useRef<HTMLDivElement | null>(null)
  const wrapRef = useRef<HTMLDivElement | null>(null)
  const trackRef = useRef<HTMLDivElement | null>(null)
  const thumbRef = useRef<HTMLDivElement | null>(null)
  const thumbDragState = useRef<{ x: number; left: number } | null>(null)
  const swallowClick = useRef(false)
  const [thumbDragging, setThumbDragging] = useState(false)
  const [dragIdx, setDragIdx] = useState<number | null>(null)
  const [overIdx, setOverIdx] = useState<number | null>(null)
  const [menu, setMenu] = useState<MenuState | null>(null)
  const [scroll, setScroll] = useState({ left: 0, width: 1, client: 1 })
  const dragFrom = useRef<number | null>(null)
  const railObserver = useRef<ResizeObserver | null>(null)

  const updateScroll = useCallback(() => {
    const el = railRef.current
    if (!el) return
    const next = { left: el.scrollLeft, width: el.scrollWidth, client: el.clientWidth }
    // 值没变就不要 setState，避免滚动过程中产生无谓的重渲染
    setScroll((prev) =>
      prev.left === next.left && prev.width === next.width && prev.client === next.client ? prev : next
    )
  }, [])

  // .rail 只在游戏库非空时才会挂载，用普通 effect 会在首帧 ref 还是 null 时提前 return，
  // 之后即使数据到位也不会再挂监听 —— 这里改成 callback ref，节点出现/离开都能正确处理。
  const attachRail = useCallback(
    (el: HTMLDivElement | null) => {
      const prev = railRef.current
      if (prev === el) return
      if (prev) {
        prev.removeEventListener('scroll', updateScroll)
        railObserver.current?.disconnect()
        railObserver.current = null
      }
      railRef.current = el
      if (!el) return
      el.addEventListener('scroll', updateScroll, { passive: true })
      const ro = new ResizeObserver(() => updateScroll())
      ro.observe(el)
      for (const child of Array.from(el.children)) ro.observe(child)
      railObserver.current = ro
      updateScroll()
      // 字体、封面图加载完成后可滚动宽度还可能变化，补一帧再量一次
      requestAnimationFrame(updateScroll)
    },
    [updateScroll]
  )

  useEffect(() => {
    window.addEventListener('resize', updateScroll)
    return () => window.removeEventListener('resize', updateScroll)
  }, [updateScroll])

  useEffect(() => {
    updateScroll()
  }, [filtered.length, updateScroll])

  // 滚轮：指针落在卡片区或底部滑轨上都能横向滚动
  const onWheel = useCallback((e: WheelEvent) => {
    const el = railRef.current
    if (!el) return
    const max = el.scrollWidth - el.clientWidth
    if (max <= 1) return
    const unit = e.deltaMode === 1 ? 18 : e.deltaMode === 2 ? el.clientWidth : 1
    const raw = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY
    if (!raw) return
    const next = Math.max(0, Math.min(max, el.scrollLeft + raw * unit))
    if (Math.abs(next - el.scrollLeft) < 0.5) return // 已到边界，交给外层滚动
    e.preventDefault()
    el.scrollLeft = next
  }, [])

  const attachWrap = useCallback(
    (el: HTMLDivElement | null) => {
      const prev = wrapRef.current
      if (prev === el) return
      if (prev) prev.removeEventListener('wheel', onWheel)
      wrapRef.current = el
      if (el) el.addEventListener('wheel', onWheel, { passive: false })
    },
    [onWheel]
  )

  const onContext = useCallback((e: React.MouseEvent, game: Game) => {
    e.preventDefault()
    e.stopPropagation()
    setMenu({ x: e.clientX, y: e.clientY, game })
  }, [])

  const onDragStart = useCallback((e: React.DragEvent, index: number) => {
    const g = filtered[index]
    if (!g) return
    dragFrom.current = g.id
    setDragIdx(g.id)
    e.dataTransfer.effectAllowed = 'move'
    e.dataTransfer.setData('text/plain', String(g.id))
  }, [filtered])

  const onDragEnter = useCallback((index: number) => {
    const g = filtered[index]
    if (g) setOverIdx(g.id)
  }, [filtered])

  const onDragEnd = useCallback(() => {
    setDragIdx(null)
    setOverIdx(null)
    dragFrom.current = null
  }, [])

  const onDrop = useCallback(
    (e: React.DragEvent, index: number) => {
      e.preventDefault()
      const from = dragFrom.current
      const target = filtered[index]
      setDragIdx(null)
      setOverIdx(null)
      dragFrom.current = null
      if (!from || !target || from === target.id) return
      // 在完整列表中移动（保持筛选外的顺序不变）
      const ids = games.map((g) => g.id)
      const fromPos = ids.indexOf(from)
      const toPos = ids.indexOf(target.id)
      if (fromPos < 0 || toPos < 0) return
      ids.splice(toPos, 0, ids.splice(fromPos, 1)[0])
      void reorder(ids)
    },
    [filtered, games, reorder]
  )

  const maxScroll = (): number => {
    const el = railRef.current
    return el ? Math.max(0, el.scrollWidth - el.clientWidth) : 0
  }

  const thumbPx = (): number => {
    const t = thumbRef.current
    return t ? t.getBoundingClientRect().width : 28
  }

  // 点击轨道：把滑块中心移到光标处
  const onTrackClick = (e: React.MouseEvent<HTMLDivElement>): void => {
    if (swallowClick.current) {
      e.preventDefault()
      return
    }
    const el = railRef.current
    if (!el) return
    const box = e.currentTarget.getBoundingClientRect()
    const max = maxScroll()
    const span = Math.max(1, box.width - thumbPx())
    const ratio = Math.max(0, Math.min(1, (e.clientX - box.left - thumbPx() / 2) / span))
    el.scrollTo({ left: ratio * max, behavior: 'smooth' })
  }

  const onThumbDown = (e: React.PointerEvent<HTMLDivElement>): void => {
    const el = railRef.current
    if (!el) return
    e.preventDefault()
    e.stopPropagation()
    thumbDragState.current = { x: e.clientX, left: el.scrollLeft }
    swallowClick.current = false
    setThumbDragging(true)
    el.style.scrollBehavior = 'auto'
    try {
      e.currentTarget.setPointerCapture(e.pointerId)
    } catch {
      /* 忽略：某些环境不支持指针捕获 */
    }
  }

  const onThumbMove = (e: React.PointerEvent<HTMLDivElement>): void => {
    const d = thumbDragState.current
    const el = railRef.current
    const track = trackRef.current
    if (!d || !el || !track) return
    const dx = e.clientX - d.x
    if (Math.abs(dx) > 2) swallowClick.current = true
    const span = Math.max(1, track.clientWidth - thumbPx())
    el.scrollLeft = d.left + (dx / span) * maxScroll()
  }

  const onThumbUp = (e: React.PointerEvent<HTMLDivElement>): void => {
    const el = railRef.current
    if (!thumbDragState.current) return
    thumbDragState.current = null
    setThumbDragging(false)
    if (el) el.style.scrollBehavior = ''
    try {
      e.currentTarget.releasePointerCapture(e.pointerId)
    } catch {
      /* 忽略 */
    }
    window.setTimeout(() => {
      swallowClick.current = false
    }, 0)
  }

  const thumbW = Math.max(28, (scroll.client / Math.max(1, scroll.width)) * 100)
  const thumbL = scroll.width > scroll.client ? (scroll.left / (scroll.width - scroll.client)) * (100 - thumbW) : 0

  if (games.length === 0) {
    return (
      <div className="rail-wrap" style={{ alignSelf: 'center', width: '100%' }}>
        <div className="empty">
          <IconGamepad />
          <div>游戏库还是空的</div>
          <div>
            点击左下角 <span className="link" onClick={() => setAddOpen(true)}>＋ 添加游戏</span>
            ，选择游戏文件夹或可执行文件
          </div>
        </div>
      </div>
    )
  }

  return (
    <div className="rail-wrap" ref={attachWrap} style={{ minHeight: 0 }}>
      <div className="rail" ref={attachRail}>
        {filtered.length === 0 ? (
          <div className="empty" style={{ width: '100%' }}>
            <div>没有符合条件的作品</div>
            <div className="hint">
              {statusFilter !== '全部' ? `当前筛选：${statusFilter}` : '试试其他关键词'}
            </div>
          </div>
        ) : (
          filtered.map((g, i) => (
            <GameCard
              key={g.id}
              game={g}
              index={i}
              selected={selectedId === g.id}
              playing={Boolean(play && play.gameId === g.id)}
              onSelect={select}
              onContext={onContext}
              dragging={dragIdx === g.id}
              dragOver={overIdx === g.id && dragIdx !== g.id}
              onDragStart={onDragStart}
              onDragEnter={onDragEnter}
              onDragEnd={onDragEnd}
              onDrop={onDrop}
              onDoubleClick={(id) => void launch(id)}
            />
          ))
        )}
      </div>

      {scroll.width > scroll.client + 2 ? (
        <div
          ref={trackRef}
          className={`rail-scrollbar${thumbDragging ? ' dragging' : ''}`}
          onClick={onTrackClick}
          title="拖动或点击滑动，也可在卡片上滚动滚轮"
        >
          <div
            ref={thumbRef}
            className="rail-thumb"
            style={{ width: `${thumbW}%`, left: `${thumbL}%` }}
            onPointerDown={onThumbDown}
            onPointerMove={onThumbMove}
            onPointerUp={onThumbUp}
            onPointerCancel={onThumbUp}
          />
        </div>
      ) : (
        <div style={{ height: 8 }} />
      )}

      {menu ? (
        <ContextMenu
          x={menu.x}
          y={menu.y}
          game={menu.game}
          onClose={() => setMenu(null)}
          onChanged={() => void refresh()}
        />
      ) : null}
    </div>
  )
}
