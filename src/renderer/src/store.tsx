import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import { tagLabel } from './lib/tagZh'
import { api, unwrap } from './api'
import type {
  AppInfo,
  GameInput,
  CacheInfo,
  Game,
  GamePatch,
  MusicState,
  PlayState,
  Settings,
  Stats,
  VndbSearchItem
} from '@shared/types'
import { PROGRESS_STATUSES } from '@shared/types'
import type { ProgressStatus } from '@shared/types'

interface Toast {
  id: number
  text: string
  kind: 'info' | 'error' | 'success' | 'warn'
}

interface StoreValue {
  ready: boolean
  games: Game[]
  settings: Settings
  stats: Stats
  appInfo: AppInfo | null
  music: MusicState | null
  play: PlayState | null
  playSeconds: number
  selectedId: number | null
  selected: Game | null
  query: string
  statusFilter: ProgressStatus | '全部'
  filtered: Game[]
  infoOpen: boolean
  settingsOpen: boolean
  musicOpen: boolean
  addOpen: boolean
  toasts: Toast[]

  select(id: number | null): void
  setQuery(q: string): void
  setStatusFilter(s: ProgressStatus | '全部'): void
  setInfoOpen(v: boolean): void
  setSettingsOpen(v: boolean): void
  setMusicOpen(v: boolean): void
  setAddOpen(v: boolean): void

  refresh(): Promise<void>
  refreshStats(): Promise<void>
  patchGame(id: number, patch: GamePatch): Promise<void>
  setStatus(id: number, status: ProgressStatus): Promise<void>
  reorder(ids: number[]): Promise<void>
  removeGame(id: number): Promise<void>
  launch(id: number): Promise<void>
  stopTiming(): Promise<void>
  saveSettings(patch: Partial<Settings>): Promise<void>
  refreshMusic(): Promise<void>
  toast(text: string, kind?: Toast['kind']): void
  applyVndb(id: number, item: VndbSearchItem): Promise<void>
  searchVndb(keyword: string): Promise<VndbSearchItem[]>
  identifyVndb(seeds: string[]): Promise<VndbSearchItem[]>
  cacheInfo(): Promise<CacheInfo>
  addGame(input: GameInput): Promise<Game>
}

const emptyStats: Stats = {
  totalGames: 0,
  statusCounts: Object.fromEntries(PROGRESS_STATUSES.map((s) => [s, 0])),
  totalSeconds: 0
}

const defaultSettings: Settings = {
  musicEnabled: false,
  musicVolume: 0.55,
  musicDir: '',
  vndbAutoUpdate: true,
  steamSkipVerify: false,
  translateEnabled: false,
  translateEndpoint: '',
  translateTargetLang: 'zh',
  lastGameId: null
}

const StoreCtx = createContext<StoreValue | null>(null)

export function useStore(): StoreValue {
  const v = useContext(StoreCtx)
  if (!v) throw new Error('StoreContext missing')
  return v
}

