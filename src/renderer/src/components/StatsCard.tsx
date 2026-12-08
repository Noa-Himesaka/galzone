import { useStore } from '../store'
import { formatDuration } from '../api'
import { PROGRESS_STATUSES } from '@shared/types'
import type { ProgressStatus } from '@shared/types'

const STATUS_COLOR: Record<ProgressStatus, string> = {
  暂未开始: 'rgba(255,255,255,0.4)',
  正在进行: 'rgba(150,198,236,0.9)',
  单线通关: 'rgba(178,214,182,0.9)',
  主线通关: 'rgba(226,206,160,0.9)',
  全线通关: 'rgba(224,178,214,0.9)',
  弃坑: 'rgba(198,150,150,0.9)'
}

export default function StatsCard(): React.JSX.Element {
  const { selected, stats, play, playSeconds, statusFilter, setStatusFilter } = useStore()

  const playingThis = Boolean(selected && play && play.gameId === selected.id)
  const total = (selected?.totalSeconds ?? 0) + (playingThis ? Math.max(0, playSeconds - 0) : 0)

  return (
    <div className="stats-card glass">
      <div>
        <div className="stats-label">当前作品游玩时间</div>
        <div className="stats-play">
          {selected ? formatDuration(total) : '—'}
        </div>
        <div className="stats-play-sub">
          {playingThis ? '正在游玩 · 计时中' : selected ? '累计计时' : '尚未选择作品'}
        </div>
      </div>

      <div className="stats-divider" />

      <div className="stats-row">
        <span>游戏库总数</span>
        <span className="stats-total-num">{stats.totalGames}</span>
      </div>

      <div className="status-grid">
        {PROGRESS_STATUSES.map((s) => {
          const n = stats.statusCounts[s] ?? 0
          const active = statusFilter === s
          return (
            <button
              key={s}
              className={`status-chip${active ? ' active' : ''}`}
              onClick={() => setStatusFilter(active ? '全部' : s)}
              title={`筛选：${s}（再次点击取消）`}
            >
              <span className="swatch" style={{ background: STATUS_COLOR[s] }} />
              <span className="nm">{s}</span>
              <span className="n">{n}</span>
            </button>
          )
        })}
      </div>
    </div>
  )
}
