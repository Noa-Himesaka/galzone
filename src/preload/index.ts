import { contextBridge, ipcRenderer } from 'electron'

const api = {
  /* 应用 */
  appInfo: () => ipcRenderer.invoke('app:info'),
  integrity: () => ipcRenderer.invoke('app:integrity'),
  relaunchElevated: () => ipcRenderer.invoke('app:relaunchElevated'),

  /* 设置 */
  getSettings: () => ipcRenderer.invoke('settings:get'),
  setSettings: (patch: Record<string, unknown>) => ipcRenderer.invoke('settings:set', patch),

  /* 游戏库 */
  listGames: () => ipcRenderer.invoke('games:list'),
  getGame: (id: number) => ipcRenderer.invoke('games:get', id),
  stats: () => ipcRenderer.invoke('games:stats'),
  scanFolder: (folder: string) => ipcRenderer.invoke('games:scanFolder', folder),
  scanFile: (file: string) => ipcRenderer.invoke('games:scanFile', file),
  addGame: (input: Record<string, unknown>) => ipcRenderer.invoke('games:add', input),
  updateGame: (id: number, patch: Record<string, unknown>) => ipcRenderer.invoke('games:update', id, patch),
  deleteGame: (id: number) => ipcRenderer.invoke('games:delete', id),
  reorderGames: (ids: number[]) => ipcRenderer.invoke('games:reorder', ids),
  revealGame: (id: number) => ipcRenderer.invoke('games:reveal', id),

  /* VNDB */
  vndbSearch: (keyword: string) => ipcRenderer.invoke('vndb:search', keyword),
  vndbById: (id: string) => ipcRenderer.invoke('vndb:byId', id),
  vndbIdentify: (seeds: string[]) => ipcRenderer.invoke('vndb:identify', seeds),
  vndbApply: (gameId: number, item: Record<string, unknown>) => ipcRenderer.invoke('vndb:apply', gameId, item),
  vndbKeywords: (seeds: string[]) => ipcRenderer.invoke('vndb:keywords', seeds),
  dirQuery: (dir: string) => ipcRenderer.invoke('vndb:dirQuery', dir),

  /* 封面 */
  coverFromUrl: (gameId: number, url: string) => ipcRenderer.invoke('cover:setFromUrl', gameId, url),
  coverFromFile: (gameId: number, src: string) => ipcRenderer.invoke('cover:setFromFile', gameId, src),

  /* 启动与计时 */
  launchGame: (id: number, force = false) => ipcRenderer.invoke('game:launch', id, force),
  stopTiming: () => ipcRenderer.invoke('game:stopTiming'),
  playState: () => ipcRenderer.invoke('game:playState'),

  /* 音乐 */
  musicState: () => ipcRenderer.invoke('music:state'),
  musicAddFiles: (paths: string[]) => ipcRenderer.invoke('music:addFiles', paths),
  musicRemove: (id: number) => ipcRenderer.invoke('music:remove', id),
  musicReorder: (ids: number[]) => ipcRenderer.invoke('music:reorder', ids),
  musicSetEnabled: (enabled: boolean) => ipcRenderer.invoke('music:setEnabled', enabled),
  musicSetVolume: (v: number) => ipcRenderer.invoke('music:setVolume', v),
  musicSetCurrent: (id: number | null) => ipcRenderer.invoke('music:setCurrent', id),
  musicSaveTime: (t: number) => ipcRenderer.invoke('music:saveTime', t),
  musicPickFiles: () => ipcRenderer.invoke('music:pickFiles'),
  musicScanDir: (dir: string) => ipcRenderer.invoke('music:scanDir', dir),

  /* 对话框 */
  pickFolder: () => ipcRenderer.invoke('dialog:pickFolder'),
  pickExe: () => ipcRenderer.invoke('dialog:pickExe'),
  pickImage: () => ipcRenderer.invoke('dialog:pickImage'),
  pickMusicDir: () => ipcRenderer.invoke('dialog:pickMusicDir'),

  /* 诊断 */
  debugProc: (name: string) => ipcRenderer.invoke('debug:proc', name),

  /* Steam 客户端 */
  steamStatus: () => ipcRenderer.invoke('steam:status'),
  debugSteam: (appId: string) => ipcRenderer.invoke('debug:steam', appId),
  steamRepair: () => ipcRenderer.invoke('steam:repair'),
  steamResolve: (input: string) => ipcRenderer.invoke('steam:resolve', input),

  /* 缓存与维护 */
  cacheInfo: () => ipcRenderer.invoke('cache:info'),
  clearVndbCache: () => ipcRenderer.invoke('cache:clearVndb'),
  clearOrphanCovers: () => ipcRenderer.invoke('cache:clearOrphans'),
  updateAllMetadata: () => ipcRenderer.invoke('cache:updateAll'),
  backupExport: () => ipcRenderer.invoke('backup:export'),
  backupRestore: () => ipcRenderer.invoke('backup:restore'),
  openDataDir: () => ipcRenderer.invoke('data:openDir'),

  /* 窗口 */
  winMinimize: () => ipcRenderer.invoke('window:minimize'),
  winMaximize: () => ipcRenderer.invoke('window:maximize'),
  winClose: () => ipcRenderer.invoke('window:close'),
  winIsMaximized: () => ipcRenderer.invoke('window:isMaximized'),
  openExternal: (url: string) => ipcRenderer.invoke('shell:openExternal', url),

  /* 事件订阅 */
  onPlaytimeTick: (cb: (state: unknown) => void) => {
    const listener = (_e: unknown, state: unknown): void => cb(state)
    ipcRenderer.on('playtime:tick', listener)
    return () => ipcRenderer.removeListener('playtime:tick', listener)
  },
  onPlaytimeFallback: (cb: (payload: unknown) => void) => {
    const listener = (_e: unknown, payload: unknown): void => cb(payload)
    ipcRenderer.on('playtime:fallback', listener)
    return () => ipcRenderer.removeListener('playtime:fallback', listener)
  },
  onPlaytimeStopped: (cb: (payload: unknown) => void) => {
    const listener = (_e: unknown, payload: unknown): void => cb(payload)
    ipcRenderer.on('playtime:stopped', listener)
    return () => ipcRenderer.removeListener('playtime:stopped', listener)
  },
  onWindowMaximized: (cb: (v: boolean) => void) => {
    const listener = (_e: unknown, v: boolean): void => cb(v)
    ipcRenderer.on('window:maximized', listener)
    return () => ipcRenderer.removeListener('window:maximized', listener)
  }
}

contextBridge.exposeInMainWorld('galzone', api)

export type GalzoneApi = typeof api
