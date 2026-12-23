# antigravity-quota-rings

**Antigravity 双额度实时显示插件 · Real-time dual quota rings for Google Antigravity**

在 Google Antigravity 聊天输入框底部工具栏原生显示当前模型所属额度池的**周剩余额度**与**五小时剩余额度**双圆环指示器。不修改安装目录，不上传任何账号凭据。

Real-time **Weekly** and **5-Hour** quota ring indicators for the selected model pool, rendered natively in Google Antigravity's composer toolbar. Zero install-directory modifications. Zero credential exfiltration.

`v1.0.0` · `Windows / PowerShell` · `Node.js 24+` · `Localhost-only CDP`

---

## 效果预览 / Preview

> **效果截图占位（待补充）**：建议在此放置一张 Antigravity 聊天输入框底部工具栏的截图，展示模型选择按钮右侧的「周额度」「五小时」双圆环，以及悬停时的 Tooltip。
>
> **Screenshot placeholder (to be added)**: a screenshot of the Antigravity composer footer showing the two rings ("周额度" / "五小时") next to the model selector, together with the hover tooltip.

---

## 简体中文

### 功能亮点

- **双额度同屏**：在聊天输入框底部工具栏同时显示**周剩余额度**与**五小时剩余额度**两个圆环，位置在模型选择按钮右侧、「无限制」权限按钮左侧。
- **真实数据同源**：直接调用 Antigravity 本地 Language Server 的 `RetrieveUserQuotaSummary`，与原生 **View Usage** 使用同一份数据，而非估算值。
- **动态额度池映射**：解析 `response.groups[]` 中的模型列表，根据底部工具栏当前模型按钮文本自动匹配所属额度池（如 `Gemini Models`、`Claude and GPT models`），并自动忽略 `低 / 中 / 高 / 极高`、`Low / Medium / High / XHigh` 等推理强度后缀。
- **分级色彩预警**：按剩余比例自动切换 Gemini 蓝紫渐变、琥珀黄、红色三档配色；周额度耗尽时五小时圆环进入原生低透明度禁用态。
- **原生交互与自动刷新**：像素级复用右侧原生上下文圆环的 SVG 规格；悬停查看剩余比例、已用比例、本机时区重置时间与实时倒计时；点击圆环可立即刷新；回复完成、到达重置时间、窗口重新聚焦或恢复联网时自动刷新。
- **零侵入、可恢复、可清理**：通过 Node 24 Sidecar 与本机回环 CDP 注入，不触碰 Antigravity 安装目录；窗口重载后自动恢复；插件禁用或卸载时彻底移除注入的 DOM、样式与监听器。
- **零第三方依赖**：仅使用 Node.js 24 内置模块与 WebSocket/fetch，无需 `npm install`。

### 架构与工作原理

```mermaid
flowchart LR
  subgraph HUB["Antigravity Hub 渲染进程"]
    UI["聊天输入框底部工具栏<br/>.agy-composer-footer"]
  end
  subgraph SIDE["Node 24 Sidecar · main.mjs"]
    POLL["CDP 目标发现与会话管理"]
    FETCH["QuotaFetcher<br/>2 秒合并 · 并发去重 · 缓存回退"]
  end
  subgraph LS["Antigravity Language Server"]
    RPC["RetrieveUserQuotaSummary"]
  end
  subgraph CLIENT["client-bundle.js（注入到渲染进程）"]
    RING["周额度 / 五小时 双圆环 + Tooltip"]
  end
  POLL -- "GET /json · 127.0.0.1:9229" --> HUB
  POLL -- "WebSocket CDP 注入" --> CLIENT
  CLIENT -- "Runtime.addBinding<br/>__aqrRequestQuota" --> POLL
  POLL --> FETCH
  FETCH -- "POST 本地 RPC<br/>x-codeium-csrf-token" --> RPC
  FETCH -- "__aqrApplyQuota(payload)" --> RING
```

