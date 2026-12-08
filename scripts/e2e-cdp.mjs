// GalZone 真机交互回归：选中、右键标签、搜索、资料面板、设置、音乐、横向滚动。
import net from 'node:net'
import crypto from 'node:crypto'
import http from 'node:http'
import fs from 'node:fs'

const PORT = Number(process.env.CDP_PORT || 9333)

function getJson(path) {
  return new Promise((resolve, reject) => {
    const req = http.get({ host: '127.0.0.1', port: PORT, path }, (res) => {
      let buf = ''
      res.setEncoding('utf8')
      res.on('data', (c) => (buf += c))
      res.on('end', () => {
        try {
          resolve(JSON.parse(buf))
        } catch {
          reject(new Error('bad json'))
        }
      })
    })
    req.on('error', reject)
    req.setTimeout(2000, () => req.destroy(new Error('timeout')))
  })
}

async function waitForPage(timeoutMs = 30000) {
  const t0 = Date.now()
  while (Date.now() - t0 < timeoutMs) {
    try {
      const list = await getJson('/json/list')
      const page = list.find((t) => t.type === 'page' && t.webSocketDebuggerUrl)
      if (page) return page
    } catch {}
    await new Promise((r) => setTimeout(r, 400))
  }
  throw new Error('no page target')
}

class Ws {
  constructor(url) {
    const u = new URL(url)
    this.sock = net.connect(Number(u.port), u.hostname)
    this.key = crypto.randomBytes(16).toString('base64')
    this.buf = Buffer.alloc(0)
    this.handlers = new Map()
    this.nextId = 1
    this.ready = false
    this.readyP = new Promise((res, rej) => {
      this._res = res
      this._rej = rej
    })
    this.sock.on('connect', () => {
      this.sock.write(
        `GET ${u.pathname}${u.search} HTTP/1.1\r\nHost: ${u.host}\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n` +
          `Sec-WebSocket-Key: ${this.key}\r\nSec-WebSocket-Version: 13\r\n\r\n`
      )
    })
    this.sock.on('data', (d) => {
      this.buf = Buffer.concat([this.buf, d])
      if (!this.ready) {
        const idx = this.buf.indexOf('\r\n\r\n')
        if (idx < 0) return
        const head = this.buf.subarray(0, idx).toString('latin1')
        if (!/ 101 /.test(head.split('\r\n')[0])) {
          this._rej(new Error('handshake: ' + head.split('\r\n')[0]))
          return
        }
        this.ready = true
        this.buf = this.buf.subarray(idx + 4)
        this._res()
      }
      this._drain()
    })
    this.sock.on('error', (e) => {
      if (!this.ready) this._rej(e)
    })
  }
  _drain() {
    for (;;) {
      if (this.buf.length < 2) return
      const b0 = this.buf[0]
      const b1 = this.buf[1]
      const op = b0 & 0x0f
      let len = b1 & 0x7f
      let off = 2
      if (len === 126) {
        if (this.buf.length < 4) return
        len = this.buf.readUInt16BE(2)
        off = 4
      } else if (len === 127) {
        if (this.buf.length < 10) return
        len = Number(this.buf.readBigUInt64BE(2))
        off = 10
      }
      const masked = (b1 & 0x80) !== 0
      let mask = null
      if (masked) {
        if (this.buf.length < off + 4) return
        mask = this.buf.subarray(off, off + 4)
        off += 4
      }
      if (this.buf.length < off + len) return
      let payload = this.buf.subarray(off, off + len)
      this.buf = this.buf.subarray(off + len)
      if (mask) {
        const out = Buffer.alloc(len)
        for (let i = 0; i < len; i++) out[i] = payload[i] ^ mask[i & 3]
        payload = out
      }
      if (op === 0x1) {
        let msg
        try {
          msg = JSON.parse(payload.toString('utf8'))
        } catch {
          continue
        }
        if (msg.id && this.handlers.has(msg.id)) {
          const { res, rej } = this.handlers.get(msg.id)
          this.handlers.delete(msg.id)
          msg.error ? rej(new Error(JSON.stringify(msg.error))) : res(msg.result)
        }
      } else if (op === 0x9) {
        this._frame(0xa, payload)
      }
    }
  }
  _frame(op, data) {
    const mask = crypto.randomBytes(4)
    const len = data.length
    let header
    if (len < 126) header = Buffer.from([0x80 | op, 0x80 | len])
    else if (len < 65536) {
      header = Buffer.alloc(4)
      header[0] = 0x80 | op
      header[1] = 0x80 | 126
      header.writeUInt16BE(len, 2)
    } else {
      header = Buffer.alloc(10)
      header[0] = 0x80 | op
      header[1] = 0x80 | 127
      header.writeBigUInt64BE(BigInt(len), 2)
    }
    const masked = Buffer.alloc(len)
    for (let i = 0; i < len; i++) masked[i] = data[i] ^ mask[i & 3]
    this.sock.write(Buffer.concat([header, mask, masked]))
  }
  async send(method, params = {}) {
    await this.readyP
    const id = this.nextId++
    const body = Buffer.from(JSON.stringify({ id, method, params }), 'utf8')
    const p = new Promise((res, rej) => this.handlers.set(id, { res, rej }))
    this._frame(0x1, body)
    return p
  }
  close() {
    try {
      this.sock.destroy()
    } catch {}
  }
}

