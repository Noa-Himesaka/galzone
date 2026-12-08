import { useStore } from '../store'
import { IconGamepad, IconGear, IconMusic, IconPlus } from './Icons'

export default function Sidebar(): React.JSX.Element {
  const { settingsOpen, setSettingsOpen, musicOpen, setMusicOpen, setAddOpen, setInfoOpen } = useStore()

  return (
    <nav className="sidebar glass">
      <div className="side-top">
        <button
          className="side-btn active"
          title="游戏库"
          onClick={() => setInfoOpen(false)}
        >
          <IconGamepad />
        </button>
        <button
          className={`side-btn${musicOpen ? ' active' : ''}`}
          title="播放列表"
          onClick={() => setMusicOpen(!musicOpen)}
        >
          <IconMusic />
        </button>
      </div>

      <div className="side-bottom">
        <button className="side-btn add" title="添加游戏" onClick={() => setAddOpen(true)}>
          <IconPlus />
        </button>
        <div className="side-divider" />
        <button
          className={`side-btn${settingsOpen ? ' active' : ''}`}
          title="设置"
          onClick={() => setSettingsOpen(!settingsOpen)}
        >
          <IconGear />
        </button>
      </div>
    </nav>
  )
}