1. **Sidecar 启动**：Antigravity 插件宿主根据 `sidecars/quota_injector/sidecar.json` 拉起 `node main.mjs`，重启策略为 `always`。
2. **目标发现**：Sidecar 读取 `config.json`，定时请求 `http://127.0.0.1:9229/json`，只连接本机页面目标（`localhost`、`127.0.0.1`、`antigravity:`），跳过 DevTools、浏览器扩展、`about:` 与 `data:` 页面。
3. **注入与重载恢复**：对每个目标建立 WebSocket CDP 会话，启用 `Page` 与 `Runtime`，通过 `Runtime.addBinding` 注册 `__aqrRequestQuota`，再用 `Page.addScriptToEvaluateOnNewDocument` 与 `Runtime.evaluate` 注入 `client-bundle.js`。页面重载后脚本自动重新执行。
4. **只读数据通道**：前端通过 `__aqrRequestQuota` 向 Sidecar 发出请求，Sidecar 在自身进程中读取环境变量并调用本地 Language Server RPC，再经 `Runtime.evaluate` 调用 `window.__aqrApplyQuota(payload)` 把解析后的额度数据推回前端。前端全程接触不到账号凭证。
5. **防抖、去重与回退**：`QuotaFetcher` 内置 2 秒合并窗口、并发请求去重、8 秒请求超时；请求失败时回退到上一次成功缓存并标记 `stale: true`。
6. **优雅退出**：进程收到 `SIGINT` / `SIGTERM` 时移除新文档注入脚本，并调用 `window.__aqrUnmount()` 清理圆环节点、Tooltip、样式表、定时器、Observer 与事件监听器。

### 数据来源与字段映射

数据源为 Antigravity 进程环境中的本地 RPC：

```text
POST http://${ANTIGRAVITY_LS_ADDRESS}/exa.language_server_pb.LanguageServerService/RetrieveUserQuotaSummary
Header: x-codeium-csrf-token: ${ANTIGRAVITY_CSRF_TOKEN}
Body: {}
```

| 响应字段 | 用途 |
| --- | --- |
| `response.groups[].displayName` / `description` | 额度池名称与说明；从 `description` 的冒号后解析逗号分隔的模型列表，用于匹配当前选中的模型 |
| `groups[].buckets[window="weekly"].remainingFraction` | 周剩余额度比例（`0`～`1`），驱动「周额度」圆环 |
| `groups[].buckets[window="5h"].remainingFraction` | 五小时剩余额度比例（`0`～`1`），驱动「五小时」圆环 |
| `buckets[].resetTime` | UTC ISO 时间；按本机时区显示为「今天 HH:mm」「明天 HH:mm」或「M月D日 HH:mm」，并实时计算倒计时 |
| `buckets[].disabled` | 当周额度耗尽导致五小时额度暂不适用时为 `true`，圆环进入低透明度禁用态，Tooltip 提示「周额度已用尽，五小时额度暂不适用」 |

模型池匹配优先级：`description` 中的模型名精确/包含匹配 → `displayName` 与 `description` 的关键词匹配 → 第一个额度池；接口只返回一个额度池时直接使用该池。

### 圆环渲染规格

- 挂载点为 `.agy-composer-footer` 左侧容器末尾，位于模型选择按钮右侧、「无限制」按钮左侧。
- SVG 复用原生上下文圆环规格：`viewBox="0 0 16 16"`、`14 × 14 px`、`r=6`、`stroke-width=2`、`stroke-linecap="round"`、整体 `-90°` 旋转；轨道为 `currentColor` 且 `opacity: 0.25`。
- 周长 `C = 2πr ≈ 37.699`；剩余比例为 `r` 时，`stroke-dashoffset = C × (1 − r)`。`r = 1` 为满环，`r = 0` 时进度弧完全收起。
- 进度弧带 `280 ms` 过渡动画；圆环容器宽度不足时自动收窄间距，极窄时仅保留圆环隐藏文字标签。

| 剩余比例 | 颜色 | 含义 |
| --- | --- | --- |
| `> 50%` | Gemini 蓝紫渐变 `#4285F4 → #7B61FF → #C084FC` | 额度充足 |
| `20% < r ≤ 50%` | 琥珀黄 `#F59E0B` | 额度中等，注意消耗 |
| `0 < r ≤ 20%` | 红色 `#EA4335` | 额度偏低 |
| `disabled: true` | `currentColor`，整体不透明度 `0.42` | 五小时额度暂不适用 |
| 数据缺失或为 `null` | `currentColor`，整体不透明度 `0.45` | 当前周期额度数据暂不可用 |

### 刷新机制

- 前台每 `60 s` 轮询一次；页面隐藏（后台）时降为每 `180 s` 一次。
- 点击任一圆环立即强制刷新。
- 检测到生成结束（停止按钮消失）后延迟 `1.5 s` 强制刷新。
- 到达 `resetTime` 后自动强制刷新；窗口聚焦、页面恢复可见、网络恢复在线、路由变化时也会触发刷新。
- Sidecar 每 `2.5 s` 扫描一次 CDP 目标，新出现的本机页面会自动挂载。

### 目录结构

