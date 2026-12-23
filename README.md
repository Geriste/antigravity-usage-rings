# Antigravity Dual Quota Rings

**English** | [简体中文](#zh-cn)

<a id="english"></a>
## English

> **Real-time Weekly & 5-Hour quota ring indicators in Google Antigravity's composer toolbar — zero install-directory modifications.**

Antigravity Dual Quota Rings is an unofficial community plugin for Google Antigravity. It displays two native-styled progress rings for the quota pool that serves the currently selected model: **Weekly** remaining quota and **5-Hour** remaining quota. Hover a ring to see remaining/used percentages, local reset time and a live countdown.

> This project is not affiliated with or endorsed by Google. It depends on Antigravity's local Language Server RPC, a loopback CDP endpoint and Antigravity-specific DOM hooks; a future Antigravity update may require compatibility changes. The plugin only reads and displays quota data and cannot grant or reset quota.

### Highlights

- **Two real quota indicators** — Weekly and 5-Hour rings rendered inside `.agy-composer-footer`, alongside the model selector. Labels collapse automatically at narrow footer widths.
- **Same data source as native View Usage** — the sidecar calls the local `RetrieveUserQuotaSummary` Language Server RPC using the Antigravity process environment, rather than estimating usage from tokens or scraping the usage panel.
- **Dynamic model-pool mapping** — parses quota groups and their model lists, strips effort suffixes from the selected model label, and maps the active model to its pool (for example Gemini versus Claude/GPT groups).
- **Native-style SVG rings** — reuses the right-side context ring's geometry (`viewBox="0 0 16 16"`, `r=6`, `stroke-width="2"`, rounded caps, rotated −90°) and animates `stroke-dashoffset` from the remaining fraction.
- **Threshold colors** — healthy rings use a Gemini blue/violet gradient, moderate remaining quota turns amber, low remaining quota turns red, and disabled/unavailable buckets use a muted native-like state.
- **Informative hover tooltip** — remaining and used percentages, local-time reset label, day/hour/minute countdown, weekly-exhausted explanation for a disabled 5-hour bucket, and a stale-data warning.
- **Efficient refresh** — foreground/background polling, request coalescing, in-flight deduplication, local-only stale-cache fallback, focus/visibility/online/route refresh, click-to-refresh, completion-triggered refresh and reset-time detection.
- **Zero install-directory edits and clean teardown** — injected DOM, styles, timers, observers and event listeners are removed when the sidecar shuts down or the client unmounts.

### Preview

> Screenshot placeholder: add a real capture at `docs/assets/quota-rings.png` showing the composer toolbar with the Weekly and 5-Hour rings and an open tooltip.
>
> 截图占位：请将显示双圆环与悬停提示的真实截图保存为 `docs/assets/quota-rings.png`。

<!-- Suggested embed after adding the asset:
![Weekly and 5-Hour quota rings in the composer toolbar](docs/assets/quota-rings.png)
-->

### How it works

```mermaid
flowchart LR
    A[Antigravity Hub DOM] <-- DOM and events --> B[client-bundle.js]
    B -- __aqrRequestQuota --> C[Node 24 sidecar main.mjs]
    C --> D[QuotaFetcher]
    D -- POST local LS RPC --> E[RetrieveUserQuotaSummary]
    E --> F[parseQuotaSummary in quota-core.mjs]
    F --> G[Runtime.evaluate __aqrApplyQuota]
    G --> B
    C --> H[Page.addScriptToEvaluateOnNewDocument]
    H --> B
    C --> I[runtime-status.json]
```

#### 1. Zero-intrusion mounting

- `sidecars/quota_injector/sidecar.json` starts `main.mjs` with Node.js 24. Only Node built-ins are used; there are no npm dependencies.
- The sidecar polls `http://127.0.0.1:<cdpPort>/json` (default port `9229`). `isAntigravityHubTarget()` accepts only `page` targets from `localhost`, `127.0.0.1` or `antigravity:`, excluding DevTools, extensions, `about:` and `data:` pages. The configured CDP host is forced to `127.0.0.1`.
- Each target gets a CDP WebSocket session. The sidecar registers the config plus bundle through `Page.addScriptToEvaluateOnNewDocument` and runs it with `Runtime.evaluate`, so reloads recover automatically.
- `Runtime.addBinding("__aqrRequestQuota")` provides the read-only front-end request channel. The client calls it with `{ force: true | false }`; it never receives credentials or the Language Server address.
- On `SIGINT`/`SIGTERM`, each session removes its preload script and calls `window.__aqrUnmount()`. The client clears timers/observers, removes its listeners, tooltip, style element and all `[data-aqr-root]` nodes, then deletes its globals.

#### 2. Real quota data path

The sidecar inherits `ANTIGRAVITY_LS_ADDRESS` and `ANTIGRAVITY_CSRF_TOKEN` from the Antigravity process environment and sends:

```http
POST http://${ANTIGRAVITY_LS_ADDRESS}/exa.language_server_pb.LanguageServerService/RetrieveUserQuotaSummary
Content-Type: application/json
x-codeium-csrf-token: ${ANTIGRAVITY_CSRF_TOKEN}   # only when available

{}
```

The raw response is normalized in memory by `parseQuotaSummary()`; neither the raw response nor any credential is written to disk or exposed to the page. Only the normalized pool data is pushed to the client through `window.__aqrApplyQuota(payload)`.

| RPC field | Normalized use | UI effect |
| --- | --- | --- |
| `response.groups[].displayName`, `description` | Pool identity and model names | Selects the pool for the current model button |
| `buckets[].window === "weekly"` | `group.weekly` | Weekly ring and tooltip |
| `buckets[].window === "5h"` | `group.fiveHour` | 5-Hour ring and tooltip |
| `buckets[].remainingFraction` | Clamped to `[0, 1]` or `null` | `stroke-dashoffset = C × (1 − fraction)` |
| `buckets[].disabled` | Boolean | Muted disabled ring; explains weekly exhaustion |
| `buckets[].resetTime` | Trimmed ISO string or `null` | Local reset time and countdown |
| `fetchedAt`, `stale` | Normalized metadata | Tooltip stale-data note when fallback is active |

`QuotaFetcher` coalesces non-forced requests for 2 seconds after a successful fetch, deduplicates concurrent calls with an in-flight promise, times out an RPC attempt after 8 seconds, and on HTTP/network failure returns the last good snapshot with `stale: true` and the error string. If no good snapshot exists it returns an empty stale snapshot. The cache lives only in sidecar memory.

#### 3. Pool matching and ring math

- `extractGroupModels()` reads the comma-separated model list after the colon in each group description.
- `normalizeModelLabel()` strips trailing effort suffixes such as `Low`, `Medium`, `High`, `XHigh`, `Minimal`, `Max` or `低/中/高/极高`.
- `matchQuotaGroup()` first looks for exact/substring model-name matches, then matches significant tokens against the group display name/description, and finally falls back to the first group. A single available group is used directly. If Antigravity renames models or changes group descriptions, the fallback can select the wrong pool until the matching rules are updated.
- The ring is an SVG with `viewBox="0 0 16 16"`, a `14×14px` class-driven box, two circles at `(8, 8)` with `r="6"` and `stroke-width="2"`, round line caps, and a `−90°` rotation. The track uses `currentColor` at 25% opacity. The progress circle's circumference is `2π × 6 ≈ 37.6991`; `stroke-dashoffset` is animated over 280 ms and stroke color over 240 ms.

| Remaining fraction | Progress stroke |
| --- | --- |
| `> 0.50` | Gemini gradient `#4285F4 → #7B61FF → #C084FC` |
| `0.20 < fraction ≤ 0.50` | Amber `#F59E0B` |
| `0 < fraction ≤ 0.20` | Red `#EA4335` |
| `0` | No visible progress arc (`stroke-dashoffset` equals the full circumference) |
| `null`, `disabled`, or unavailable | `currentColor`; disabled item at reduced opacity |

The two indicators are appended to the footer's first (left) child group and re-mounted if Antigravity recreates the composer footer. A tooltip is positioned above the hovered indicator, clamped to the viewport, and flips below if there is not enough room. Tooltip and visible labels are currently Simplified Chinese (`周额度`, `五小时`, etc.).

#### 4. Refresh and lifecycle

- Default `config.json`: `cdpPort: 9229`, `targetPollIntervalMs: 2500`, `pollIntervalMs: 60000` while the document is visible, `backgroundPollIntervalMs: 180000` while hidden. `main.mjs` enforces minimums of 1000 ms, 15000 ms and 30000 ms respectively for the three intervals.
- The client requests quota on mount, window focus, visibility changes, browser `online`, `popstate` (after a 300 ms delay), and when either indicator is clicked. Clicking sends `force: true` and bypasses the 2-second coalescing window.
- When a generation finishes (the composer's stop/停止/取消 button disappears), the client requests fresh quota after 1.5 seconds.
- A 15-second client timer refreshes an open tooltip countdown and, once a bucket's `resetTime + 2s` has passed, sends one forced refresh for that bucket/reset pair.
- Footer mutations refresh the active model label and generation state. A lightweight body observer remounts the indicators if the footer is rebuilt during view changes.
- The sidecar writes operational status to `runtime-status.json` in the plugin directory. It contains state, CDP endpoint, attached target count, last quota timestamp and error text as applicable; it is a local runtime artifact and is ignored by Git.

### Requirements

- Windows Antigravity setup with Node.js **24** available as `node` on `PATH`.
- Antigravity launched with loopback CDP enabled, normally `--remote-debugging-port=9229 --remote-debugging-address=127.0.0.1`.
- Plugin installed under `%USERPROFILE%\.gemini\config\plugins\antigravity-quota-rings`.
- PowerShell for the optional `scripts/manage.ps1` helper. No build step or third-party packages are needed at runtime.

### Installation

1. Copy this repository's contents into the Antigravity user plugin directory:

   ```powershell
   $dest = Join-Path $env:USERPROFILE '.gemini\config\plugins\antigravity-quota-rings'
   New-Item -ItemType Directory -Force -Path $dest | Out-Null
   Copy-Item -Path .\* -Destination $dest -Recurse -Force
   ```

2. Make sure Antigravity starts with `--remote-debugging-port=9229 --remote-debugging-address=127.0.0.1` (or your chosen port, matching `config.json`). Add the arguments to the Antigravity desktop/Start Menu shortcut, or install the companion [`antigravity-effort-slider`](https://github.com/Geriste/antigravity-effort-slider), whose `install` / `repair-shortcuts` actions manage them.
3. Restart Antigravity and enable **Antigravity Dual Quota Rings** in the Plugins UI. The sidecar should report `running` in `runtime-status.json`; the two indicators appear in the composer toolbar. Hover either ring for details; click to force a refresh.

There is no separate installer action in this plugin's `manage.ps1`; the steps above are the complete installation.

### Managing the plugin

`scripts/manage.ps1` supports three actions:

```powershell
# Show plugin path, configured CDP endpoint and runtime-status.json (if present)
powershell -NoProfile -ExecutionPolicy Bypass -File .\scripts\manage.ps1 -Action status

# Change only this plugin's config.json port (1-65535)
powershell -NoProfile -ExecutionPolicy Bypass -File .\scripts\manage.ps1 -Action set-port -Port 9333

# Best-effort live DOM unmount; does not delete the plugin directory
powershell -NoProfile -ExecutionPolicy Bypass -File .\scripts\manage.ps1 -Action uninstall
```

Important behavior:

- `set-port` edits only this plugin's `config.json`. It does not update shortcuts or the companion effort-slider config. To use a new shared port, also run `antigravity-effort-slider`'s `set-port` (which updates its config and shortcuts) or update the Antigravity launch arguments yourself, then restart Antigravity and both plugins.
- `uninstall` connects to CDP targets whose URL matches `http://127.0.0.1:<port>/...` and calls `window.__aqrUnmount()`, then prints how to finish removal. It is best-effort and does not remove files or stop the sidecar by itself.

### Uninstall

1. Disable or remove **Antigravity Dual Quota Rings** in Antigravity's Plugins/Customizations UI. This lets the sidecar receive shutdown and cleanly unmount all attached targets.
2. Optionally run `manage.ps1 -Action uninstall` for an additional best-effort live unmount.
3. Delete `%USERPROFILE%\.gemini\config\plugins\antigravity-quota-rings`.
4. This plugin never edits shortcuts. If the CDP flags were added only for it, remove `--remote-debugging-port=...` and `--remote-debugging-address=...` from the shortcut or restore your shortcut backup. If the companion effort-slider installed them, its `uninstall` action can restore the shortcut and remove its own directory; keep the quota directory if you want this plugin to remain.

### FAQ and troubleshooting

**No rings appear.** Confirm the plugin is enabled, `node` resolves to Node.js 24 for Antigravity's environment, and Antigravity is actually listening on the configured loopback port. Check `runtime-status.json`; `waiting_cdp` means `/json` was unreachable, while `running` with zero attached targets usually means the Hub URL did not match. Antigravity DOM changes can also move `.agy-composer-footer`.

**The rings are gray or show no progress.** A disabled 5-hour bucket is expected when weekly quota is exhausted; hover it for the explanation. Missing normalized data also renders a muted ring. If the tooltip says data may be stale, the last RPC attempt failed and the sidecar is serving its in-memory last good snapshot.

**The tooltip reports a different pool than expected.** Matching is heuristic and depends on the model label on the footer button plus the `description` model list returned by the RPC. Update `quota-core.mjs` and the mirrored helpers in `client-bundle.js` if Antigravity changes naming. Until then, the first group is the fallback.

**Antigravity updated and something broke.** The plugin does not modify Antigravity's install directory, so application updates will not overwrite plugin files, but they can change `.agy-composer-footer`, model button text, RPC names or response fields. Shortcut flags may also be dropped by other tools; restore them with the companion plugin's `repair-shortcuts` or manually. The display is strictly read-only and cannot restore lost quota.

### Security and privacy

- **Local data path.** CDP is contacted only on loopback. The quota RPC uses the Language Server address supplied to the sidecar by Antigravity in `ANTIGRAVITY_LS_ADDRESS`; there is no telemetry, analytics, external update service or third-party network request.
- **Credential handling.** `ANTIGRAVITY_CSRF_TOKEN` is read from the inherited process environment and, when present, sent only as the `x-codeium-csrf-token` header to the local RPC. It is never written to `runtime-status.json`, sent to the renderer, logged by the plugin, or persisted. The front-end receives normalized quota groups, remaining fractions, disabled flags and reset timestamps only.
- **Local status file.** `runtime-status.json` contains operational metadata such as state, endpoint, attached target count, last quota time and error text. `backups/`, `user-settings.json`, `runtime-status.json` and `*.bak` are ignored by Git and must not be published.
- **CDP is privileged.** A loopback debugging port lets local processes control Antigravity's renderer. Do not bind it to a LAN interface or run untrusted local software with access to it. The sidecar itself only attaches to Antigravity Hub page targets and injects this display plugin.
- **Private host dependencies.** The plugin depends on internal RPC names/fields, Antigravity CSS classes/test IDs and React-style DOM behavior. These are not stable public contracts and may change without notice.
- **Read-only display.** The plugin never edits quota, sends prompts, reads conversation content or writes to Antigravity's install directory. The front end persists no data; runtime files are written by the sidecar beside the plugin.

### Repository layout

```text
antigravity-quota-rings/
├── plugin.json                         # Antigravity plugin manifest
├── config.json                         # CDP port and polling intervals
├── LICENSE                             # MIT license
├── README.md
├── scripts/
│   └── manage.ps1                      # status / set-port / best-effort uninstall helper
├── sidecars/
│   └── quota_injector/
│       ├── sidecar.json                # Node sidecar launch descriptor
│       ├── main.mjs                    # CDP sessions, RPC fetcher, stale cache, teardown
│       ├── quota-core.mjs              # Pure parsing, pool matching, ring math, time formatting
│       └── client-bundle.js            # DOM mounting, SVG rings, tooltip and refresh triggers
├── skills/
│   └── quota-rings/
│       └── SKILL.md                    # Antigravity built-in management skill
└── tests/
    └── quota-core.test.mjs             # Node 24 native unit tests
```

Run the pure-logic tests with Node.js 24:

```powershell
node --test .\tests\quota-core.test.mjs
```

The suite covers remaining-fraction normalization, dash-offset math, Chinese/English effort-suffix stripping, response parsing, dynamic Gemini/Claude pool mapping, model-list extraction, countdown formatting and local reset-time formatting.

### License

MIT — see [LICENSE](LICENSE).

---

<a id="zh-cn"></a>
## 简体中文

> **在 Google Antigravity 聊天输入框底部工具栏中实时显示周额度与五小时额度的双圆环指示器——零修改安装目录。**

Antigravity Dual Quota Rings 是面向 Google Antigravity 的非官方社区插件。它针对当前所选模型所属的额度池显示两枚原生风格进度圆环：**周剩余额度**与**五小时剩余额度**。悬停圆环可查看剩余/已用百分比、本机时区重置时间与实时倒计时。

> 本项目与 Google 无关联，也未获其认可。它依赖 Antigravity 本地 Language Server RPC、本机回环 CDP 以及特定 DOM 钩子，后续 Antigravity 更新可能需要适配。插件只读取并展示额度，无法赠送、修改或重置额度。

### 功能亮点

- **双真实额度指示**：在 `.agy-composer-footer` 内、模型选择按钮旁显示「周额度」「五小时」两枚圆环；底部空间较窄时自动收起文字标签。
- **与原生 View Usage 同源**：Sidecar 使用 Antigravity 进程环境调用本地 `RetrieveUserQuotaSummary` RPC，不靠估算 Token 或抓取用量页面。
- **动态额度池映射**：解析返回的额度组及模型列表，剥离当前模型标签上的思考强度后缀，把模型匹配到对应额度池（如 Gemini 与 Claude/GPT 分组）。
- **原生规格 SVG 圆环**：复用右侧原生上下文圆环的规格（`viewBox="0 0 16 16"`、`r=6`、`stroke-width="2"`、圆头线帽、逆时针旋转 90°），用剩余比例驱动 `stroke-dashoffset` 动画。
- **按剩余比例变色**：健康时使用 Gemini 蓝紫渐变，中等余量转琥珀黄，低余量转红色；禁用或数据缺失时进入低透明度原生风格状态。
- **信息完整的悬停 Tooltip**：显示剩余/已用百分比、本机时区重置时间、天/小时/分钟倒计时；五小时额度因周额度耗尽被禁用时给出明确说明；缓存回退时提示数据可能过期。
- **高效刷新**：前台/后台轮询、2 秒合并、并发去重、仅内存的过期缓存回退，以及聚焦、可见性、联网、路由、点击、回复完成、重置时间到达等事件触发。
- **零修改安装目录、可清理**：Sidecar 退出或客户端卸载时清除注入的 DOM、样式、定时器、观察器与事件监听。

### 效果预览

> 截图占位：请将输入框底部显示周额度/五小时双圆环并打开悬停提示的真实截图保存为 `docs/assets/quota-rings.png`。

### 工作原理

```mermaid
flowchart LR
    A[Antigravity Hub DOM] <-- DOM 与事件 --> B[client-bundle.js]
    B -- __aqrRequestQuota --> C[Node 24 Sidecar main.mjs]
    C --> D[QuotaFetcher]
    D -- POST 本地 LS RPC --> E[RetrieveUserQuotaSummary]
    E --> F[quota-core.mjs parseQuotaSummary]
    F --> G[Runtime.evaluate __aqrApplyQuota]
    G --> B
    C --> H[Page.addScriptToEvaluateOnNewDocument]
    H --> B
    C --> I[runtime-status.json]
```

#### 1. 零侵入挂载

- `sidecars/quota_injector/sidecar.json` 用 Node.js 24 启动 `main.mjs`，只使用内置模块，无 npm 依赖。
- Sidecar 轮询 `http://127.0.0.1:<cdpPort>/json`（默认 `9229`）。`isAntigravityHubTarget()` 只接受 `localhost`、`127.0.0.1` 或 `antigravity:` 下的 `page` 目标，排除 DevTools、扩展、`about:`、`data:`；CDP 主机固定为 `127.0.0.1`。
- 每个目标建立独立 CDP WebSocket 会话。通过 `Page.addScriptToEvaluateOnNewDocument` 注册配置与客户端 bundle，并用 `Runtime.evaluate` 立即执行，因此页面重载后自动恢复。
- `Runtime.addBinding("__aqrRequestQuota")` 是前端唯一的请求通道，只接受 `{ force: true|false }`；前端不接触凭证或 Language Server 地址。
- 收到 `SIGINT`/`SIGTERM` 时，各会话移除预加载脚本并调用 `window.__aqrUnmount()`。客户端清除定时器与观察器、移除监听器、Tooltip、样式和所有 `[data-aqr-root]` 节点，并删除自身全局变量。

#### 2. 真实额度数据通路

Sidecar 直接继承 Antigravity 进程环境中的 `ANTIGRAVITY_LS_ADDRESS` 与 `ANTIGRAVITY_CSRF_TOKEN`，发送：

```http
POST http://${ANTIGRAVITY_LS_ADDRESS}/exa.language_server_pb.LanguageServerService/RetrieveUserQuotaSummary
Content-Type: application/json
x-codeium-csrf-token: ${ANTIGRAVITY_CSRF_TOKEN}   # 仅在存在时携带

{}
```

原始响应只在 Sidecar 内存中由 `parseQuotaSummary()` 规范化；原始响应与任何凭证都不落盘、不发送给页面。前端通过 `window.__aqrApplyQuota(payload)` 只收到规范化后的额度池数据。

| RPC 字段 | 规范化用途 | 界面效果 |
| --- | --- | --- |
| `response.groups[].displayName`、`description` | 额度池标识与模型列表 | 匹配当前模型按钮所属额度池 |
| `buckets[].window === "weekly"` | `group.weekly` | 周额度圆环与 Tooltip |
| `buckets[].window === "5h"` | `group.fiveHour` | 五小时圆环与 Tooltip |
| `buckets[].remainingFraction` | 限制在 `[0, 1]` 或 `null` | `stroke-dashoffset = C × (1 − 比例)` |
| `buckets[].disabled` | 布尔值 | 低透明度禁用圆环并解释周额度耗尽 |
| `buckets[].resetTime` | ISO 字符串或 `null` | 本机时区重置时间与倒计时 |
| `fetchedAt`、`stale` | 元数据 | 回退时在 Tooltip 显示过期提醒 |

`QuotaFetcher` 在成功获取后对非强制请求合并 2 秒；并发请求复用同一个 in-flight Promise；单次 RPC 8 秒超时；HTTP/网络异常时返回上一次成功快照并标记 `stale: true` 与错误原因；若从未成功则返回空分组快照。缓存只存在于 Sidecar 内存。

#### 3. 额度池匹配与圆环计算

- `extractGroupModels()` 解析各组描述中冒号后的逗号分隔模型名。
- `normalizeModelLabel()` 去掉模型标签末尾的 `Low`、`Medium`、`High`、`XHigh`、`Minimal`、`Max` 或 `低/中/高/极高` 等档位后缀。
- `matchQuotaGroup()` 先匹配模型名的精确/包含关系，再用模型标签关键词匹配分组名称/描述，最后回退到第一个分组；只有一个分组时直接使用。若 Antigravity 修改模型名或分组描述，回退可能暂时显示错误额度池，需要更新匹配规则。
- 圆环为 SVG：`viewBox="0 0 16 16"`、`14×14px`、两枚圆心 `(8, 8)`、半径 `r=6`、线宽 `stroke-width=2`、圆头线帽并旋转 `−90°`。轨道使用 `currentColor` 的 25% 透明度。进度圆周长 `2π × 6 ≈ 37.6991`，`stroke-dashoffset` 过渡 280 ms，颜色过渡 240 ms。

| 剩余比例 | 进度条颜色 |
| --- | --- |
| `> 0.50` | Gemini 渐变 `#4285F4 → #7B61FF → #C084FC` |
| `0.20 < 比例 ≤ 0.50` | 琥珀黄 `#F59E0B` |
| `0 < 比例 ≤ 0.20` | 红色 `#EA4335` |
| `0` | 不显示进度弧（偏移等于整圈周长） |
| `null`、`disabled` 或数据不可用 | `currentColor`，禁用/不可用项降低透明度 |

两枚指示器追加在 footer 左侧第一个子容器的末尾；若 Antigravity 重建输入区 footer，会自动重新挂载。Tooltip 默认在悬停项上方并限制在视口内，上方空间不足时翻到下方。当前可见标签与 Tooltip 为简体中文（`周额度`、`五小时`等）。

#### 4. 刷新与生命周期

- 默认 `config.json`：`cdpPort: 9229`、`targetPollIntervalMs: 2500`、前台 `pollIntervalMs: 60000`、后台 `backgroundPollIntervalMs: 180000`。`main.mjs` 对三者分别强制最低 1000 / 15000 / 30000 ms。
- 客户端在挂载、窗口聚焦、可见性变化、浏览器 `online`、`popstate`（延迟 300 ms）以及点击任一指示器时请求额度。点击发送 `force: true`，跳过 2 秒合并窗口。
- 检测到生成完成（footer 中的停止/stop/取消按钮消失）后 1.5 秒请求一次新数据。
- 每 15 秒刷新打开中的 Tooltip 倒计时；某额度的 `resetTime + 2s` 已过时，对该 `bucketId/resetTime` 只触发一次强制刷新。
- footer 变化时刷新当前模型标签与生成状态；轻量 body 观察器在视图切换导致 footer 重建时补挂圆环。
- Sidecar 将运行状态写入插件目录的 `runtime-status.json`，可能包含状态、CDP 地址、已附加目标数、最近额度时间与错误文本；它属于本机运行产物，已被 Git 忽略。

### 环境要求

- Windows 上的 Antigravity 环境，`PATH` 中的 `node` 为 Node.js **24**。
- Antigravity 开启本机回环 CDP，通常为 `--remote-debugging-port=9229 --remote-debugging-address=127.0.0.1`。
- 插件位于 `%USERPROFILE%\.gemini\config\plugins\antigravity-quota-rings`。
- 可选管理脚本 `scripts/manage.ps1` 需要 PowerShell；运行时无需构建，也无第三方依赖。

### 安装与启用

1. 将仓库内容复制到 Antigravity 用户插件目录：

   ```powershell
   $dest = Join-Path $env:USERPROFILE '.gemini\config\plugins\antigravity-quota-rings'
   New-Item -ItemType Directory -Force -Path $dest | Out-Null
   Copy-Item -Path .\* -Destination $dest -Recurse -Force
   ```

2. 确保 Antigravity 启动参数含 `--remote-debugging-port=9229 --remote-debugging-address=127.0.0.1`（或自定义端口，并与 `config.json` 一致）。可将参数追加到桌面/开始菜单快捷方式；也可安装配套的 [`antigravity-effort-slider`](https://github.com/Geriste/antigravity-effort-slider)，用它的 `install` / `repair-shortcuts` 自动维护。
3. 重启 Antigravity，在 Plugins 界面启用 **Antigravity Dual Quota Rings**。Sidecar 应在 `runtime-status.json` 中报告 `running`，输入框底部出现两枚指示器。悬停查看详情，点击强制刷新。

本插件的 `manage.ps1` 没有单独的安装动作，以上步骤即完整安装流程。

### 常用管理命令

`scripts/manage.ps1` 只有三个动作：

```powershell
# 查看插件路径、配置的 CDP 地址与 runtime-status.json（若存在）
powershell -NoProfile -ExecutionPolicy Bypass -File .\scripts\manage.ps1 -Action status

# 只修改本插件 config.json 的端口（1-65535）
powershell -NoProfile -ExecutionPolicy Bypass -File .\scripts\manage.ps1 -Action set-port -Port 9333

# 尽力卸载当前页面中的 DOM；不会删除插件目录
powershell -NoProfile -ExecutionPolicy Bypass -File .\scripts\manage.ps1 -Action uninstall
```

重要说明：

- `set-port` 只修改本插件的 `config.json`，不会改快捷方式或 effort-slider 的配置。若共用新端口，还应运行 `antigravity-effort-slider` 的 `set-port`（它会同步配置与快捷方式），或手动修改 Antigravity 启动参数，然后重启 Antigravity 和两个插件。
- `uninstall` 只对 URL 匹配 `http://127.0.0.1:<端口>/...` 的 CDP 页面调用 `window.__aqrUnmount()`，随后打印完成卸载的提示。它是尽力而为的在线清理，不会自行删除目录或停止 Sidecar。

### 卸载

1. 先在 Antigravity 的 Plugins/Customizations 界面禁用或移除 **Antigravity Dual Quota Rings**，让 Sidecar 收到退出信号并清理所有已附加页面。
2. 可选：运行 `manage.ps1 -Action uninstall` 再做一次尽力而为的在线清理。
3. 删除 `%USERPROFILE%\.gemini\config\plugins\antigravity-quota-rings`。
4. 本插件从不修改快捷方式。如果 CDP 参数只为它添加，请从快捷方式移除 `--remote-debugging-port=...` 与 `--remote-debugging-address=...`，或还原自己的快捷方式备份。若参数由配套 effort-slider 安装，可运行后者的 `uninstall` 还原快捷方式并删除其目录；想保留本插件时不要删除本插件目录。

### 常见问题

**没有出现圆环。** 确认插件已启用、Antigravity 环境中 `node` 指向 Node.js 24，且确实监听配置的回环端口。查看 `runtime-status.json`：`waiting_cdp` 表示 `/json` 不可达；`running` 但附加目标为 0 通常是 Hub URL 未匹配；Antigravity 更新改变 `.agy-composer-footer` 也会导致找不到挂载点。

**圆环灰色或不显示进度。** 周额度耗尽时五小时额度被标记 `disabled`，会显示低透明度禁用态，悬停可看到说明。数据缺失也使用低透明度样式。Tooltip 提示数据可能过期，说明最近一次 RPC 失败且 Sidecar 正在使用内存中的上次成功快照。

**显示的额度池不对。** 匹配依赖 footer 模型按钮文字与 RPC 返回的 `description` 模型列表，属于启发式规则；若模型改名或分组描述变化，可能回退到第一个分组。需要同步调整 `quota-core.mjs` 与 `client-bundle.js` 中的镜像逻辑。

**Antigravity 更新后失效。** 插件不修改应用安装目录，因此更新不会覆盖插件文件，但可能改变 `.agy-composer-footer`、模型按钮文字、RPC 名称或响应字段；代理工具也可能重写快捷方式导致调试参数丢失，可用配套插件的 `repair-shortcuts` 或手动补回。显示始终只读，无法恢复已消耗额度。

### 安全与隐私

- **本机数据通路**：CDP 仅访问回环地址。额度 RPC 使用 Antigravity 通过 `ANTIGRAVITY_LS_ADDRESS` 传给 Sidecar 的 Language Server 地址；无遥测、统计、外部更新服务或第三方网络请求。
- **凭证处理**：`ANTIGRAVITY_CSRF_TOKEN` 从继承的进程环境读取，仅在存在时作为 `x-codeium-csrf-token` 发往本地 RPC；不写入 `runtime-status.json`，不发送给渲染器，不由插件记录日志，也不持久化。前端只收到规范化额度组、剩余比例、禁用标记和重置时间。
- **本机状态文件**：`runtime-status.json` 只含运行元数据，如状态、端点、附加目标数、最近额度时间与错误文本。`backups/`、`user-settings.json`、`runtime-status.json`、`*.bak` 均被 Git 忽略，不应发布。
- **CDP 权限较高**：能访问本机调试端口的进程可以控制 Antigravity 渲染器。不要绑定到局域网，也不要在同一桌面运行不可信的本机程序。Sidecar 只附加 Antigravity Hub 页面并注入本显示插件。
- **依赖宿主私有实现**：内部 RPC 名称/字段、Antigravity CSS 类名/testid 与 React 风格 DOM 行为都不是稳定公开契约，可能随时变化。
- **只读展示**：插件不修改额度、不发送提示词、不读取对话内容、不写入 Antigravity 安装目录；界面侧不持久化任何数据，运行文件由 Sidecar 写在插件目录旁。

### 目录结构

```text
antigravity-quota-rings/
├── plugin.json                         # Antigravity 插件清单
├── config.json                         # CDP 端口与轮询间隔
├── LICENSE                             # MIT 许可证
├── README.md
├── scripts/
│   └── manage.ps1                      # status / set-port / 尽力在线清理
├── sidecars/
│   └── quota_injector/
│       ├── sidecar.json                # Node Sidecar 启动描述
│       ├── main.mjs                    # CDP 会话、RPC 获取、过期缓存、退出清理
│       ├── quota-core.mjs              # 纯逻辑：解析、池匹配、圆环数学、时间格式化
│       └── client-bundle.js            # DOM 挂载、SVG 圆环、Tooltip 与刷新触发
├── skills/
│   └── quota-rings/
│       └── SKILL.md                    # Antigravity 内置管理技能
└── tests/
    └── quota-core.test.mjs             # Node 24 原生单元测试
```

使用 Node.js 24 运行纯逻辑测试：

```powershell
node --test .\tests\quota-core.test.mjs
```

测试覆盖剩余比例规范化、`stroke-dashoffset` 计算、中英文思考强度后缀剥离、响应解析、Gemini/Claude 额度池动态匹配、模型列表提取、倒计时与本机时区重置时间格式化。

### 开源许可

MIT，详见 [LICENSE](LICENSE)。
