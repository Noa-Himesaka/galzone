import React, { useEffect, useState } from 'react'
import { StoreProvider, useStore } from './store'
import { fileUrl } from './api'
import TitleBar from './components/TitleBar'
import Sidebar from './components/Sidebar'
import Hero, { HeroActions } from './components/Hero'
import StatsCard from './components/StatsCard'
import MiniPlayer from './components/MiniPlayer'
import GameRail from './components/GameRail'
import InfoPanel from './components/InfoPanel'
import SettingsModal from './components/SettingsModal'
import AddGameWizard from './components/AddGameWizard'
import PlaylistModal from './components/PlaylistModal'
import Toasts from './components/Toasts'
import IntegrityBanner from './components/IntegrityBanner'
import { IconSearch, IconClose } from './components/Icons'

function Shell(): React.JSX.Element {
  const s = useStore()
  const {
    infoOpen,
    settingsOpen,
    addOpen,
    musicOpen,
    query,
    setQuery,
    selected,
    filtered,
    refresh
  } = s

  // 选中游戏的主题图 → 背景（两层交替淡入淡出，避免切换时闪白）
  const coverUrl = selected?.coverPath ? fileUrl(selected.coverPath) : ''
  const [layers, setLayers] = useState<string[]>([])
  const [broken, setBroken] = useState<Record<string, true>>({})
  useEffect(() => {
    if (!coverUrl || broken[coverUrl]) return
    setLayers((prev) => (prev[prev.length - 1] === coverUrl ? prev : [...prev, coverUrl].slice(-2)))
  }, [coverUrl, broken])

  const showCover = Boolean(coverUrl) && !broken[coverUrl]

  return (
    <div className={`app${showCover ? ' has-cover' : ''}`}>
      <div className="bg-layer">
        <div className="bg-blob b1" />
        <div className="bg-blob b2" />
        <div className="bg-blob b3" />
      </div>

      <div className="bg-cover-layer" aria-hidden>
        {layers
          .filter((src) => !broken[src])
          .map((src) => (
            <img
              key={src}
              className="bg-cover-img"
              src={src}
              alt=""
              draggable={false}
              onError={() => setBroken((b) => ({ ...b, [src]: true }))}
            />
          ))}
        <div className="bg-cover-veil" />
      </div>

      <div className="bg-vignette" />

      <TitleBar />
      <Sidebar />

      <div className={`right-stack${infoOpen ? ' hidden' : ''}`}>
        <StatsCard />
        <MiniPlayer />
        <HeroActions />
      </div>

      <main className={`main${infoOpen ? ' shifted' : ''}`}>
        <div className="searchbar glass">
          <IconSearch />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="搜索作品名 / 会社 / 标签…"
            spellCheck={false}
          />
          {query ? (
            <button className="search-clear" onClick={() => setQuery('')} title="清空">
              <IconClose />
            </button>
          ) : null}
        </div>

        <Hero />

        <div className="rail-wrap">
          <div className="rail-label">
            <span>Library</span>
            <span className="count">{filtered.length} 部作品</span>
          </div>
          <GameRail />
        </div>
      </main>

      {infoOpen ? <InfoPanel /> : null}
      {addOpen ? <AddGameWizard onDone={() => void refresh()} onClose={() => s.setAddOpen(false)} /> : null}
      {settingsOpen ? <SettingsModal onClose={() => s.setSettingsOpen(false)} /> : null}
      {musicOpen ? <PlaylistModal onClose={() => s.setMusicOpen(false)} /> : null}

      <IntegrityBanner />
      <Toasts />
    </div>
  )
}

export default function App(): React.JSX.Element {
  return (
    <StoreProvider>
      <Shell />
    </StoreProvider>
  )
}