```text
antigravity-quota-rings/
├─ plugin.json                         # Antigravity 插件清单（名称、版本、描述）
├─ config.json                         # CDP 端口与轮询频率配置
├─ sidecars/
│  └─ quota_injector/
│     ├─ sidecar.json                  # Sidecar 启动描述（node main.mjs）
│     ├─ main.mjs                      # CDP 会话管理、RPC 查询、防抖缓存、状态写入与卸载清理
│     ├─ quota-core.mjs                # 纯逻辑：响应解析、模型池匹配、圆环数学、时间与倒计时格式化
│     └─ client-bundle.js              # 前端：DOM 挂载、彩色圆环渲染、Tooltip、事件驱动刷新
├─ scripts/
│  └─ manage.ps1                       # 状态查看、端口修改、在线卸载清理
├─ skills/
│  └─ quota-rings/
│     └─ SKILL.md                      # Antigravity 内置管理技能说明
├─ tests/
│  └─ quota-core.test.mjs              # Node 24 原生单元测试
├─ .gitignore                          # 忽略 runtime-status.json、backups/、user-settings.json、*.bak 等本机产物
└─ README.md
```

### 安装

#### 前置条件

1. **Node.js 24 或更高版本**，且 `node` 在 `PATH` 中可用（Sidecar 由 `sidecar.json` 以 `node main.mjs` 启动）。
2. **Google Antigravity 桌面版**，支持 `%USERPROFILE%\.gemini\config\plugins\` 插件目录与 Sidecar。
3. **Antigravity 以本机回环 CDP 端口启动**（默认 `9229`）：在桌面快捷方式的「目标」末尾追加参数，或直接以该参数启动：

   ```text
   Antigravity.exe --remote-debugging-port=9229
   ```

4. PowerShell 5.1+（仅管理脚本 `scripts/manage.ps1` 需要）。

#### 安装步骤

1. 克隆仓库到 Antigravity 插件目录（目录名必须为 `antigravity-quota-rings`）：

   ```powershell
   $plugins = Join-Path $env:USERPROFILE ".gemini\config\plugins"
   New-Item -ItemType Directory -Force -Path $plugins | Out-Null
   git clone https://github.com/Geriste/antigravity-quota-rings.git (Join-Path $plugins "antigravity-quota-rings")
   ```

   不使用 Git 时，下载仓库 ZIP，将解压后的目录重命名为 `antigravity-quota-rings` 并放入 `%USERPROFILE%\.gemini\config\plugins\`。

2. 完全退出并重新启动 Antigravity，确认启动参数包含 `--remote-debugging-port=9229`。插件宿主会自动拉起 Sidecar。
3. 打开任意聊天会话，底部工具栏模型选择按钮右侧应出现「周额度」「五小时」两个圆环；悬停即可查看详情。
4. 可选：检查 Sidecar 状态与 CDP 端点。

   ```powershell
   powershell -NoProfile -ExecutionPolicy Bypass -File "$env:USERPROFILE\.gemini\config\plugins\antigravity-quota-rings\scripts\manage.ps1" -Action status
   ```

   状态文件 `runtime-status.json` 中 `state` 为 `running` 表示已连接 CDP；`waiting_cdp` 表示尚未发现调试端口。

### 配置说明

`config.json` 默认值：

| 字段 | 默认值 | 允许范围 / 说明 |
| --- | --- | --- |
| `cdpHost` | `127.0.0.1` | Sidecar 固定仅连接本机回环地址 |
| `cdpPort` | `9229` | `1`～`65535`，须与 Antigravity 启动参数一致 |
| `pollIntervalMs` | `60000` | 前台轮询间隔，最小 `15000` ms |
| `backgroundPollIntervalMs` | `180000` | 页面隐藏时的轮询间隔，最小 `30000` ms |
| `targetPollIntervalMs` | `2500` | CDP 目标扫描间隔，最小 `1000` ms |

修改端口可使用管理脚本（会写入 `config.json` 的 `cdpPort`）：

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File "$env:USERPROFILE\.gemini\config\plugins\antigravity-quota-rings\scripts\manage.ps1" -Action set-port -Port 9230
```

随后须以相同端口重新启动 Antigravity（`--remote-debugging-port=9230`）并重启插件。

### 管理脚本

`scripts/manage.ps1` 提供三个动作：

| 动作 | 作用 |
| --- | --- |
| `-Action status` | 输出插件路径、CDP 目标地址与 `runtime-status.json` 内容（若存在） |
| `-Action set-port -Port <端口>` | 校验端口范围后更新 `config.json` |
| `-Action uninstall` | 尝试通过 CDP 对所有 `http://127.0.0.1:<端口>/...` 页面调用 `window.__aqrUnmount()` 卸载在线界面；**不会删除插件文件** |

