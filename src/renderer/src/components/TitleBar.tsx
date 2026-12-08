import { useEffect, useState } from 'react'
import { api } from '../api'
import { IconMinimize, IconMaximize, IconRestore, IconClose } from './Icons'

export default function TitleBar(): React.JSX.Element {
  const [maxed, setMaxed] = useState(false)

  useEffect(() => {
    void api.winIsMaximized().then(setMaxed)
    const off = api.onWindowMaximized(setMaxed)
    return off
  }, [])

  return (
    <div className="titlebar">
      <div className="brand">
        <span className="brand-name">GalZone</span>
        <span className="brand-sub">Galgame Library</span>
      </div>
      <div className="win-controls">
        <button className="win-btn" onClick={() => void api.winMinimize()} title="最小化">
          <IconMinimize />
        </button>
        <button
          className="win-btn"
          onClick={() => void api.winMaximize().then(setMaxed)}
          title={maxed ? '向下还原' : '最大化'}
        >
          {maxed ? <IconRestore /> : <IconMaximize />}
        </button>
        <button className="win-btn close" onClick={() => void api.winClose()} title="关闭">
          <IconClose />
        </button>
      </div>
    </div>
  )
}