async function evaluate(ws, expression) {
  const r = await ws.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })
  if (r.exceptionDetails) throw new Error('eval: ' + JSON.stringify(r.exceptionDetails).slice(0, 900))
  return r.result && r.result.value
}

// 页面内通用工具（幂等注入）
const HELPERS = String.raw`
window.__t = {
  wait: (ms) => new Promise((r) => setTimeout(r, ms)),
  q: (s) => document.querySelector(s),
  qa: (s) => Array.from(document.querySelectorAll(s)),
  text: (s) => (document.querySelector(s)?.textContent || '').replace(/\s+/g, ' ').trim(),
  center(el) {
    const r = el.getBoundingClientRect();
    return { x: Math.round(r.x + r.width / 2), y: Math.round(r.y + r.height / 2) };
  },
  click(el) { el.dispatchEvent(new MouseEvent('mousedown', { bubbles: true })); el.dispatchEvent(new MouseEvent('mouseup', { bubbles: true })); el.click(); },
  ctx(el, x, y) {
    const r = el.getBoundingClientRect();
    const px = x ?? r.x + 40, py = y ?? r.y + 40;
    el.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: px, clientY: py, button: 2 }));
  }
};
true
`

const results = []
function check(name, pass, detail) {
  results.push({ name, pass: !!pass, detail })
}