export function StoreProvider({ children }: { children: React.ReactNode }): React.JSX.Element {
  const [ready, setReady] = useState(false)
  const [games, setGames] = useState<Game[]>([])
  const [settings, setSettings] = useState<Settings>(defaultSettings)
  const [stats, setStats] = useState<Stats>(emptyStats)
  const [appInfo, setAppInfo] = useState<AppInfo | null>(null)
  const [music, setMusic] = useState<MusicState | null>(null)
  const [play, setPlay] = useState<PlayState | null>(null)
  const [playSeconds, setPlaySeconds] = useState(0)
  const [selectedId, setSelectedId] = useState<number | null>(null)
  const [query, setQuery] = useState('')
  const [statusFilter, setStatusFilter] = useState<ProgressStatus | '全部'>('全部')
  const [infoOpen, setInfoOpen] = useState(false)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [musicOpen, setMusicOpen] = useState(false)
  const [addOpen, setAddOpen] = useState(false)
  const [toasts, setToasts] = useState<Toast[]>([])
  const toastSeq = useRef(0)

  const toast = useCallback((text: string, kind: Toast['kind'] = 'info') => {
    const id = ++toastSeq.current
    setToasts((prev) => [...prev.slice(-2), { id, text, kind }])
    window.setTimeout(() => setToasts((prev) => prev.filter((t) => t.id !== id)), 3800)
  }, [])

  const refreshStats = useCallback(async () => {
    try {
      setStats(await unwrap(api.stats()))
    } catch {
      /* 统计失败不阻断界面 */
    }
  }, [])

  const refresh = useCallback(async () => {
    const list = await unwrap(api.listGames())
    setGames(list)
    await refreshStats()
    if (list.length > 0) {
      setSelectedId((cur) => {
        if (cur && list.some((g) => g.id === cur)) return cur
        return cur
      })
    }
  }, [refreshStats])

  const refreshMusic = useCallback(async () => {
    try {
      setMusic(await unwrap(api.musicState()))
    } catch {
      /* ignore */
    }
  }, [])

  /* 初始化 */
  useEffect(() => {
    let alive = true
    void (async () => {
      try {
        const [list, s, st, info] = await Promise.all([
          unwrap(api.listGames()),
          unwrap(api.getSettings()),
          unwrap(api.stats()),
          unwrap(api.appInfo())
        ])
        if (!alive) return
        setGames(list)
        setSettings(s)
        setStats(st)
        setAppInfo(info)
        const initial =
          (s.lastGameId && list.find((g) => g.id === s.lastGameId)?.id) || (list[0] ? list[0].id : null)
        setSelectedId(initial)
        await refreshMusic()
        const ps = await unwrap(api.playState())
        if (ps) {
          setPlay(ps)
          setPlaySeconds(ps.elapsedSeconds)
        }
      } catch (e) {
        toast(`初始化失败：${(e as Error).message}`, 'error')
      } finally {
        if (alive) setReady(true)
      }
    })()
    return () => {
      alive = false
    }
  }, [refreshMusic, toast])

  /* 计时事件 */
  useEffect(() => {
    const offTick = api.onPlaytimeTick((state) => {
      const s = state as PlayState | null
      setPlay(s)
      if (s) setPlaySeconds(s.elapsedSeconds)
    })
    const offStop = api.onPlaytimeStopped((p) => {
      setPlay(null)
      setPlaySeconds(0)
      void refresh()
      toast(`游戏结束，本次游玩 ${Math.round(p.seconds / 60)} 分钟`, 'success')
    })
    const offFallback = api.onPlaytimeFallback(() => {
      toast('没有检测到游戏进程，已转为手动计时；玩完后点「结束计时」保存时长', 'warn')
    })
    return () => {
      offTick()
      offStop()
      offFallback()
    }
  }, [refresh, toast])

  /* 选中项变化时记录到设置 */
  useEffect(() => {
    if (!ready || selectedId == null) return
    if (settings.lastGameId === selectedId) return
    void api.setSettings({ lastGameId: selectedId }).then((r) => {
      if (r.ok && r.data) setSettings(r.data)
    })
  }, [selectedId, ready, settings.lastGameId])

  const selected = useMemo(() => games.find((g) => g.id === selectedId) ?? null, [games, selectedId])

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    return games.filter((g) => {
      if (statusFilter !== '全部' && g.status !== statusFilter) return false
      if (!q) return true
      const hay = [
        g.titleZh,
        g.titleJa,
        g.titleEn,
        g.developer,
        g.developerEn,
        ...g.userTags,
        ...g.vndbTags,
        ...g.vndbTags.map(tagLabel),
        g.status
      ]
        .join(' ')
        .toLowerCase()
      return hay.includes(q)
    })
  }, [games, query, statusFilter])

  const patchGame = useCallback(
    async (id: number, patch: GamePatch) => {
      const g = await unwrap(api.updateGame(id, patch))
      setGames((prev) => prev.map((x) => (x.id === id ? g : x)))
      await refreshStats()
    },
    [refreshStats]
  )

  const setStatus = useCallback(
    async (id: number, status: ProgressStatus) => {
      await patchGame(id, { status })
    },
    [patchGame]
  )

  const reorder = useCallback(async (ids: number[]) => {
    setGames((prev) => {
      const map = new Map(prev.map((g) => [g.id, g]))
      return ids.map((id) => map.get(id)).filter((g): g is Game => Boolean(g))
    })
    try {
      await unwrap(api.reorderGames(ids))
    } catch (e) {
      toast(`保存排序失败：${(e as Error).message}`, 'error')
    }
  }, [toast])

  const removeGame = useCallback(
    async (id: number) => {
      await unwrap(api.deleteGame(id))
      setGames((prev) => {
        const next = prev.filter((g) => g.id !== id)
        if (selectedId === id) setSelectedId(next[0]?.id ?? null)
        return next
      })
      await refreshStats()
      toast('已从游戏库移除（未删除任何游戏文件）', 'success')
    },
    [refreshStats, selectedId, toast]
  )

  const launch = useCallback(
    async (id: number) => {
      try {
        let res = (await unwrap(api.launchGame(id))) as {
          mode?: string
          warning?: string
          needConfirm?: { appId: string; reason: string; name?: string }
        } | null
        /*
         * Steam AppID 是手输的，校验不通过时给用户一次确认机会：
         * 确认后带 force 再调一次，由 Steam 客户端自己判断（无效 ID 通常表现为打开商店页）。
         */
        if (res?.needConfirm) {
          const c = res.needConfirm
          const label = c.name ? `「${c.name}」` : ''
          const go = window.confirm(`AppID ${c.appId}${label} ${c.reason}。仍要尝试启动吗？`)
          if (!go) {
            toast('已取消启动', 'warn')
            return
          }
          res = (await unwrap(api.launchGame(id, true))) as { mode?: string; warning?: string } | null
        }
        const ps = await unwrap(api.playState())
        setPlay(ps)
        setPlaySeconds(ps?.elapsedSeconds ?? 0)
        if (res?.warning) toast(res.warning, 'warn')
        else toast('游戏已启动，开始计时', 'success')
      } catch (e) {
        toast(`启动失败：${(e as Error).message}`, 'error')
      }
    },
    [toast]
  )

  const stopTiming = useCallback(async () => {
    await unwrap(api.stopTiming())
    setPlay(null)
    setPlaySeconds(0)
    await refresh()
    toast('已停止计时并保存游玩记录', 'success')
  }, [refresh, toast])

  const saveSettings = useCallback(async (patch: Partial<Settings>) => {
    const s = await unwrap(api.setSettings(patch))
    setSettings(s)
  }, [])

  const addGame = useCallback(async (input: GameInput) => {
    const g = await unwrap(api.addGame(input))
    setGames((prev) => [...prev, g])
    setSelectedId(g.id)
    return g
  }, [])

  const applyVndb = useCallback(
    async (id: number, item: VndbSearchItem) => {
      const r = await unwrap(api.vndbApply(id, item))
      const g = await unwrap(api.getGame(id))
      if (g) setGames((prev) => prev.map((x) => (x.id === id ? g : x)))
      await refreshStats()
      if (r && r.skipped.length > 0) {
        toast(`已更新，但以下字段因为你手动改过而保留原值：${r.skipped.join('、')}`, 'info')
      }
    },
    [refreshStats, toast]
  )

  const searchVndb = useCallback(async (keyword: string) => unwrap(api.vndbSearch(keyword)), [])
  const identifyVndb = useCallback(async (seeds: string[]) => unwrap(api.vndbIdentify(seeds)), [])
  const cacheInfo = useCallback(async () => unwrap(api.cacheInfo()), [])

  const value: StoreValue = {
    ready,
    games,
    settings,
    stats,
    appInfo,
    music,
    play,
    playSeconds,
    selectedId,
    selected,
    query,
    statusFilter,
    filtered,
    infoOpen,
    settingsOpen,
    musicOpen,
    addOpen,
    toasts,
    select: (id) => setSelectedId(id),
    setQuery,
    setStatusFilter,
    setInfoOpen: (v) => setInfoOpen(v),
    setSettingsOpen: (v) => setSettingsOpen(v),
    setMusicOpen: (v) => setMusicOpen(v),
    setAddOpen: (v) => setAddOpen(v),
    refresh,
    refreshStats,
    patchGame,
    setStatus,
    reorder,
    removeGame,
    launch,
    stopTiming,
    saveSettings,
    refreshMusic,
    toast,
    applyVndb,
    searchVndb,
    identifyVndb,
    cacheInfo,
    addGame
  }

  return <StoreCtx.Provider value={value}>{children}</StoreCtx.Provider>
}