### 卸载与还原

1. **推荐方式**：在 Antigravity 插件管理页禁用或卸载本插件。插件宿主会向 Sidecar 发送终止信号，Sidecar 移除新文档注入脚本并执行 `window.__aqrUnmount()`，圆环、Tooltip、样式、定时器与监听器全部清除。
2. **手动清理**：先尽力卸载在线界面，再删除插件目录并重启 Antigravity：

   ```powershell
   $root = "$env:USERPROFILE\.gemini\config\plugins\antigravity-quota-rings"
   powershell -NoProfile -ExecutionPolicy Bypass -File "$root\scripts\manage.ps1" -Action uninstall
   Remove-Item -Recurse -Force $root
   ```

   管理脚本的在线卸载为尽力而为；若 Sidecar 被强制终止而未能清理，重启 Antigravity 即可彻底清除注入脚本与界面。
3. **还原启动参数**：卸载后如不再需要本机调试，从 Antigravity 快捷方式中移除 `--remote-debugging-port=9229`。

### 运行测试

使用 Node.js 24 原生测试运行器，无需安装任何依赖：

```powershell
node --test tests/quota-core.test.mjs
```

测试覆盖圆环 `stroke-dashoffset` 映射、中英文推理强度后缀归一化、额度池动态匹配、模型列表解析、本地重置时间与倒计时格式化。

### 常见问题（FAQ）

**Q1：安装后底部工具栏没有圆环？**
依次确认：目录名与路径是否为 `%USERPROFILE%\.gemini\config\plugins\antigravity-quota-rings\`；`node --version` 是否为 v24+；Antigravity 是否带 `--remote-debugging-port=9229` 启动且端口可访问（`Invoke-RestMethod http://127.0.0.1:9229/json`）；`runtime-status.json` 的 `state` 是否为 `running`。修改配置或安装后需重启 Antigravity。

**Q2：Tooltip 提示「数据可能已过期」？**
说明最近一次 RPC 请求失败，当前展示的是上一次成功缓存（`stale: true`）。Sidecar 依赖插件宿主注入的 `ANTIGRAVITY_LS_ADDRESS` 与 `ANTIGRAVITY_CSRF_TOKEN` 环境变量；请确认插件由 Antigravity 正常拉起、Antigravity 主进程仍在运行。恢复连接、重新聚焦窗口或点击圆环后会自动刷新。

**Q3：为什么「五小时」圆环变暗、不显示彩色进度？**
当周额度已耗尽时，接口会把五小时额度标记为 `disabled: true`。插件按原生风格显示低透明度禁用态，悬停可看到「周额度已用尽，五小时额度暂不适用」以及周额度的重置时间与倒计时。

**Q4：切换模型后圆环会跟着切换吗？**
会。前端监听底部工具栏模型按钮文本变化，归一化推理强度后缀后与各额度池的模型列表匹配，并立即重新渲染对应池的额度。若接口返回的模型名或分组描述变化导致匹配不到，可更新 `quota-core.mjs` 与 `client-bundle.js` 中的匹配逻辑。

**Q5：9229 端口已被占用或想换端口？**
用 `manage.ps1 -Action set-port -Port <新端口>` 修改 `config.json`，并以 `--remote-debugging-port=<新端口>` 重新启动 Antigravity。

**Q6：插件是否会把额度或账号信息发到外部？**
不会。源码中没有任何外部网络请求、遥测或更新检查；Sidecar 只访问本机回环 CDP 与 Antigravity 本地 Language Server RPC，前端只接收解析后的额度数值与时间字段。

**Q7：界面文字为什么是中文？**
`v1.0.0` 的圆环标签（「周额度」「五小时」）与 Tooltip 文案为简体中文；额度解析、颜色阈值与刷新逻辑与语言无关。

### 安全说明

