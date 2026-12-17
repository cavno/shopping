# Firefox 版采集插件

Chrome 版和 Firefox 版用的是同一份代码（`extension/`），改一次两边都生效。差别只在 `manifest.json`，由构建脚本自动生成：

```bash
node scripts/build-extension.mjs           # 同时生成 Chrome 和 Firefox 两个包
node scripts/build-extension.mjs firefox   # 只生成 Firefox 包
```

产物在 `dist/extension/`：

- `dist/extension/firefox/`：Firefox 用的文件夹
- `dist/extension/purepick-firefox-<版本>.zip`：同样内容的压缩包（签名、上传用）
- `dist/extension/chrome/` 和 `purepick-chrome-<版本>.zip`：Chrome 版（Chrome 也可以继续直接加载 `extension/`）

需要 Node 22 或更新版本，不用装任何依赖。**Firefox 需要 140 或更新版本**（当前 ESR 140 也可以）。

## 后端也要更新一次

Firefox 插件发请求时的来源是 `moz-extension://…`，旧版后端只放行 `chrome-extension://…`，会导致 Firefox 版领不到任务、上传失败。本次已在 `backend/app/main.py` 里放行，**服务器需要按 [DEPLOY_CAVNO.md](DEPLOY_CAVNO.md) 重新部署一次**后 Firefox 版才能连上 cavno.org。

## 安装方式（二选一）

### A. 临时加载（试用，最快）

1. 运行 `node scripts/build-extension.mjs firefox`。
2. Firefox 地址栏打开 `about:debugging#/runtime/this-firefox`。
3. 点“临时载入附加组件…”，选 `dist/extension/firefox/manifest.json`。

缺点：**Firefox 关闭后插件就没了**，每次重开都要再载入一次。插件“浏览器重开后自动续采”的功能在这种方式下用不上。适合先试一下能不能用。

### B. 用 Mozilla 免费签名，长期安装（推荐日常使用）

正式版 Firefox 只允许安装经过 Mozilla 签名的插件。选“不公开（unlisted）”签名：插件不会出现在附加组件商店里，只有你拿到的 `.xpi` 文件能装，签名是自动的，一般几分钟内完成。

一次性准备：

1. 用 Firefox 账号登录 <https://addons.mozilla.org/developers/>，同意开发者协议。
2. 打开 <https://addons.mozilla.org/developers/addon/api/key/>，生成 API 凭据，得到 “JWT issuer” 和 “JWT secret”（只在你自己电脑上用，不要发给别人、不要提交到仓库）。

每次签名：

```bash
node scripts/build-extension.mjs firefox
npx web-ext sign --channel unlisted \
  --source-dir dist/extension/firefox \
  --artifacts-dir dist/extension/signed \
  --api-key "你的 JWT issuer" --api-secret "你的 JWT secret"
```

完成后 `dist/extension/signed/` 里会有一个 `.xpi`。把它拖进 Firefox 窗口，或在 `about:addons` → 右上角齿轮 →“从文件安装附加组件…”里选它。之后 Firefox 重启也会保留。

注意：

- **每次重新签名前要把 `extension/manifest.json` 里的 `version` 调高**（如 0.8.0 → 0.8.1），Mozilla 不接受重复的版本号。装新版 `.xpi` 会直接覆盖旧版，本地已采集的数据会保留（插件 ID 固定为 `purepick@cavno.org`）。
- 自动审核可能提示“innerHTML 不安全”之类的警告，只是警告，不影响签名。
- 也可以不用命令行：在开发者中心“提交新附加组件”→ 选“在您自己的网站上”（即 unlisted），上传 `purepick-firefox-<版本>.zip`，审核通过后下载 `.xpi`。

（如果你用的是 Firefox Developer Edition 或 Nightly，也可以在 `about:config` 把 `xpinstall.signatures.required` 设为 `false`，直接安装未签名的 zip。正式版 Firefox 不支持这个开关。）

## 装好之后

1. 安装时 Firefox 会说明插件会读取网站内容并上传（就是上传到你自己的 PurePick 网站），确认即可。
2. 打开 `about:addons` → PurePick → “权限”，确认京东、淘宝、天猫、小红书、知乎、微博、抖音、亚马逊、eBay 这些网站的访问权限都是打开的。没打开的网站不会被记录。
3. 点工具栏上的 PurePick 图标（如果没看到，点拼图图标把它固定到工具栏），填网站地址和访问令牌，用法和 Chrome 版完全一样，见 [STEP1_采集与标注.md](STEP1_采集与标注.md)。
4. 在 Firefox 里登录京东、淘宝、小红书等网站。Firefox 和 Chrome 的登录状态不共享，需要在 Firefox 里重新登录一次。

同一时间只在一个浏览器里跑自动采集即可，两个浏览器会去领同一个严选任务。

## 和 Chrome 版的差别（开发者看）

| | Chrome | Firefox |
|---|---|---|
| 后台 | `background.service_worker`，`background.js` 里用 `importScripts` 加载 `sites.js` 等 | 没有扩展 Service Worker，用 `background.scripts` 按顺序列出 `sites.js, relevance.js, intl.js, background.js`（事件页） |
| 插件 ID | 不需要 | `browser_specific_settings.gecko.id = purepick@cavno.org` |
| 数据说明 | 无 | `data_collection_permissions.required = ["websiteContent"]`（Firefox 140 起要求） |
| 页面数据 | 直接可用 | 内容脚本收到的页面对象带安全包装，`bridge.js` 先 `structuredClone` 一份 |
| 后端跨域 | `chrome-extension://` | `moz-extension://`（后端已放行） |

`extension/tests/resume.test.js` 里有一项会按 Firefox 清单的方式加载后台脚本并跑一遍中断续采。`extension/tests/firefox_smoke.py` 会在真实的无头 Firefox 里装上插件，打开一个模拟的京东商品页，检查评论被记录、后台能连上后端（需要 Firefox、geckodriver 和 `pip install selenium fastapi uvicorn`，用法见文件开头）。
