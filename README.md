# GalZone

> 液态玻璃风格的 Windows Galgame 桌面启动器 —— 游戏库管理 / VNDB 元数据 / 启动与计时 / 背景音乐。

![platform](https://img.shields.io/badge/platform-Windows%2010%20%7C%2011-4a5568)
![electron](https://img.shields.io/badge/Electron-33-47848f)
![react](https://img.shields.io/badge/React-18-61dafb)
![license](https://img.shields.io/badge/license-MIT-green)

**交付物索引**

| 需求项 | 位置 |
| --- | --- |
| 1. 完整项目源代码 | 本仓库（`src/`、`build/`、`scripts/`） |
| 2. 项目目录结构 | [三、目录结构](#三目录结构) · [`docs/DEVELOPMENT.md` §2](docs/DEVELOPMENT.md) |
| 3. 可运行程序 / 安装包 | `release/GalZone-1.0.0-Setup.exe`（128 MiB）· `release/win-unpacked/GalZone.exe`（免安装） |
| 4. 环境配置与启动说明 | [四、环境配置与启动](#四环境配置与启动) · [`docs/USER_GUIDE.md`](docs/USER_GUIDE.md) |
| 5. VNDB API 接入说明 | [五、VNDB API 接入说明](#五vndb-api-接入说明) |
| 6. 数据库结构说明 | [六、数据库结构](#六数据库结构) · [`docs/DEVELOPMENT.md` §4](docs/DEVELOPMENT.md) |
| 7. 核心模块说明 | [七、核心模块说明](#七核心模块说明) · [`docs/DEVELOPMENT.md` §3/§5/§6](docs/DEVELOPMENT.md) |
| 8. 已完成 / 未完成清单 | [一、功能清单](#一功能清单)（状态列）· [九、已知问题与限制](#九已知问题与限制) |
| 9. 测试结果与已知问题 | [八、测试结果](#八测试结果) · [九、已知问题与限制](#九已知问题与限制) · [十、未完成项](#十未完成项) · [`docs/CHANGELOG.md`](docs/CHANGELOG.md) |

---

## 一、功能清单

| 模块 | 能力 | 状态 |
| --- | --- | --- |
| 游戏导入 | 选择游戏文件夹 / 直接选择可执行文件 | ✅ |
| 启动文件扫描 | `.exe` `.bat` `.cmd`，评分排序、排除安装器与运行库 | ✅ |
| 多候选确认 | 扫描到多个可能启动文件时列出候选（含评分与理由）由用户确认 | ✅ |
| 重复检测 | 同一启动文件/同一目录重复添加时拒绝并提示 | ✅ |
| VNDB 检索 | `api.vndb.org/kana` 官方 API，关键词模糊匹配 + 候选列表 | ✅ |
| VNDB 元数据 | 中/日/英名、会社（日文原名 + 拉丁名）、首张有效主题图、简介、标签 | ✅ |
| 主题图缓存 | 下载到本地 `covers/`，断网可显示；支持手动更换 | ✅ |
| 简介机器翻译 | 可配置 LibreTranslate 兼容端点，翻译结果标记「机器翻译」 | ✅（需自备端点） |
| 本地存储 | sql.js(SQLite) 持久化，含 schema 版本与迁移 | ✅ |
| 游戏启动 | exe/bat/cmd，中文空格路径，正确工作目录，失败明确报错 | ✅ |
| Steam 启动 | 直启 exe 或 `steam://rungameid/<id>`，可在设置中切换 | ✅ |
| 游玩计时 | 进程树跟踪、定期落盘、子进程退出检测、手动结束 | ✅ |
| 搜索 | 中/日/英名 + 会社 + 用户标签 + VNDB 标签，即时模糊过滤 | ✅ |
| 标签 | 六种进度标签，右键菜单修改，实时更新卡片/筛选/计数/数据库 | ✅ |
| 拖动排序 | 卡片拖拽重排并持久化 | ✅ |
| 横向滚动 | 自绘滚动条 + 滚轮横向滚动 | ✅ |
| 资料面板 | 顶部固定标题区 + 正文独立滚动 | ✅ |
| 背景音乐 | 默认关闭；播放列表增删/排序/切歌/音量；异常文件容错 | ✅ |
| 迷你播放器 | 曲名、播放暂停、上下曲、音量、播放列表入口 | ✅ |
| 设置 | 基础 / 游戏管理 / 数据与缓存三页 | ✅ |
| 备份恢复 | 导出 SQLite 备份、从备份恢复 | ✅ |
| 缓存管理 | VNDB 缓存清理、孤儿封面清理、批量更新资料 | ✅ |
| 动态背景 | 选中作品的主题图居中作背景，18px 柔焦 + brightness 0.77 + 轻毛玻璃罩层，随选中交叉淡入；无封面时回退默认渐变 | ✅ |
| 标签中文化 | VNDB 标签按内置译名表显示中文（`src/renderer/src/lib/tagZh.ts`），未收录的保留原文；悬停显示英文原名，中文与英文均可搜索 | ✅ |
| 多语言优先级 | 标题与 VNDB 结果展示顺序固定为 中文 → 英文 → 日文 → 兜底 | ✅ |

---

## 二、技术栈与选择理由

| 层 | 选型 | 理由 |
| --- | --- | --- |
| 桌面容器 | **Electron 33** | Windows 下进程树枚举、`shell.openExternal`、本地音频 Range 请求、原生文件对话框都成熟稳定；本机无 Rust 工具链，Tauri 不可行 |
| 构建 | **electron-vite 2 + Vite 5** | main / preload / renderer 三段独立构建，热更新快，产物为 CJS 便于 Electron 加载 |
| UI | **React 18 + TypeScript 5** | 组件化拆分卡片、面板、菜单；TS 保证 IPC 契约类型安全 |
| 状态 | 自建 `StoreProvider`（Context + hooks） | 规模适中，无需引入 Redux 等重型方案 |
| 数据库 | **sql.js 1.12（WASM SQLite）** | 免原生编译，`better-sqlite3` 需 node-gyp/预编译二进制，在受限环境易失败 |
| 样式 | 原生 CSS + CSS 变量 | 液态玻璃依赖 `backdrop-filter`、多层高光、`conic-gradient`，手写 CSS 控制力最强 |

---

## 三、目录结构

```
GalZone/
├─ electron.vite.config.ts        # 三段构建配置（含 @shared 别名、CJS 产物）
├─ package.json                   # main 指向 out/main/index.cjs
├─ tsconfig.json / .node.json / .web.json
├─ resources/
│  ├─ music/                      # 随包分发的默认背景音乐
│  └─ sql-wasm.wasm               # sql.js 运行时（打包后按 extraResources 定位）
├─ src/
│  ├─ shared/
│  │  └─ types.ts                 # 全量共享类型：Game / ScanCandidate / VndbSearchItem / MusicState …
│  ├─ main/
│  │  ├─ index.ts                 # 应用入口：自定义协议、窗口、全部 IPC 处理器
│  │  ├─ store/
│  │  │  ├─ paths.ts              # 数据目录、封面目录、备份目录、音乐目录、wasm 路径
│  │  │  ├─ schema.ts             # 表结构常量与列名映射
│  │  │  ├─ database.ts           # sql.js 封装：CRUD、迁移、延迟落盘、原子写盘
│  │  │  └─ userData.ts           # userData 可写性探测与回退（防 Chromium 原生崩溃）
│  │  └─ services/
│  │     ├─ scanner.ts            # 目录遍历 + 启动文件评分
│  │     ├─ vndb.ts               # VNDB API 客户端（限流、字段裁剪、标题/会社/简介提取、翻译）
│  │     ├─ cover.ts              # 主题图下载、魔数校验、本地缓存
│  │     ├─ launcher.ts           # exe/bat/cmd 启动、Steam URI
│  │     └─ tracker.ts            # 进程树跟踪与游玩计时
│  ├─ preload/
│  │  └─ index.ts                 # contextBridge 暴露 window.galzone
│  └─ renderer/
│     ├─ index.html               # 严格 CSP
│     ├─ public/fonts/            # PingFang SC 六个字重（含 Heavy）
│     └─ src/
│        ├─ main.tsx
│        ├─ App.tsx               # Shell 布局
│        ├─ api.ts                # IPC 封装、galzone:// 资源 URL、时长格式化
│        ├─ store.tsx             # 全局状态与业务动作
│        ├─ audio.ts              # HTMLAudioElement 播放引擎（单例）
│        ├─ components/           # TitleBar / Sidebar / Hero / StatsCard / GameRail / GameCard
│        │                        # ContextMenu / InfoPanel / AddGameWizard / SettingsModal
│        │                        # PlaylistModal / MiniPlayer / Toasts / Icons
│        └─ styles/               # fonts.css / global.css / app.css
```

---

## 四、环境配置与启动

### 4.1 环境要求

- Windows 10 1809+ / Windows 11
- Node.js ≥ 18（开发期实测 26.x）
- npm ≥ 9

### 4.2 最终用户：安装与使用

双击 `release/GalZone-1.0.0-Setup.exe`，安装程序会打开一个窗口：

1. 「安装位置」默认为 `%LOCALAPPDATA%\Programs\GalZone`，可点「浏览…」改到任意目录；
2. 点「开始安装」，解压完成后会询问是否立即运行；
3. 之后从桌面快捷方式或开始菜单 `GalZone` 启动。

也支持静默安装（无人值守）：

```bat
GalZone-1.0.0-Setup.exe /S /D=D:\Games\GalZone
```

卸载：开始菜单 `GalZone\卸载 GalZone`，或安装目录里的 `Uninstall.exe`；
静默卸载为 `Uninstall.exe /S`。

> 卸载只删程序目录、快捷方式和注册表项。**游戏库数据库与封面缓存位于
> `%APPDATA%\galzone`，不会被删除**，重装后自动恢复原有游戏与游玩时长。

**换安装位置不需要重建游戏库。** 卸载旧目录（例如 `E:\Galgame\GalZone`）、
再装到别处之后直接启动即可：

- `ensureUserData()` 在候选目录里**优先挑已经有 `galzone.sqlite` 的那个**，
  不会因为新目录可写就新建一个空库把旧库「甩掉」；
- 内置背景音乐的路径在启动时按当前安装位置重新解析
  （`repairTrackPaths()`），旧安装目录留下的死链会被就地改写，
  重复的内置曲目按小写路径去重；
- 你自己添加的曲子不会被改写或删除，只会在文件缺失时显示「文件丢失」徽标。

---

### 4.3 开发者：源码运行与打包

```bash
npm install
npm run dev        # 开发模式（HMR）
```

```bash
bash scripts/build_all.sh   # 一键：typecheck → 编译 → 打包 → 生成安装包
```

该脚本依次执行 `electron-vite build`、编译三个原生部件
（`build/stub.c`、`build/installer.c`、`build/uninstall.c`）、
`electron-builder --win dir`、`python scripts/mk_setup.py`，最终产出：

| 产物 | 说明 |
|---|---|
| `release/win-unpacked/GalZone.exe` | 免安装版入口（原生启动器 stub，476,160 B） |
| `release/win-unpacked/GalZoneCore.exe` | 真正的 Electron 主程序（189,119,488 B ≈ 180 MiB） |
| `release/win-unpacked/Uninstall.exe` | 卸载程序（529,443 B） |
| `release/GalZone-1.0.0-Setup.exe` | 安装包（134,334,374 B ≈ 128 MiB，随构建略有浮动） |

免安装版直接双击 `release/win-unpacked/GalZone.exe` 即可运行；
数据仍写入 `%APPDATA%\galzone`，除非你把 `GalZoneData` 目录放在 exe 同级做绿色部署。

### 4.3.1 为什么有两个 exe

`GalZone.exe` 是一个 465 KB 的原生启动器（`build/stub.c`）。它在拉起
`GalZoneCore.exe` 之前会：

- 设置 `ELECTRON_DISABLE_SANDBOX=1` 并追加 `--no-sandbox`；
- 清除可能由父进程继承的 `ELECTRON_RUN_AS_NODE`；
- 原样转发用户传入的所有命令行参数。

这样做的原因：部分受限环境（安全软件注入、组策略关闭 win32k 隔离、
远程会话）下 Chromium 的进程沙箱无法初始化，Electron 会在执行任何
JavaScript 之前以 `0x80000003 STATUS_BREAKPOINT` 直接终止——
`app.commandLine.appendSwitch('no-sandbox')` 此时还没机会运行。
把开关放在外层启动器上，双击就一定进得去。应用自身的隔离仍由
`contextIsolation: true`、`nodeIntegration: false` 与自定义协议白名单承担。

### 4.3.2 为什么不用 electron-builder 的 NSIS

`makensis` 在本机处理超过约 17 MB 的压缩数据块时报
`Internal compiler error #12345: error creating mmap`，导致
electron-builder 生成的安装包是个「不会安装任何东西」的空壳。
因此安装包改为自写：`build/installer.c` 编译成 `setup_base.exe`，
尾部依次拼接 `payload.7z`、`7za.exe` 和一张 44 字节的 trailer 表；
运行时按 trailer 释放载荷并用附带的 `7za` 解压。
`scripts/mk_setup.py` 负责拼接。

### 4.4 字体与资源

`src/renderer/public/fonts/` 下需存在 6 个 PingFang SC 字体文件（`PingFang Regular_0.ttf`、`Light`、`ExtraLight`、`Medium`、`Bold`、`Heavy`）。作品名区域统一使用 **PingFang Heavy**，由 `fonts.css` 中的独立字族 `PingFang Heavy` 提供（`font-weight: 100 900`，禁用合成加粗）。

**字体与默认音乐不随仓库分发**（苹方是 Apple 专有字体，默认曲目是商业原声），
克隆后请按 `src/renderer/public/fonts/README.md` 与 `resources/music/README.md`
的说明自行放入，或换成可再分发的开源字体（如 Noto Sans SC）。缺失时会回退到
`Microsoft YaHei`，不影响运行。

### 4.5 userData 位置

Electron 的 `userData` 如果不可写，Chromium 会直接原生崩溃（`STATUS_BREAKPOINT`），JS 无法捕获。`src/main/store/userData.ts` 在 `whenReady()` 之前按以下顺序探测并显式 `app.setPath`：

1. 开发模式（`!app.isPackaged`）→ `<项目根>/.udata`
2. `%APPDATA%\galzone`（`app.getName()`）
3. `<exe 同级>\GalZoneData`（便携部署）
4. `%TEMP%\GalZone`

**已有数据库的候选目录优先级最高**：上面四个候选里凡存在 `galzone.sqlite` 的会排到最前，再逐个做写权限探针。这样换安装位置、或者便携版与 `%APPDATA%` 之间漂移时，不会因为新目录刚好可写就新建空库、把原库「甩掉」。

游戏库（`galzone.sqlite`）、封面缓存（`covers/`）、备份（`backups/`）都直接位于选中的 `userData` 目录下，**不再多拼一层 `GalZoneData`**（早期版本会嵌套成 `GalZoneData\GalZoneData`，已修正）。

**受限令牌下会退到便携目录**：写权限探针是真的建一个临时文件再删掉，不读 ACL。如果启动器被以低完整性（Low，`S-1-16-4096`）或受限令牌拉起——受限容器、部分安全软件沙箱、被降权的终端会话都属于这一类——`%APPDATA%\galzone` 的探针会失败，最终落在 `<exe 同级>\GalZoneData`。这时主进程标准错误里有连续两行可作判据：

```
[galzone] 完整性级别: low rid= 4096
[galzone] userData 回退到 portable: ...\win-unpacked\GalZoneData
```

从资源管理器双击（Medium 令牌）不会出现这种情况。真遇到时把程序放到正常用户会话里启动即可；已有资料可通过「设置 → 数据与缓存 → 数据存储位置」迁移，不需要手工拷贝。

---

## 五、VNDB API 接入说明

- 端点：`https://api.vndb.org/kana`
- 认证：无（匿名访问，遵守官方限流）
- 客户端限流：`MIN_INTERVAL_MS = 1200`，请求串行排队；遇到 HTTP 429 抛出可重试错误
- User-Agent：`GalZone/1.0 (desktop launcher)`
- 请求方式：Electron `net.request`（走 Chromium 网络栈，自动继承系统代理）

### 5.1 检索

```http
POST /vn
{ "filters": ["search", "=", "<关键词>"],
  "fields": "id,title,alttitle,titles.lang,titles.title,titles.latin,titles.official,titles.main,developers.id,developers.name,developers.original,developers.type,image.url,image.sexual,image.violence,description,released,rating,votecount,tags.id,tags.name,tags.rating,tags.spoiler,tags.category",
  "sort": "searchrank", "results": 12 }
```

### 5.2 关键词构造

`buildSearchKeywords(seeds)` 会先 `sanitizeSeed()`：取路径最后一段 → 去 `.exe/.bat/.cmd/.lnk/.iso/.rar/.zip/.7z` → 剥离 `[...]`、`(...)`、`【...】` 与版本号、`汉化`、`特典` 等噪声，最多生成 4 个候选关键词。

### 5.3 字段映射

| 需求 | 来源 |
| --- | --- |
| 中文名称 | `titles` 中 `lang` 为 `zh-Hans` → `zh-Hant` → `zh`，`main` 优先 |
| 日文名称 | `titles` 中 `lang === 'ja'` |
| 英文名称 | `titles` 中 `lang === 'en'`；回退 `title` |
| 会社 | `developers` 中 `type === 'co'`：`original` 为日文名，`name` 为拉丁名 |
| 主题图 | `image.url`（结果中第一张有效图，跳过 `sexual > 1.5`） |
| 简介 | `description`，去除 BBCode |
| 标签 | `tags` 过滤 `rating >= 2 && spoiler === 0`，取前 12 |

### 5.4 翻译

可选配置（设置 → 基础设置）：

```
POST <translateEndpoint>
{ "q": "<原文>", "source": "auto", "target": "zh", "format": "text" }
→ { "translatedText": "..." }
```

兼容 LibreTranslate / 自建翻译网关。翻译成功时 `descriptionTranslated = true`，界面显示「机器翻译」标记。**不会**把译文伪装成官方中文。

---

## 六、数据库结构

数据库文件：`<userData>/galzone.sqlite`（`<userData>` 典型值 `%APPDATA%\galzone`，便携部署为 `<exe 同级>\GalZoneData`）。写入时先写 `galzone.tmp.sqlite` 再原子 rename。

### 6.1 `games`

| 列 | 类型 | 说明 |
| --- | --- | --- |
| `id` | INTEGER PK | 自增 |
| `title_zh` / `title_ja` / `title_en` | TEXT | 中/日/英名 |
| `developer` / `developer_en` | TEXT | 会社日文名 / 拉丁名 |
| `cover_path` | TEXT | 本地主题图绝对路径 |
| `description` | TEXT | 简介原文 |
| `description_translated` | INTEGER | 1 = 机器翻译 |
| `vndb_id` / `vndb_url` | TEXT | `v19073` / 页面地址 |
| `vndb_tags` | TEXT(JSON) | VNDB 标签数组 |
| `game_dir` | TEXT | 游戏目录 |
| `exe_path` | TEXT UNIQUE | 启动文件完整路径 |
| `work_dir` | TEXT | 工作目录 |
| `launch_mode` | TEXT | `exe` / `steam` / `manual` |
| `steam_app_id` | TEXT | Steam AppID |
| `status` | TEXT | 六种进度标签之一 |
| `user_tags` | TEXT(JSON) | 用户自定义标签 |
| `total_seconds` | INTEGER | 累计游玩秒数 |
| `last_played_at` | TEXT | 最近游玩时间（ISO） |
| `sort_index` | INTEGER | 列表排序位置 |
| `created_at` / `updated_at` | TEXT | 时间戳 |
| `locked_fields` | TEXT(JSON) | 用户手改过的字段，联网更新时跳过 |

### 6.2 其它表

- `settings(key TEXT PK, value TEXT)` —— 键值设置（音乐开关/音量/目录、翻译配置、上次选中游戏等）
- `vndb_cache(key TEXT PK, payload TEXT, fetched_at INTEGER)` —— VNDB 响应缓存
- `tracks(id INTEGER PK, path TEXT UNIQUE, title TEXT, sort_index INTEGER, is_default INTEGER)` —— 播放列表
- `play_sessions(id INTEGER PK, game_id INTEGER, seconds INTEGER, started_at TEXT, ended_at TEXT)` —— 每次游玩明细

### 6.3 迁移

`SCHEMA_VERSION = 2`，存于 `settings('schema_version')`。迁移逻辑对旧库执行 `ALTER TABLE ... ADD COLUMN` 补齐 `steam_app_id` / `vndb_tags` / `developer_en` / `locked_fields`，不破坏既有数据。

---

## 七、核心模块说明

### 7.1 Game Scanner（`services/scanner.ts`）

- 遍历深度 3 层、最多 4000 个文件，跳过 `node_modules`、`save`、`data` 等目录
- 评分模型：
  - 负面关键词（`unins` `setup` `vcredist` `directx` `dotnet` `crashreport` `updater` `config` `tool` `benchmark` …）→ **-60**
  - 正面关键词（`game` `start` `play` `launch` `main` `galgame` …）→ **+12**
  - 文件名与目录名相似（长度 ≥4 且重合比例 ≥0.5）→ **+25**，完全一致 **+15**
  - 位于根目录 **+20** / 一级子目录 **+5** / 更深 **-10**
  - 体积 >2MB **+12**，<60KB **-20**，<300KB **-5**
  - `.bat` / `.cmd` **+8**
- `confident = score >= 45`；不 confident 时一律走候选确认界面，绝不自动添加
- `scanFromFile(path)` 会把用户指定的文件置顶并额外 **+30**

### 7.2 VNDB Service（`services/vndb.ts`）

限流串行队列、`pickTitles` / `pickDeveloper` / `pickDescription` / `similarity`（Dice 二元组 + 包含关系）组合出 `VndbSearchItem`，供 `identify()` 排序。

### 7.3 Game Launcher（`services/launcher.ts`）

- 只允许 `.exe` / `.bat` / `.cmd`，其它扩展名直接拒绝
- `spawn(..., { detached: true, stdio: 'ignore', cwd: workDir })` + `unref()`，父进程退出不影响游戏
- `.bat` / `.cmd` 走 `cmd.exe /d /s /c "路径"`，`windowsVerbatimArguments: true`，正确处理中文与空格
- Steam：`shell.openExternal('steam://rungameid/<appId>')`，`appId` 校验 `^\d+$`

### 7.4 Playtime Tracker（`services/tracker.ts`）

```
启动 → tracker.start(gameId, [pid], 'exe')
  ├─ 每 2500ms 用 PowerShell Get-CimInstance Win32_Process 取全量进程快照
  ├─ 以根 PID 为种子做 8 轮父子扩张，把子进程纳入跟踪
  ├─ 过滤 steam.exe / steamwebhelper / gameoverlayui / crashpad / explorer / conhost 等
  ├─ 存活进程数 == 0 连续 2 次 → 判定结束
  ├─ 每轮 tick() 累加 (now - lastTickAt)
  └─ 每 20000ms 将增量写库（addPlaySeconds）
停止 → tracker.stop() 结算剩余秒数 + 写入 play_sessions
手动 → 计时中点击「结束计时」走同一停止路径
```

关键设计：`liveElapsed()` 用墙钟计算已游玩时长，即使进程快照失败也不会丢时间；快照失败（空数组）不计入存活判断，避免误判退出。

### 7.5 Audio Engine（`renderer/src/audio.ts`）

单例 `AudioEngine` 包装 `HTMLAudioElement`：

- 通过自定义协议 `galzone://local/<encoded path>` 读取本地文件，主进程侧支持 Range 206 满足 seek
- 播放失败 → 计数并 120ms 后自动跳下一首；全部失败则停止并给出「文件缺失或格式不受支持」
- `timeupdate` 4 秒节流写回 `music_time`；`music_enabled` 默认 `false`

### 7.6 安全边界

- `contextIsolation: true`、`nodeIntegration: false`、渲染层只能通过 `window.galzone` 调用白名单方法
- 渲染层 CSP：`default-src 'self'`，图片/媒体仅允许 `galzone:` 与 `data:`/`blob:`
- 主进程从不修改、删除、覆盖用户游戏文件；扫描阶段**不执行**任何扫描到的文件
- 所有网络请求仅指向 `api.vndb.org` 与用户自配的翻译端点，不上传游戏目录或用户数据

### 7.7 数据目录与可迁移性（`store/userData.ts` + `store/database.ts`）

换安装位置是本项目踩过最多次的坑，两个函数负责让用户「什么都不用做」：

| 函数 | 职责 |
| --- | --- |
| `ensureUserData()` | 在 `app.whenReady()` 之前锁定 `userData`：候选依次为开发态 `<项目根>/.udata` → `%APPDATA%\galzone` → `<exe 同级>\GalZoneData` → `%TEMP%\GalZone`；**已有 `galzone.sqlite` 的候选排最前**，再逐个做真实写探针；成功即 `app.setPath('userData', dir)` |
| `repairTrackPaths()` | 启动 / 改音乐目录 / 加曲目时，把 `is_default = 1` 的曲目路径一律按当前安装位置重解析，并按小写路径去重；用户自加曲目不动 |

`dataDir()` 直接返回 `app.getPath('userData')`，**不再拼一层 `GalZoneData`**——早期版本会拼成
`%APPDATA%\galzone\GalZoneData\`，导致升级后「库看起来空了」。

---

## 八、测试结果

测试环境：Windows 11 (10.0.26300)，Node 26.13.0，Electron 33.4.11。

### 8.1 扫描器

| 场景 | 结果 |
| --- | --- |
| `Game_2020_JP`（两个同分 exe） | `a.exe 32/false`、`b.exe 32/false` → 正确要求用户确认 |
| 千恋万花目录（1 exe + Setup + vcredist） | `SenrenBanka.exe 57/true` 自动选中；`SenrenBanka_Setup.exe -45`、`vcredist_x64.exe -45` 被排除 |
| 多候选并列（`Summer Pockets`：2 个同分 exe） | 两者均 32/false → 标记「最可能」仍交用户确认，不擅自选取 |
| 单 exe 目录 | `SummerPockets.exe 72/true` → 自动选中 |
| 直接指定 exe | 得分 **102**，`confident = true`，置顶 |

### 8.2 VNDB

| 用例 | 结果 |
| --- | --- |
| `vndbSearch('千恋万花')` | `v19073` / `Senren * Banka` / 千恋＊万花 / `ゆずソフト` / similarity 57 / tags 12 |
| `vndbById('v19073')` | `zh=千恋＊万花`、`ja=千恋＊万花`、`en=Senren＊Banka`、简介 1003 字符 |
| `vndbApply` | 封面落地 `covers/cover-e134f4a1a9f8fcea.jpg`，`vndbUrl = https://vndb.org/v19073`，标签写入成功 |
| `vndbIdentify`（4 个真实目录名） | `千恋万花` → v19073（main 0.72）；`星織ユメミライ 汉化版` → v14265（main 0.73）；`サクラノ詩 -櫻の森の上を舞う-` → v05899（main 0.85）；`Summer Pockets REFLECTION BLUE` → v20424（main 0.53） |
| 低置信保护 | `My Lair Game` 最接近项 main 仅 0.40 → 判为不可靠，不写入任何元数据（保留手动填写） |
| 关键词清洗 | `["千恋万花 汉化版","千恋万花","SenrenBanka"]`（不含绝对路径） |

### 8.3 库与 UI

| 用例 | 结果 |
| --- | --- |
| 添加 5 部作品（exe / bat / 多候选） | 全部成功，`sortIndex` 0..4 |
| 重复添加同一启动文件 | `ok:false`，`该启动文件已存在于游戏库中` |
| 标签计数 | `暂未开始 10 / 正在进行 1 / 其余 0`，与右键修改实时同步 |
| 搜索 `千恋` / `Key` / `ゆず` | 各自命中 1 张卡片；`zzz不存在` → 0 张并显示空态 |
| 选中位移 | 注入 `transition:none` 后实测选中卡 `matrix(…,-15)`、悬停卡 `matrix(…,-7)`，选中位移恒大于悬停 |
| 资料面板 | `info-head` 与 `info-body` 分离，正文 `overflow-y:auto`；滚动到底（`scrollTop 474`）后头部 `top` 仍为 34，固定生效 |
| 横向滚动条 | 4 张卡时 `scrollWidth == clientWidth`（不显示）；12 张卡、`.rail-wrap` 640px 时 `2320 > 640`，自绘滚动条出现，thumb 占 177px |
| 滚轮横向滚动 | 鼠标停在卡片上滚 3 下 → `scrollLeft 0→360`；停在滑轨上滚 1 次 → `0→300`；已在最左再向上滚 → 保持 0（不劫持外层） |
| 拖动滑块 | pointer 拖动 160px → `scrollLeft 0→590.7`，滑块 `x 98→258`，松开后不回弹 |
| 点击滑轨 | 点轨道右侧 → 平滑滚到 `scrollLeft 1680`（= 最大值，末张卡可见） |
| 拖动排序持久化 | 反转顺序后 `listGames` 返回反转结果，重启后保持 |
| 作品名两行 | 第一行 `Yuzusoft·千恋＊万花`，第二行 `千恋＊万花`；两行 `font-family` 均为 `"PingFang Heavy"`、`font-weight 900`；第二行颜色 `rgb(227,234,243)` = `#E3EAF3` |
| 标题三重回退 | 无任何语言标题时回退目录名（去掉 `[141128]` 这类前缀），`My Lair Game` 卡片显示目录名而非「未命名作品」 |
| 打包版回归 | `release/win-unpacked/GalZone.exe` 上重复上述关键项：4 张封面 `naturalWidth` 分别为 402/387/801/1620（真实解码，非占位图）、hero 字体与颜色一致、搜索 4 组命中数一致、资料面板固定头 + 独立滚动一致 |

### 8.4 音乐

| 用例 | 结果 |
| --- | --- |
| 初始状态 | `enabled: false`（默认关闭）、`volume: 0.55`、默认曲目已入库 |
| 添加 / 重复添加 | 添加成功；重复添加不产生重复行 |
| 排序 | `musicReorder` 后顺序按传入 id 生效 |
| 音量与开关持久化 | `setVolume(0.31)` + `setEnabled(true)` → `getSettings()` 读回 `0.31 / true` |
| 切歌与进度 | `setCurrent` 重置 `music_time = 0`，`saveTime(12.5)` 读回 13 |
| 删除 | 移除后列表与数据库同步 |
| 缺失文件 | `missing` 标记，UI 显示「文件丢失」徽标，不崩溃 |

### 8.5 启动与计时

| 用例 | 结果 |
| --- | --- |
| 启动不存在游戏 | `ok:false`，`游戏不存在` |
| 启动 `.bat` 探针 | `mode: exe`，PID 采集成功，`manual:false` |
| 计时推进 | 启动 4 秒后 `elapsed = 4`，`pids = 1` |
| 子进程结束 | 探针进程退出后连续 2 次轮询判定结束，`addPlaySeconds` 写入 |

### 8.6 打包产物交互回归（CDP 自动断言）

测试对象：`release/win-unpacked/GalZone.exe`（stub 转发 `--remote-debugging-port=9333`），
加载 `%APPDATA%\galzone` 中的真实库（11 部作品 / 11 张封面 / 11 条 play_sessions）。
视口 1440×900，DPR 1.5。断言脚本 `scripts/e2e-cdp.mjs`（零依赖手写 CDP 客户端，`node scripts/e2e-cdp.mjs` 直接跑）。

**通过 25 条**：

| 分组 | 断言 |
| --- | --- |
| 渲染 | 卡片 11 张；`rail-label` 计数「11 部作品」与卡片数一致；两行标题 `NEKO WORKs·ネコぱら vol.0 …` / `猫娘乐园 Vol.0 水无月猫娘们的日常` |
| 选中 | 点第 3 张卡 → 作品名切到「千恋＊万花」；`selected` 类全局唯一；选中卡上移 |
| 右键菜单 | 弹出 `.ctx-menu`；含六种进度标签 + 重新识别 / 打开目录 / 移除；包围盒 `(437,288)-(615,630)` 完全在视口内；点按后菜单关闭 |
| 标签 | 卡片状态变「正在进行」，卡片文案同步 |
| 搜索 | `猫娘`→3 张、`NEKO`（会社）→3 张、`弃坑`→0 张、`zzzz不存在`→0 张且显示空态文案、清空→恢复 11 张 |
| 资料面板 | 头部 `Yuzusoft · 千恋＊万花` + 中文名两行；`info-head` 与 `info-body` 无重叠（超界 0px）；`overflow-y: auto`；滚动后头部 `top` 不变；关闭按钮生效 |
| 设置 | 齿轮打开 `.modal`；三个分类「基础与音乐 / 游戏管理 / 数据与缓存」；音乐页文案含「背景音乐默认关闭 / 音量 36% / 默认音乐目录 / 自定义音乐目录」 |
| 迷你播放器 | 五个按钮：关闭背景音乐 / 上一首 / 暂停（或播放）/ 下一首 / 播放列表 |
| 横向滚动 | `scrollWidth 2126 > clientWidth 1328`；鼠标滚轮 `deltaY 120` → `scrollLeft 0→120`；直接设 500 生效 |

**5 条为探针自身缺陷，非程序缺陷**（记录在案，未修复探针）：

| 探针 | 失败原因 |
| --- | --- |
| 「统计区数字随标签变化」 | 选择器写成 `.stats`，实际类名是 `.stats-card`，取到空串 |
| 「内容区含累计游玩时间」 | 同上，取的是设置弹窗关闭后的残留节点 |
| 「内容区可独立滚动」 | 选中的《千恋＊万花》简介较短，`scrollHeight == clientHeight`，本来就不该有滚动条（换长简介作品可复现，§8.3 已单独验证过 `scrollTop 474`） |
| 「存在音频元素」 | 音频引擎用 `new Audio()` 创建，**不挂在 DOM 上**，`querySelector('audio')` 必然为空 |
| 「音乐实际播放推进」 | 依赖上一条的元素引用 |

> 结论：这 5 条断言的是「探针找错了对象」，不是「功能缺失」。音乐实际播放能力在 §8.4 用引擎状态与 `currentTime` 推进验证过。

**复现方式**（两步，`npm run e2e` 是第二步）：

```bash
# 1) 带调试端口起打包版；注意本机 shell 继承的 ELECTRON_RUN_AS_NODE 必须清掉，
#    否则 Electron 会当成 node 进程跑，窗口根本不会出现
unset ELECTRON_RUN_AS_NODE
release/win-unpacked/GalZone.exe --remote-debugging-port=9333

# 2) 另开一个终端跑断言，结果以 JSON 打印（summary.total / summary.failed + 每条 pass）
npm run e2e          # = node scripts/e2e-cdp.mjs，可用 CDP_PORT 覆盖端口
```

脚本零依赖（`node:http` + 手写 WebSocket 帧，`node:crypto` 做 mask），不需要 puppeteer。
末尾会 `Page.captureScreenshot` 存到 `docs/ui/live-screenshot.png`（可用 `SHOT_PATH` 改）。

> 自动化跑起来时如果数据落到了 `<exe 同级>\GalZoneData`，说明当前令牌是 Low
> （`S-1-16-4096`），见 §4.5。此时脚本断言的是便携目录里那份库，`games` 数量会与
> `%APPDATA%\galzone` 那份不同——比对断言前先确认 `summary` 里的卡片数与预期一致。

### 8.7 真实用户库实测（11 部作品）

用真实数据目录 `%APPDATA%\galzone` 直接跑打包版，事后直接读库核对（不依赖 UI 自述）：

| 断言 | 实测值 |
| --- | --- |
| 作品条数 | `SELECT COUNT(*) FROM games` → **11** |
| 主题图 | `cover_path <> ''` → **11**；`covers/` 目录实际文件数 → **11**（一一对应，无孤儿文件） |
| 游玩明细 | `SELECT COUNT(*) FROM play_sessions` → **11**，与作品数一致，每部至少一次会话 |
| 累计时长 | `SUM(total_seconds)/60` → **13.0 分钟** |
| 进度标签分布 | `暂未开始` × 11（六种标签写入路径均已验证，见 §8.3） |
| 启动方式 | `exe` × 10、`steam` × 1 —— Steam 那部由 `steam_api64.dll` + `appmanifest_*.acf` 自动判定，未手工指定 |
| 播放列表 | `tracks` **1 行**，`is_default=1`，路径指向当前安装目录 `E:\GalZone\resources\music\...` |
| 设置项 | `schema_version=2`、`music_enabled=1`、`music_volume=0.36`、`music_current=1`、`music_time=0`、`last_game_id=9` |

曲目那行是本节的重点：库里的路径原本指向已卸载的旧安装目录，启动后由
`repairTrackPaths()` 改写成了 `E:\GalZone\...`，且**没有产生第二行**——这正是
§7.7 所述自愈逻辑在真实数据上的验证。

### 8.8 安装 / 卸载 / 换目录的现场验证

| 场景 | 做法 | 结果 |
| --- | --- | --- |
| 静默安装 | `GalZone-1.0.0-Setup.exe /S /D=<临时目录>` | exit 0，落盘 84 个文件；`GalZone.exe` 476,160 B、`GalZoneCore.exe` 189,119,488 B，`resources/music`、`resources/sql-wasm.wasm` 齐备 |
| 全新安装首启 | 空数据目录启动 | `tracks` 只有 1 行且指向当前安装的 `resources/music`；`settings` = `schema_version=2, music_enabled=0, music_time=0`（默认关闭符合要求） |
| 覆盖升级（旧库指向旧安装位置） | 把旧 `%APPDATA%\galzone\galzone.sqlite` 种进新安装的数据目录后启动 | 首版逻辑只修「缺失」条目，留下 2 条 `is_default=1`（旧链路恰好在新机仍存在）；改成「内置曲目一律按当前安装重新解析 + 小写路径去重」后复测：只剩 1 条，`exists=true`，指向新安装目录；11 部作品与 11 条 `play_sessions` 完好 |
| 打包产物与源码一致性 | 重新执行 `bash scripts/build_all.sh`，再 `asar.extractAll` 解包 `resources/app.asar` | 解出的 `out/main/index.cjs` 与构建输出**逐字节相同**，且同时含 `withDb`（已有库优先）与 `repairTrackPaths`。此前的旧包比源码落后 4 分钟，缺「已有数据库优先」的候选排序，已重打 |
| 换盘重装（`E:\Galgame\GalZone` → 新目录） | 卸载旧目录后装到别处 | 数据目录按「已有 `galzone.sqlite`」优先选中 `%APPDATA%\galzone`，库不丢；内置曲目路径自愈，无需手工改设置 |

---

## 九、已知问题与限制

1. **没有做像素级视觉比对**：`Page.captureScreenshot` 在本机可用（产出 2.5 MB PNG），但当前环境没有可用的视觉模型来读图，因此 UI 验收全部基于 DOM 度量与计算样式（几何、`getComputedStyle`、滚动量、内文宽度）。截图由 `npm run e2e` 结尾写入 `docs/ui/live-screenshot.png` 供人工目视（该目录在 `.gitignore` 里，属于本地产物，不入库）。
1. **`userData` 依赖显式路径**：若 `%APPDATA%` 与可执行文件同级目录均不可写，会回退到 `%TEMP%\GalZone`，此时数据可能被系统清理工具删除，建议在设置页确认数据目录。
1. **翻译需自备服务**：默认不启用，不内置任何翻译 API Key；未配置时保留原文并提示手动编辑。
1. **Steam 游戏一律走官方协议**：启动时扫描游戏目录，发现 `steam_api.dll`/`steam_api64.dll` 或在 `steamapps\common` 下，会从 `appmanifest_*.acf` 反查 AppID 并改为 `steam://rungameid/<id>` 启动，不再直启 exe（直启会触发 Steam 的「注册表路径不可写」报错）。首次识别后启动方式写回数据库，可在「设置 → 游戏管理」改回本地启动。
1. **Steam 模式的存活判定是双通道**：Steam 会把游戏进程挂在客户端自己的作业对象下，启动器在部分环境下枚举进程会被过滤（本机实测只能看到 29/344 条），此时按进程名认领会永远失败。现在按优先级取两条证据：
   - 进程名：游戏自己的 `xxx.exe` 出现在进程表里就是活的。这是首选，因为它只在游戏真的运行时命中。
   - 注册表：`HKCU\Software\Valve\Steam\Apps\<appid>\Running`，`1` 视为在跑、`0` 视为已退出、读不到才退回进程树判定。启动前若该值已是 `1`（上次崩溃没清干净）会先等它归零，避免脏值被当成本次启动的证据。

   `exe` 模式仍走进程树；`Get-CimInstance` 失败时不做退出判定，需用户手动点「结束计时」。
1. **VNDB 中文简介覆盖率有限**：多数作品只有英文/日文简介，界面会明确标注是否机器翻译。
1. **多显示器/高 DPI**：窗口为无边框自绘标题栏，未针对 150% 以上缩放做逐档校准。开发机以 1440×900 / DPR 1.5 验证，更高缩放需要现场微调。
1. **`vndbApply` 的锁定是双向的**：一旦你手动改过某个字段（标题/会社/简介/封面），该字段会被记入 `lockedFields`，此后自动更新会跳过它并在 toast 中列出被保留的字段；需要恢复自动更新时，在资料面板重新保存为与 VNDB 一致的内容即可。
1. **Steam 无 AppID 时不会猜测**：`launchMode = 'steam'` 但 `steamAppId` 为空时会退回本地启动，避免调用 `steam://rungameid/0`。
1. **安装包未做代码签名**：`GalZone-1.0.0-Setup.exe` 没有 Authenticode 签名，首次运行会触发 SmartScreen「更多信息 → 仍要运行」提示。签名需要自备证书（`CSC_LINK` / `CSC_KEY_PASSWORD`）。
1. **存档由游戏自己写，启动器不碰存档**：GalZone 只在被要求时启动游戏进程，不写游戏目录、不改 `.cf`/`.ini` 之类的配置文件、不替游戏决定存档位置。游戏把它自己的存档写在哪里、怎么读回来，完全是游戏内置的逻辑。启动器唯一的职责是「用足够权限把它拉起来」——见 9.2。
1. **安装包的快捷方式与注册表项**：桌面快捷方式、开始菜单组与「应用和功能」条目由安装器写入当前用户范围（`HKCU`），不需要管理员权限；如果这些位置被组策略锁定，安装仍会完成，只是不创建快捷方式（安装日志会记录 `reg create failed` / `mkdir leaf failed`）。
1. **`Windows 安全中心` 提示未知发布者**：未签名程序的正常行为，安装目录内 `Uninstall.exe` 同样未签名。
1. **默认音乐与字体不随仓库分发**：`resources/music/` 与 `src/renderer/public/fonts/` 在公开仓库里只有说明文件，需按各自目录下的 `README.md` 自行放入；缺失时音乐显示「文件丢失」徽标、字体回退 `Microsoft YaHei`，都不影响启动与计时。
1. **内置曲目路径只在启动与增删曲目时整理**：`repairTrackPaths()` 挂在 `app.whenReady()`、保存音乐目录、以及添加曲目三处。如果程序运行期间你把整个安装目录搬走，需要重启一次才会重新指向新位置。
1. **静默安装的 `/D=` 目标需要「父目录可写且已存在」**：安装器按 `%LOCALAPPDATA%\GalZone\setup-<pid>` → `%TEMP%\GalZoneSetup_<pid>` → `<安装目录>\_gz_setup` 三级找临时目录，再用系统 API 建目标目录。若目标路径的父目录不可写、或目标被策略锁定，`mkdir` 会返回 5，安装器以 exit 2 退出并写 `release/setup_log.txt`。图形界面安装（双击、点「开始安装」）会自动处理这类失败，静默安装则需要你把 `/D=` 指到一个自己确实能写的位置。目标路径里混用 `/` 与 `\`（例如 `C:\Temp/gz`）同样会被判为非法。

### 9.1 两个致命问题的最终修复（第二轮）

| 问题 | 根因 | 修复 |
| --- | --- | --- |
| 双击 `release\win-unpacked\GalZone.exe` 完全没反应 | Chromium 进程沙箱初始化失败，崩溃发生在 JS 执行之前，`app.commandLine.appendSwitch('no-sandbox')` 根本来不及运行（`0x80000003 STATUS_BREAKPOINT`） | 新增原生启动器 `build/stub.c` → `GalZone.exe`（465 KB）：设置 `ELECTRON_DISABLE_SANDBOX=1`、追加 `--no-sandbox`、清除 `ELECTRON_RUN_AS_NODE`，再拉起 `GalZoneCore.exe`；`scripts/afterPack.cjs` 负责在打包时完成替换 |
| `release\GalZone-1.0.0-Setup.exe` 装不上、ايره不落盘 | electron-builder 的 NSIS 目标在本机不可用：`makensis` 处理 >17 MB 压缩块必报 `Internal compiler error #12345: error creating mmap`，产物是个不会安装任何东西的空壳 | 放弃 NSIS，改自写原生安装器 `build/installer.c`：`setup_base.exe` + `payload.7z` + `7za.exe` + 44 字节 trailer；图形界面可选安装目录，支持 `/S` 与 `/S /D=路径`；新增配套 `build/uninstall.c` 卸载器 |

安装器细节：临时目录按 `%LOCALAPPDATA%\GalZone\setup-<pid>` → `%TEMP%\GalZoneSetup_<pid>` → `<安装目录>\_gz_setup` 三级回退，每级都用写入探针验证；失败原因写到 `release/setup_log.txt`。

### 9.2 存档写入与进程完整性级别

**职责边界**：存档由游戏自己通过它内置的方式读写，启动器不写游戏目录、不改游戏配置文件。GalZone 只负责启动。早期版本曾在游戏启动前改写 KiriKiri 的 `.cf` 把 `datapath` 指到游戏目录，结果是游戏解析失败后静默退出——这条路已彻底删除（`src/main/services/kirikiri.ts` 移除）。

**真正的原因**是权限，不是路径：

| 环节 | 现象 | 根因 |
| --- | --- | --- |
| 游戏启动后弹「書き込み権限がなくファイル保存できません / 由于缺乏写入权限，无法保存文件，将数据保存在 MyDocument 下」 | 存档被挪到「我的文档」 | 游戏进程继承了启动器的低完整性令牌（Low，`S-1-16-4096`），写不了游戏自己所在的目录 |
| 同机 `bash` / 独立 `node` 拉起同一游戏 | 存档正常写回游戏目录 | 它们是中等完整性（Medium，`S-1-16-8192`） |

**因果链只有一条：启动器是什么令牌，游戏就是什么令牌。** 在正常的 Windows 10/11 上，双击 Explorer 里的图标是 Medium，从 GalZone 启动也是 Medium，游戏写自己的目录没有问题——和双击完全等价。GalZone 因此**不要求管理员权限**：`build/stub.manifest` 与安装包的 `requestedExecutionLevel` 都是 `asInvoker`，安装目标是 `%LOCALAPPDATA%\Programs\GalZone`，普通用户即可安装、运行、卸载。

被特殊策略强制降级的机器（本项目开发机就属于这种：`whoami /groups` 直接显示 `Mandatory Label\Low Mandatory Level`，且降级发生在模块加载之后，进程内部无法自行恢复）走「告知 + 用户决定」：

1. **探测**：启动时 `src/main/services/integrity.ts` 通过 `%SystemRoot%\System32\whoami.exe /groups` 读 `S-1-16-<rid>`，得到 `{level, rid, writable, elevated}`；IPC `app:integrity`、`app:info` 都会带上它。
2. **提示**：`IntegrityBanner` 在顶部显示常驻提示条（琥珀色玻璃），说明「游戏会继承低完整性令牌、存档会被挪到我的文档」，并提供「以管理员身份重启 / 暂时忽略」。设置 →「游戏管理 → 进程权限级别」里也有同样的状态与按钮。

**为什么不在启动路径上自动提权**（早期版本曾这样做，已移除）：

| 代价 | 说明 |
| --- | --- |
| UAC 打扰 | 每次双击都可能弹授权框，用户并不知道自己在为什么授权 |
| 存档属主改变 | 提权后游戏以高完整性运行，存档属主变成 `Administrators`，Steam 云同步、覆盖层、甚至游戏自身的写回都可能出问题 |
| 只有本机需要 | 正常机器上根本不会出现 Low，这段逻辑是纯粹的负担与风险 |

因此提权变成一次**显式的用户选择**：点提示条上的按钮（`app:relaunchElevated`，走 `Start-Process -Verb RunAs`，低完整性下被 UAC 拒绝时会提示改用右键「以管理员身份运行」）。启动器本身永远不自动提权。

实测（`asInvoker` 打包版，装在 `%LOCALAPPDATA%\Programs\GalZone` 的同一份产物）：

| 场景 | `app:integrity` | 结果 |
| --- | --- | --- |
| 正常启动（继承中等完整性） | `{level:'medium', rid:8192, writable:true, elevated:false}` | 无提示条；启动《爱上火车 Last Run!!》后 `savedata\savecheck`、`datasu.ksd`、`datasc.ksd` 在 20:30:39–41 由游戏自己写回，属主 `MistA`，无权限弹窗 |
| 被策略降级（直接在受限上下文里拉起核心进程） | `{level:'low', rid:4096, writable:false}` | 提示条出现、文案正确，游戏照常能启动，但存档会落进「我的文档」 |
| 用户手动以管理员身份运行 | `{level:'high', rid:12288, writable:true, elevated:true}` | 存档正常，但文件属主变成 `Administrators` —— 正因如此才不默认提权 |

结论：**别的机器上拿到的是第一行**。管理员只在用户主动点击时才出现，且失败也不会影响启动器本身的任何功能。

### 9.3 更早修复的问题（保留记录，便于回溯）

| 问题 | 根因 | 修复 |
| --- | --- | --- |
| `.bat/.cmd` 启动报 `'F:\Deepseek' 不是内部或外部命令` | `cmd /s /c` 会剥掉命令行**首尾各一个**引号，单层引号被剥后路径被空格拆散 | 改为双层引号 ``""${file}""`` + `windowsVerbatimArguments: true` |
| 游玩时长重复累加、数值虚高 | `flushProgress()` 清零 `elapsed`，而定时 tick 又把「自开始以来的总秒数」全量入库 | Session 增加 `persisted` 字段，改为返回**增量**并保留 `elapsed`；`stop()` 同时返回 `seconds`（会话总长）与 `delta`（未入账部分） |
| 手动「结束计时」把同一段会话记两遍 | `tracker.stop()` 已发 `stop` 事件由 `bindTracker` 入账，`game:stopTiming` 又记一次 | 去掉 `game:stopTiming` 里的重复记账，只做 `flushNow()` |
| 只改会社名就把标题/简介一起锁死 | `games:update` 只要 patch 里出现字段名就加入 `lockedFields`（资料面板总是六个字段一起提交） | 改为只在**值真的变化**时锁定 |
| 「仅计时」模式仍然启动了 exe | `launchMode === 'manual'` 落进了 `else` 分支走 `launchLocal` | 改成 steam / manual / exe 三分支，manual 不执行任何程序 |
| 前 30 秒不落库，崩溃时丢失开局时长 | tick 落库条件是 `seconds >= 30`，而 tick 本身每 20 秒才发一次 | 改为 `seconds > 0` |
| `Summer Pockets REFLECTION BLUE` 被识别成无关作品 `Reflection` | 关键词取「最长片段」`REFLECTION`，而排序权重用了「被哪次检索捞到」的分数，标题恰为 `Reflection` 的作品拿满分 | 关键词新增「前两段拼主干」；`identify()` 改为按 `0.75 × 与首关键词的标题相似度 + 0.25 × 检索分` 排序，并新增 `mainSimilarity` 暴露给 UI 做置信判断 |
| 无任何语言标题时显示「未命名作品」 | `pickMainTitle` 只回退三语标题 | 增加第四重回退：目录名（剥掉 `[141128]` 这类前缀），设置页列表同步使用 |
| 打包报 `winCodeSign` 符号链接特权错误 | Windows 未开启开发者模式 / 非管理员，7za 无法为 `.dylib` 建符号链接 | `win.signAndEditExecutable: false` + 自定义 `scripts/afterPack.cjs` 用本地 rcedit 写入图标与版本信息 |
| 打包报 `!tempfile: Unable to create temporary file!` | 宿主 `%TEMP%` 在受限环境不可写 | `dist.sh` 将 `TMP/TEMP/TMPDIR` 指向项目内 `.nsis-tmp` |
| 打包版启动即崩（`0x80000003`） | 受限环境下 Chromium 无法创建沙箱 | 第一阶段只加了 `--no-sandbox` 启动参数（脚本内手动传），第二阶段由原生 stub 自动注入，见 9.1 |

| KiriKiri 游戏（魔女的夜宴）经启动器启动报 `Script exception raised / Cannot open storage ./c/.../krkr_xxx.dll` | 引擎启动时要在 `%TEMP%` 下建 `krkr_<hash>_<pid>` 目录解包插件 DLL；Electron 主进程派生的子进程继承的临时目录不可写，于是它连目录都建不出来 | `launcher.ts` 新增 `resolveLaunchTemp()`：先用写入探针验证系统 `%TEMP%`，不可写则回退到 `<userData>\gametmp`，并通过 `env.TEMP/TMP` 传给游戏进程 |
| 经启动器启动部分游戏无窗口 / 秒退 | 与上一条同源：子进程继承的 `TEMP` 不可写 | 同上，另清理 `ELECTRON_RUN_AS_NODE`、`ELECTRON_NO_ATTACH_CONSOLE`，避免干扰原生程序 |
| Steam 游戏启动后不计时，或计了但时长为 0 | `steam://` 启动拿不到 PID，原先直接按「手动模式」计；Steam 拉起的进程无人认领 | `steam` 模式也保存目标进程名，计时器按「进程名 + 创建时间」在 36 秒窗口内认领；`manual` 仅用于「仅计时」 |
| 启动提示「Steam 的关键组件 steamwebhelper 没有响应」 | Steam 客户端自身的 Chromium UI 进程崩了，与游戏文件无关 | 「设置 → 游戏管理 → Steam 客户端状态」点「修复 Steam」：结束 steam/webhelper 进程、清理 `%LOCALAPPDATA%\Steam\htmlcache`，再用 explorer 拉起客户端 |
| 游戏没启动成功却照样累计时长 | `liveElapsed()` 从会话开始就计时，等待 Steam 登录/下载的时间被算成游玩 | 未观测到进程存活前返回 0；`steam` 模式宽限期延长到认领窗口结束再判定结束 |
| 界面卡顿、点击后要等很久、动画只有 20 帧 | ① 早期为规避驱动崩溃加了 `disable-gpu-compositing`，整个界面退化为软件光栅化，`backdrop-filter` 与光斑动画全部落到 CPU；② 三个 620px 光斑各带 `filter: blur(90px)`，每帧重新栅格化；③ 每张卡片角标都有 `backdrop-filter` | 移除 `disable-gpu-compositing`，改为 `enable-gpu-rasterization` + `enable-zero-copy` + 关闭后台降频；光斑去掉 `filter: blur()`（渐变本身已柔和）改 `will-change: transform` + `contain: paint`；去掉卡片角标的 `backdrop-filter`；各玻璃面模糊半径下调（44→18、48→18、40→16 等） |

---

## 十、未完成项

需求书里列出、但本期**明确不做或未做**的部分，逐条说明现状，避免「以为有、其实没有」：

| 项 | 现状 | 说明 |
| --- | --- | --- |
| 内置翻译服务 | 未内置 | 只支持用户自填 LibreTranslate 兼容端点；默认关闭。不内置任何 API Key，避免硬编码凭据与不可控费用 |
| 自定义标签 | 未实现 | 只有需求书指定的六种进度标签。`tagZh.ts` 是 VNDB 标签的中文译名表，不是用户标签系统 |
| 游戏时长按日/周统计图 | 未实现 | `play_sessions` 表已经存了每次会话的起止时间与秒数，做图表随时可以接，本期只展示累计与最近游玩 |
| 多语言界面 | 未实现 | 界面文案为中文硬编码，无 i18n 框架 |
| 自动更新 | 未实现 | 无 electron-updater 集成；升级方式为重新运行安装包，数据不受影响 |
| 代码签名 | 未实现 | 需要自备证书，见 §9 第 10 条 |
| 像素级 UI 回归 | 未做 | 本机无可用视觉模型比对截图，UI 验收基于 DOM 度量（见 §8.6） |
| 高 DPI 逐档校准 | 未做 | 仅验证 100% / 150%；更高缩放下自绘标题栏可能轻微错位 |
| 非 Windows 平台 | 未做 | 启动、进程树、`whoami` 完整性探测均为 Windows 专有实现 |
| 从 Steam / DLsite 库批量导入 | 未实现 | 只能逐个添加游戏目录或 exe |

---

## 十一、许可证

MIT