- **仅本机回环通信**：Sidecar 固定连接 `127.0.0.1` 上的 CDP 端口，不监听任何端口，不向局域网或公网发起连接。
- **凭据不离开 Sidecar 进程**：`ANTIGRAVITY_CSRF_TOKEN` 仅在内存中作为请求头发往本机 Language Server RPC，不写入磁盘、不写入 `runtime-status.json`、不注入前端、不写入日志。
- **前端只读且最小权限**：注入脚本仅获得 `__aqrRequestQuota` 只读数据通道与 `__aqrApplyQuota` 推送入口，只渲染数值、百分比与本地化时间，不读取 Cookie、LocalStorage 或账号信息。
- **不修改 Antigravity 安装目录**：所有改动仅存在于运行中的渲染进程 DOM 与插件自身目录，应用升级不会覆盖原程序文件。
- **本机调试端口风险提示**：`--remote-debugging-port` 会暴露对渲染进程的调试控制能力。请保持端口仅绑定回环地址，不要通过端口转发、代理或防火墙规则将其暴露到局域网或公网，也不要在多人共用的账号会话中长期开启。不再使用本插件时建议移除该启动参数。
- **运行产物**：`runtime-status.json` 仅包含 Sidecar 状态、CDP 端点、已连接目标数量、最近一次成功取数时间与错误摘要，不含额度值或账号标识；该文件与 `backups/`、`user-settings.json`、`*.bak` 均已被 `.gitignore` 排除，不会进入版本库。
- **可审计**：全部逻辑位于本仓库少数几个纯文本文件中，无压缩混淆、无第三方依赖、无安装脚本自动执行。

### 兼容性与版本说明

- 当前版本 `v1.0.0` 面向 Windows 桌面版 Antigravity；依赖其 `.agy-composer-footer` DOM 结构、`.agy-composer-footer` 内模型按钮文案、本机 CDP `/json` 端点以及 `RetrieveUserQuotaSummary` 响应字段。
- Antigravity 升级不会破坏本插件文件；若升级后桌面快捷方式丢失 `--remote-debugging-port=9229`，重新补回参数即可。
- 若未来版本调整 DOM 类名或 RPC 字段名，只需更新 `client-bundle.js` 或 `quota-core.mjs`。

---

## English

### Highlights

- **Two quotas at a glance**: Weekly and 5-Hour remaining quotas rendered as two rings in the composer footer, right after the model selector and before the "Unlimited" permission button.
- **Real data, same source as native View Usage**: calls Antigravity's local Language Server RPC `RetrieveUserQuotaSummary` directly. No estimates, no scraping of the usage page.
- **Dynamic quota-pool mapping**: parses the model list from `response.groups[]` and matches it against the currently selected model button, automatically stripping reasoning-effort suffixes such as `Low / Medium / High / XHigh` and `低 / 中 / 高 / 极高`.
- **Tiered color warnings**: Gemini blue-violet gradient when healthy, amber when moderate, red when low; when the weekly quota is exhausted, the 5-Hour ring enters a native low-opacity disabled state.
- **Native look and smart refresh**: mirrors the SVG geometry of the native context ring next to it. Hover for remaining/used percentages, local reset time, and a live countdown; click a ring to refresh immediately; auto-refreshes after a reply completes, when a reset time passes, on focus, visibility change, or reconnect.
- **Zero-intrusion, recoverable, cleanly removable**: a Node 24 sidecar injects through localhost-only CDP without touching the Antigravity installation directory. Reloads re-inject automatically; disabling or uninstalling removes injected DOM, styles, and listeners.
- **Zero third-party dependencies**: only Node.js 24 built-ins, `fetch`, and `WebSocket`. No `npm install` required.

### Architecture and How It Works

```mermaid
flowchart LR
  subgraph HUB["Antigravity Hub renderer"]
    UI["Composer footer<br/>.agy-composer-footer"]
  end
  subgraph SIDE["Node 24 Sidecar · main.mjs"]
    POLL["CDP target discovery and sessions"]
    FETCH["QuotaFetcher<br/>2s coalesce · in-flight dedupe · cache fallback"]
  end
  subgraph LS["Antigravity Language Server"]
    RPC["RetrieveUserQuotaSummary"]
  end
  subgraph CLIENT["client-bundle.js (injected into renderer)"]
    RING["Weekly / 5-Hour rings + tooltip"]
  end
  POLL -- "GET /json · 127.0.0.1:9229" --> HUB
  POLL -- "WebSocket CDP injection" --> CLIENT
  CLIENT -- "Runtime.addBinding<br/>__aqrRequestQuota" --> POLL
  POLL --> FETCH
  FETCH -- "POST local RPC<br/>x-codeium-csrf-token" --> RPC
  FETCH -- "__aqrApplyQuota(payload)" --> RING
```

