---
name: usage-rings
description: 管理 Antigravity 双额度实时显示插件（查看状态、修改 CDP 端口或卸载还原）。当用户提到“双额度插件”、“额度圆环状态”、“卸载双额度插件”时使用。
---

# Antigravity 双额度实时显示插件管理

本插件通过本机回环 CDP（默认 `127.0.0.1:9229`）与内置 Sidecar 向 Antigravity 聊天输入框底部工具栏注入「周额度 / 五小时」原生双圆环指示器，零修改 Antigravity 安装目录。

## 常用管理命令

- 查看插件与注入运行状态：
  `powershell -NoProfile -ExecutionPolicy Bypass -File "$env:USERPROFILE\.gemini\config\plugins\antigravity-usage-rings\scripts\manage.ps1" -Action status`
- 修改回环调试端口：
  `powershell -NoProfile -ExecutionPolicy Bypass -File "$env:USERPROFILE\.gemini\config\plugins\antigravity-usage-rings\scripts\manage.ps1" -Action set-port -Port <端口号>`
- 卸载插件并清理注入节点：
  `powershell -NoProfile -ExecutionPolicy Bypass -File "$env:USERPROFILE\.gemini\config\plugins\antigravity-usage-rings\scripts\manage.ps1" -Action uninstall`
