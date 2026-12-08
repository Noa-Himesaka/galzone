# `src/renderer/public/fonts/`

界面使用的字体文件放在这里，构建时会被原样拷进 `out/renderer/fonts/`。
**这些 `.ttf` 不随仓库分发**（见根目录 `.gitignore`），请自行放入。

## 需要的文件

`src/renderer/src/styles/fonts.css` 用 `@font-face` 声明了一个名为 `PingFang` 的字族
（以及单独的 `PingFang Heavy`），按下面的文件名和字重映射：

| 文件名 | `font-weight` | 用途 |
| --- | --- | --- |
| `PingFang ExtraLight_0.ttf` | 200 | 极小号辅助文字 |
| `PingFang Light_0.ttf` | 300 | 次要说明 |
| `PingFang Regular_0.ttf` | 400 | 正文 |
| `PingFang Medium_0.ttf` | 500 | 卡片标题 |
| `PingFang Bold_0.ttf` | 700 | 强调 |
| `PingFang Heavy_0.ttf` | 900 | 作品名（主界面 / 资料面板） |

## 为什么默认不带

苹方（PingFang SC）是 Apple 的专有字体，随 macOS 授权，不含再分发许可，
放进公开仓库不属于合理使用范围。

## 替代方案

`@font-face` 里的 `font-family` 只是本地别名，**换成任何字体都不需要改代码**，
只要文件名和上面的表一致即可。推荐可自由再分发的开源中文字体：

- **思源黑体 / Noto Sans SC**（SIL OFL 1.1）—— 与苹方的骨架最接近，且提供
  200 / 300 / 400 / 500 / 700 / 900 六档字重，能一一对应。

把下载到的 `NotoSansSC-*.otf|ttf` 按下表改名即可：

```
NotoSansSC-ExtraLight.ttf → PingFang ExtraLight_0.ttf
NotoSansSC-Light.ttf      → PingFang Light_0.ttf
NotoSansSC-Regular.ttf    → PingFang Regular_0.ttf
NotoSansSC-Medium.ttf     → PingFang Medium_0.ttf
NotoSansSC-Bold.ttf       → PingFang Bold_0.ttf
NotoSansSC-Black.ttf      → PingFang Heavy_0.ttf
```

字体缺失时不会报错：`global.css` 的字体栈会回退到 `Microsoft YaHei`，
界面仍可用，只是字重层次和字面比例会与参考图有差异。

## 体积提示

完整一字重的中文 ttf 约 10MB，六个字重约 60MB。
如果只是本地开发，可以把 `fonts.css` 里用不到的 `@font-face` 注释掉；
如果要发布带字体的安装包，建议改用 `woff2` 子集（约 1–2MB/字重）。