1. **Sidecar launch**: the Antigravity plugin host starts `node main.mjs` from `sidecars/quota_injector/sidecar.json` with restart policy `always`.
2. **Target discovery**: the sidecar reads `config.json` and polls `http://127.0.0.1:9229/json`. It attaches only to local page targets (`localhost`, `127.0.0.1`, `antigravity:`) and skips DevTools, browser extensions, `about:`, and `data:` pages.
3. **Injection and reload recovery**: for each target it opens a WebSocket CDP session, enables `Page` and `Runtime`, registers the `__aqrRequestQuota` binding via `Runtime.addBinding`, then injects `client-bundle.js` with both `Page.addScriptToEvaluateOnNewDocument` and `Runtime.evaluate`. The script re-runs automatically after a reload.
4. **Read-only data path**: the frontend requests data through `__aqrRequestQuota`. The sidecar reads its own process environment, calls the local Language Server RPC, then pushes the parsed payload back through `Runtime.evaluate` as `window.__aqrApplyQuota(payload)`. The frontend never sees account credentials.
5. **Coalescing, deduplication, and fallback**: `QuotaFetcher` has a 2-second coalescing window, in-flight request deduplication, and an 8-second request timeout. On failure it serves the last successful result marked `stale: true`.
6. **Graceful shutdown**: on `SIGINT` / `SIGTERM` the sidecar removes the new-document script and calls `window.__aqrUnmount()`, which clears ring nodes, tooltip, stylesheet, timers, observers, and event listeners.

### Data Source and Field Mapping

The data source is the local RPC reachable through Antigravity's process environment:

```text
POST http://${ANTIGRAVITY_LS_ADDRESS}/exa.language_server_pb.LanguageServerService/RetrieveUserQuotaSummary
Header: x-codeium-csrf-token: ${ANTIGRAVITY_CSRF_TOKEN}
Body: {}
```

| Response field | Purpose |
| --- | --- |
| `response.groups[].displayName` / `description` | Pool name and description; the comma-separated model list after the colon in `description` is used to match the selected model |
| `groups[].buckets[window="weekly"].remainingFraction` | Weekly remaining fraction (`0`–`1`), drives the Weekly ring |
| `groups[].buckets[window="5h"].remainingFraction` | 5-Hour remaining fraction (`0`–`1`), drives the 5-Hour ring |
| `buckets[].resetTime` | UTC ISO timestamp, displayed in local time as `今天 HH:mm`, `明天 HH:mm`, or `M月D日 HH:mm`, with a live countdown |
| `buckets[].disabled` | `true` when the weekly quota is exhausted and the 5-Hour quota no longer applies; renders the disabled state and the explanatory tooltip |

Pool matching order: exact/substring match against model names parsed from `description` → keyword match against `displayName` and `description` → first pool. If the API returns a single pool, it is used directly.

### Ring Rendering Spec

- Mount point: end of the left container of `.agy-composer-footer`, right after the model selector and before the "Unlimited" button.
- SVG mirrors the native context ring: `viewBox="0 0 16 16"`, `14 × 14 px`, `r=6`, `stroke-width=2`, `stroke-linecap="round"`, rotated `-90°`; track uses `currentColor` at `opacity: 0.25`.
- Circumference `C = 2πr ≈ 37.699`; for remaining fraction `r`, `stroke-dashoffset = C × (1 − r)`. `r = 1` draws a full ring; `r = 0` hides the progress arc entirely.
- The progress arc animates with a `280 ms` transition. Under narrow containers the spacing shrinks, and in very narrow footers only the rings remain while text labels are hidden.

| Remaining fraction | Color | Meaning |
| --- | --- | --- |
| `> 50%` | Gemini blue-violet gradient `#4285F4 → #7B61FF → #C084FC` | Healthy |
| `20% < r ≤ 50%` | Amber `#F59E0B` | Moderate |
| `0 < r ≤ 20%` | Red `#EA4335` | Low |
| `disabled: true` | `currentColor`, overall opacity `0.42` | 5-Hour quota not applicable |
| Missing or `null` | `currentColor`, overall opacity `0.45` | No data for this window |

### Refresh Behavior

- Foreground polling every `60 s`; drops to every `180 s` while the page is hidden.
- Clicking either ring forces an immediate refresh.
- When generation finishes (stop button disappears), a forced refresh runs `1.5 s` later.
- A forced refresh also runs once a `resetTime` has passed, and on window focus, visibility restore, network online, and route changes.
- The sidecar scans CDP targets every `2.5 s`; newly opened local pages are attached automatically.

### Repository Layout

