import { useCallback, useEffect, useMemo, useState } from 'react'
import { useStore } from '../store'
import { api, unwrap } from '../api'
import { IconClose, IconFolder, IconFile, IconSearch, IconCheck } from './Icons'
import type { ScanCandidate, ScanResult, VndbSearchItem } from '@shared/types'

interface Props {
  onClose(): void
  onDone(): void
}

type Step = 1 | 2 | 3

export default function AddGameWizard({ onClose, onDone }: Props): React.JSX.Element {
  const { toast, addGame, applyVndb, searchVndb, identifyVndb } = useStore()
  const [step, setStep] = useState<Step>(1)
  const [scan, setScan] = useState<ScanResult | null>(null)
  const [picked, setPicked] = useState<string>('')
  const [busy, setBusy] = useState(false)
  const [dup, setDup] = useState<number | null>(null)

  const [matches, setMatches] = useState<VndbSearchItem[]>([])
  const [chosenVn, setChosenVn] = useState<VndbSearchItem | null>(null)
  const [manual, setManual] = useState(false)
  const [form, setForm] = useState({ titleZh: '', titleJa: '', developer: '', description: '' })
  const [query, setQuery] = useState('')

  const startScan = useCallback(
    async (kind: 'folder' | 'file') => {
      setBusy(true)
      try {
        const picked2 = kind === 'folder' ? await unwrap(api.pickFolder()) : await unwrap(api.pickExe())
        if (!picked2) return
        const r = kind === 'folder' ? await unwrap(api.scanFolder(picked2)) : await unwrap(api.scanFile(picked2))
        setScan(r)
        setDup(r.duplicateGameId)
        if (r.duplicateGameId) {
          toast('该游戏已在库中，无需重复添加', 'error')
          return
        }
        if (r.candidates.length === 0) {
          toast('没有找到 .exe / .bat / .cmd 启动文件', 'error')
          return
        }
        const confident = r.candidates.find((c) => c.confident)
        setPicked(confident ? confident.path : '')
        setStep(2)
        setBusy(false)
        void doIdentify(r.candidates.map((c) => c.path), r.gameDir)
      } catch (e) {
        toast(`扫描失败：${(e as Error).message}`, 'error')
      } finally {
        setBusy(false)
      }
    },
    [toast]
  )

  const doIdentify = async (paths: string[], dir: string): Promise<void> => {
    try {
      const seeds = [...paths.slice(0, 3), dir]
      const items = await identifyVndb(seeds)
      setMatches(items)
      if (items.length > 0) {
        // 只在“主名对得上”时默认选中，否则留空让用户自己挑，避免张冠李戴
        const strong = items.find((i) => (i.mainSimilarity ?? 0) >= 0.5)
        setChosenVn(strong ?? null)
        setQuery(strong ? strong.titles.ja || strong.title : items[0].titles.ja || items[0].title || '')
      }
    } catch (e) {
      toast(`VNDB 识别失败（可稍后手动匹配）：${(e as Error).message}`, 'error')
    }
  }

  const runManualSearch = async (): Promise<void> => {
    const kw = query.trim()
    if (!kw) return
    setBusy(true)
    try {
      const items = await searchVndb(kw)
      setMatches(items)
      if (items.length === 0) toast('VNDB 没有找到匹配作品', 'error')
    } catch (e) {
      toast(`VNDB 搜索失败：${(e as Error).message}`, 'error')
    } finally {
      setBusy(false)
    }
  }

  const confirmAdd = async (): Promise<void> => {
    if (!scan || !picked) return
    setBusy(true)
    try {
      const cand = scan.candidates.find((c) => c.path === picked)
      const g = await addGame({
        gameDir: scan.gameDir,
        exePath: picked,
        workDir: cand?.dir || scan.gameDir,
        titleZh: form.titleZh || chosenVn?.titles.zh || '',
        titleJa: form.titleJa || chosenVn?.titles.ja || '',
        titleEn: chosenVn?.titles.en || '',
        developer: form.developer || chosenVn?.developer || '',
        developerEn: chosenVn?.developerEn || '',
        description: form.description || chosenVn?.description || '',
        vndbId: chosenVn?.id || '',
        vndbUrl: chosenVn ? `https://vndb.org/${chosenVn.id}` : '',
        vndbTags: chosenVn?.tags || []
      })
      if (chosenVn) {
        try {
          await applyVndb(g.id, chosenVn)
        } catch (e) {
          toast(`资料写入部分失败：${(e as Error).message}`, 'error')
        }
      }
      toast('已添加到游戏库', 'success')
      onDone()
      onClose()
    } catch (e) {
      toast(`添加失败：${(e as Error).message}`, 'error')
    } finally {
      setBusy(false)
    }
  }

  const sortedCandidates = useMemo(() => scan?.candidates.slice(0, 12) ?? [], [scan])
  const selectedCand = sortedCandidates.find((c) => c.path === picked) || null

  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  return (
    <div className="overlay" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal" onMouseDown={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <div>
            <div className="modal-title">添加游戏</div>
            <div className="modal-sub">
              {step === 1 ? '选择游戏文件夹或直接选择可执行文件' : step === 2 ? '确认启动文件' : '匹配 VNDB 作品资料'}
            </div>
          </div>
          <button className="info-close" onClick={onClose} title="关闭">
            <IconClose />
          </button>
        </div>

        <div className="modal-body">
          {step === 1 ? (
            <div className="pick-row">
              <button className="pick-card glass" disabled={busy} onClick={() => void startScan('folder')}>
                <IconFolder size={30} />
                <div className="pc-title">选择游戏文件夹</div>
                <div className="pc-sub">自动扫描目录中的 .exe / .bat / .cmd</div>
              </button>
              <button className="pick-card glass" disabled={busy} onClick={() => void startScan('file')}>
                <IconFile size={30} />
                <div className="pc-title">选择可执行文件</div>
                <div className="pc-sub">自动识别所在游戏目录</div>
              </button>
            </div>
          ) : null}

          {step === 2 && scan ? (
            <>
              <div className="scan-dir mono" title={scan.gameDir}>
                {scan.gameDir}
              </div>
              {scan.candidates.length > 1 ? (
                <div className="hint">
                  检测到 {scan.candidates.length} 个候选文件，请确认实际启动目标（已按可能性排序）。
                </div>
              ) : null}
              <div className="cand-list">
                {sortedCandidates.map((c) => (
                  <CandRow key={c.path} c={c} active={picked === c.path} onPick={() => setPicked(c.path)} />
                ))}
              </div>
              {selectedCand ? (
                <div className="cand-detail">
                  <div>
                    <span className="k">启动文件</span>
                    <span className="v mono">{selectedCand.path}</span>
                  </div>
                  <div>
                    <span className="k">工作目录</span>
                    <span className="v mono">{selectedCand.dir}</span>
                  </div>
                </div>
              ) : (
                <div className="hint err">请选择要使用的启动文件。</div>
              )}
              <div className="modal-actions">
                <button className="btn ghost" onClick={() => setStep(1)}>
                  重新选择
                </button>
                <button className="btn primary" disabled={!picked} onClick={() => setStep(3)}>
                  下一步
                </button>
              </div>
            </>
          ) : null}

          {step === 3 ? (
            <>
              <div className="vn-search">
                <input
                  className="input"
                  placeholder="搜索 VNDB（日文 / 英文 / 中文名）"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') void runManualSearch()
                  }}
                />
                <button className="btn sm" disabled={busy} onClick={() => void runManualSearch()}>
                  <IconSearch />
                  搜索
                </button>
              </div>

              {matches.length > 0 ? (
                <div className="vn-list">
                  {matches.map((it, i) => (
                    <button
                      key={it.id}
                      className={`vn-item${chosenVn?.id === it.id ? ' on' : ''}`}
                      onClick={() => {
                        setChosenVn(it)
                        setManual(false)
                        setForm({
                          titleZh: '',
                          titleJa: '',
                          developer: '',
                          description: ''
                        })
                      }}
                    >
                      <span className="vn-thumb">{it.imageUrl ? <img src={it.imageUrl} alt="" /> : null}</span>
                      <span className="vn-meta">
                        <span className="vn-title">
                          {i === 0 ? <span className="vn-badge">最匹配</span> : null}
                          {typeof it.mainSimilarity === 'number' && it.mainSimilarity < 0.5 ? (
                            <span className="vn-badge low">低置信</span>
                          ) : null}
                          {it.titles.zh || it.title}
                        </span>
                        <span className="vn-alt">{it.titles.ja || it.alttitle}</span>
                        <span className="vn-dev">
                          {it.developerEn || it.developer} · {it.id}
                          {it.released ? ` · ${it.released}` : ''}
                        </span>
                      </span>
                      {chosenVn?.id === it.id ? <IconCheck className="vn-check" /> : null}
                    </button>
                  ))}
                </div>
              ) : (
                <div className="hint">没有自动匹配结果，可手动搜索，或直接手填资料。</div>
              )}

              <div className="row2" style={{ marginTop: 10 }}>
                <label className="field">
                  <span>中文名称（留空则用 VNDB）</span>
                  <input className="input" value={form.titleZh} onChange={(e) => setForm({ ...form, titleZh: e.target.value })} />
                </label>
                <label className="field">
                  <span>日文名称</span>
                  <input className="input" value={form.titleJa} onChange={(e) => setForm({ ...form, titleJa: e.target.value })} />
                </label>
              </div>
              <label className="field">
                <span>会社名称</span>
                <input className="input" value={form.developer} onChange={(e) => setForm({ ...form, developer: e.target.value })} />
              </label>

              <button className="link-btn" onClick={() => setManual((v) => !v)}>
                {manual ? '收起手动资料' : '跳过 VNDB，手动填写资料'}
              </button>
              {manual ? (
                <label className="field">
                  <span>中文介绍</span>
                  <textarea
                    className="textarea"
                    rows={5}
                    value={form.description}
                    onChange={(e) => setForm({ ...form, description: e.target.value })}
                  />
                </label>
              ) : null}

              <div className="modal-actions">
                <button className="btn ghost" onClick={() => setStep(2)}>
                  上一步
                </button>
                <button className="btn primary" disabled={busy} onClick={() => void confirmAdd()}>
                  {busy ? '添加中…' : '添加到游戏库'}
                </button>
              </div>
            </>
          ) : null}
        </div>
      </div>
    </div>
  )
}

function CandRow({ c, active, onPick }: { c: ScanCandidate; active: boolean; onPick(): void }): React.JSX.Element {
  return (
    <button className={`cand${active ? ' on' : ''}`} onClick={onPick}>
      <span className="cand-radio" />
      <span className="cand-main">
        <span className="cand-name">
          {c.name}
          {c.confident ? <span className="cand-tag best">推荐</span> : null}
          <span className="cand-tag">{c.ext}</span>
          <span className="cand-tag">{(c.sizeBytes / 1048576).toFixed(1)} MB</span>
        </span>
        <span className="cand-dir mono">{c.dir}</span>
        {c.reasons.length > 0 ? <span className="cand-why">{c.reasons.join(' · ')}</span> : null}
      </span>
      <span className="cand-score">{c.score}</span>
    </button>
  )
}
