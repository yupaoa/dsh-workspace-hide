/**
 * dsh-workspace-hide — Client half.
 *
 * 给「工作区列表」加一层隐藏投影，并提供一个插件自己的面板页来管理隐藏名单。
 *
 * 官方 UI（侧栏 WorkspaceBrowser、hero 的 WorkspacePicker）读的是同一条数据：
 * `ctx.get('workspaces').list`（WorkspaceSource: getSnapshot/subscribe），
 * 它被 `ctx.slots.provideRoot({ hooks: { workspaces: workspaces.list } })`
 * 绑成全局的 `useWorkspaces`。渲染器在每次渲染时**动态**调用
 * `source.getSnapshot()`，所以在该对象上包装这两个方法，侧栏三种分组、
 * 树形分组、新建会话选择器会同时生效——官方插件一行不改。
 *
 * 存储只留 workspaceId（UUID，Host 永不复用），不存路径与标题：
 * 面板里要显示名字时按 id 回查**过滤前**的原始快照（`installFilter().resolve`）。
 * 隐藏只存浏览器 localStorage，Host 侧的工作区与会话照常载入。
 *
 * 任何一步不符合预期时降级为「什么都不隐藏」，只打一条 warn，绝不弄坏 UI。
 */
window.__ModuleLoader__.load({
  id: '@yupaoa/dsh-workspace-hide',
  factory: (require) => {
    var module = { exports: {} }
    var exports = module.exports
    Object.defineProperty(exports, Symbol.toStringTag, { value: 'Module' })

    const React = require('react')
    const h = React.createElement
    const { useState, useEffect, useRef } = React

    const LOCALE_NS = 'workspaceHide'
    const TAG = 'dsh-workspace-hide:'

    /** 数据键（v2：只有 id 列表 + 显示模式）。 */
    const STORAGE_KEY = 'dsh-workspace-hide/v2'
    /** 历史键：v1 记录（带 path/title/at）与早期计时开关；迁移后一律清掉。 */
    const LEGACY_KEYS = ['dsh-workspace-hide/v1', 'dsh-workspace-hide/debug']
    const STYLE_ID = 'dsh-workspace-hide/styles'
    /**
     * 动态样式表：把「已隐藏但当前可见」的工作区行调暗。
     * 只改我们自己的样式内容，不去碰官方行节点——官方行本来就带
     * `data-row-key="workspace:<id>"`（archive-manager 也靠这个属性定位行）。
     * 属性若将来改名，这里静默失效，不影响任何功能。
     */
    const DIM_STYLE_ID = 'dsh-workspace-hide/dim'
    /** 主面板 key 与侧栏面板列表 id（同一个值，官方按 id 对应）。 */
    const PANEL_ID = 'workspaceHide'
    const PANEL_ORDER = 40
    const MODES = ['hide', 'all', 'only']
    const DEFAULT_MODE = 'hide'

    // ------------------------------------------------------------ 文案

    const zh = {
      'panel.title': '工作区隐藏',
      'panel.heading': '工作区隐藏',
      'panel.summary.on': '隐藏中：{n}',
      'panel.summary.off': '没有隐藏的工作区',
      'panel.mode.title': '显示范围',
      'panel.mode.hide': '不显示已隐藏',
      'panel.mode.all': '全部工作区（显示已隐藏）',
      'panel.mode.only': '仅显示已隐藏',
      'panel.list.title': '已隐藏的工作区',
      'panel.list.empty': '没有隐藏的工作区',
      'panel.search.placeholder': '搜索已隐藏的工作区',
      'panel.search.empty': '没有匹配的隐藏工作区',
      'panel.idle.title': '隐藏闲置工作区',
      'panel.idle.days': '闲置天数',
      'panel.idle.preview': '预览闲置（{n}）',
      'panel.idle.hint': '按工作区内会话的最后活动时间计算；排除正在运行的工作区与已隐藏项。',
      'panel.idle.empty': '没有符合条件的闲置工作区',
      'panel.idle.last': '最后活动 {date}',
      'panel.idle.confirm': '隐藏这 {n} 个',
      'panel.idle.cancel': '取消',
      'panel.list.missing': '该工作区已不存在',
      'panel.show': '显示',
      'panel.showAll': '全部显示',
      'panel.purge': '清空隐藏记录',
      'panel.purge.hint': '只删除本机浏览器里的隐藏名单，不删除工作区，也不影响其中的会话。卸载时这份名单不会被自动删掉，所以卸载后再装回来，隐藏状态会原样恢复；想彻底清干净再卸载，就在卸载前点一次这里。',
      'panel.purge.done': '已清空，所有工作区恢复显示。',
      'purge.title': '清空隐藏记录？',
      'purge.body': '已隐藏的 {n} 个工作区会立即恢复显示。这一步只删除本机浏览器里的隐藏名单，不删除工作区，也不影响其中的会话；清除后要重新隐藏，需在工作区右键菜单里再操作一次。',
      'purge.body.empty': '当前没有隐藏的工作区。清空只会删掉本机浏览器里的这份名单。',
      'purge.cancel': '取消',
      'purge.confirm': '确定',
      'menu.hide': '隐藏工作区',
      'menu.unhide': '取消隐藏',
    }

    const en = {
      'panel.title': 'Workspace hide',
      'panel.heading': 'Workspace hide',
      'panel.summary.on': 'Hidden: {n}',
      'panel.summary.off': 'No hidden workspaces',
      'panel.mode.title': 'Show',
      'panel.mode.hide': 'Hide hidden ones',
      'panel.mode.all': 'All workspaces (show hidden)',
      'panel.mode.only': 'Only hidden ones',
      'panel.list.title': 'Hidden workspaces',
      'panel.list.empty': 'No hidden workspaces',
      'panel.search.placeholder': 'Search hidden workspaces',
      'panel.search.empty': 'No hidden workspace matches',
      'panel.idle.title': 'Hide idle workspaces',
      'panel.idle.days': 'Idle days',
      'panel.idle.preview': 'Preview idle ({n})',
      'panel.idle.hint': 'Measured by the last activity of the workspace\'s sessions; running workspaces and already-hidden ones are excluded.',
      'panel.idle.empty': 'No workspace matches',
      'panel.idle.last': 'Last active {date}',
      'panel.idle.confirm': 'Hide these {n}',
      'panel.idle.cancel': 'Cancel',
      'panel.list.missing': 'This workspace no longer exists',
      'panel.show': 'Show',
      'panel.showAll': 'Show all',
      'panel.purge': 'Clear hidden list',
      'panel.purge.hint': 'Removes only this browser\'s hidden list; workspaces and their sessions stay untouched. Uninstalling does not delete the list by itself, so installing the plugin again restores the same hidden workspaces — clear it here before uninstalling if you want nothing left behind.',
      'panel.purge.done': 'Cleared. Every workspace is visible again.',
      'purge.title': 'Clear the hidden list?',
      'purge.body': 'The {n} hidden workspaces become visible immediately. This removes only this browser\'s hidden list; workspaces and their sessions stay untouched. To hide them again, use the workspace context menu.',
      'purge.body.empty': 'Nothing is hidden right now. Clearing only removes this browser\'s list.',
      'purge.cancel': 'Cancel',
      'purge.confirm': 'Confirm',
      'menu.hide': 'Hide workspace',
      'menu.unhide': 'Unhide workspace',
    }

    // ------------------------------------------------------- 纯逻辑部分
    // 不碰 React / DOM，Node 侧直接跑单元测试（exports.lib）。

    function isRecord(value) {
      return value !== null && typeof value === 'object' && !Array.isArray(value)
    }

    function normalizeMode(mode) {
      return MODES.indexOf(mode) === -1 ? DEFAULT_MODE : mode
    }

    /**
     * 清洗隐藏名单，只留工作区 id 字符串。
     * 兼容历史形状（`{id}` / `{workspaceId}` 记录），去重并保持顺序。
     * Host 的 Workspace id 是 UUID 且永不复用，所以 id 就是稳定主键。
     */
    function normalizeIds(input) {
      if (!Array.isArray(input)) return []
      const seen = new Set()
      const out = []
      for (const raw of input) {
        const id = typeof raw === 'string'
          ? raw
          : (isRecord(raw) && typeof raw.id === 'string'
            ? raw.id
            : (isRecord(raw) && typeof raw.workspaceId === 'string' ? raw.workspaceId : ''))
        if (id === '' || seen.has(id)) continue
        seen.add(id)
        out.push(id)
      }
      return out
    }

    /**
     * 读持久化字符串。兼容三种历史形状：
     * v2 `{v:2, ids, mode}`；v1 `{version:1, hidden:[{id,...}]}`；更早的裸数组。
     * 坏数据一律当成「没有隐藏项」。
     */
    function parseState(raw) {
      const empty = { ids: [], mode: DEFAULT_MODE }
      if (typeof raw !== 'string' || raw === '') return empty
      let data
      try {
        data = JSON.parse(raw)
      } catch {
        return empty
      }
      if (Array.isArray(data)) return { ids: normalizeIds(data), mode: DEFAULT_MODE }
      if (!isRecord(data)) return empty
      if (Array.isArray(data.ids)) return { ids: normalizeIds(data.ids), mode: normalizeMode(data.mode) }
      if (Array.isArray(data.hidden)) return { ids: normalizeIds(data.hidden), mode: DEFAULT_MODE }
      return empty
    }

    function serializeState(state) {
      return JSON.stringify({
        v: 2,
        ids: normalizeIds(state?.ids),
        mode: normalizeMode(state?.mode),
      })
    }

    /**
     * 过滤 Workspace 行。返回原数组引用当结果没变化（React 判等靠它）。
     * - hide：丢掉隐藏项（默认）
     * - all ：原样返回（隐藏项仍可见，右键里能「取消隐藏」）
     * - only：只留隐藏项
     */
    function filterItems(items, hiddenIds, mode) {
      if (!Array.isArray(items)) return items
      const selected = normalizeMode(mode)
      if (selected === 'all') return items
      const set = hiddenIds instanceof Set ? hiddenIds : new Set(hiddenIds || [])
      if (set.size === 0 && selected === 'hide') return items
      const next = items.filter((item) => {
        const hidden = set.has(item?.workspaceId)
        return selected === 'only' ? hidden : !hidden
      })
      return next.length === items.length ? items : next
    }

    /**
     * 隐藏集合与显示模式的本地状态。快照对象身份稳定（React 的
     * useSyncExternalStore 靠它判等），每次变更 bump 一次 version。
     */
    function createHiddenStore(initial, save) {
      let state = {
        ids: normalizeIds(initial?.ids ?? initial),
        mode: normalizeMode(initial?.mode),
      }
      let version = 0
      const listeners = new Set()

      const notify = () => {
        for (const listener of [...listeners]) {
          try {
            listener()
          } catch (error) {
            console.warn(TAG + 'a listener failed', error)
          }
        }
      }

      const commit = (next) => {
        state = { ids: normalizeIds(next.ids), mode: normalizeMode(next.mode) }
        version += 1
        try {
          save?.(state)
        } catch (error) {
          console.warn(TAG + 'could not persist the hidden list', error)
        }
        notify()
      }

      return {
        version: () => version,
        getSnapshot: () => state,
        getIds: () => state.ids,
        mode: () => state.mode,
        setMode(mode) {
          const next = normalizeMode(mode)
          if (next === state.mode) return
          commit({ ids: state.ids, mode: next })
        },
        subscribe(listener) {
          listeners.add(listener)
          return () => { listeners.delete(listener) }
        },
        isHidden: (id) => state.ids.indexOf(id) !== -1,
        hide(id) {
          if (typeof id !== 'string' || id === '') return
          if (state.ids.indexOf(id) !== -1) return
          commit({ ids: [...state.ids, id], mode: state.mode })
        },
        /** 批量隐藏：一次 commit、一次广播（避免 N 次重渲染）。 */
        hideMany(ids) {
          if (!Array.isArray(ids) || ids.length === 0) return
          const next = [...state.ids]
          for (const id of ids) {
            if (typeof id !== 'string' || id === '') continue
            if (next.indexOf(id) === -1) next.push(id)
          }
          if (next.length === state.ids.length) return
          commit({ ids: next, mode: state.mode })
        },
        unhide(id) {
          if (state.ids.indexOf(id) === -1) return
          commit({ ids: state.ids.filter((item) => item !== id), mode: state.mode })
        },
        clear() {
          if (state.ids.length > 0) commit({ ids: [], mode: state.mode })
        },
        /** 只清掉 Host 已不存在的记录；`existingIds` 必须是已就绪的完整基线。 */
        prune(existingIds) {
          const next = state.ids.filter((id) => existingIds.has(id))
          if (next.length !== state.ids.length) commit({ ids: next, mode: state.mode })
        },
      }
    }

    /**
     * 在 WorkspaceSource 上装过滤。返回 `{ ok, dispose, resolve, listenerCount }`：
     * ok 为 false 表示这条数据源不是预期形状，调用方应降级而不是硬打。
     *
     * `resolve(id)` 读**原始**基线快照（过滤前），用来给面板里的隐藏项取名字；
     * 过滤后的快照里已经没有被隐藏的行了，所以这是唯一的名字来源。
     *
     * 广播：优先借用官方控制器自己的 `invalidate()`（私有方法，语义正好是
     * "状态变了，微任务里 flush 一次"），它能叫醒在我们打补丁之前就订阅好的
     * 官方组件；拿不到时退回"订阅者同时挂到本地 store"的慢路径。
     */
    function installFilter(service, store) {
      const source = service?.list
      const inert = { ok: false, dispose: () => {}, resolve: () => null, raw: () => null, listenerCount: 0 }
      if (!source || typeof source.getSnapshot !== 'function' || typeof source.subscribe !== 'function') return inert
      const probe = source.getSnapshot()
      if (!isRecord(probe) || !Array.isArray(probe.items)) return inert

      const original = { getSnapshot: source.getSnapshot, subscribe: source.subscribe }
      let cachedBase = null
      let cachedVersion = -1
      let cachedValue = probe
      const hiddenIds = () => new Set(store.getIds())
      const tracked = new Set()
      const wakeModel = typeof source.invalidate === 'function' ? source.invalidate : null

      source.getSnapshot = function hiddenGetSnapshot() {
        const base = original.getSnapshot.call(this)
        if (!isRecord(base) || !Array.isArray(base.items)) return base
        const version = store.version()
        if (base === cachedBase && version === cachedVersion) return cachedValue
        cachedBase = base
        cachedVersion = version
        const items = filterItems(base.items, hiddenIds(), store.mode())
        cachedValue = items === base.items ? base : { ...base, items }
        return cachedValue
      }

      source.subscribe = function hiddenSubscribe(listener) {
        tracked.add(listener)
        const offModel = original.subscribe.call(this, listener)
        const offStore = wakeModel === null ? store.subscribe(listener) : null
        return () => {
          tracked.delete(listener)
          try { offModel() } catch {}
          if (offStore !== null) { try { offStore() } catch {} }
        }
      }

      const wake = () => {
        if (wakeModel === null) return
        try {
          wakeModel.call(source)
          return
        } catch (error) {
          console.warn(TAG + 'could not broadcast through the workspace controller', error)
        }
        for (const listener of [...tracked]) {
          try { listener() } catch (error) { console.warn(TAG + 'a workspace subscriber failed', error) }
        }
      }
      const offBridge = store.subscribe(wake)

      // Host 删掉一个工作区后，它的隐藏记录已经没有意义：基线就绪时顺手清掉。
      const offPrune = original.subscribe.call(source, () => {
        const base = original.getSnapshot.call(source)
        if (!isRecord(base) || base.phase !== 'ready' || !Array.isArray(base.items)) return
        store.prune(new Set(base.items.map((item) => item.workspaceId)))
      })

      return {
        ok: true,
        get listenerCount() {
          const internal = source.listeners
          return internal instanceof Set ? internal.size : tracked.size
        },
        /** 未经过滤的原始快照（诊断/名字查询用）。 */
        raw() {
          try {
            return original.getSnapshot.call(source)
          } catch {
            return null
          }
        },
        /** 按 id 到过滤前的基线里找这一行（取名字用）。 */
        resolve(id) {
          if (typeof id !== 'string' || id === '') return null
          let base
          try {
            base = original.getSnapshot.call(source)
          } catch {
            return null
          }
          if (!isRecord(base) || !Array.isArray(base.items)) return null
          return base.items.find((item) => item?.workspaceId === id) ?? null
        },
        dispose: () => {
          try { offBridge() } catch {}
          try { offPrune() } catch {}
          tracked.clear()
          source.getSnapshot = original.getSnapshot
          source.subscribe = original.subscribe
        },
      }
    }

    // ---------------------------------------------------------- 存储

    function readRaw(key) {
      try {
        return window.localStorage.getItem(key)
      } catch {
        return null
      }
    }

    function writeRaw(key, value) {
      try {
        window.localStorage.setItem(key, value)
      } catch (error) {
        console.warn(TAG + 'could not write the hidden list', error)
      }
    }

    function removeRaw(key) {
      try {
        window.localStorage.removeItem(key)
      } catch {}
    }

    /** 读当前状态；v1 存在时顺手迁移成 v2 并把旧键删掉。 */
    function loadStored() {
      const raw = readRaw(STORAGE_KEY)
      if (raw !== null) {
        const state = parseState(raw)
        removeRaw(LEGACY_KEYS[0])
        removeRaw(LEGACY_KEYS[1])
        return state
      }
      const legacy = readRaw(LEGACY_KEYS[0])
      if (legacy !== null) {
        const state = parseState(legacy)
        writeRaw(STORAGE_KEY, serializeState(state))
        removeRaw(LEGACY_KEYS[0])
        removeRaw(LEGACY_KEYS[1])
        return state
      }
      removeRaw(LEGACY_KEYS[1])
      return { ids: [], mode: DEFAULT_MODE }
    }

    function saveStored(state) {
      writeRaw(STORAGE_KEY, serializeState(state))
    }

    /**
     * 清空：先把名单写空（等于全部显示），再删掉数据键与历史键。
     * removeItem 只删持久化数据，不删代码；之后再次隐藏会自动把键写回来。
     */
    function purgeStored(mode) {
      writeRaw(STORAGE_KEY, serializeState({ ids: [], mode: normalizeMode(mode) }))
      removeRaw(STORAGE_KEY)
      for (const key of LEGACY_KEYS) removeRaw(key)
    }

    // ---------------------------------------------------------- 图标

    function glyph(size, children) {
      return h('svg', {
        width: size,
        height: size,
        viewBox: '0 0 16 16',
        fill: 'none',
        stroke: 'currentColor',
        strokeWidth: 1.4,
        strokeLinecap: 'round',
        strokeLinejoin: 'round',
        'aria-hidden': 'true',
        focusable: 'false',
        style: { display: 'block' },
      }, ...children)
    }

    function IconEyeOff({ size = 16 } = {}) {
      return glyph(size, [
        h('path', { key: 'eye', d: 'M2.1 8s2.2-3.5 5.9-3.5S13.9 8 13.9 8s-2.2 3.5-5.9 3.5S2.1 8 2.1 8Z' }),
        h('path', { key: 'slash', d: 'M3.2 13 12.8 3' }),
      ])
    }

    function IconClose({ size = 14 } = {}) {
      return glyph(size, [
        h('path', { key: 'a', d: 'M4.6 4.6l6.8 6.8' }),
        h('path', { key: 'b', d: 'M11.4 4.6l-6.8 6.8' }),
      ])
    }

    function IconSearch({ size = 14 } = {}) {
      return glyph(size, [
        h('circle', { key: 'c', cx: 7, cy: 7, r: 4.3 }),
        h('path', { key: 'l', d: 'M10.4 10.4 13.6 13.6' }),
      ])
    }

    // ---------------------------------------------------------- 样式

    const STYLES = `
/* ---- 主面板页 ---- */
.dsh-wsh-page {
  box-sizing: border-box;
  height: 100%;
  overflow: auto;
  padding: 28px clamp(24px, 4vw, 48px) 48px;
  color: var(--dsw-alias-label-primary);
  font-size: 14px;
  line-height: 1.6;
}
.dsh-wsh-inner { width: 100%; max-width: 960px; margin: 0 auto; }
html[data-platform="darwin"] .dsh-wsh-page {
  padding-top: calc(28px + var(--dsh-frame-top-clearance, 0px));
}
@media (max-width: 767px) {
  .dsh-wsh-page { padding-inline: 20px; }
}
.dsh-wsh-titleRow {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 12px;
  margin: 0 0 4px;
}
.dsh-wsh-title { margin: 0; font-size: 20px; font-weight: 500; line-height: 28px; }
.dsh-wsh-summary {
  display: inline-flex;
  align-items: center;
  height: 22px;
  padding: 0 8px;
  border-radius: 11px;
  background: var(--dsw-alias-interactive-bg-hover);
  color: var(--dsw-alias-label-secondary);
  font-size: 12px;
  line-height: 20px;
  white-space: nowrap;
}
.dsh-wsh-section { margin: 24px 0 0; padding: 16px 0 0; border-top: 0.5px solid var(--dsw-alias-border-l2); }
.dsh-wsh-sectionHead {
  margin: 0 0 8px;
  color: var(--dsw-alias-label-primary);
  font-size: 14px;
  font-weight: 500;
}
.dsh-wsh-sectionHeadRow {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  margin: 0 0 8px;
}
.dsh-wsh-sectionHeadRow .dsh-wsh-sectionHead { margin: 0; }
.dsh-wsh-modes { display: flex; flex-direction: column; gap: 2px; margin: 0 -8px; }
.dsh-wsh-mode {
  display: flex;
  align-items: center;
  gap: 10px;
  width: 100%;
  height: 34px;
  padding: 0 8px;
  border: 0;
  border-radius: 8px;
  background: transparent;
  color: var(--dsw-alias-label-primary);
  font: inherit;
  font-size: 14px;
  line-height: 22px;
  text-align: start;
  cursor: pointer;
}
.dsh-wsh-mode:hover { background: var(--dsw-alias-interactive-bg-hover); }
.dsh-wsh-mode:focus-visible { outline: 2px solid var(--dsw-alias-brand-primary); outline-offset: -2px; }
.dsh-wsh-radio {
  position: relative;
  flex: 0 0 auto;
  box-sizing: border-box;
  width: 14px;
  height: 14px;
  border: 1.5px solid var(--dsw-alias-border-l3);
  border-radius: 50%;
}
.dsh-wsh-mode[aria-checked="true"] .dsh-wsh-radio { border-color: var(--dsw-alias-brand-primary); }
.dsh-wsh-mode[aria-checked="true"] .dsh-wsh-radio::after {
  content: "";
  position: absolute;
  inset: 2.5px;
  border-radius: 50%;
  background: var(--dsw-alias-brand-primary);
}
.dsh-wsh-list { margin: 0; padding: 0; list-style: none; }
.dsh-wsh-search { position: relative; margin: 0 0 12px; }
.dsh-wsh-searchIcon {
  position: absolute;
  top: 50%;
  left: 10px;
  display: inline-flex;
  transform: translateY(-50%);
  color: var(--dsw-alias-label-tertiary);
  pointer-events: none;
}
.dsh-wsh-searchInput {
  box-sizing: border-box;
  width: 100%;
  height: 32px;
  padding: 0 10px 0 32px;
  border: 0.5px solid var(--dsw-alias-border-l2);
  border-radius: 8px;
  background: var(--dsw-alias-bg-layer-1);
  color: var(--dsw-alias-label-primary);
  font: inherit;
  font-size: 14px;
  line-height: 20px;
}
.dsh-wsh-searchInput::placeholder { color: var(--dsw-alias-label-tertiary); }
.dsh-wsh-searchInput:hover { border-color: var(--dsw-alias-border-l3); }
.dsh-wsh-searchInput:focus {
  outline: none;
  border-color: var(--dsw-alias-state-business-primary, var(--dsw-alias-brand-primary));
}
.dsh-wsh-searchInput::-webkit-search-cancel-button { cursor: pointer; }
.dsh-wsh-row {
  display: flex;
  align-items: center;
  gap: 10px;
  min-height: 36px;
  padding: 4px 8px;
  margin: 0 -8px;
  border-radius: 8px;
}
.dsh-wsh-row:hover { background: var(--dsw-alias-interactive-bg-hover); }
.dsh-wsh-meta { flex: 1 1 auto; min-width: 0; }
.dsh-wsh-name {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 14px;
  font-weight: 500;
  line-height: 23px;
}
.dsh-wsh-sub {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: var(--dsw-alias-label-tertiary);
  font-size: 13px;
  line-height: 21px;
}
.dsh-wsh-empty { padding: 6px 0; color: var(--dsw-alias-label-tertiary); font-size: 14px; line-height: 1.6; }
.dsh-wsh-action {
  flex: 0 0 auto;
  height: 26px;
  padding: 0 10px;
  border: 0.5px solid var(--dsw-alias-border-l2);
  border-radius: 6px;
  background: transparent;
  color: var(--dsw-alias-label-secondary);
  font: inherit;
  font-size: 13px;
  line-height: 20px;
  cursor: pointer;
}
.dsh-wsh-action:hover {
  border-color: var(--dsw-alias-border-l4);
  background: var(--dsw-alias-interactive-bg-hover);
  color: var(--dsw-alias-label-primary);
}
.dsh-wsh-action:focus-visible { outline: 2px solid var(--dsw-alias-brand-primary); outline-offset: 1px; }
.dsh-wsh-danger {
  height: 30px;
  padding: 0 12px;
  border: 0.5px solid var(--dsw-alias-border-l3);
  border-radius: 6px;
  background: transparent;
  color: var(--dsw-alias-state-danger-primary, var(--dsw-alias-label-primary));
  font: inherit;
  font-size: 13px;
  line-height: 20px;
  cursor: pointer;
}
.dsh-wsh-danger:hover { background: var(--dsw-alias-interactive-bg-hover); }
.dsh-wsh-danger:focus-visible { outline: 2px solid var(--dsw-alias-state-danger-primary, var(--dsw-alias-brand-primary)); outline-offset: 1px; }
.dsh-wsh-action:disabled, .dsh-wsh-danger:disabled { opacity: 0.45; cursor: default; background: transparent; }
.dsh-wsh-idleRow { display: flex; align-items: center; flex-wrap: wrap; gap: 10px; margin: 0 0 8px; }
.dsh-wsh-idleLabel { color: var(--dsw-alias-label-secondary); font-size: 14px; }
.dsh-wsh-number {
  box-sizing: border-box;
  width: 88px;
  height: 30px;
  padding: 0 8px;
  border: 0.5px solid var(--dsw-alias-border-l2);
  border-radius: 8px;
  background: var(--dsw-alias-bg-layer-1);
  color: var(--dsw-alias-label-primary);
  font: inherit;
  font-size: 14px;
  line-height: 20px;
}
.dsh-wsh-number:hover { border-color: var(--dsw-alias-border-l3); }
.dsh-wsh-number:focus { outline: none; border-color: var(--dsw-alias-state-business-primary, var(--dsw-alias-brand-primary)); }
.dsh-wsh-preview {
  margin: 10px 0 0;
  padding: 10px 12px;
  border: 0.5px solid var(--dsw-alias-border-l2);
  border-radius: 8px;
  background: var(--dsw-alias-bg-layer-1);
}
.dsh-wsh-previewFoot { display: flex; justify-content: flex-end; gap: 8px; margin-top: 10px; }
.dsh-wsh-hint { margin: 8px 0 0; color: var(--dsw-alias-label-tertiary); font-size: 13px; line-height: 20px; }
.dsh-wsh-done { margin: 8px 0 0; color: var(--dsw-alias-state-success-primary, var(--dsw-alias-label-secondary)); font-size: 13px; line-height: 20px; }

/* ---- 确认对话框（渲染在 shell.overlay 里，该层默认点击穿透） ---- */
.dsh-wsh-mask {
  position: fixed;
  inset: 0;
  pointer-events: auto;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 24px;
  background: rgba(0, 0, 0, 0.42);
}
.dsh-wsh-dialog {
  box-sizing: border-box;
  width: 100%;
  max-width: 420px;
  padding: 20px;
  border: 0.5px solid var(--dsw-alias-border-l2);
  border-radius: var(--dsw-radius-lg, 12px);
  background-color: var(--dsw-menu-surface-fill, var(--dsw-alias-bg-layer-2, #26262a));
  -webkit-backdrop-filter: var(--dsw-menu-backdrop-filter, blur(16px));
  backdrop-filter: var(--dsw-menu-backdrop-filter, blur(16px));
  box-shadow: var(--dsw-elevation-panel, var(--dsw-shadow-lv3, 0 18px 40px rgba(0, 0, 0, 0.32)));
  color: var(--dsw-alias-label-primary);
}
.dsh-wsh-dialogHead {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
}
.dsh-wsh-dialogTitle { margin: 0; font-size: 15px; font-weight: 600; }
.dsh-wsh-dialogBody {
  margin: 10px 0 0;
  color: var(--dsw-alias-label-secondary);
  font-size: 13px;
  line-height: 1.6;
}
.dsh-wsh-dialogFoot { display: flex; justify-content: flex-end; gap: 8px; margin-top: 20px; }
.dsh-wsh-x {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 22px;
  height: 22px;
  margin: -2px -4px 0 0;
  padding: 0;
  border: 0;
  border-radius: var(--dsw-radius-md, 6px);
  background: transparent;
  color: var(--dsw-alias-label-tertiary);
  cursor: pointer;
}
.dsh-wsh-x:hover { background: var(--dsw-alias-interactive-bg-hover); color: var(--dsw-alias-label-primary); }
.dsh-wsh-x:focus-visible { outline: 2px solid var(--dsw-alias-brand-primary); outline-offset: 1px; }
/* 确认框里的「确定」：与「取消」同一造型，只把颜色换成危险色。 */
.dsh-wsh-primary {
  height: 26px;
  padding: 0 10px;
  border: 0.5px solid var(--dsw-alias-state-danger-primary, #e5484d);
  border-radius: 6px;
  background: transparent;
  color: var(--dsw-alias-state-danger-primary, #e5484d);
  font: inherit;
  font-size: 13px;
  line-height: 20px;
  cursor: pointer;
}
.dsh-wsh-primary:hover {
  border-color: var(--dsw-alias-state-danger-primary, #e5484d);
  background: var(--dsw-alias-interactive-bg-hover);
  color: var(--dsw-alias-state-danger-primary, #e5484d);
}
.dsh-wsh-primary:focus-visible { outline: 2px solid var(--dsw-alias-state-danger-primary, #e5484d); outline-offset: 1px; }
`

    function ensureStyles() {
      if (typeof document === 'undefined') return
      if (document.getElementById(STYLE_ID) !== null) return
      const node = document.createElement('style')
      node.id = STYLE_ID
      node.textContent = STYLES
      document.head.appendChild(node)
    }

    /** 生成「调暗」规则：只在 `all` 模式下、且确有隐藏项时才有内容。 */
    function dimRules(ids, mode) {
      if (normalizeMode(mode) !== 'all') return ''
      if (!Array.isArray(ids) || ids.length === 0) return ''
      return ids.map((id) =>
        `[data-row-key="workspace:${id}"] { opacity: 0.5; }\n` +
        `[data-row-key="workspace:${id}"]:hover, [data-row-key="workspace:${id}"]:focus-within { opacity: 0.85; }`,
      ).join('\n')
    }

    // ------------------------------------------------------ 组件

    /** 侧栏面板列表里的一行图标（owner props: size / active）。 */
    function SidebarPanelIcon(props) {
      const size = props && typeof props.size === 'number' ? props.size : 16
      return h(IconEyeOff, { size })
    }

    function useStoreState(store) {
      const [state, setState] = useState(() => (store ? store.getSnapshot() : { ids: [], mode: DEFAULT_MODE }))
      useEffect(() => {
        if (!store) return undefined
        setState(store.getSnapshot())
        return store.subscribe(() => { setState(store.getSnapshot()) })
      }, [store])
      return state
    }

    /** 极简信号：读当前值 + 订阅变更。对话框显隐用它，不引入额外机制。 */
    function createSignal(initial) {
      let value = initial
      const listeners = new Set()
      return {
        get: () => value,
        set(next) {
          if (next === value) return
          value = next
          for (const listener of [...listeners]) {
            try { listener() } catch {}
          }
        },
        subscribe(listener) {
          listeners.add(listener)
          return () => { listeners.delete(listener) }
        },
      }
    }

    function useSignalValue(signal) {
      const [value, setValue] = useState(() => (signal ? signal.get() : null))
      useEffect(() => {
        if (!signal) return undefined
        setValue(signal.get())
        return signal.subscribe(() => setValue(signal.get()))
      }, [signal])
      return value
    }

    /**
     * 清空确认框：注册在 root 的 `shell.overlay`（官方 list 槽，frame-wide 浮层）。
     *
     * 三个必须遵守的点：
     * 1. 该层默认**点击穿透**，条目要自己 `pointer-events: auto`，否则拦不住背景、也点不到按钮；
     * 2. 该槽是常驻渲染的，没请求时必须 `return null`；
     * 3. hooks 必须在提前 return 之前全部调用完。
     */
    function PurgeDialogEntry(props) {
      const t = typeof props.t === 'function' ? props.t : (key) => key
      const { dialog, store, purge } = props
      if (!dialog || typeof dialog.get !== 'function') return null
      const request = useSignalValue(dialog) || { open: false, doneAt: 0 }
      const open = request.open === true
      const cancelRef = useRef(null)
      const dialogRef = useRef(dialog)
      dialogRef.current = dialog
      const doneAtRef = useRef(request.doneAt)
      doneAtRef.current = request.doneAt

      useEffect(() => {
        if (!open) return undefined
        if (cancelRef.current && typeof cancelRef.current.focus === 'function') cancelRef.current.focus()
        const cancel = () => dialogRef.current.set({ open: false, doneAt: doneAtRef.current })
        const onKeyDown = (event) => {
          if (event.key === 'Escape') {
            event.stopPropagation()
            cancel()
          }
        }
        window.addEventListener('keydown', onKeyDown, true)
        return () => window.removeEventListener('keydown', onKeyDown, true)
      }, [open])

      if (!open) return null

      const count = store && typeof store.getIds === 'function' ? store.getIds().length : 0
      const close = () => { dialogRef.current.set({ open: false, doneAt: doneAtRef.current }) }
      const confirm = () => {
        try {
          if (typeof purge === 'function') purge()
          else if (store) store.clear()
        } catch (error) {
          console.warn(TAG + 'could not clear the hidden list', error)
        }
        dialogRef.current.set({ open: false, doneAt: Date.now() })
      }

      return h('div', {
        className: 'dsh-wsh-mask',
        onMouseDown: (event) => { if (event.target === event.currentTarget) close() },
      },
      h('div', {
        className: 'dsh-wsh-dialog',
        role: 'dialog',
        'aria-modal': 'true',
        'aria-labelledby': 'dsh-wsh-dialog-title',
      },
      h('div', { className: 'dsh-wsh-dialogHead' },
        h('h2', { className: 'dsh-wsh-dialogTitle', id: 'dsh-wsh-dialog-title' }, t('purge.title')),
        h('button', {
          type: 'button',
          className: 'dsh-wsh-x',
          'aria-label': t('purge.cancel'),
          onClick: close,
        }, h(IconClose, { size: 14 }))),
      h('p', { className: 'dsh-wsh-dialogBody' },
        count > 0 ? t('purge.body').replace('{n}', String(count)) : t('purge.body.empty')),
      h('div', { className: 'dsh-wsh-dialogFoot' },
        h('button', {
          ref: cancelRef,
          type: 'button',
          className: 'dsh-wsh-action',
          onClick: close,
        }, t('purge.cancel')),
        h('button', {
          type: 'button',
          className: 'dsh-wsh-primary',
          onClick: confirm,
        }, t('purge.confirm')))))
    }

    /** 插件自己的面板页：显示范围、隐藏名单、清空（确认框走 shell.overlay）。 */
    function WorkspaceHidePanel(props) {
      const t = typeof props.t === 'function' ? props.t : (key) => key
      const { store, lookup, dialog, idle } = props
      const state = useStoreState(store)
      const request = useSignalValue(dialog) || { open: false, doneAt: 0 }
      const [query, setQuery] = useState('')
      const [days, setDays] = useState('30')
      const [preview, setPreview] = useState(null)
      if (!store || typeof store.getSnapshot !== 'function') return null

      const ids = state.ids
      const mode = state.mode
      const needle = query.trim().toLowerCase()
      const visibleIds = needle === ''
        ? ids
        : ids.filter((id) => {
          const item = typeof lookup === 'function' ? lookup(id) : null
          const hay = [id, item?.title, item?.path]
            .filter((part) => typeof part === 'string' && part !== '')
            .join(' ')
            .toLowerCase()
          return hay.indexOf(needle) !== -1
        })
      const idleRows = typeof idle === 'function' ? idle() : []
      const daysNum = Number.parseInt(days, 10)
      const cutoff = Number.isFinite(daysNum) && daysNum > 0 ? Date.now() - daysNum * 86400000 : null
      const idleCandidates = cutoff === null
        ? []
        : idleRows.filter((row) => !store.isHidden(row.id) && row.running !== true && typeof row.last === 'number' && row.last < cutoff)
      const summary = ids.length > 0
        ? t('panel.summary.on').replace('{n}', String(ids.length))
        : t('panel.summary.off')

      const rows = visibleIds.map((id) => {
        const item = typeof lookup === 'function' ? lookup(id) : null
        const name = item && typeof item.title === 'string' && item.title !== ''
          ? item.title
          : (item && typeof item.path === 'string' && item.path !== '' ? item.path : id)
        return h('li', { key: id, className: 'dsh-wsh-row' },
          h('div', { className: 'dsh-wsh-meta' },
            h('div', { className: 'dsh-wsh-name', title: name }, name),
            item === null || item === undefined
              ? h('div', { className: 'dsh-wsh-sub' }, t('panel.list.missing'))
              : h('div', { className: 'dsh-wsh-sub', title: String(item.path ?? '') }, String(item.path ?? id))),
          h('button', {
            type: 'button',
            className: 'dsh-wsh-action',
            onClick: () => { store.unhide(id) },
          }, t('panel.show')))
      })

      const modeRow = (value, label) => h('button', {
        key: value,
        type: 'button',
        className: 'dsh-wsh-mode',
        role: 'radio',
        'aria-checked': mode === value ? 'true' : 'false',
        onClick: () => { store.setMode(value) },
      },
      h('span', { className: 'dsh-wsh-radio', 'aria-hidden': 'true' }),
      h('span', null, label))

      const done = request.doneAt > 0 && ids.length === 0

      return h('div', { className: 'dsh-wsh-page' },
        h('div', { className: 'dsh-wsh-inner' },
          h('div', { className: 'dsh-wsh-titleRow' },
            h('h1', { className: 'dsh-wsh-title' }, t('panel.heading')),
            h('span', { className: 'dsh-wsh-summary' }, summary)),

          h('section', { className: 'dsh-wsh-section' },
            h('h2', { className: 'dsh-wsh-sectionHead' }, t('panel.mode.title')),
            h('div', { className: 'dsh-wsh-modes', role: 'radiogroup', 'aria-label': t('panel.mode.title') },
              modeRow('hide', t('panel.mode.hide')),
              modeRow('all', t('panel.mode.all')),
              modeRow('only', t('panel.mode.only')))),

          h('section', { className: 'dsh-wsh-section' },
            h('h2', { className: 'dsh-wsh-sectionHead' }, t('panel.idle.title')),
            h('div', { className: 'dsh-wsh-idleRow' },
              h('label', { className: 'dsh-wsh-idleLabel', htmlFor: 'dsh-wsh-idle-days' }, t('panel.idle.days')),
              h('input', {
                id: 'dsh-wsh-idle-days',
                type: 'number',
                min: '1',
                max: '3650',
                className: 'dsh-wsh-number',
                value: days,
                'aria-label': t('panel.idle.days'),
                onChange: (event) => { setDays(event.target.value); setPreview(null) },
              }),
              h('button', {
                type: 'button',
                className: 'dsh-wsh-action',
                disabled: idleCandidates.length === 0,
                onClick: () => { setPreview(idleCandidates) },
              }, t('panel.idle.preview').replace('{n}', String(idleCandidates.length)))),
            h('p', { className: 'dsh-wsh-hint' }, t('panel.idle.hint')),
            preview === null
              ? null
              : h('div', { className: 'dsh-wsh-preview' },
                preview.length === 0
                  ? h('div', { className: 'dsh-wsh-empty' }, t('panel.idle.empty'))
                  : h('ul', { className: 'dsh-wsh-list' }, preview.map((row) => h('li', { key: row.id, className: 'dsh-wsh-row' },
                    h('div', { className: 'dsh-wsh-meta' },
                      h('div', { className: 'dsh-wsh-name', title: String(row.item?.path ?? '') }, String(row.item?.title ?? row.item?.path ?? row.id)),
                      h('div', { className: 'dsh-wsh-sub' },
                        t('panel.idle.last').replace('{date}', new Date(row.last).toLocaleDateString())))))),
                h('div', { className: 'dsh-wsh-previewFoot' },
                  h('button', {
                    type: 'button',
                    className: 'dsh-wsh-action',
                    onClick: () => { setPreview(null) },
                  }, t('panel.idle.cancel')),
                  h('button', {
                    type: 'button',
                    className: 'dsh-wsh-danger',
                    disabled: preview.length === 0,
                    onClick: () => {
                      store.hideMany(preview.map((row) => row.id))
                      setPreview(null)
                    },
                  }, t('panel.idle.confirm').replace('{n}', String(preview.length)))))),

          h('section', { className: 'dsh-wsh-section' },
            h('div', { className: 'dsh-wsh-sectionHeadRow' },
              h('h2', { className: 'dsh-wsh-sectionHead' }, t('panel.list.title')),
              ids.length > 0
                ? h('button', {
                  type: 'button',
                  className: 'dsh-wsh-action',
                  onClick: () => { store.clear() },
                }, t('panel.showAll'))
                : null),
            ids.length > 0
              ? h('div', { className: 'dsh-wsh-search' },
                h('span', { className: 'dsh-wsh-searchIcon', 'aria-hidden': 'true' }, h(IconSearch, { size: 14 })),
                h('input', {
                  type: 'search',
                  className: 'dsh-wsh-searchInput',
                  value: query,
                  placeholder: t('panel.search.placeholder'),
                  'aria-label': t('panel.search.placeholder'),
                  onChange: (event) => setQuery(event.target.value),
                }))
              : null,
            ids.length === 0
              ? h('div', { className: 'dsh-wsh-empty' }, t('panel.list.empty'))
              : (visibleIds.length === 0
                ? h('div', { className: 'dsh-wsh-empty' }, t('panel.search.empty'))
                : h('ul', { className: 'dsh-wsh-list' }, rows))),

          h('section', { className: 'dsh-wsh-section' },
            h('button', {
              type: 'button',
              className: 'dsh-wsh-danger',
              onClick: () => { if (dialog) dialog.set({ open: true, doneAt: 0 }) },
            }, t('panel.purge')),
            h('p', { className: 'dsh-wsh-hint' }, t('panel.purge.hint')),
            done ? h('p', { className: 'dsh-wsh-done', role: 'status' }, t('panel.purge.done')) : null)))
    }

    // ---------------------------------------------------------- apply

    function apply(ctx) {
      const t = ctx.locale.bind(LOCALE_NS)

      ctx.effect(() => ctx.locale.register(LOCALE_NS, { zh, en }), TAG + 'copy dictionaries')
      ctx.effect(() => {
        ensureStyles()
        return () => {
          if (typeof document === 'undefined') return
          document.getElementById(STYLE_ID)?.remove()
        }
      }, TAG + 'styles')

      const store = createHiddenStore(loadStored(), saveStored)

      // 0) 面板要用的名字查询：指向当前装好的过滤器；降级时返回 null。
      let installed = { ok: false, resolve: () => null, listenerCount: 0, dispose: () => {} }
      const lookup = (id) => {
        try {
          return installed.ok ? installed.resolve(id) : null
        } catch {
          return null
        }
      }
      const purge = () => {
        store.clear()
        purgeStored(store.mode())
      }

      /**
       * 闲置候选：逐个工作区算出「最后活动时间」（毫秒）与是否在运行。
       * 时间来源（本机实测确认）：`ctx.sessions.list` 的 `SessionSummary`，
       * 取 `projectionValues.sessionListMetadata.lastPromptAt`，缺失时退回 `updatedAt`；
       * 一个会话都没有的工作区退回 `createdAt`。工作区自身的 `updatedAt` 是
       * last-mutation（改名/排序），不能当活动时间，这里不使用。
       */
      const readIdle = () => {
        const base = installed.raw ? installed.raw() : null
        const items = isRecord(base) && Array.isArray(base.items) ? base.items : []
        let sessions = null
        try {
          sessions = ctx.get('sessions')
        } catch {
          sessions = null
        }
        let byId = {}
        try {
          byId = sessions?.list?.getSnapshot?.()?.byId ?? {}
        } catch {
          byId = {}
        }
        const out = []
        for (const item of items) {
          if (!isRecord(item) || typeof item.workspaceId !== 'string') continue
          const sessionIds = Array.isArray(item.sessionIds) ? item.sessionIds : []
          let last = null
          let running = false
          for (const sid of sessionIds) {
            const row = byId[sid]
            if (!isRecord(row)) continue
            if (row.running === true) running = true
            const at = row.projectionValues?.sessionListMetadata?.lastPromptAt ?? row.updatedAt
            if (typeof at === 'number' && Number.isFinite(at) && (last === null || at > last)) last = at
          }
          if (last === null) {
            const created = Date.parse(typeof item.createdAt === 'string' ? item.createdAt : '')
            last = Number.isFinite(created) ? created : null
          }
          out.push({ id: item.workspaceId, item, last, running, sessionCount: sessionIds.length })
        }
        return out
      }
      /** 清空确认框的显隐（`shell.overlay` 里的那条注册读它）。 */
      const purgeDialog = createSignal({ open: false, doneAt: 0 })

      // 0.5) 「全部工作区」模式下把已隐藏的行调暗。
      //      只写我们自己的样式表，不去改官方行节点；官方行自带
      //      `data-row-key="workspace:<id>"`，属性若改名这里静默失效，功能不受影响。
      ctx.effect(() => {
        if (typeof document === 'undefined') return undefined
        let node = document.getElementById(DIM_STYLE_ID)
        if (node === null) {
          node = document.createElement('style')
          node.id = DIM_STYLE_ID
          document.head.appendChild(node)
        }
        const sync = () => { node.textContent = dimRules(store.getIds(), store.mode()) }
        sync()
        const off = store.subscribe(sync)
        return () => {
          off()
          node.remove()
        }
      }, TAG + 'dim hidden rows')

      // 1) 核心：Workspace 列表投影。
      ctx.effect(() => {
        const filter = installFilter(ctx.get('workspaces'), store)
        installed = filter
        if (!filter.ok) {
          console.warn(TAG + 'the Workspace list source is not the expected observable; hiding is inactive.')
          return () => { installed = { ok: false, resolve: () => null, listenerCount: 0, dispose: () => {} } }
        }
        return () => {
          filter.dispose()
          installed = { ok: false, resolve: () => null, listenerCount: 0, dispose: () => {} }
        }
      }, TAG + 'workspace list filter')

      // 2) 工作区行右键/省略号：隐藏 / 取消隐藏（只记 id）。
      ctx.effect(() => ctx.contextMenus.register({
        id: 'workspace-hide.menu',
        target: 'workspace',
        order: 350,
        resolve: ({ workspaceId }) => {
          if (typeof workspaceId !== 'string' || workspaceId === '') return []
          if (store.isHidden(workspaceId)) {
            return [{
              id: 'unhide',
              label: t('menu.unhide'),
              icon: { key: 'workspace.hide' },
              run: () => { store.unhide(workspaceId) },
            }]
          }
          return [{
            id: 'hide',
            label: t('menu.hide'),
            icon: { key: 'workspace.hide' },
            separatorBefore: true,
            run: () => { store.hide(workspaceId) },
          }]
        },
      }), TAG + 'workspace menu action')

      // 3) 上述菜单项的图标。
      ctx.slots.inject('contextMenu.icon', () => ctx.slots.register(
        { name: 'contextMenu.icon', key: 'workspace.hide' },
        IconEyeOff,
      ))

      // 4) 插件自己的主面板页。
      const openPanel = () => {
        try {
          const layout = ctx.get('layout')
          if (layout && typeof layout.selectPanel === 'function') {
            layout.selectPanel(PANEL_ID)
            return true
          }
        } catch (error) {
          console.warn(TAG + 'could not open the panel', error)
        }
        return false
      }

      ctx.effect(() => {
        let off = null
        try {
          off = ctx.slots.register({
            name: 'main',
            key: PANEL_ID,
            locale: LOCALE_NS,
            inject: () => ({ t, store, lookup, purge, dialog: purgeDialog, idle: readIdle }),
          }, WorkspaceHidePanel)
        } catch (error) {
          console.warn(TAG + 'the main panel seat is not available', error)
        }
        return () => {
          try { if (typeof off === 'function') off() } catch {}
        }
      }, TAG + 'workspace hide panel')

      // 5) 侧栏面板列表里的一行（点它选中上面的主面板）。
      ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({
        name: 'sidebar.panellist',
        id: PANEL_ID,
        order: PANEL_ORDER,
        label: () => t('panel.title'),
        locale: LOCALE_NS,
      }, SidebarPanelIcon))

      // 6) 清空确认框：注册到 root 的 `shell.overlay`。
      //    官方契约（ui-layout）：kind 'list'、scope 'root'、无 owner props、
      //    该层默认 click-through，条目要自己 pointer-events: auto。
      ctx.slots.inject('shell.overlay', () => ctx.slots.register({
        name: 'shell.overlay',
        id: 'workspace-hide.purge',
        order: 500,
        locale: LOCALE_NS,
        inject: () => ({ t, store, purge, dialog: purgeDialog }),
      }, PurgeDialogEntry))

      // 7) 诊断入口：控制台里能用。
      ctx.effect(() => {
        const api = {
          list: () => store.getIds().slice(),
          mode: () => store.mode(),
          setMode: (mode) => { store.setMode(mode); return store.mode() },
          hide: (workspaceId) => { store.hide(workspaceId); return store.isHidden(workspaceId) },
          unhide: (workspaceId) => { store.unhide(workspaceId); return !store.isHidden(workspaceId) },
          clear: () => { purge(); return true },
          open: () => openPanel(),
          /**
           * 探针：确认「闲置天数」的时间来源。
           * 控制台跑 `copy(JSON.stringify(__dshWorkspaceHide.dump(), null, 2))` 贴回来。
           */
          dump: () => {
            const out = { workspaceCount: 0, sessionService: null, sessionPhase: null, workspaces: [], sessions: {}, coverage: {} }
            const base = installed.raw ? installed.raw() : null
            const items = isRecord(base) && Array.isArray(base.items) ? base.items : []
            out.workspaceCount = items.length
            out.workspaces = items.slice(0, 6).map((item) => ({
              keys: Object.keys(item),
              workspaceId: item.workspaceId,
              title: item.title,
              createdAt: item.createdAt,
              updatedAt: item.updatedAt,
              sessionIds: Array.isArray(item.sessionIds) ? item.sessionIds.length : null,
            }))

            let sessions = null
            try {
              sessions = ctx.get('sessions')
            } catch {
              sessions = null
            }
            out.sessionService = sessions ? Object.keys(sessions).slice(0, 12) : null
            if (!sessions || !sessions.list || typeof sessions.list.getSnapshot !== 'function') return out

            const state = sessions.list.getSnapshot()
            out.sessionPhase = state?.phase ?? null
            const ids = Array.isArray(state?.ids) ? state.ids : []
            const byId = state?.byId ?? {}
            out.sessions = {
              count: ids.length,
              sample: ids.slice(0, 5).map((id) => {
                const row = byId[id]
                return {
                  id,
                  keys: row ? Object.keys(row) : null,
                  updatedAt: row?.updatedAt ?? null,
                  updatedAtType: row ? typeof row.updatedAt : null,
                  lastPromptAt: row?.projectionValues?.sessionListMetadata?.lastPromptAt ?? null,
                  cwd: row?.cwd ?? null,
                  running: row?.running ?? null,
                  blank: row?.blank ?? null,
                }
              }),
            }

            // 覆盖率：会话落在工作区路径下、却没出现在该工作区 sessionIds 里的数量。
            const byPath = new Map()
            const accounted = new Set()
            for (const item of items) {
              if (typeof item.path !== 'string') continue
              byPath.set(item.path.toLowerCase(), item)
              for (const sid of item.sessionIds ?? []) accounted.add(sid)
            }
            let cwdMatched = 0
            let missingFromSessionIds = 0
            for (const id of ids) {
              const row = byId[id]
              if (!row || typeof row.cwd !== 'string') continue
              const owner = byPath.get(row.cwd.toLowerCase())
              if (!owner) continue
              cwdMatched += 1
              if (!(owner.sessionIds ?? []).includes(id)) missingFromSessionIds += 1
            }
            out.coverage = {
              sessionsAccountedInWorkspaces: accounted.size,
              sessionsWithMatchingCwd: cwdMatched,
              cwdMatchedButNotListed: missingFromSessionIds,
            }
            return out
          },
          stats: () => ({
            hidden: store.getIds().length,
            mode: store.mode(),
            listeners: installed.ok ? installed.listenerCount : 0,
          }),
        }
        window.__dshWorkspaceHide = api
        return () => {
          if (window.__dshWorkspaceHide === api) delete window.__dshWorkspaceHide
        }
      }, TAG + 'debug api')
    }

    const inject = ['slots', 'locale', 'contextMenus', 'workspaces']

    exports.apply = apply
    exports.inject = inject
    // Node 侧单元测试用的纯函数。
    exports.lib = {
      STORAGE_KEY,
      LEGACY_KEYS,
      PANEL_ID,
      MODES,
      normalizeIds,
      normalizeMode,
      parseState,
      serializeState,
      filterItems,
      createHiddenStore,
      installFilter,
      loadStored,
      saveStored,
      purgeStored,
    }
    return module.exports
  },
})