```text
antigravity-quota-rings/
├─ plugin.json                         # Antigravity plugin manifest (name, version, description)
├─ config.json                         # CDP port and polling intervals
├─ sidecars/
│  └─ quota_injector/
│     ├─ sidecar.json                  # Sidecar launch descriptor (node main.mjs)
│     ├─ main.mjs                      # CDP sessions, RPC fetch, debounce/cache, status, cleanup
│     ├─ quota-core.mjs                # Pure logic: parsing, pool matching, ring math, time formatting
│     └─ client-bundle.js              # Frontend: DOM mount, colored rings, tooltip, event-driven refresh
├─ scripts/
│  └─ manage.ps1                       # Status, port change, best-effort live unmount
├─ skills/
│  └─ quota-rings/
│     └─ SKILL.md                      # Built-in Antigravity management skill
├─ tests/
│  └─ quota-core.test.mjs              # Node 24 native unit tests
├─ .gitignore                          # Excludes runtime-status.json, backups/, user-settings.json, *.bak
└─ README.md
```

### Installation

#### Prerequisites

1. **Node.js 24 or newer**, with `node` available on `PATH` (`sidecar.json` launches `node main.mjs`).
2. **Google Antigravity desktop**, with support for plugins under `%USERPROFILE%\.gemini\config\plugins\` and sidecars.
3. **Antigravity launched with a loopback CDP port** (default `9229`): append the flag to the desktop shortcut's target, or start the executable with:

   ```text
   Antigravity.exe --remote-debugging-port=9229
   ```

4. PowerShell 5.1+ (only for `scripts/manage.ps1`).

#### Steps

1. Clone the repository into the Antigravity plugins directory. The folder name must be `antigravity-quota-rings`:

   ```powershell
   $plugins = Join-Path $env:USERPROFILE ".gemini\config\plugins"
   New-Item -ItemType Directory -Force -Path $plugins | Out-Null
   git clone https://github.com/Geriste/antigravity-quota-rings.git (Join-Path $plugins "antigravity-quota-rings")
   ```

   Without Git: download the repository ZIP, rename the extracted folder to `antigravity-quota-rings`, and place it under `%USERPROFILE%\.gemini\config\plugins\`.

2. Fully exit and restart Antigravity, making sure `--remote-debugging-port=9229` is present. The plugin host starts the sidecar automatically.
3. Open any chat. Two rings labeled `周额度` (Weekly) and `五小时` (5-Hour) should appear to the right of the model selector. Hover for details.
4. Optional: check sidecar status and the CDP endpoint.

   ```powershell
   powershell -NoProfile -ExecutionPolicy Bypass -File "$env:USERPROFILE\.gemini\config\plugins\antigravity-quota-rings\scripts\manage.ps1" -Action status
   ```

   In `runtime-status.json`, `state: "running"` means CDP is attached; `waiting_cdp` means the debugging port has not been found yet.

### Configuration

Defaults in `config.json`:

| Field | Default | Range / Notes |
| --- | --- | --- |
| `cdpHost` | `127.0.0.1` | The sidecar always connects to loopback only |
| `cdpPort` | `9229` | `1`–`65535`; must match the Antigravity launch flag |
| `pollIntervalMs` | `60000` | Foreground poll interval, minimum `15000` ms |
| `backgroundPollIntervalMs` | `180000` | Poll interval while hidden, minimum `30000` ms |
| `targetPollIntervalMs` | `2500` | CDP target scan interval, minimum `1000` ms |

To change the port:

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File "$env:USERPROFILE\.gemini\config\plugins\antigravity-quota-rings\scripts\manage.ps1" -Action set-port -Port 9230
```

Then restart Antigravity with the same port (`--remote-debugging-port=9230`) and restart the plugin.

### Management Script

| Action | Effect |
| --- | --- |
| `-Action status` | Prints the plugin path, CDP target URL, and `runtime-status.json` if present |
| `-Action set-port -Port <port>` | Validates the port and updates `config.json` |
| `-Action uninstall` | Best-effort calls `window.__aqrUnmount()` on every `http://127.0.0.1:<port>/...` page; **does not delete plugin files** |

### Uninstall and Restore

1. **Recommended**: disable or uninstall the plugin from Antigravity's plugin manager. The host terminates the sidecar, which removes the new-document script and calls `window.__aqrUnmount()`, clearing rings, tooltip, styles, timers, and listeners.
2. **Manual cleanup**: try the live unmount first, then delete the plugin directory and restart Antigravity:

   ```powershell
   $root = "$env:USERPROFILE\.gemini\config\plugins\antigravity-quota-rings"
   powershell -NoProfile -ExecutionPolicy Bypass -File "$root\scripts\manage.ps1" -Action uninstall
   Remove-Item -Recurse -Force $root
   ```

   The script's live unmount is best-effort. If the sidecar was force-killed before cleanup, restarting Antigravity clears any leftover injected script and UI.
