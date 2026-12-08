import { useCallback, useEffect, useState } from 'react'
import { useStore } from '../store'
import { api, formatDuration } from '../api'
import { audio } from '../audio'
import type { CacheInfo, Game, IntegrityInfo } from '@shared/types'
import { pickMainTitle } from './Hero'
import {
  IconClose,
  IconGear,
  IconMusic,
  IconGamepad,
  IconFolder,
  IconRefresh,
  IconTrash,
  IconExternal
} from './Icons'

type Tab = 'basic' | 'library' | 'data'

function bytes(n: number): string {
  if (n < 1024) return `${n} B`
  if (n < 1048576) return `${(n / 1024).toFixed(1)} KB`
  if (n < 1073741824) return `${(n / 1048576).toFixed(1)} MB`
  return `${(n / 1073741824).toFixed(2)} GB`
}

export default function SettingsModal({ onClose }: { onClose(): void }): React.JSX.Element {
  const { settings, saveSettings, toast, appInfo, games, refresh, patchGame } = useStore()
  const [tab, setTab] = useState<Tab>('basic')
  const [steam, setSteam] = useState<import('../api').SteamStatusInfo | null>(null)
  const [steamBusy, setSteamBusy] = useState(false)
  const [integrity, setIntegrity] = useState<IntegrityInfo | null>(null)
  const [relaunching, setRelaunching] = useState(false)

  const loadIntegrity = useCallback(async () => {
    const r = await api.integrity()
    if (r.ok && r.data) setIntegrity(r.data)
  }, [])

  const doRelaunch = useCallback(async () => {
    setRelaunching(true)
    const r = await api.relaunchElevated()
    if (!r.ok || !r.data?.started) {
      setRelaunching(false)
      toast(
        r.ok
          ? `未能以管理员身份重启：${r.data?.detail || '未获得系统授权'}`
          : '未能以管理员身份重启，可手动右键 GalZone → 以管理员身份运行',
        'warn'
      )
    }
  }, [toast])

  useEffect(() => {
    void loadIntegrity()
  }, [loadIntegrity])
  const [appIdNote, setAppIdNote] = useState<Record<number, string>>({})

  const checkSteam = useCallback(async () => {
    try {
      const r = await api.steamStatus()
      const st = r.data
      if (!r.ok || !st) throw new Error(r.error || '检查失败')
      setSteam(st)
      toast(
        st.healthy ? 'Steam 客户端正常' : `Steam 客户端异常：${st.issues.join('；')}`,
        st.healthy ? 'success' : 'warn'
      )
    } catch (e) {
      toast((e as Error).message, 'error')
    }
  }, [toast])

  const repairSteam = useCallback(async () => {
    setSteamBusy(true)
    try {
      const r = await api.steamRepair()
      const rep = r.data
      if (!r.ok || !rep) throw new Error(r.error || '修复失败')
      setSteam(rep.status)
      for (const line of rep.steps) toast(line, 'info')
      toast(rep.ok ? 'Steam 客户端已恢复' : 'Steam 仍未恢复，请手动打开 Steam 并在其设置中检查', rep.ok ? 'success' : 'error')
    } catch (e) {
      toast((e as Error).message, 'error')
    } finally {
      setSteamBusy(false)
    }
  }, [toast])

  useEffect(() => {
    void api.steamStatus().then((r) => {
      if (r.ok && r.data) setSteam(r.data)
    })
  }, [])

  /*
   * AppID 输入框允许三种写法（数字 / 商店链接 / steam:// 协议链接）。
   * 失焦时统一交给主进程解析：能解析就写回规范化数字并回显作品名，
   * 解析不到数字就保留用户原文并提示，避免把垃圾字符串写进数据库。
   */
  const resolveAppId = useCallback(
    async (id: number, raw: string): Promise<void> => {
      const input = raw.trim()
      const g = games.find((x) => x.id === id)
      if (input === (g?.steamAppId || '')) return
      if (!input) {
        setAppIdNote((m) => ({ ...m, [id]: '' }))
        await patchGame(id, { steamAppId: '' }).catch((err) => toast((err as Error).message, 'error'))
        return
      }
      try {
        const r = await api.steamResolve(input)
        const d = r.data
        if (!r.ok || !d) throw new Error(r.error || '解析失败')
        if (!d.appId) {
          setAppIdNote((m) => ({ ...m, [id]: '✕ 无法识别' }))
          toast(d.reason || '无法识别 AppID', 'error')
          return
        }
        await patchGame(id, { steamAppId: d.appId })
        if (d.ok) {
          setAppIdNote((m) => ({ ...m, [id]: `✓ ${d.name}` }))
        } else {
          const note = d.offline ? '⚠ 离线，未校验' : `⚠ ${d.reason || '校验未通过'}`
          setAppIdNote((m) => ({ ...m, [id]: note }))
          toast(note, 'warn')
        }
      } catch (e) {
        setAppIdNote((m) => ({ ...m, [id]: '✕ 解析失败' }))
        toast((e as Error).message, 'error')
      }
    },
    [games, patchGame, toast]
  )
  const [cache, setCache] = useState<CacheInfo | null>(null)
  const [busy, setBusy] = useState(false)
  const [picking, setPicking] = useState<{ id: number; game: Game } | null>(null)

  useEffect(() => {
    void api.cacheInfo().then((r) => {
      if (r.ok && r.data) setCache(r.data)
    })
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  const set = async (patch: Partial<typeof settings>): Promise<void> => {
    try {
      await saveSettings(patch)
    } catch (e) {
      toast((e as Error).message, 'error')
    }
  }

  const pickDir = async (): Promise<void> => {
    const r = await api.pickMusicDir()
    if (r.ok && r.data) await set({ musicDir: r.data })
  }

  const doUpdateAll = async (): Promise<void> => {
    setBusy(true)
    try {
      const r = await api.updateAllMetadata()
      if (!r.ok) throw new Error(r.error || '更新失败')
      const d = r.data as { updated: number; failed: number }
      toast(`资料更新完成：成功 ${d.updated}，失败 ${d.failed}`, d.failed > 0 ? 'error' : 'success')
      await refresh()
    } catch (e) {
      toast(`更新失败：${(e as Error).message}`, 'error')
    } finally {
      setBusy(false)
    }
  }

  const doClearVndb = async (): Promise<void> => {
    const r = await api.clearVndbCache()
    if (r.ok) {
      toast(`已清理 ${r.data} 条 VNDB 缓存`, 'success')
      const c = await api.cacheInfo()
      if (c.ok && c.data) setCache(c.data)
    }
  }

  const doClearCovers = async (): Promise<void> => {
    const r = await api.clearOrphanCovers()
    if (r.ok) {
      toast(`已清理 ${r.data} 个无主主题图`, 'success')
      const c = await api.cacheInfo()
      if (c.ok && c.data) setCache(c.data)
      await refresh()
    }
  }

  const doBackup = async (): Promise<void> => {
    const r = await api.backupExport()
    if (r.ok && r.data) toast(`备份已导出：${r.data}`, 'success')
    else if (r.ok) toast('已取消备份', 'info')
    else toast(`备份失败：${r.error}`, 'error')
  }

  const doRestore = async (): Promise<void> => {
    const r = await api.backupRestore()
    if (!r.ok) {
      toast(`恢复失败：${r.error}`, 'error')
      return
    }
    if (r.data) {
      toast('数据库已恢复，请重启启动器以加载新数据', 'success')
      await refresh()
    } else {
      toast('已取消恢复', 'info')
    }
  }

  const changeExe = async (g: Game): Promise<void> => {
    setPicking({ id: g.id, game: g })
    const r = await api.pickExe()
    setPicking(null)
    if (!r.ok || !r.data) return
    try {
      await patchGame(g.id, { exePath: r.data, launchMode: 'exe' })
      toast('启动文件已更新', 'success')
    } catch (e) {
      toast((e as Error).message, 'error')
    }
  }

  return (
    <div className="overlay" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal" onMouseDown={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <div>
            <div className="modal-title">设置</div>
            <div className="modal-sub">GalZone {appInfo?.version ? `v${appInfo.version}` : ''} · Electron {appInfo?.electron || ''}</div>
          </div>
          <button className="info-close" onClick={onClose} title="关闭">
            <IconClose />
          </button>
        </div>

        <div className="modal-body settings-grid">
          <nav className="set-nav">
            <button className={`set-tab${tab === 'basic' ? ' on' : ''}`} onClick={() => setTab('basic')}>
              <IconMusic />
              基础与音乐
            </button>
            <button className={`set-tab${tab === 'library' ? ' on' : ''}`} onClick={() => setTab('library')}>
              <IconGamepad />
              游戏管理
            </button>
            <button className={`set-tab${tab === 'data' ? ' on' : ''}`} onClick={() => setTab('data')}>
              <IconFolder />
              数据与缓存
            </button>
          </nav>

          <div className="set-pane">
            {tab === 'basic' ? (
              <>
                <div className="set-row">
                  <div>
                    <div className="set-label">背景音乐</div>
                    <div className="set-desc">默认关闭。开启后会循环播放播放列表。</div>
                  </div>
                  <button
                    className={`switch${settings.musicEnabled ? ' on' : ''}`}
                    onClick={() => {
                      const v = !settings.musicEnabled
                      void set({ musicEnabled: v })
                      void audio.setEnabled(v)
                    }}
                    aria-label="背景音乐开关"
                  >
                    <span />
                  </button>
                </div>

                <div className="set-row col">
                  <div className="set-label">音量</div>
                  <div className="set-slider">
                    <input
                      type="range"
                      min={0}
                      max={1}
                      step={0.01}
                      value={settings.musicVolume}
                      onChange={(e) => {
                        const v = Number(e.target.value)
                        void set({ musicVolume: v })
                        void audio.setVolume(v)
                      }}
                    />
                    <span className="mono">{Math.round(settings.musicVolume * 100)}%</span>
                  </div>
                </div>

                <div className="set-row col">
                  <div className="set-label">默认音乐目录</div>
                  <div className="set-desc mono break">{appInfo?.defaultMusicDir || '（未定位）'}</div>
                  <div className="set-label" style={{ marginTop: 12 }}>
                    自定义音乐目录（留空则使用默认目录）
                  </div>
                  <div className="set-inline">
                    <input
                      className="input"
                      value={settings.musicDir}
                      placeholder={appInfo?.defaultMusicDir || '选择或填写音乐目录'}
                      onChange={(e) => void set({ musicDir: e.target.value })}
                    />
                    <button className="btn sm" onClick={() => void pickDir()}>
                      浏览
                    </button>
                  </div>
                </div>

                <div className="set-sep" />

                <div className="set-row">
                  <div>
                    <div className="set-label">VNDB 资料自动更新</div>
                    <div className="set-desc">添加游戏后自动搜索并填充 VNDB 资料。关闭后仅手动匹配。</div>
                  </div>
                  <button
                    className={`switch${settings.vndbAutoUpdate ? ' on' : ''}`}
                    onClick={() => void set({ vndbAutoUpdate: !settings.vndbAutoUpdate })}
                    aria-label="VNDB 自动更新开关"
                  >
                    <span />
                  </button>
                </div>

                <div className="set-row">
                  <div>
                    <div className="set-label">简介自动翻译</div>
                    <div className="set-desc">
                      仅当 VNDB 缺少中文简介时调用外部翻译服务，结果会标注「机器翻译」。
                    </div>
                  </div>
                  <button
                    className={`switch${settings.translateEnabled ? ' on' : ''}`}
                    onClick={() => void set({ translateEnabled: !settings.translateEnabled })}
                    aria-label="翻译开关"
                  >
                    <span />
                  </button>
                </div>

                {settings.translateEnabled ? (
                  <div className="set-row col">
                    <div className="set-label">翻译服务地址</div>
                    <input
                      className="input"
                      placeholder="https://your-translate-endpoint/translate"
                      value={settings.translateEndpoint}
                      onChange={(e) => void set({ translateEndpoint: e.target.value })}
                    />
                    <div className="hint">
                      需兼容 LibreTranslate 接口：POST {'{ q, source, target, format }'}，返回 translatedText。
                    </div>
                  </div>
                ) : null}
              </>
            ) : null}

            {tab === 'library' ? (
              <>
                <div className="set-row col">
                  <div className="set-label">游戏库（{games.length} 部）</div>
                  <div className="set-desc">可在此调整启动文件与启动方式；删除仅移除库记录，不会删除任何游戏文件。</div>
                </div>

                <div className="lib-list">
                  {games.length === 0 ? <div className="hint">游戏库为空。</div> : null}
                  {games.map((g) => (
                    <div className="lib-row" key={g.id}>
                      <div className="lib-main">
                        <div className="lib-title">{pickMainTitle(g) || '未命名作品'}</div>
                        <div className="lib-path mono" title={g.exePath}>
                          {g.exePath || '—'}
                        </div>
                      </div>
                      <div className="lib-meta">
                        <span className="mono">{formatDuration(g.totalSeconds)}</span>
                        <select
                          className="select sm"
                          value={g.launchMode}
                          onChange={(e) => {
                            const mode = e.target.value as Game['launchMode']
                            void patchGame(g.id, { launchMode: mode }).catch((err) =>
                              toast((err as Error).message, 'error')
                            )
                          }}
                        >
                          <option value="exe">本地启动</option>
                          <option value="steam">Steam 启动</option>
                          <option value="manual">仅计时</option>
                        </select>
                        <button className="btn sm" onClick={() => void changeExe(g)} disabled={picking?.id === g.id}>
                          更换启动文件
                        </button>
                      </div>
                    </div>
                  ))}
                </div>

                <div className="set-sep" />
                <div className="set-row col">
                  <div className="set-label">进程权限级别</div>
                  <div className="set-desc">
                    {integrity
                      ? integrity.writable
                        ? integrity.elevated
                          ? '管理员权限运行（高完整性）。游戏可正常读写自身目录与存档。'
                          : '中等完整性。游戏可正常读写自身目录与存档。'
                        : '低完整性（本机策略把启动器降级了）。游戏会继承同一令牌，以只读身份启动，存档可能落到「我的文档」或提示没有写入权限。正常 Windows 上应是中等完整性、无需管理员。'
                      : '正在检查…'}
                  </div>
                  <div className="set-inline">
                    <button className="btn sm" onClick={() => void loadIntegrity()}>
                      重新检查
                    </button>
                    <button
                      className="btn sm"
                      disabled={relaunching}
                      onClick={() => void doRelaunch()}
                    >
                      {relaunching ? '正在重启…' : '以管理员身份重启'}
                    </button>
                  </div>
                  {integrity?.rid != null ? (
                    <div className="hint">完整性级别 S-1-16-{integrity.rid}</div>
                  ) : null}
                </div>
                <div className="set-sep" />
                <div className="set-row col">
                  <div className="set-label">启动方式说明</div>
                  <div className="set-desc">
                    「本地启动」直接运行游戏可执行文件；「Steam 启动」通过 steam://rungameid/&lt;AppID&gt;
                    由 Steam 官方协议启动（需要下方填写 AppID）；「仅计时」不会启动任何程序，由你在启动器之外运行游戏，计时后用「结束计时」手动收尾。
                  </div>
                </div>
                <div className="set-sep" />
                <div className="set-row col">
                  <div className="set-label">Steam 客户端状态</div>
                  <div className="set-desc">
                    {steam
                      ? steam.installed
                        ? steam.healthy
                          ? steam.unknown
                            ? '当前环境无法枚举进程，无法确认 Steam 是否在运行；Steam 版游戏仍可直接尝试启动。'
                            : 'steam.exe 与 steamwebhelper 均在运行，Steam 版游戏可以正常启动。'
                          : `检测到问题：${steam.issues.join('；')}。Steam 版游戏必须由 Steam 客户端完成授权，客户端异常时游戏会启动失败。`
                        : '没有找到 Steam 安装目录。若不是 Steam 版游戏可忽略这一项。'
                      : '正在检查…'}
                  </div>
                  <div className="set-inline">
                    <button className="btn sm" disabled={steamBusy} onClick={() => void checkSteam()}>
                      重新检查
                    </button>
                    <button
                      className="btn sm"
                      disabled={steamBusy || !steam?.installed}
                      onClick={() => void repairSteam()}
                    >
                      {steamBusy ? '修复中…' : '修复 Steam（重启客户端并清理 UI 缓存）'}
                    </button>
                  </div>
                  {steam?.probeVia?.length ? (
                    <div className="hint">判定依据：{steam.probeVia.join(' / ')}</div>
                  ) : null}
                  {steam && !steam.healthy && steam.installed ? (
                    <div className="hint">
                      修复会结束所有 Steam 进程、清理 Steam 的 UI 缓存目录后重新拉起客户端；不会改动任何游戏文件与登录凭据。
                    </div>
                  ) : null}
                </div>
                <div className="set-sep" />
                <div className="set-row col">
                  <div className="set-label">Steam AppID</div>
                  <div className="set-desc">
                    启动方式为「Steam 启动」时按 AppID 通过 steam://rungameid/&lt;AppID&gt; 由 Steam 官方协议启动。
                    可以直接填数字，也可以粘贴 Steam 商店链接（store.steampowered.com/app/&lt;ID&gt;）或
                    steam://rungameid/&lt;ID&gt; 链接，失焦时自动解析并核对作品名。
                  </div>
                  {games
                    .filter((g) => g.launchMode === 'steam')
                    .map((g) => (
                      <div className="set-inline" key={g.id}>
                        <span className="mono lib-title" style={{ minWidth: 150 }}>
                          {g.titleZh || g.titleJa || g.titleEn || `#${g.id}`}
                        </span>
                        <input
                          className="input"
                          placeholder="123456 或商店链接"
                          defaultValue={g.steamAppId}
                          onBlur={(e) => void resolveAppId(g.id, e.target.value)}
                        />
                        {appIdNote[g.id] ? (
                          <span className="hint" style={{ flex: '0 0 auto' }}>
                            {appIdNote[g.id]}
                          </span>
                        ) : null}
                      </div>
                    ))}
                  {games.filter((g) => g.launchMode === 'steam').length === 0 ? (
                    <div className="hint">当前没有使用 Steam 启动方式的游戏。</div>
                  ) : null}
                  <label className="set-inline" style={{ marginTop: 8, cursor: 'pointer' }}>
                    <input
                      type="checkbox"
                      checked={settings.steamSkipVerify}
                      onChange={(e) => void saveSettings({ steamSkipVerify: e.target.checked })}
                    />
                    <span className="set-desc" style={{ margin: 0 }}>
                      启动前跳过 AppID 校验（网络受限时使用；跳过校验不会绕过 Steam 的授权检查）
                    </span>
                  </label>
                </div>
              </>
            ) : null}

            {tab === 'data' ? (
              <>
                <div className="set-row col">
                  <div className="set-label">数据存储位置</div>
                  <div className="set-desc mono break">{appInfo?.dataDir || '—'}</div>
                  <div className="set-inline">
                    <button className="btn sm" onClick={() => void api.openDataDir()}>
                      <IconExternal />
                      打开数据目录
                    </button>
                  </div>
                </div>

                <div className="set-sep" />

                <div className="cache-grid">
                  <div className="cache-cell">
                    <span className="k">主题图缓存</span>
                    <span className="v">
                      {cache ? `${cache.coverCount} 张 / ${bytes(cache.coverBytes)}` : '—'}
                    </span>
                  </div>
                  <div className="cache-cell">
                    <span className="k">VNDB 缓存</span>
                    <span className="v">{cache ? `${cache.vndbCount} 条` : '—'}</span>
                  </div>
                  <div className="cache-cell">
                    <span className="k">数据库大小</span>
                    <span className="v">{cache ? bytes(cache.dbBytes) : '—'}</span>
                  </div>
                  <div className="cache-cell">
                    <span className="k">数据库路径</span>
                    <span className="v mono break">{cache?.dbPath || '—'}</span>
                  </div>
                </div>

                <div className="set-inline wrap">
                  <button className="btn sm" onClick={() => void doClearVndb()}>
                    <IconTrash />
                    清理 VNDB 缓存
                  </button>
                  <button className="btn sm" onClick={() => void doClearCovers()}>
                    <IconTrash />
                    清理无主主题图
                  </button>
                  <button className="btn sm" disabled={busy} onClick={() => void doUpdateAll()}>
                    <IconRefresh />
                    {busy ? '更新中…' : '联网更新全部资料'}
                  </button>
                </div>

                <div className="set-sep" />

                <div className="set-row">
                  <div>
                    <div className="set-label">数据备份</div>
                    <div className="set-desc">导出 SQLite 数据库副本（含游戏库、标签、游玩时间与设置）。</div>
                  </div>
                  <button className="btn sm" onClick={() => void doBackup()}>
                    导出备份
                  </button>
                </div>
                <div className="set-row">
                  <div>
                    <div className="set-label">数据恢复</div>
                    <div className="set-desc">从备份文件恢复数据库，会覆盖当前游戏库数据。</div>
                  </div>
                  <button className="btn sm danger" onClick={() => void doRestore()}>
                    选择备份恢复
                  </button>
                </div>

                <div className="set-sep" />
                <div className="hint">
                  <IconGear size={13} /> 所有资料都保存在本地。断网时游戏库、启动与计时功能完全可用。
                </div>
              </>
            ) : null}
          </div>
        </div>
      </div>
    </div>
  )
}
