import { useEffect, useMemo, useState } from 'react'
import { useStore } from '../store'
import { api, unwrap, fileUrl, formatDuration } from '../api'
import { pickDeveloper, pickLangText, pickMainTitle, subParts } from './Hero'
import { hasTagZh, tagLabel } from '../lib/tagZh'
import { IconClose, IconEdit, IconExternal, IconRefresh, IconSearch, IconPlay, IconStop } from './Icons'
import type { VndbSearchItem } from '@shared/types'

export default function InfoPanel(): React.JSX.Element {
  const { selected, setInfoOpen, patchGame, play, playSeconds, toast, searchVndb, applyVndb, refresh, launch, stopTiming } =
    useStore()
  const playing = Boolean(selected && play && play.gameId === selected.id)
  const [editing, setEditing] = useState(false)
  const [vndbOpen, setVndbOpen] = useState(false)
  const [busy, setBusy] = useState(false)

  const [form, setForm] = useState({
    titleZh: '',
    titleJa: '',
    titleEn: '',
    developer: '',
    developerEn: '',
    description: '',
    userTags: ''
  })

  useEffect(() => {
    if (!selected) return
    setForm({
      titleZh: selected.titleZh,
      titleJa: selected.titleJa,
      titleEn: selected.titleEn,
      developer: selected.developer,
      developerEn: selected.developerEn,
      description: selected.description,
      userTags: selected.userTags.join(', ')
    })
    setEditing(false)
    setVndbOpen(false)
  }, [selected?.id, selected])

  const subs = useMemo(() => (selected ? subParts(selected) : []), [selected])
  const main = selected ? pickMainTitle(selected) : ''
  const seconds = selected ? selected.totalSeconds + (playing ? playSeconds : 0) : 0

  if (!selected) {
    return (
      <aside className="info-panel">
        <div className="info-head">
          <div className="info-headrow">
            <div className="info-titles">
              <div className="info-main font-title-heavy">未选择作品</div>
            </div>
            <button className="info-close" onClick={() => setInfoOpen(false)} title="关闭">
              <IconClose />
            </button>
          </div>
        </div>
        <div className="info-body">
          <div className="hint">在下方游戏列表中选择一部作品查看资料。</div>
        </div>
      </aside>
    )
  }

  const save = async (): Promise<void> => {
    setBusy(true)
    try {
      await patchGame(selected.id, {
        titleZh: form.titleZh.trim(),
        titleJa: form.titleJa.trim(),
        titleEn: form.titleEn.trim(),
        developer: form.developer.trim(),
        developerEn: form.developerEn.trim(),
        description: form.description,
        descriptionTranslated: false,
        userTags: form.userTags
          .split(/[,，、;；]/)
          .map((t) => t.trim())
          .filter(Boolean)
      })
      setEditing(false)
      toast('资料已保存（已锁定，VNDB 更新不会覆盖）', 'success')
    } catch (e) {
      toast((e as Error).message, 'error')
    } finally {
      setBusy(false)
    }
  }

  const changeCover = async (): Promise<void> => {
    try {
      const p = await unwrap(api.pickImage())
      if (!p) return
      await unwrap(api.coverFromFile(selected.id, p))
      await refresh()
      const g = await unwrap(api.getGame(selected.id))
      if (g) toast('主题图已更新', 'success')
    } catch (e) {
      toast(`更换主题图失败：${(e as Error).message}`, 'error')
    }
  }

  return (
    <aside className="info-panel">
      <div className="info-head">
        <div className="info-headrow">
          <div className="info-titles">
            {subs.length > 0 ? (
              <div className="info-sub font-title-heavy">
                {subs.map((t, i) => (
                  <span key={i}>
                    {i > 0 ? <span className="dot"> · </span> : null}
                    {t}
                  </span>
                ))}
              </div>
            ) : null}
            <div className="info-main font-title-heavy">{main || '未命名作品'}</div>
          </div>
          <button className="info-close" onClick={() => setInfoOpen(false)} title="关闭">
            <IconClose />
          </button>
        </div>
      </div>

      <div className="info-body">
        <div className="info-cover">
          {selected.coverPath ? (
            <img src={fileUrl(selected.coverPath)} alt={main} draggable={false} />
          ) : (
            <div className="ph">No Cover</div>
          )}
          <button className="info-cover-btn glass" onClick={() => void changeCover()}>
            更换主题图
          </button>
        </div>

        <div className="info-stats">
          <div className="info-stat">
            <span className="k">累计游玩</span>
            <span className="v">{formatDuration(seconds)}</span>
          </div>
          <div className="info-stat">
            <span className="k">最近游玩</span>
            <span className="v">
              {selected.lastPlayedAt ? selected.lastPlayedAt.replace('T', ' ').slice(0, 16) : '—'}
            </span>
          </div>
          <div className="info-stat">
            <span className="k">进度标签</span>
            <span className="v">{selected.status}</span>
          </div>
          <div className="info-stat">
            <span className="k">会社</span>
            <span className="v">{pickDeveloper(selected) || '—'}</span>
          </div>
        </div>

        <div className="info-actions">
          {playing ? (
            <button className="btn sm" onClick={() => void stopTiming()}>
              <IconStop />
              结束计时
            </button>
          ) : (
            <button className="btn sm" disabled={!selected.exePath} onClick={() => void launch(selected.id)}>
              <IconPlay />
              启动游戏
            </button>
          )}
          <button className="btn sm" onClick={() => setEditing((v) => !v)}>
            <IconEdit />
            {editing ? '取消编辑' : '编辑资料'}
          </button>
          <button className="btn sm" onClick={() => setVndbOpen((v) => !v)}>
            <IconSearch />
            VNDB 匹配
          </button>
          {selected.vndbUrl ? (
            <button className="btn sm" onClick={() => void api.openExternal(selected.vndbUrl)}>
              <IconExternal />
              VNDB 页面
            </button>
          ) : null}
          <button className="btn sm" onClick={() => void api.revealGame(selected.id)}>
            打开目录
          </button>
        </div>

        {vndbOpen ? (
          <VndbPicker
            onPick={async (item) => {
              setBusy(true)
              try {
                await applyVndb(selected.id, item)
                setVndbOpen(false)
                toast('已应用 VNDB 资料', 'success')
              } catch (e) {
                toast((e as Error).message, 'error')
              } finally {
                setBusy(false)
              }
            }}
            search={searchVndb}
          />
        ) : null}

        {editing ? (
          <div className="info-form">
            <label className="field">
              <span>中文名称</span>
              <input className="input" value={form.titleZh} onChange={(e) => setForm({ ...form, titleZh: e.target.value })} />
            </label>
            <label className="field">
              <span>日文名称</span>
              <input className="input" value={form.titleJa} onChange={(e) => setForm({ ...form, titleJa: e.target.value })} />
            </label>
            <label className="field">
              <span>英文名称</span>
              <input className="input" value={form.titleEn} onChange={(e) => setForm({ ...form, titleEn: e.target.value })} />
            </label>
            <label className="field">
              <span>会社（英文）</span>
              <input className="input" value={form.developerEn} onChange={(e) => setForm({ ...form, developerEn: e.target.value })} />
            </label>
            <label className="field">
              <span>会社（原名）</span>
              <input className="input" value={form.developer} onChange={(e) => setForm({ ...form, developer: e.target.value })} />
            </label>
            <label className="field">
              <span>自定义标签（逗号分隔）</span>
              <input className="input" value={form.userTags} onChange={(e) => setForm({ ...form, userTags: e.target.value })} />
            </label>
            <label className="field">
              <span>中文介绍</span>
              <textarea
                className="textarea"
                rows={8}
                value={form.description}
                onChange={(e) => setForm({ ...form, description: e.target.value })}
              />
            </label>
            <button className="btn primary" disabled={busy} onClick={() => void save()}>
              保存资料
            </button>
          </div>
        ) : (
          <>
            <div className="info-section-title">
              游戏介绍
              {selected.descriptionTranslated ? <span className="mt-note">机器翻译</span> : null}
            </div>
            <div className="info-desc">
              {selected.description ? selected.description : <span className="hint">暂无介绍，可点击「编辑资料」手动填写。</span>}
            </div>

            {selected.vndbTags.length > 0 ? (
              <>
                <div className="info-section-title">VNDB 标签</div>
                <div className="tag-row">
                  {selected.vndbTags.map((t) => (
                    <span className="tag" key={t} title={hasTagZh(t) ? t : undefined}>
                      {tagLabel(t)}
                    </span>
                  ))}
                </div>
              </>
            ) : null}

            {selected.userTags.length > 0 ? (
              <>
                <div className="info-section-title">自定义标签</div>
                <div className="tag-row">
                  {selected.userTags.map((t) => (
                    <span className="tag user" key={t}>
                      {t}
                    </span>
                  ))}
                </div>
              </>
            ) : null}

            <div className="info-section-title">文件信息</div>
            <div className="file-list">
              <div>
                <span className="k">启动文件</span>
                <span className="v mono">{selected.exePath || '—'}</span>
              </div>
              <div>
                <span className="k">工作目录</span>
                <span className="v mono">{selected.workDir || selected.gameDir || '—'}</span>
              </div>
              <div>
                <span className="k">启动方式</span>
                <span className="v">
                  {selected.launchMode === 'steam'
                    ? `Steam (AppID ${selected.steamAppId || '—'})`
                    : selected.launchMode === 'manual'
                      ? '仅计时（不启动程序）'
                      : '本地可执行文件'}
                </span>
              </div>
              {selected.vndbId ? (
                <div>
                  <span className="k">VNDB ID</span>
                  <span className="v mono">{selected.vndbId}</span>
                </div>
              ) : null}
            </div>
          </>
        )}
      </div>

      <div className="info-foot">
        <button className="btn ghost sm" onClick={() => void api.revealGame(selected.id)}>
          在资源管理器中显示
        </button>
        <button className="btn ghost sm" onClick={() => void api.openExternal(selected.vndbUrl || 'https://vndb.org/')}>
          VNDB
        </button>
      </div>
    </aside>
  )
}