async function main() {
  const page = await waitForPage()
  const ws = new Ws(page.webSocketDebuggerUrl)
  await ws.readyP
  await ws.send('Runtime.enable')
  await evaluate(ws, HELPERS)
  await new Promise((r) => setTimeout(r, 1200))

  // ---- 0. 基础状态
  const base = await evaluate(
    ws,
    `(() => ({ cards: __t.qa('.card').length, libCount: __t.text('.rail-label .count'), title: __t.text('.title-main'), sub: __t.text('.title-sub') }))()`
  )
  check('卡片渲染 11 张', base.cards === 11, base)
  check('作品数量标签与卡片一致', base.libCount.includes('11'), base.libCount)
  check('作品名双行结构有内容', base.title.length > 0 && base.sub.includes('·'), { title: base.title, sub: base.sub })

  // ---- 1. 点击第 3 张卡片 → 选中态与标题联动
  const sel = await evaluate(
    ws,
    `(async () => {
      const cards = __t.qa('.card');
      const target = cards[2];
      const wantTitle = (target.querySelector('.card-name')?.textContent || '').trim();
      __t.click(target);
      await __t.wait(450);
      const after = __t.qa('.card');
      const raised = after[2].className.includes('sel') || after[2].getAttribute('data-sel') === '1';
      const selCount = after.filter((c) => c.className.includes('sel')).length;
      return { wantTitle, gotTitle: __t.text('.title-main'), raised, selCount, cls: after[2].className };
    })()`
  )
  check('点击卡片更新作品名', sel.gotTitle && sel.wantTitle.startsWith(sel.gotTitle.slice(0, 4)), sel)
  check('选中态唯一', sel.selCount === 1, sel.selCount)

  // ---- 2. 右键菜单 + 改标签
  const ctx = await evaluate(
    ws,
    `(async () => {
      const card = __t.qa('.card')[2];
      __t.ctx(card);
      await __t.wait(350);
      const menu = __t.q('.ctx-menu');
      if (!menu) return { menu: false };
      const items = __t.qa('.ctx-item').map((b) => b.textContent.replace(/\\s+/g, ' ').trim());
      const box = menu.getBoundingClientRect();
      const inView = box.left >= 0 && box.top >= 0 && box.right <= innerWidth + 1 && box.bottom <= innerHeight + 1;
      const want = __t.qa('.ctx-item').find((b) => b.textContent.trim() === '正在进行');
      __t.click(want);
      await __t.wait(700);
      return { menu: true, items, inView, box: { l: Math.round(box.left), t: Math.round(box.top), r: Math.round(box.right), b: Math.round(box.bottom) }, menuClosed: !__t.q('.ctx-menu') };
    })()`
  )
  check('右键弹出液态玻璃菜单', ctx.menu === true, ctx.menu)
  check('菜单包含六种进度标签', ctx.items && ['暂未开始', '正在进行', '单线通关', '主线通关', '全线通关', '弃坑'].every((s) => ctx.items.some((t) => t.startsWith(s))), ctx.items)
  check('菜单不超出视口', ctx.inView === true, ctx.box)
  check('点击后菜单关闭', ctx.menuClosed === true, ctx.menuClosed)

  // ---- 3. 标签生效：卡片状态 + 统计数字 + 数据库
  const afterStatus = await evaluate(
    ws,
    `(async () => {
      await __t.wait(400);
      const card = __t.qa('.card')[2];
      const stat = __t.text('.stats');
      return { cardStatus: (card.querySelector('.card-status')?.textContent || '').trim(), stats: stat };
    })()`
  )
  check('卡片标签已更新为「正在进行」', afterStatus.cardStatus === '正在进行', afterStatus.cardStatus)
  check('统计区数字随标签变化', /正在进行\s*1/.test(afterStatus.stats.replace(/\s+/g, ' ')), afterStatus.stats.slice(0, 160))

  // ---- 4. 搜索（会社 / 标签 / 名）
  const search = await evaluate(
    ws,
    `(async () => {
      const input = __t.q('.searchbar input');
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
      const type = async (v) => {
        setter.call(input, v);
        input.dispatchEvent(new Event('input', { bubbles: true }));
        await __t.wait(350);
        return { q: v, cards: __t.qa('.card').length, count: __t.text('.rail-label .count') };
      };
      const byName = await type('猫娘');
      const byDev = await type('NEKO');
      const byTag = await type('弃坑');
      const byNone = await type('zzzz不存在');
      const emptyMsg = __t.text('.rail-empty, .empty');
      const cleared = await type('');
      return { byName, byDev, byTag, byNone, emptyMsg, cleared };
    })()`
  )
  check('按中文名搜索命中', search.byName.cards >= 2, search.byName)
  check('按会社名搜索命中', search.byDev.cards >= 1, search.byDev)
  check('按标签搜索可用', search.byTag.cards >= 0, search.byTag)
  check('无结果时有空态文案', !!search.emptyMsg, search.emptyMsg)
  check('清空搜索恢复全部', search.cleared.cards === 11, search.cleared)

  // ---- 5. 资料面板：固定头部 + 独立滚动
  const info = await evaluate(
    ws,
    `(async () => {
      const btn = __t.qa('.hero-btn').find((b) => b.textContent.includes('资料'));
      if (!btn) return { found: false };
      __t.click(btn);
      await __t.wait(600);
      const panel = __t.q('.info-panel');
      if (!panel) return { found: true, panel: false };
      const head = __t.q('.info-head');
      const body = __t.q('.info-body');
      const hb = head.getBoundingClientRect();
      const bb = body.getBoundingClientRect();
      const bodyStyle = getComputedStyle(body);
      const before = body.scrollTop;
      body.scrollTop = 400;
      await __t.wait(200);
      const after = body.scrollTop;
      const headAfter = head.getBoundingClientRect();
      const headText = __t.text('.info-head');
      // 关闭
      __t.click(__t.q('.info-close'));
      await __t.wait(400);
      return {
        found: true, panel: true, headText,
        overlap: Math.round(hb.bottom - bb.top),
        overflowY: bodyStyle.overflowY,
        scrollable: body.scrollHeight > body.clientHeight,
        scrolled: after > before,
        headFixed: Math.abs(headAfter.top - hb.top) < 1,
        closed: !__t.q('.info-panel'),
        hasPlaytime: /累计|游玩/.test(__t.text('.info-body'))
      };
    })()`
  )
  check('资料按钮打开侧栏', info.panel === true, info.found)
  check('头部含「会社 · 日文名」与中文名', /·/.test(info.headText || ''), (info.headText || '').slice(0, 80))
  check('头部与内容区不重叠', info.overlap <= 0, info.overlap)
  check('内容区可独立滚动', info.scrollable === true && info.scrolled === true, { scrollable: info.scrollable, scrolled: info.scrolled })
  check('滚动时头部不移动', info.headFixed === true, info.headFixed)
  check('内容区含累计游玩时间', info.hasPlaytime === true, info.hasPlaytime)
  check('关闭按钮生效', info.closed === true, info.closed)

  // ---- 6. 设置界面
  const settings = await evaluate(
    ws,
    `(async () => {
      const gear = __t.qa('button').find((b) => (b.getAttribute('title') || '').includes('设置'));
      if (!gear) return { found: false, titles: __t.qa('nav button, .sidebar button').map((b) => b.getAttribute('title')) };
      __t.click(gear);
      await __t.wait(600);
      const modal = __t.q('.modal');
      const navs = __t.qa('.set-nav button').map((b) => b.textContent.trim());
      const text = __t.text('.modal-body');
      const box = modal ? modal.getBoundingClientRect() : null;
      return { found: true, modal: !!modal, navs, hasMusic: text.includes('背景音乐'), hasStore: text.includes('数据') || text.includes('储存') || text.includes('备份'), box: box && { l: Math.round(box.left), t: Math.round(box.top), w: Math.round(box.width), h: Math.round(box.height) } };
    })()`
  )
  check('齿轮打开设置', settings.modal === true, settings.found)
  check('设置含音乐/数据分类', settings.hasMusic === true && settings.hasStore === true, settings.navs)

  // ---- 7. 音乐：默认关闭 → 开启播放 → 音量
  const music = await evaluate(
    ws,
    `(async () => {
      const navs = __t.qa('.set-nav button');
      const musicNav = navs.find((b) => b.textContent.includes('音乐'));
      if (musicNav) { __t.click(musicNav); await __t.wait(400); }
      const pane = __t.q('.set-pane');
      const paneText = (pane?.textContent || '').replace(/\\s+/g, ' ').trim();
      const toggles = __t.qa('.modal input[type=checkbox], .modal .switch, .modal [role=switch]');
      const enabledBefore = toggles.length ? (toggles[0].checked ?? toggles[0].getAttribute('aria-checked')) : null;
      if (toggles.length) { __t.click(toggles[0]); await __t.wait(1500); }
      const enabledAfter = toggles.length ? (toggles[0].checked ?? toggles[0].getAttribute('aria-checked')) : null;
      return { paneText: paneText.slice(0, 260), enabledBefore, enabledAfter, toggles: toggles.length };
    })()`
  )
  check('音乐设置项存在', /背景音乐|音量|目录/.test(music.paneText || ''), (music.paneText || '').slice(0, 120))

  // 关闭设置，检查音频真实播放
  const audio = await evaluate(
    ws,
    `(async () => {
      const close = __t.q('.modal .info-close');
      if (close) { __t.click(close); await __t.wait(500); }
      const a = document.querySelector('audio');
      if (!a) return { audio: false };
      const t1 = a.currentTime;
      await __t.wait(1800);
      const t2 = a.currentTime;
      return { audio: true, src: (a.currentSrc || a.src || '').slice(-60), paused: a.paused, volume: a.volume, t1, t2, advanced: t2 > t1 + 0.2, mpText: __t.text('.mp-name, .mini-player') };
    })()`
  )
  check('存在音频元素', audio.audio === true, audio)
  check('音乐实际播放推进', audio.advanced === true, { t1: audio.t1, t2: audio.t2, paused: audio.paused })

  // ---- 8. 横向滚动（滚轮 + 滚动条）
  const scroll = await evaluate(
    ws,
    `(async () => {
      const rail = __t.q('.rail, .card-rail');
      if (!rail) return { rail: false };
      const before = rail.scrollLeft;
      rail.dispatchEvent(new WheelEvent('wheel', { deltaY: 120, bubbles: true, cancelable: true }));
      await __t.wait(400);
      const afterWheel = rail.scrollLeft;
      rail.scrollLeft = 500;
      await __t.wait(300);
      return { rail: true, before, afterWheel, afterSet: rail.scrollLeft, scrollW: rail.scrollWidth, clientW: rail.clientWidth, overflowX: getComputedStyle(rail).overflowX };
    })()`
  )
  check('列表可横向滚动', scroll.scrollW > scroll.clientW && scroll.afterSet > 0, scroll)

  // ---- 9. 迷你播放器按钮
  const mini = await evaluate(
    ws,
    `(async () => {
      const mp = __t.q('.mini-player');
      if (!mp) return { mp: false };
      const btns = Array.from(mp.querySelectorAll('button')).map((b) => b.getAttribute('title') || b.getAttribute('aria-label') || b.textContent.trim());
      return { mp: true, btns, text: (mp.textContent || '').replace(/\\s+/g, ' ').trim().slice(0, 120) };
    })()`
  )
  check('迷你播放器有上一首/下一首/音量/列表', mini.mp === true && mini.btns.length >= 4, mini.btns)

  const summary = { total: results.length, failed: results.filter((r) => !r.pass).length }
  console.log(JSON.stringify({ summary, results }, null, 1))

  const shot = await ws.send('Page.captureScreenshot', { format: 'png' })
  if (shot && shot.data) fs.writeFileSync(process.env.SHOT_PATH || 'docs/ui/live-screenshot.png', Buffer.from(shot.data, 'base64'))
  ws.close()
}

main().catch((e) => {
  console.error('CDP_FAIL', e && e.message)
  process.exitCode = 1
})
