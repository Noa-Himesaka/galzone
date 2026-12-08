import { memo } from 'react'
import type { Game } from '@shared/types'
import { fileUrl, formatDuration } from '../api'
import { pickMainTitle } from './Hero'

interface Props {
  game: Game
  selected: boolean
  playing: boolean
  index: number
  onSelect(id: number): void
  onContext(e: React.MouseEvent, game: Game): void
  dragging: boolean
  dragOver: boolean
  onDragStart(e: React.DragEvent, index: number): void
  onDragEnter(index: number): void
  onDragEnd(): void
  onDrop(e: React.DragEvent, index: number): void
  onDoubleClick(id: number): void
}

function GameCardInner({
  game,
  selected,
  playing,
  index,
  onSelect,
  onContext,
  dragging,
  dragOver,
  onDragStart,
  onDragEnter,
  onDragEnd,
  onDrop,
  onDoubleClick
}: Props): React.JSX.Element {
  const title = pickMainTitle(game)
  const cover = game.coverPath ? fileUrl(game.coverPath) : ''

  return (
    <div
      className={`card${selected ? ' selected' : ''}${dragging ? ' dragging' : ''}${dragOver ? ' drag-over' : ''}`}
      onClick={() => onSelect(game.id)}
      onDoubleClick={() => onDoubleClick(game.id)}
      onContextMenu={(e) => onContext(e, game)}
      draggable
      onDragStart={(e) => onDragStart(e, index)}
      onDragEnter={() => onDragEnter(index)}
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => onDrop(e, index)}
      onDragEnd={onDragEnd}
      title={title}
    >
      <div className="card-cover">
        {cover ? <img src={cover} alt={title} loading="lazy" draggable={false} /> : <div className="ph">No Cover</div>}
        {playing ? (
          <div className="card-badge">
            <span className="dotl" />
            游玩中
          </div>
        ) : null}
      </div>
      <div className="card-body">
        <div className="card-name">{title || '未命名作品'}</div>
        <div className="card-foot">
          <span className="card-status">{game.status}</span>
          <span className="card-time">{formatDuration(game.totalSeconds)}</span>
        </div>
      </div>
    </div>
  )
}

export default memo(GameCardInner)