function VndbPicker({
  search,
  onPick
}: {
  search(k: string): Promise<VndbSearchItem[]>
  onPick(item: VndbSearchItem): Promise<void>
}): React.JSX.Element {
  const [q, setQ] = useState('')
  const [items, setItems] = useState<VndbSearchItem[]>([])
  const [loading, setLoading] = useState(false)
  const [err, setErr] = useState('')

  const run = async (): Promise<void> => {
    const kw = q.trim()
    if (!kw) return
    setLoading(true)
    setErr('')
    try {
      setItems(await search(kw))
    } catch (e) {
      setErr((e as Error).message)
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="vndb-picker">
      <div className="vn-search">
        <input
          className="input"
          placeholder="搜索 VNDB 作品名（日文/英文/中文）"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') void run()
          }}
        />
        <button className="btn sm" onClick={() => void run()} disabled={loading}>
          {loading ? '搜索中…' : '搜索'}
        </button>
      </div>
      {err ? <div className="hint err">{err}</div> : null}
      <div className="vn-list">
        {items.map((it) => (
          <button className="vn-item" key={it.id} onClick={() => void onPick(it)}>
            <span className="vn-thumb">
              {it.imageUrl ? <img src={it.imageUrl} alt="" /> : null}
            </span>
            <span className="vn-meta">
              <span className="vn-title">
                {pickLangText(it.titles, it.title)}
                <span className="vn-badge">{Math.round(it.similarity * 100)}%</span>
              </span>
              <span className="vn-alt">{it.titles.ja || it.alttitle}</span>
              <span className="vn-dev">
                {it.developerEn || it.developer} · {it.id}
              </span>
            </span>
          </button>
        ))}
        {!loading && items.length === 0 && q ? <div className="hint">没有结果</div> : null}
      </div>
    </div>
  )
}
