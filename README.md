# dsh-workspace-hide

[![CI](https://github.com/yupaoa/dsh-workspace-hide/actions/workflows/ci.yml/badge.svg)](https://github.com/yupaoa/dsh-workspace-hide/actions/workflows/ci.yml)
[![npm](https://img.shields.io/npm/v/@yupaoa/dsh-workspace-hide)](https://www.npmjs.com/package/@yupaoa/dsh-workspace-hide)

[English](README.en.md) | 中文

给 DSH 的侧栏加一层「工作区隐藏」：不常用的工作区从列表里收起来，工作区本身和它的会话照常载入。

![工作区隐藏面板：显示范围三态、按闲置天数批量隐藏、可搜索的隐藏名单与清空入口；左侧是工作区菜单里的「隐藏工作区」](docs/images/preview.png)

## 功能

| 在哪 | 能做什么 |
|---|---|
| 工作区右键 / 「⋯」菜单 | 「隐藏工作区」；对已隐藏项显示「取消隐藏」 |
| 侧栏面板列表 →「工作区隐藏」 | 插件页：显示范围、隐藏名单（可搜索、逐项「显示」、右上「全部显示」）、「清空隐藏记录」 |
| 同一页的「隐藏闲置工作区」 | 按闲置天数批量隐藏：填天数 → 「预览闲置（N）」→ 确认或取消 |

### 显示范围（三态）

| 选项 | 现象 |
|---|---|
| 不显示已隐藏（默认） | 隐藏项从列表里消失 |
| 全部工作区（显示已隐藏） | 隐藏项照常出现，并且**行会调暗**，一眼能分出哪几行是隐藏的 |
| 仅显示已隐藏 | 只剩隐藏项，方便集中恢复 |

## 现象：用了之后会看到什么

- **隐藏只影响显示。** 工作区注册、会话日志、工作目录全都不动，Host 该载入什么还载入什么。
- **隐藏工作区里的未归档会话不会消失。** 按工作区视图里它们会落到列表底部的「未分组」，照样能点开 —— 这是故意留的逃生口，方便找回。
- **搜索仍然能命中**隐藏工作区里的会话，命中后可以直接打开。
- **「新建会话」的工作区选择器只列未隐藏的工作区。**
- 切到「全部工作区」或「仅显示已隐藏」时，那个选择器也会跟着变 —— 显示范围是**视图**，不是权限。
- 如果隐藏的工作区里**有会话正在等待审批**，侧栏看不到那一行；临时切到「全部工作区」即可看到。

## 注意事项

- **卸载不会自动删键。** 插件停止加载后就没人执行清理，所以卸载后再装回来，隐藏状态会**原样恢复**。
  想彻底不留浏览器残留：卸载前点一次面板里的「清空隐藏记录」（带确认框），或手动执行
  `localStorage.removeItem('dsh-workspace-hide/v2')`。
- 只存工作区 id（UUID），不存路径与标题。换浏览器 / 清站点数据 = 全部显示回来，不丢任何数据。
- 清空之后插件照常可用：下次右键隐藏会自动把名单写回来，不需要重装。
- 这不是权限控制：隐藏项随时能一键恢复，也能在面板里看到。
- 批量隐藏前先看预览里的「最后活动」日期，别把还在用的工作区一起收起来。

## 与 DSH 的关系

不修改、不禁用、不 fork 任何官方插件。入口走官方槽位（全局面板 `main/workspaceHide` + 侧栏面板列表
`sidebar.panellist`），确认框走 `shell.overlay`；侧栏底部没有本插件的按钮。

**实现原理、边界与已知限制见 [docs/DETAIL.md](docs/DETAIL.md)** —— 本页只讲“是什么、怎么用、要注意什么”，
技术细节不在这一页重复。

## 安装

包名是 **`@yupaoa/dsh-workspace-hide`**（未加 scope 的 `dsh-workspace-hide` 在 npm 上已被他人占用）。

在本目录下用 DSH 的插件安装流程：**Plugins** → **Add plugin** → 选择本目录
（或 `dsh plugin --profile <profile> add <本目录>`）。安装后刷新页面，侧栏面板列表里多一行「工作区隐藏」。

从 GitHub 安装：

```bash
git clone https://github.com/yupaoa/dsh-workspace-hide.git
dsh plugin --profile desktop add ./dsh-workspace-hide
```

> **从旧版本升级**：0.3.0 起包名从 `dsh-workspace-hide` 改成带 scope 的 `@yupaoa/dsh-workspace-hide`。
> 因为客户端 loader 的 id 等于包名，**必须先卸载旧包再安装新包**，直接覆盖会触发重复 factory 注册。

## 开发

```bash
node --test test/*.test.mjs
```

纯逻辑（清洗隐藏名单、三态过滤、隐藏集合、快照源包装与广播、存储迁移与清理）都在 `client.js` 的
`exports.lib` 里，Node 侧用 `test/harness.mjs` 的 `window.__ModuleLoader__` 桩加载，不需要浏览器。

## License

[MIT](LICENSE) © 2026 yupaoa
