/**
 * 全局单例音频引擎：迷你播放器与播放列表共享同一个 <audio>，
 * 避免重复实例导致的多轨重叠播放。
 */
import { api, fileUrl, unwrap } from './api'
import type { MusicState } from '@shared/types'

type Listener = (s: MusicState) => void

class AudioEngine {
  private el: HTMLAudioElement | null = null
  private state: MusicState | null = null
  private listeners = new Set<Listener>()
  private saveTimer: number | null = null
  private failCount = 0

  private ensureEl(): HTMLAudioElement {
    if (!this.el) {
      const el = new Audio()
      el.preload = 'metadata'
      el.volume = 0.55
      el.addEventListener('ended', () => void this.next(true))
      el.addEventListener('error', () => this.onError())
      el.addEventListener('play', () => this.emit())
      el.addEventListener('pause', () => this.emit())
      el.addEventListener('timeupdate', () => {
        if (!this.el) return
        if (this.saveTimer == null) {
          this.saveTimer = window.setTimeout(() => {
            this.saveTimer = null
            void api.musicSaveTime(this.el?.currentTime ?? 0)
          }, 4000)
        }
      })
      this.el = el
    }
    return this.el
  }

  subscribe(cb: Listener): () => void {
    this.listeners.add(cb)
    if (this.state) cb(this.state)
    return () => this.listeners.delete(cb)
  }

  getState(): MusicState | null {
    return this.state
  }

  private emit(): void {
    if (!this.state) return
    const st: MusicState = {
      ...this.state,
      playing: Boolean(this.el && !this.el.paused),
      currentTime: this.el?.currentTime ?? 0
    }
    this.state = st
    for (const cb of this.listeners) cb(st)
  }

  private onError(): void {
    this.failCount += 1
    if (!this.state) return
    const tracks = this.state.tracks
    const curIdx = tracks.findIndex((t) => t.id === this.state?.currentTrackId)
    const cur = curIdx >= 0 ? tracks[curIdx] : null
    const label = cur ? cur.title : '音频'
    // 跳过坏文件，避免无限递归
    if (this.failCount <= Math.max(1, tracks.length - 1)) {
      window.setTimeout(() => void this.next(true), 120)
    }
    this.state = { ...this.state, playing: false, error: `${label} 无法播放（文件缺失或格式不受支持）` } as MusicState
    this.emit()
  }

  async load(force = false): Promise<MusicState> {
    const st = await unwrap(api.musicState())
    const prevId = this.state?.currentTrackId
    const prevTime = this.el?.currentTime ?? 0
    this.state = { ...st, playing: Boolean(this.el && !this.el.paused) }
    const el = this.ensureEl()
    if (st.currentTrackId == null) {
      el.removeAttribute('src')
      this.emit()
      return this.state
    }
    const track = st.tracks.find((t) => t.id === st.currentTrackId)
    if (!track) {
      el.removeAttribute('src')
      this.emit()
      return this.state
    }
    const same = prevId === st.currentTrackId && !force
    if (!same) {
      el.src = fileUrl(track.path)
      el.load()
      el.volume = st.volume
      el.currentTime = 0
    } else {
      el.volume = st.volume
      if (!force) el.currentTime = prevTime
    }
    if (!st.enabled) {
      el.pause()
    }
    this.emit()
    return this.state!
  }

  async refresh(): Promise<MusicState> {
    return this.load(false)
  }

  async play(): Promise<void> {
    const el = this.ensureEl()
    if (!el.src || this.state?.currentTrackId == null) {
      await this.load(true)
    }
    try {
      this.failCount = 0
      await el.play()
    } catch (e) {
      if (this.state) {
        this.state = { ...this.state, error: `播放失败：${(e as Error).message}` } as MusicState
        this.emit()
      }
    }
  }

  pause(): void {
    this.el?.pause()
  }

  async toggle(): Promise<void> {
    if (this.el && !this.el.paused) this.pause()
    else await this.play()
  }

  async next(auto = false): Promise<void> {
    const st = this.state
    if (!st || st.tracks.length === 0) return
    const idx = st.tracks.findIndex((t) => t.id === st.currentTrackId)
    const nextIdx = (idx + 1) % st.tracks.length
    if (auto && idx === st.tracks.length - 1 && st.tracks.length === 1) {
      // 单曲循环
    }
    await unwrap(api.musicSetCurrent(st.tracks[nextIdx].id))
    await this.load(true)
    if (st.enabled || !auto) await this.play()
  }

  async prev(): Promise<void> {
    const st = this.state
    if (!st || st.tracks.length === 0) return
    const idx = st.tracks.findIndex((t) => t.id === st.currentTrackId)
    const prevIdx = (idx - 1 + st.tracks.length) % st.tracks.length
    await unwrap(api.musicSetCurrent(st.tracks[prevIdx].id))
    await this.load(true)
    if (st.enabled) await this.play()
  }

  async selectTrack(id: number): Promise<void> {
    await unwrap(api.musicSetCurrent(id))
    await this.load(true)
    if (this.state?.enabled) await this.play()
  }

  async setVolume(v: number): Promise<void> {
    const el = this.ensureEl()
    el.volume = Math.max(0, Math.min(1, v))
    if (this.state) this.state = { ...this.state, volume: el.volume }
    this.emit()
    await unwrap(api.musicSetVolume(el.volume))
  }

  async setEnabled(on: boolean): Promise<void> {
    await unwrap(api.musicSetEnabled(on))
    await this.load(false)
    if (on) await this.play()
    else this.pause()
  }
}

export const audio = new AudioEngine()
