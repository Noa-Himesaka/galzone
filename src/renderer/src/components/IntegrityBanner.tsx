import React, { useCallback, useEffect, useState } from 'react'
import { api } from '../api'
import { useStore } from '../store'

/*
 * 权限提示条。
 *
 * Galgame 的存档由游戏自己写回它自己的目录，而游戏继承的是启动器的令牌：
 * 启动器是什么完整性级别，游戏就是什么级别。在正常的 Windows 10/11 上，
 * 双击 Explorer 里的图标是 Medium（S-1-16-8192），从这里启动也一样，
 * 游戏写自己的目录没有问题——和双击没有任何区别。
 *
 * 少数机器（装了激进的应用控制/EDR 策略，或被组策略固定）会把 Electron
 * 的 GUI 进程强制降为 Low（S-1-16-4096）。这一级别写不了用户自己的游戏
 * 目录，游戏就会弹「書き込み権限がなくファイル保存できません」并把存档
 * 挪进「我的文档」。这不是游戏文件的问题，也不是库数据的问题，只看令牌。
 *
 * 因此这里只做两件事：如实告知，以及给一个用户主动触发的提权入口。
 * 不在启动路径上静默提权——那会让每台机器的每次双击都可能弹 UAC，
 * 也会让游戏以高完整性运行，使存档属主变成 Administrators，
 * 反而破坏 Steam 云同步与覆盖层。
 */
export default function IntegrityBanner(): React.JSX.Element | null {
  const { appInfo: info } = useStore()
  const [bad, setBad] = useState(false)
  const [rid, setRid] = useState<number | null>(null)
  const [busy, setBusy] = useState(false)
  const [hidden, setHidden] = useState(false)
  const [err, setErr] = useState('')

  useEffect(() => {
    /* appInfo 在 store 初始化时已经取到，优先用它，避免首帧竞态 */
    if (info) {
      setBad(!info.integrity.writable)
      setRid(info.integrity.rid)
      return
    }
    void (async () => {
      const r = await api.integrity()
      if (r.ok && r.data) {
        setBad(!r.data.writable)
        setRid(r.data.rid)
      }
    })()
  }, [info])

  const relaunch = useCallback(async () => {
    setBusy(true)
    setErr('')
    const r = await api.relaunchElevated()
    if (!r.ok || !r.data?.started) {
      setBusy(false)
      setErr(
        (r.ok ? r.data?.detail : r.error) ||
          '系统没有接受提权请求，请关闭 GalZone 后右键 GalZone.exe →「以管理员身份运行」'
      )
    }
  }, [])

  if (!bad || hidden) return null

  return (
    <div className="integrity-bar glass" role="alert">
      <div className="integrity-text">
        <strong>GalZone 正以低完整性运行，游戏可能无法把存档写回自己的目录</strong>
        <span>
          本机把启动器限制在 S-1-16-{rid ?? 4096}（Low）。游戏会继承同一令牌，于是以只读身份启动，
          存档被挪到「我的文档」，部分作品还会提示没有写入权限。正常的 Windows 上不会出现这条提示。
        </span>
        {err ? <span className="integrity-err">{err}</span> : null}
      </div>
      <div className="integrity-actions">
        <button className="btn sm" disabled={busy} onClick={() => void relaunch()}>
          {busy ? '正在重启…' : '以管理员身份重启'}
        </button>
        <button className="btn sm" onClick={() => setHidden(true)}>
          暂时忽略
        </button>
      </div>
    </div>
  )
}