3. **Restore the launch flag**: if local debugging is no longer needed, remove `--remote-debugging-port=9229` from the Antigravity shortcut.

### Running Tests

Uses the Node.js 24 native test runner; no dependencies to install:

```powershell
node --test tests/quota-core.test.mjs
```

Coverage includes `stroke-dashoffset` mapping, Chinese/English effort-suffix normalization, dynamic quota-pool matching, model-list parsing, local reset-time formatting, and countdown formatting.

### FAQ

**Q1: No rings after installation.**
Verify the folder path `%USERPROFILE%\.gemini\config\plugins\antigravity-quota-rings\`; `node --version` is v24+; Antigravity runs with `--remote-debugging-port=9229` and the port answers (`Invoke-RestMethod http://127.0.0.1:9229/json`); and `runtime-status.json` reports `state: "running"`. Restart Antigravity after installing or changing configuration.

**Q2: The tooltip says data may be stale.**
The last RPC attempt failed and the UI is showing the last successful cache (`stale: true`). The sidecar relies on `ANTIGRAVITY_LS_ADDRESS` and `ANTIGRAVITY_CSRF_TOKEN` injected into its environment by the plugin host; make sure the plugin was started by Antigravity and the app is still running. Refocusing the window, clicking a ring, or reconnecting triggers a refresh.

**Q3: Why is the 5-Hour ring dimmed?**
When the weekly quota is exhausted, the API marks the 5-Hour bucket `disabled: true`. The plugin renders it in the native low-opacity disabled state, and the tooltip explains that the weekly quota is exhausted and shows the weekly reset time and countdown.

**Q4: Do the rings follow model switches?**
Yes. The frontend watches the model button text in the footer, strips reasoning-effort suffixes, matches it against each pool's model list, and re-renders the corresponding pool immediately. If a future API changes model names or group descriptions, update the matching logic in `quota-core.mjs` and `client-bundle.js`.

**Q5: Port 9229 is busy or I want another port.**
Run `manage.ps1 -Action set-port -Port <port>`, then restart Antigravity with `--remote-debugging-port=<port>`.

**Q6: Does the plugin send quota or account data anywhere?**
No. There are no external network calls, telemetry, or update checks. The sidecar talks only to loopback CDP and Antigravity's local Language Server RPC; the frontend receives only parsed quota numbers and time fields.

**Q7: Why is the UI text Chinese?**
In `v1.0.0` the ring labels (`周额度`, `五小时`) and tooltip copy are Simplified Chinese. Parsing, color thresholds, and refresh logic are language-independent.

### Security Notes

- **Loopback only**: the sidecar connects only to CDP on `127.0.0.1`. It listens on no ports and makes no LAN or internet connections.
- **Credentials stay inside the sidecar process**: `ANTIGRAVITY_CSRF_TOKEN` is held in memory and sent only as a request header to the local Language Server RPC. It is never written to disk or `runtime-status.json`, never injected into the frontend, and never logged.
- **Least-privilege frontend**: the injected script only gets the read-only `__aqrRequestQuota` channel and the `__aqrApplyQuota` push entry point. It renders numbers, percentages, and localized times; it does not read cookies, localStorage, or account data.
- **No changes to the Antigravity installation directory**: changes live only in the running renderer DOM and the plugin's own folder, so app updates never overwrite original program files.
- **Local debugging port risk**: `--remote-debugging-port` exposes debugging control over the renderer. Keep it bound to loopback, never forward or expose it to a LAN or the internet, and avoid leaving it enabled on shared or multi-user sessions. Remove the flag when the plugin is no longer used.
- **Runtime artifacts**: `runtime-status.json` contains only sidecar state, CDP endpoint, attached target count, last successful fetch time, and error summary — no quota values or account identifiers. It is excluded from Git together with `backups/`, `user-settings.json`, and `*.bak`.
- **Auditable**: all logic is plain text in a handful of files. No minification, no obfuscation, no third-party dependencies, and no install scripts run automatically.

### Compatibility and Version Notes

- `v1.0.0` targets Antigravity on Windows desktop and relies on the `.agy-composer-footer` DOM structure, the model button label inside it, the local CDP `/json` endpoint, and the `RetrieveUserQuotaSummary` response fields.
- Antigravity upgrades do not overwrite this plugin. If an upgrade drops `--remote-debugging-port=9229` from the desktop shortcut, add the flag back.
- If a future version renames DOM classes or RPC fields, only `client-bundle.js` or `quota-core.mjs` needs to be updated.
