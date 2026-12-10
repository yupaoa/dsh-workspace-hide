/**
 * dsh-workspace-hide — Client half.
 *
 * 只做一件事：给「工作区列表」加一层隐藏投影。
 *
 * 官方 UI（侧栏 WorkspaceBrowser、hero 的 WorkspacePicker）读的是同一条数据：
 * `ctx.get('workspaces').list`（WorkspaceSource: getSnapshot/subscribe），
 * 它被 `ctx.slots.provideRoot({ hooks: { workspaces: workspaces.list } })`
 * 绑成全局的 `useWorkspaces`。渲染器在每次渲染时**动态**调用
 * `source.getSnapshot()`（`bindSnapshotSelector`），所以在本对象上包装这两个
 * 方法，侧栏三种分组、树形分组、新建会话选择器会同时生效——官方插件一行不改。
 *
 * 隐藏只存浏览器 localStorage，Host 侧的工作区与会话照常载入。
 * 任何一步不符合预期时，本插件降级为「什么都不隐藏」，只打一条 warn。
 */
window.__ModuleLoader__.load({
  id: 'dsh-workspace-hide',
  factory: (require) => {
    var module = { exports: {} }
    var exports = module.exports
    Object.defineProperty(exports, Symbol.toStringTag, { value: 'Module' })

    const React = require('react')
    const h = React.createElement
    const { useState, useEffect, useRef } = React

    let createPortal = null
    try {
      const reactDom = require('react-dom')
      if (typeof reactDom?.createPortal === 'function') createPortal = reactDom.createPortal
    } catch {
      createPortal = null
    }

    const LOCALE_NS = 'workspaceHide'
    const STORAGE_KEY = 'dsh-workspace-hide/v1'
    const DEBUG_KEY = 'dsh-workspace-hide/debug'
    const STYLE_ID = 'dsh-workspace-hide/styles'
    const TAG = 'dsh-workspace-hide:'

    function readDebugFlag() {
      try {
        return window.localStorage.getItem(DEBUG_KEY) === '1'
      } catch {
        return false
      }
    }

    function writeDebugFlag(value) {
      try {
        if (value) window.localStorage.setItem(DEBUG_KEY, '1')
        else window.localStorage.removeItem(DEBUG_KEY)
      } catch {}
    }

    // ------------------------------------------------------------ 文案

    const zh = {
      'menu.hide': '隐藏工作区',
      'menu.unhide': '取消隐藏',
      'button.title': '隐藏的工作区',
      'panel.title': '隐藏的工作区',
      'panel.empty': '没有隐藏的工作区',
      'panel.hint': '隐藏只影响这里的显示：工作区与它的会话照常载入。',
      'panel.unhide': '显示',
      'panel.unhideAll': '全部显示',
      'panel.close': '关闭',
    }

    const en = {
      'menu.hide': 'Hide workspace',
      'menu.unhide': 'Unhide workspace',
      'button.title': 'Hidden workspaces',
      'panel.title': 'Hidden workspaces',
      'panel.empty': 'No hidden workspaces',
      'panel.hint': 'Hiding only affects this list; the workspace and its sessions still load.',
      'panel.unhide': 'Show',
      'panel.unhideAll': 'Show all',
      'panel.close': 'Close',
    }

    // ------------------------------------------------------- 纯逻辑部分
    // 这些函数不碰 React / DOM，Node 侧直接跑单元测试（exports.lib）。

    function isRecord(value) {
      return value !== null && typeof value === 'object' && !Array.isArray(value)
    }

    /** 清洗隐藏记录：丢掉非法项与重复 id（Host 的 Workspace id 永不复用）。 */
    function normalizeRecords(input) {
      if (!Array.isArray(input)) return []
      const seen = new Set()
      const out = []
      for (const raw of input) {
        if (!isRecord(raw)) continue
        const id = typeof raw.id === 'string'
          ? raw.id
          : (typeof raw.workspaceId === 'string' ? raw.workspaceId : '')
        if (id === '' || seen.has(id)) continue
        seen.add(id)
        out.push({
          id,
          path: typeof raw.path === 'string' ? raw.path : '',
          title: typeof raw.title === 'string' ? raw.title : '',
          at: typeof raw.at === 'string' ? raw.at : '',
        })
      }
      return out
    }

    /** 读 localStorage 的原始字符串；坏数据一律当成「没有隐藏项」。 */
    function parseHidden(raw) {
      if (typeof raw !== 'string' || raw === '') return []
      try {
        const data = JSON.parse(raw)
        if (Array.isArray(data)) return normalizeRecords(data)
        if (isRecord(data)) return normalizeRecords(data.hidden)
        return []
      } catch {
        return []
      }
    }

    function serializeHidden(records) {
      return JSON.stringify({ version: 1, hidden: normalizeRecords(records) })
    }

    /** 过滤 Workspace 行；没有东西要隐藏时返回原数组（保持引用身份）。 */
    function filterItems(items, hiddenIds) {
      if (!Array.isArray(items)) return items
      if (hiddenIds.size === 0) return items
      const next = items.filter((item) => !hiddenIds.has(item?.workspaceId))
      return next.length === items.length ? items : next
    }

    /**
     * 隐藏集合的本地状态。快照引用稳定（React 的 useSyncExternalStore 与
     * `useWorkspaces(state => ...)` 都靠它判等），每次变更 bump 一次 version。
     */
    function createHiddenStore(initial, save) {
      let records = normalizeRecords(initial)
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
        records = normalizeRecords(next)
        version += 1
        try {
          save?.(records)
        } catch (error) {
          console.warn(TAG + 'could not persist the hidden list', error)
        }
        notify()
      }

      return {
        version: () => version,
        getSnapshot: () => records,
        subscribe(listener) {
          listeners.add(listener)
          return () => { listeners.delete(listener) }
        },
        isHidden: (id) => records.some((record) => record.id === id),
        hide(record) {
          if (!isRecord(record) || typeof record.id !== 'string' || record.id === '') return
          if (records.some((item) => item.id === record.id)) return
          commit([...records, {
            id: record.id,
            path: typeof record.path === 'string' ? record.path : '',
            title: typeof record.title === 'string' ? record.title : '',
            at: typeof record.at === 'string' ? record.at : '',
          }])
        },
        unhide(id) {
          if (!records.some((record) => record.id === id)) return
          commit(records.filter((record) => record.id !== id))
        },
        clear() {
          if (records.length > 0) commit([])
        },
        /** 只清掉 Host 已不存在的记录；`existingIds` 必须是已就绪的完整基线。 */
        prune(existingIds) {
          const next = records.filter((record) => existingIds.has(record.id))
          if (next.length !== records.length) commit(next)
        },
      }
    }

    /**
     * 计时与诊断。默认只维护一个对象（零开销）；把 localStorage 的
     * `dsh-workspace-hide/debug` 设为 `'1'`（或调用 `__dshWorkspaceHide.debug(true)`）
     * 才会在控制台打印每条耗时。
     *
     * 打点是回答"到底慢在哪"的唯一办法：
     * - 首次读取：变更提交后，官方第一次重读快照的时刻（差 → 通知没送到）
     * - 下一帧：下一次 rAF（差 → 官方渲染/布局是瓶颈）
     */
    const metrics = {
      enabled: false,
      record: null,
      last: null,
      /** @param listeners - 帧回调里再取，避免与安装顺序耦合。 */
      begin(listeners) {
        const start = nowMs()
        const entry = { start, firstRead: null, frame: null, listeners: 0, hidden: null }
        this.record = entry
        const finish = () => {
          if (this.record !== entry) return
          entry.frame = nowMs() - start
          try {
            entry.listeners = listeners()
            entry.hidden = null
          } catch {}
          this.record = null
          this.last = entry
          if (this.enabled) {
            console.info(TAG + '变更 → 首次读取 ' + msText(entry.firstRead) + ' · 下一帧 ' + msText(entry.frame) + ' · 订阅者 ' + entry.listeners)
          }
        }
        if (typeof requestAnimationFrame === 'function') requestAnimationFrame(finish)
        else setTimeout(finish, 16)
      },
      firstRead() {
        const entry = this.record
        if (entry === null || entry.firstRead !== null) return
        entry.firstRead = nowMs() - entry.start
      },
    }

    function nowMs() {
      return typeof performance !== 'undefined' && typeof performance.now === 'function' ? performance.now() : Date.now()
    }

    function msText(value) {
      return value === null ? '—' : value.toFixed(1) + ' ms'
    }

    /**
     * 在 WorkspaceSource 上装过滤。返回 `{ ok, dispose, listenerCount }`：
     * ok 为 false 表示这条数据源不是预期形状，调用方应降级而不是硬打。
     *
     * 广播（隐藏/显示之后怎么叫醒 UI）有两条路：
     *
     * 1. 首选：借用官方控制器自己的 `invalidate()`（私有方法，语义正好是
     *    "状态变了，微任务里 flush 一次"）。它的 `flush()` 会遍历 `listeners`
     *    集合——**包括在我们打补丁之前就已经订阅好的官方组件**——把它们全部
     *    叫醒重读快照。这是我们唯一能确定"官方侧栏真的收到"的路径；只靠本地
     *    store 通知，早先订阅的监听者根本收不到，界面只能靠下一次无关重渲染
     *    顺带刷新（表现为固定一两秒的延迟）。
     *
     * 2. 兜底：拿不到 `invalidate`（版本改名等）时，退回"订阅者同时挂到本地
     *    store"的旧行为——慢，但一定不会卡死。
     *
     * 两条路都只是"通知"，不写任何 Host 状态，出问题最多是回到旧行为。
     */
    function installFilter(service, store) {
      const source = service?.list
      const inert = { ok: false, dispose: () => {}, listenerCount: 0 }
      if (!source || typeof source.getSnapshot !== 'function' || typeof source.subscribe !== 'function') return inert
      const probe = source.getSnapshot()
      if (!isRecord(probe) || !Array.isArray(probe.items)) return inert

      const original = { getSnapshot: source.getSnapshot, subscribe: source.subscribe }
      let cachedBase = null
      let cachedVersion = -1
      let cachedValue = probe
      const hiddenIds = () => new Set(store.getSnapshot().map((record) => record.id))
      /** 订阅者登记簿：`invalidate()` 不可用/抛错时用它兜底点名。 */
      const tracked = new Set()
      const wakeModel = typeof source.invalidate === 'function' ? source.invalidate : null

      source.getSnapshot = function hiddenGetSnapshot() {
        const base = original.getSnapshot.call(this)
        if (!isRecord(base) || !Array.isArray(base.items)) return base
        const version = store.version()
        if (base === cachedBase && version === cachedVersion) return cachedValue
        cachedBase = base
        cachedVersion = version
        const items = filterItems(base.items, hiddenIds())
        cachedValue = items === base.items ? base : { ...base, items }
        metrics.firstRead()
        return cachedValue
      }

      source.subscribe = function hiddenSubscribe(listener) {
        tracked.add(listener)
        const offModel = original.subscribe.call(this, listener)
        // 兜底路径才需要把监听者挂到本地 store；首选路径由控制器统一广播。
        const offStore = wakeModel === null ? store.subscribe(listener) : null
        return () => {
          tracked.delete(listener)
          try { offModel() } catch {}
          if (offStore !== null) { try { offStore() } catch {} }
        }
      }

      /** 一次隐藏/显示之后：走控制器广播；失败就点名通知登记簿里的订阅者。 */
      const wake = () => {
        // 兜底模式：订阅者已经挂在本地 store 上，store 通知就是唯一路径。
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

    function loadStored() {
      try {
        return parseHidden(window.localStorage.getItem(STORAGE_KEY))
      } catch (error) {
        console.warn(TAG + 'could not read the hidden list', error)
        return []
      }
    }

    function saveStored(records) {
      try {
        window.localStorage.setItem(STORAGE_KEY, serializeHidden(records))
      } catch (error) {
        console.warn(TAG + 'could not write the hidden list', error)
      }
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

    // ---------------------------------------------------------- 样式

    const STYLES = `
.dsh-wsh-footer {
  position: relative;
  display: inline-flex;
  align-items: center;
  gap: 8px;
  min-width: 28px;
  height: 28px;
  padding: 0 5px;
  border: 0;
  border-radius: 8px;
  background: transparent;
  color: var(--dsw-alias-label-secondary, currentColor);
  font: inherit;
  font-size: 13px;
  line-height: 1;
  cursor: pointer;
}
.dsh-wsh-footer:hover { background: var(--dsw-alias-interactive-bg-hover); color: var(--dsw-alias-label-primary); }
.dsh-wsh-footer:focus-visible { outline: 2px solid var(--dsw-alias-brand-primary); outline-offset: 1px; }
.dsh-wsh-footer-icon { display: inline-flex; }
.dsh-wsh-footer-label { white-space: nowrap; }
.dsh-wsh-badge {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 15px;
  height: 15px;
  padding: 0 3px;
  border-radius: 8px;
  background: var(--dsw-alias-button-primary-fill, var(--dsw-alias-brand-primary));
  color: var(--dsw-alias-label-inverted, #fff);
  font-size: 10px;
  font-variant-numeric: tabular-nums;
}
.dsh-wsh-panel {
  position: fixed;
  z-index: 70;
  box-sizing: border-box;
  width: 264px;
  max-height: 62vh;
  overflow: auto;
  padding: 4px;
  border: 0.5px solid var(--dsw-alias-border-l2);
  border-radius: var(--dsw-radius-lg, 12px);
  background: var(--dsw-menu-surface-fill, var(--dsw-alias-bg-layer-2));
  -webkit-backdrop-filter: var(--dsw-menu-backdrop-filter, none);
  backdrop-filter: var(--dsw-menu-backdrop-filter, none);
  box-shadow: var(--dsw-elevation-panel, var(--dsw-shadow-lv3, 0 10px 24px rgba(0, 0, 0, 0.24)));
  color: var(--dsw-alias-label-primary);
  font-size: calc(var(--dsh-content-font-size-secondary, 13px) - 1px);
}
.dsh-wsh-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 4px 7px 2px;
  color: var(--dsw-alias-label-tertiary);
  font-size: 11px;
}
.dsh-wsh-x {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 20px;
  height: 20px;
  padding: 0;
  border: 0;
  border-radius: var(--dsw-radius-md, 6px);
  background: transparent;
  color: inherit;
  cursor: pointer;
}
.dsh-wsh-x:hover { background: var(--dsw-alias-interactive-bg-hover); color: var(--dsw-alias-label-primary); }
.dsh-wsh-empty { padding: 8px 7px; color: var(--dsw-alias-label-tertiary); }
.dsh-wsh-list { margin: 0; padding: 0; list-style: none; }
.dsh-wsh-row {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 4px 7px;
  border-radius: var(--dsw-radius-md, 6px);
}
.dsh-wsh-row:hover { background: var(--dsw-alias-interactive-bg-hover); }
.dsh-wsh-meta { flex: 1 1 auto; min-width: 0; }
.dsh-wsh-title { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dsh-wsh-path {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: var(--dsw-alias-label-tertiary);
  font-size: 11px;
  direction: rtl;
  text-align: left;
}
.dsh-wsh-action {
  flex: 0 0 auto;
  height: 22px;
  padding: 0 8px;
  border: 0.5px solid var(--dsw-alias-border-l2);
  border-radius: var(--dsw-radius-md, 6px);
  background: transparent;
  color: var(--dsw-alias-label-secondary);
  font: inherit;
  font-size: 11px;
  cursor: pointer;
}
.dsh-wsh-action:hover {
  border-color: var(--dsw-alias-border-l4);
  background: var(--dsw-alias-interactive-bg-hover);
  color: var(--dsw-alias-label-primary);
}
.dsh-wsh-hint { padding: 6px 7px 2px; color: var(--dsw-alias-label-tertiary); font-size: 11px; line-height: 1.5; }
.dsh-wsh-foot { padding: 4px 7px 2px; }
`

    function ensureStyles() {
      if (typeof document === 'undefined') return
      if (document.getElementById(STYLE_ID) !== null) return
      const node = document.createElement('style')
      node.id = STYLE_ID
      node.textContent = STYLES
      document.head.appendChild(node)
    }

    // -------------------------------------------------------- 管理面板

    function useHiddenRecords(store) {
      const [records, setRecords] = useState(() => store.getSnapshot())
      useEffect(() => {
        setRecords(store.getSnapshot())
        return store.subscribe(() => { setRecords(store.getSnapshot()) })
      }, [store])
      return records
    }

    function ManageButton(props) {
      // `locale` 注册项正常会注入 `t`；拿不到时退回键名，绝不让槽位条目崩掉。
      const t = typeof props.t === 'function' ? props.t : (key) => key
      const { wide = true, hiddenWorkspaces } = props
      if (!hiddenWorkspaces || typeof hiddenWorkspaces.getSnapshot !== 'function') return null
      const records = useHiddenRecords(hiddenWorkspaces)
      const [open, setOpen] = useState(false)
      const [anchor, setAnchor] = useState(null)
      const buttonRef = useRef(null)
      const panelRef = useRef(null)

      useEffect(() => {
        if (!open) return undefined
        const place = () => {
          const node = buttonRef.current
          if (node === null) return
          const rect = node.getBoundingClientRect()
          setAnchor({
            left: Math.max(8, Math.min(rect.left, window.innerWidth - 288)),
            bottom: Math.max(8, window.innerHeight - rect.top + 8),
          })
        }
        place()
        const onPointerDown = (event) => {
          const panel = panelRef.current
          if (panel !== null && panel.contains(event.target)) return
          if (buttonRef.current !== null && buttonRef.current.contains(event.target)) return
          setOpen(false)
        }
        const onKeyDown = (event) => {
          if (event.key === 'Escape') setOpen(false)
        }
        window.addEventListener('resize', place)
        window.addEventListener('pointerdown', onPointerDown, true)
        window.addEventListener('keydown', onKeyDown)
        return () => {
          window.removeEventListener('resize', place)
          window.removeEventListener('pointerdown', onPointerDown, true)
          window.removeEventListener('keydown', onKeyDown)
        }
      }, [open])

      const toggle = () => setOpen((value) => !value)

      const button = h('button', {
        ref: buttonRef,
        type: 'button',
        className: 'dsh-wsh-footer',
        title: t('button.title'),
        'aria-label': t('button.title'),
        'aria-haspopup': 'dialog',
        'aria-expanded': open ? 'true' : 'false',
        onClick: toggle,
      },
      h('span', { className: 'dsh-wsh-footer-icon' }, h(IconEyeOff, { size: 15 })),
      wide ? h('span', { className: 'dsh-wsh-footer-label' }, t('button.title')) : null,
      records.length > 0 ? h('span', { className: 'dsh-wsh-badge' }, String(records.length)) : null)

      const panelNode = open && anchor !== null ? h('div', {
        ref: panelRef,
        className: 'dsh-wsh-panel',
        role: 'dialog',
        'aria-label': t('panel.title'),
        style: { left: anchor.left + 'px', bottom: anchor.bottom + 'px' },
      },
      h('div', { className: 'dsh-wsh-head' },
        h('span', null, t('panel.title')),
        h('button', { type: 'button', className: 'dsh-wsh-x', 'aria-label': t('panel.close'), onClick: () => setOpen(false) },
          h(IconClose, { size: 14 }))),
      records.length === 0
        ? h('div', { className: 'dsh-wsh-empty' }, t('panel.empty'))
        : h('ul', { className: 'dsh-wsh-list' }, records.map((record) => h('li', { key: record.id, className: 'dsh-wsh-row' },
          h('div', { className: 'dsh-wsh-meta' },
            h('div', { className: 'dsh-wsh-title', title: record.title || record.path || record.id },
              record.title || record.path || record.id),
            record.path !== '' ? h('div', { className: 'dsh-wsh-path', title: record.path }, record.path) : null),
          h('button', {
            type: 'button',
            className: 'dsh-wsh-action',
            onClick: () => { hiddenWorkspaces.unhide(record.id) },
          }, t('panel.unhide'))))),
      h('div', { className: 'dsh-wsh-hint' }, t('panel.hint')),
      records.length > 1
        ? h('div', { className: 'dsh-wsh-foot' },
          h('button', {
            type: 'button',
            className: 'dsh-wsh-action',
            onClick: () => { hiddenWorkspaces.clear() },
          }, t('panel.unhideAll')))
        : null) : null

      return h(React.Fragment, null,
        button,
        panelNode !== null && createPortal !== null ? createPortal(panelNode, document.body) : panelNode)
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
      metrics.enabled = readDebugFlag()
      let installed = { listenerCount: 0 }
      // 计时订阅先于 installFilter 注册：一次变更里它拿到 t0，广播随后发生。
      ctx.effect(() => store.subscribe(() => {
        metrics.begin(() => (installed === null ? 0 : installed.listenerCount))
      }), TAG + 'timing')

      // 1) 核心：Workspace 列表投影。
      ctx.effect(() => {
        const filter = installFilter(ctx.get('workspaces'), store)
        installed = filter
        if (!filter.ok) {
          console.warn(TAG + 'the Workspace list source is not the expected observable; hiding is inactive.')
          return () => { installed = { listenerCount: 0 } }
        }
        return () => {
          filter.dispose()
          installed = { listenerCount: 0 }
        }
      }, TAG + 'workspace list filter')

      // 2) 工作区行右键/省略号：隐藏 / 取消隐藏。
      ctx.effect(() => ctx.contextMenus.register({
        id: 'workspace-hide.menu',
        target: 'workspace',
        order: 350,
        resolve: ({ workspaceId, path, displayTitle }) => {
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
            run: () => {
              store.hide({
                id: workspaceId,
                path: typeof path === 'string' ? path : '',
                title: typeof displayTitle === 'string' ? displayTitle : '',
                at: new Date().toISOString(),
              })
            },
          }]
        },
      }), TAG + 'workspace menu action')

      // 3) 上述菜单项的图标。
      ctx.slots.inject('contextMenu.icon', () => ctx.slots.register(
        { name: 'contextMenu.icon', key: 'workspace.hide' },
        IconEyeOff,
      ))

      // 4) 侧栏底部：隐藏列表的恢复入口。
      ctx.slots.inject('sidebar.footer.action', () => ctx.slots.register({
        name: 'sidebar.footer.action',
        id: 'workspace-hide.manage',
        order: 40,
        locale: LOCALE_NS,
        inject: () => ({ hiddenWorkspaces: store }),
      }, ManageButton))

      // 5) 诊断入口：控制台里能用，默认不打印任何东西。
      ctx.effect(() => {
        const api = {
          /** 当前隐藏项。 */
          list: () => store.getSnapshot().map((record) => ({ id: record.id, title: record.title, path: record.path })),
          /** 按 workspaceId 隐藏（标题/路径从当前快照里补，找不到就留空）。 */
          hide: (workspaceId) => {
            if (typeof workspaceId !== 'string' || workspaceId === '') return false
            let path = ''
            let title = ''
            try {
              const found = ctx.get('workspaces')?.list?.getSnapshot()?.items?.find((item) => item.workspaceId === workspaceId)
              if (found !== undefined) { path = found.path; title = found.title }
            } catch {}
            store.hide({ id: workspaceId, path, title, at: new Date().toISOString() })
            return store.isHidden(workspaceId)
          },
          unhide: (workspaceId) => { store.unhide(workspaceId); return !store.isHidden(workspaceId) },
          clear: () => { store.clear(); return true },
          /** 开关计时日志；返回最近一次打点。 */
          debug: (on) => {
            metrics.enabled = on === undefined ? !metrics.enabled : Boolean(on)
            writeDebugFlag(metrics.enabled)
            console.info(TAG + 'timing ' + (metrics.enabled ? 'on' : 'off'))
            return metrics.last === null ? null : { ...metrics.last }
          },
          /** 当前状态：隐藏数量、订阅者数量、最近一次打点。 */
          stats: () => ({
            hidden: store.getSnapshot().length,
            listeners: installed === null ? 0 : installed.listenerCount,
            timing: metrics.last === null ? null : { ...metrics.last },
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
      normalizeRecords,
      parseHidden,
      serializeHidden,
      filterItems,
      createHiddenStore,
      installFilter,
    }
    return module.exports
  },
})
