import type {
  AppInfo,
  IntegrityInfo,
  CacheInfo,
  Game,
  GameInput,
  GamePatch,
  MetadataApplyResult,
  MusicState,
  PlayState,
  Result,
  ScanResult,
  Settings,
  Stats,
  VndbSearchItem
} from '@shared/types'

export interface SteamStatusInfo {
  installed: boolean
  exePath: string | null
  running: boolean
  webhelper: boolean
  healthy: boolean
  issues: string[]
  /** 得出 running 结论的依据（进程表 / ActiveProcess / steam.pid），用于向用户解释 */
  probeVia?: string[]
  /** 受限环境下无法判断 Steam 是否在运行——此时不下「未运行」结论 */
  unknown?: boolean
}

export interface GalzoneApi {
  appInfo(): Promise<Result<AppInfo>>
  integrity(): Promise<Result<IntegrityInfo>>
  relaunchElevated(): Promise<Result<{ started: boolean; detail?: string }>>
  integrity(): Promise<Result<IntegrityInfo>>
  relaunchElevated(): Promise<Result<{ started: boolean }>>
  steamStatus(): Promise<Result<SteamStatusInfo>>
  debugSteam(appId: string): Promise<Result<{ probe: boolean | null; installed: boolean; running: boolean; webhelper: boolean }>>
  debugProc(
    name: string
  ): Promise<Result<{ count: number; error: string; matched: number; sample: string[] }>>
  steamRepair(): Promise<Result<{ ok: boolean; steps: string[]; status: SteamStatusInfo }>>
  steamResolve(input: string): Promise<
    Result<{ appId: string; ok: boolean; name: string; type: string; reason?: string; offline: boolean }>
  >
  getSettings(): Promise<Result<Settings>>
  setSettings(patch: Partial<Settings>): Promise<Result<Settings>>

  listGames(): Promise<Result<Game[]>>
  getGame(id: number): Promise<Result<Game | null>>
  stats(): Promise<Result<Stats>>
  scanFolder(folder: string): Promise<Result<ScanResult>>
  scanFile(file: string): Promise<Result<ScanResult>>
  addGame(input: GameInput): Promise<Result<Game>>
  updateGame(id: number, patch: GamePatch): Promise<Result<Game>>
  deleteGame(id: number): Promise<Result<boolean>>
  reorderGames(ids: number[]): Promise<Result<boolean>>
  revealGame(id: number): Promise<Result<boolean>>

  vndbSearch(keyword: string): Promise<Result<VndbSearchItem[]>>
  vndbById(id: string): Promise<Result<VndbSearchItem | null>>
  vndbIdentify(seeds: string[]): Promise<Result<VndbSearchItem[]>>
  vndbApply(gameId: number, item: VndbSearchItem): Promise<Result<MetadataApplyResult>>
  vndbKeywords(seeds: string[]): Promise<Result<string[]>>
  dirQuery(dir: string): Promise<Result<string>>

  coverFromUrl(gameId: number, url: string): Promise<Result<string>>
  coverFromFile(gameId: number, src: string): Promise<Result<string>>

  launchGame(
    id: number,
    force?: boolean
  ): Promise<
    Result<{
      mode: string
      elapsedReset?: boolean
      warning?: string
      needConfirm?: { appId: string; reason: string; name?: string }
    }>
  >
  stopTiming(): Promise<Result<boolean>>
  playState(): Promise<Result<PlayState | null>>

  musicState(): Promise<Result<MusicState>>
  musicAddFiles(paths: string[]): Promise<Result<MusicState>>
  musicRemove(id: number): Promise<Result<MusicState>>
  musicReorder(ids: number[]): Promise<Result<MusicState>>
  musicSetEnabled(enabled: boolean): Promise<Result<MusicState>>
  musicSetVolume(v: number): Promise<Result<MusicState>>
  musicSetCurrent(id: number | null): Promise<Result<MusicState>>
  musicSaveTime(t: number): Promise<Result<boolean>>
  musicPickFiles(): Promise<Result<string[]>>
  musicScanDir(dir: string): Promise<Result<string[]>>

  pickFolder(): Promise<Result<string | null>>
  pickExe(): Promise<Result<string | null>>
  pickImage(): Promise<Result<string | null>>
  pickMusicDir(): Promise<Result<string | null>>

  cacheInfo(): Promise<Result<CacheInfo>>
  clearVndbCache(): Promise<Result<number>>
  clearOrphanCovers(): Promise<Result<number>>
  updateAllMetadata(): Promise<Result<{ updated: number; failed: number }>>
  backupExport(): Promise<Result<string | null>>
  backupRestore(): Promise<Result<boolean>>
  openDataDir(): Promise<Result<boolean>>

  winMinimize(): Promise<void>
  winMaximize(): Promise<boolean>
  winClose(): Promise<void>
  winIsMaximized(): Promise<boolean>
  openExternal(url: string): Promise<boolean>

  onPlaytimeTick(cb: (state: PlayState | null) => void): () => void
  onPlaytimeFallback(cb: (payload: unknown) => void): () => void
  onPlaytimeStopped(cb: (p: { gameId: number; seconds: number; endedAt: string }) => void): () => void
  onWindowMaximized(cb: (v: boolean) => void): () => void
}

declare global {
  interface Window {
    galzone: GalzoneApi
  }
}

export const api = window.galzone

/** 把本地绝对路径转成 galzone:// URL，供 <img>/<audio> 使用 */
export function fileUrl(path: string): string {
  if (!path) return ''
  const normalized = path.replace(/\\/g, '/')
  return `galzone://local/${encodeURIComponent(normalized).replace(/%2F/g, '/')}`
}

/** 统一的返回解包：失败时抛出 Error */
export async function unwrap<T>(p: Promise<Result<T>>): Promise<T> {
  const r = await p
  if (!r || !r.ok) throw new Error(r?.error || '操作失败')
  return r.data as T
}

export function formatDuration(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds))
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const sec = s % 60
  if (h > 0) return `${h} 小时 ${String(m).padStart(2, '0')} 分`
  if (m > 0) return `${m} 分 ${String(sec).padStart(2, '0')} 秒`
  return `${sec} 秒`
}

export function formatClock(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds))
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const sec = s % 60
  const mm = String(m).padStart(2, '0')
  const ss = String(sec).padStart(2, '0')
  return h > 0 ? `${h}:${mm}:${ss}` : `${mm}:${ss}`
}
