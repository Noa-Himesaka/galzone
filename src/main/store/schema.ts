import type { LaunchMode, ProgressStatus } from '@shared/types'

export const SCHEMA_VERSION_KEY = 'schema_version'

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
  lockedFields: string[]
}
