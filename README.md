# dsh-workspace-hide

[![CI](https://github.com/yupaoa/dsh-workspace-hide/actions/workflows/ci.yml/badge.svg)](https://github.com/yupaoa/dsh-workspace-hide/actions/workflows/ci.yml)

给 DSH 的侧栏加一层"工作区隐藏"：不常用的工作区从侧栏和新建会话选择器里收起来，
工作区本身和它的会话照常载入。

- 隐藏入口：工作区行右键 / 省略号 → 「隐藏工作区」
- 管理入口：侧栏面板列表 →「工作区隐藏」页：显示范围三态、隐藏名单逐项「显示」、「清空隐藏记录」（带确认框）
- 只存工作区 id（UUID），不存路径与标题；Host 端零改动，官方插件零改动，禁用插件即完全恢复

实现原理、边界与已知限制见 [docs/DETAIL.md](docs/DETAIL.md)。

## 安装

在本目录下用 DSH 的插件安装流程：**Plugins** → **Add plugin** → 选择本目录
（或 `dsh plugin --profile <profile> add <本目录>`）。安装后刷新页面，侧栏面板列表里多一行「工作区隐藏」。

从 GitHub 安装：

```bash
git clone https://github.com/yupaoa/dsh-workspace-hide.git
dsh plugin --profile desktop add ./dsh-workspace-hide
```

## 开发

```bash
node --test test/*.test.mjs
```

纯逻辑（清洗隐藏记录、过滤 items、隐藏集合、快照源包装与广播）都在 `client.js` 的
`exports.lib` 里，Node 侧用 `test/harness.mjs` 的 `window.__ModuleLoader__` 桩加载，
不需要浏览器。

## License

[MIT](LICENSE) © 2026 yupaoa
