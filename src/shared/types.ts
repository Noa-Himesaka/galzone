/**
 * GalZone 共享类型定义（主进程 / 预加载 / 渲染进程共用）
 */

export type LaunchMode = 'exe' | 'steam' | 'manual'

/** 六种默认进度标签 */
export const PROGRESS_STATUSES = [
  '暂未开始',
  '正在进行',
  '单线通关',
  '主线通关',
  '全线通关',
  '弃坑'
] as const

export type ProgressStatus = (typeof PROGRESS_STATUSES)[number]

export interface Game {
  id: number
  titleZh: string
  titleJa: string
  titleEn: string
  developer: string
  developerEn: string
  coverPath: string
  description: string
  descriptionTranslated: boolean
  vndbId: string
  vndbUrl: string
  vndbTags: string[]
  gameDir: string
  exePath: string
  workDir: string
  launchMode: LaunchMode
  steamAppId: string
  status: ProgressStatus
  userTags: string[]
  totalSeconds: number
  lastPlayedAt: string | null
  sortIndex: number
  createdAt: string
  updatedAt: string
  /** 用户手动改过的字段（在线更新时不覆盖） */
  lockedFields: string[]
}

export interface GameInput {
  titleZh?: string
  titleJa?: string
  titleEn?: string
  developer?: string
  developerEn?: string
  coverPath?: string
  description?: string
  descriptionTranslated?: boolean
  vndbId?: string
  vndbUrl?: string
  vndbTags?: string[]
  gameDir: string
  exePath: string
  workDir?: string
  launchMode?: LaunchMode
  steamAppId?: string
  status?: ProgressStatus
  userTags?: string[]
}

export interface ScanCandidate {
  path: string
  name: string
  dir: string
  ext: string
  sizeBytes: number
  score: number
  reasons: string[]
  confident: boolean
}

export interface ScanResult {
  gameDir: string
  candidates: ScanCandidate[]
  /** 已存在的同目录游戏（重复添加检测） */
  duplicateGameId: number | null
}

export interface VndbTitleInfo {
  zh: string
  ja: string
  en: string
}

export interface VndbSearchItem {
  id: string
  title: string
  alttitle: string
  titles: VndbTitleInfo
  developer: string
  developerEn: string
  imageUrl: string
  description: string
  tags: string[]
  released: string
  score: number
  similarity: number
  /** 与「主关键词（清洗后的完整作品名）」的最高标题相似度，用于判断自动匹配是否可信 */
  mainSimilarity?: number
}

export interface VndbIdentifyResult {
  query: string
  candidates: VndbSearchItem[]
  /** 自动匹配的唯一结果（高置信度时存在） */
  best: VndbSearchItem | null
}

export interface MetadataApplyResult {
  coverPath: string
  description: string
  descriptionTranslated: boolean
  skipped: string[]
}

export interface PlayState {
  gameId: number
  startedAt: number
  elapsedSeconds: number
  pids: number[]
  manual: boolean
}

export interface MusicTrack {
  id: number
  path: string
  title: string
  sortIndex: number
  missing: boolean
  isDefault: boolean
}

export interface MusicState {
  enabled: boolean
  volume: number
  currentTrackId: number | null
  currentTime: number
  playing: boolean
  tracks: MusicTrack[]
  defaultDir: string
  customDir: string
  /** 播放失败的提示信息（由渲染进程音频引擎填充） */
  error?: string
}

export interface Settings {
  musicEnabled: boolean
  musicVolume: number
  musicDir: string
  vndbAutoUpdate: boolean
  translateEnabled: boolean
  translateEndpoint: string
  translateTargetLang: string
  lastGameId: number | null
  /** Steam 启动前跳过 appdetails 校验（信任自己输入的 AppID，省一次网络往返） */
  steamSkipVerify: boolean
}

export interface Stats {
  totalGames: number
  statusCounts: Record<string, number>
  totalSeconds: number
}

export interface CacheInfo {
  coverCount: number
  coverBytes: number
  vndbCount: number
  dbBytes: number
  dbPath: string
  coverDir: string
}

/** 进程完整性级别：低于 medium 时游戏可能无法把存档写回自身目录 */
export interface IntegrityInfo {
  level: 'low' | 'medium' | 'high' | 'system' | 'unknown'
  rid: number | null
  writable: boolean
  elevated: boolean
}

export interface AppInfo {
  version: string
  electron: string
  dataDir: string
  defaultMusicDir: string
  vndbAvailable: boolean
  integrity: IntegrityInfo
}

export interface Result<T> {
  ok: boolean
  data?: T
  error?: string
}

export interface GamePatch {
  titleZh?: string
  titleJa?: string
  titleEn?: string
  developer?: string
  developerEn?: string
  description?: string
  descriptionTranslated?: boolean
  status?: ProgressStatus
  userTags?: string[]
  launchMode?: LaunchMode
  steamAppId?: string
  exePath?: string
  workDir?: string
  coverPath?: string
}
