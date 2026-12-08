import { useEffect, useState } from 'react'
import { useStore } from '../store'
import { audio } from '../audio'
import type { MusicState } from '@shared/types'
import {
  IconVolume,
  IconVolumeOff,
  IconPlay,
  IconPause,
  IconPrev,
  IconNext,
  IconList
} from './Icons'

export default function MiniPlayer(): React.JSX.Element {
  const { setMusicOpen, musicOpen, toast } = useStore()
  const [st, setSt] = useState<MusicState | null>(null)

  useEffect(() => {
    const off = audio.subscribe(setSt)
    void audio.load(false).then((s) => {
      setSt(s)
      if (s.error) toast(s.error, 'error')
    })
    return off
  }, [toast])

  const cur = st?.tracks.find((t) => t.id === st.currentTrackId) ?? st?.tracks[0] ?? null
  const playing = Boolean(st?.playing)
  const enabled = Boolean(st?.enabled)
  const volume = st?.volume ?? 0.55

  return (
    <div className="mini-player glass">
      <div className="mp-top">
        <span className={`mp-disc${playing ? ' playing' : ''}`} />
        <div className="mp-title">
          <div className="mp-name">{cur ? cur.title : '播放列表为空'}</div>
          <div className="mp-sub">
            {cur ? (cur.missing ? '文件已丢失' : enabled ? (playing ? '正在播放' : '已暂停') : '背景音乐已关闭') : '在设置中添加本地音乐'}
          </div>
        </div>
        <button
          className={`mp-btn${enabled ? '' : ' off'}`}
          title={enabled ? '关闭背景音乐' : '开启背景音乐'}
          onClick={() => void audio.setEnabled(!enabled).catch((e) => toast(String(e), 'error'))}
        >
          {enabled ? <IconVolume /> : <IconVolumeOff />}
        </button>
      </div>

      <div className="mp-btns">
        <div className="mp-transport">
          <button className="mp-btn" title="上一首" onClick={() => void audio.prev()}>
            <IconPrev />
          </button>
          <button
            className="mp-btn play"
            title={playing ? '暂停' : '播放'}
            onClick={() => void audio.toggle()}
            disabled={!cur}
          >
            {playing ? <IconPause /> : <IconPlay />}
          </button>
          <button className="mp-btn" title="下一首" onClick={() => void audio.next(false)}>
            <IconNext />
          </button>
        </div>
        <div className="mp-vol">
          <IconVolume />
          <input
            type="range"
            min={0}
            max={1}
            step={0.01}
            value={volume}
            onChange={(e) => void audio.setVolume(Number(e.target.value))}
            title={`音量 ${Math.round(volume * 100)}%`}
          />
        </div>
        <button
          className={`mp-btn${musicOpen ? ' off' : ''}`}
          title="播放列表"
          onClick={() => setMusicOpen(!musicOpen)}
        >
          <IconList />
        </button>
      </div>
    </div>
  )
}
