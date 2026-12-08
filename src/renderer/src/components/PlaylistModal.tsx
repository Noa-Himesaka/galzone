import { useEffect, useState } from 'react'
import { useStore } from '../store'
import { audio } from '../audio'
import { api } from '../api'
import type { MusicState } from '@shared/types'
import { IconClose, IconPlay, IconPause, IconPlus, IconTrash, IconUp, IconDown, IconMusic } from './Icons'

export default function PlaylistModal({ onClose }: { onClose(): void }): React.JSX.Element {
  const { toast } = useStore()
  const [st, setSt] = useState<MusicState | null>(null)
  const [dragId, setDragId] = useState<number | null>(null)
  const [overId, setOverId] = useState<number | null>(null)

  useEffect(() => {
    const off = audio.subscribe(setSt)
    void audio.refresh().then(setSt)
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => {
      off()
      window.removeEventListener('keydown', onKey)
    }
  }, [onClose])

  const tracks = st?.tracks ?? []

  const addFiles = async (): Promise<void> => {
    try {
      const files = await api.musicPickFiles()
      if (!files.ok) throw new Error(files.error || '选择文件失败')
      if (!files.data || files.data.length === 0) return
      const r = await api.musicAddFiles(files.data)
      if (!r.ok || !r.data) throw new Error(r.error || '添加失败')
      setSt(r.data)
      await audio.refresh()
      toast(`已添加 ${files.data.length} 首音乐`, 'success')
    } catch (e) {
      toast((e as Error).message, 'error')
    }
  }

  const scanDir = async (): Promise<void> => {
    try {
      const dir = await api.pickMusicDir()
      if (!dir.ok) throw new Error(dir.error || '选择目录失败')
      if (!dir.data) return
      const found = await api.musicScanDir(dir.data)
      if (!found.ok) throw new Error(found.error || '扫描失败')
      if (!found.data || found.data.length === 0) {
        toast('该目录没有找到可播放的音乐文件', 'error')
        return
      }
      const r = await api.musicAddFiles(found.data)
      if (!r.ok || !r.data) throw new Error(r.error || '添加失败')
      setSt(r.data)
      await audio.refresh()
      toast(`已从目录导入 ${found.data.length} 首音乐`, 'success')
    } catch (e) {
      toast((e as Error).message, 'error')
    }
  }

  const remove = async (id: number): Promise<void> => {
    try {
      const r = await api.musicRemove(id)
      if (!r.ok || !r.data) throw new Error(r.error || '删除失败')
      setSt(r.data)
      await audio.refresh()
      toast('已从播放列表移除（未删除音乐文件）', 'success')
    } catch (e) {
      toast((e as Error).message, 'error')
    }
  }

  const move = async (from: number, to: number): Promise<void> => {
    if (to < 0 || to >= tracks.length || from === to) return
    const ids = tracks.map((t) => t.id)
    ids.splice(to, 0, ids.splice(from, 1)[0])
    try {
      const r = await api.musicReorder(ids)
      if (!r.ok || !r.data) throw new Error(r.error || '排序失败')
      setSt(r.data)
      await audio.refresh()
    } catch (e) {
      toast((e as Error).message, 'error')
    }
  }

  return (
    <div className="overlay" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal narrow" onMouseDown={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <div>
            <div className="modal-title">播放列表</div>
            <div className="modal-sub">
              {tracks.length} 首 · 默认目录 {st?.defaultDir || '（未找到）'}
            </div>
          </div>
          <button className="info-close" onClick={onClose} title="关闭">
            <IconClose />
          </button>
        </div>

        <div className="modal-body">
          <div className="pl-toolbar">
            <button className="btn sm" onClick={() => void addFiles()}>
              <IconPlus />
              添加音乐文件
            </button>
            <button className="btn sm" onClick={() => void scanDir()}>
              <IconMusic />
              导入整个目录
            </button>
          </div>

          {tracks.length === 0 ? (
            <div className="hint">播放列表为空。可以添加本地音乐文件，或导入整个音乐目录。</div>
          ) : (
            <div className="pl-list">
              {tracks.map((t, i) => (
                <div
                  key={t.id}
                  className={`pl-item${st?.currentTrackId === t.id ? ' cur' : ''}${t.missing ? ' missing' : ''}${
                    dragId === t.id ? ' dragging' : ''
                  }${overId === t.id && dragId !== t.id ? ' over' : ''}`}
                  draggable
                  onDragStart={(e) => {
                    setDragId(t.id)
                    e.dataTransfer.effectAllowed = 'move'
                    e.dataTransfer.setData('text/plain', String(t.id))
                  }}
                  onDragEnter={() => setOverId(t.id)}
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={(e) => {
                    e.preventDefault()
                    const from = dragId != null ? tracks.findIndex((x) => x.id === dragId) : -1
                    setDragId(null)
                    setOverId(null)
                    if (from >= 0) void move(from, i)
                  }}
                  onDragEnd={() => {
                    setDragId(null)
                    setOverId(null)
                  }}
                  onDoubleClick={() => void audio.selectTrack(t.id)}
                >
                  <button
                    className="pl-play"
                    title={st?.currentTrackId === t.id && st?.playing ? '暂停' : '播放'}
                    onClick={() => {
                      if (st?.currentTrackId === t.id) void audio.toggle()
                      else void audio.selectTrack(t.id)
                    }}
                  >
                    {st?.currentTrackId === t.id && st?.playing ? <IconPause /> : <IconPlay />}
                  </button>
                  <span className="pl-name" title={t.path}>
                    {t.title}
                    {t.isDefault ? <span className="pl-badge">默认</span> : null}
                    {t.missing ? <span className="pl-badge err">文件丢失</span> : null}
                  </span>
                  <span className="pl-act">
                    <button title="上移" onClick={() => void move(i, i - 1)} disabled={i === 0}>
                      <IconUp />
                    </button>
                    <button title="下移" onClick={() => void move(i, i + 1)} disabled={i === tracks.length - 1}>
                      <IconDown />
                    </button>
                    <button title="移除" onClick={() => void remove(t.id)}>
                      <IconTrash />
                    </button>
                  </span>
                </div>
              ))}
            </div>
          )}

          <div className="pl-foot">
            <button className="btn ghost sm" onClick={() => void api.openExternal(st?.defaultDir ? `file:///${st.defaultDir.replace(/\\/g, '/')}` : '')}>
              打开音乐目录
            </button>
            <span className="hint">拖动歌曲可调整播放顺序，顺序会自动保存。</span>
          </div>
        </div>
      </div>
    </div>
  )
}
