/**
 * 在 Node 里加载浏览器侧的 client.js：
 * 用 `window.__ModuleLoader__` 桩接住模块定义，再用手写的 react / react-dom 桩跑 factory。
 * 只覆盖纯逻辑（exports.lib），不渲染组件。
 */
import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

export function memoryStorage() {
  const map = new Map()
  return {
    getItem: (key) => (map.has(key) ? map.get(key) : null),
    setItem: (key, value) => { map.set(key, String(value)) },
    removeItem: (key) => { map.delete(key) },
    key: (index) => [...map.keys()][index] ?? null,
    get length() { return map.size },
    dump: () => new Map(map),
  }
}

export function fakeSource(items, phase = 'ready') {
  const listeners = new Set()
  let snapshot = {
    items,
    archivedSessionIds: [],
    pinnedSessionIds: [],
    state: 'idle',
    phase,
    error: null,
  }
  return {
    getSnapshot: () => snapshot,
    subscribe(listener) {
      listeners.add(listener)
      return () => { listeners.delete(listener) }
    },
    emit() {
      for (const listener of [...listeners]) listener()
    },
    replaceItems(next) {
      snapshot = { ...snapshot, items: next }
      this.emit()
    },
    listenerCount: () => listeners.size,
    current: () => snapshot,
  }
}

export async function loadClient() {
  let definition = null
  const win = {
    __ModuleLoader__: { load: (value) => { definition = value } },
    localStorage: memoryStorage(),
    addEventListener() {},
    removeEventListener() {},
  }
  const here = path.dirname(fileURLToPath(import.meta.url))
  const source = await readFile(path.join(here, '..', 'client.js'), 'utf8')
  // client.js 是一个普通脚本（无 import/export），顶层只碰 window。
  new Function('window', 'document', source)(win, undefined)
  if (definition === null) throw new Error('client.js did not register a module definition')

  const fakeReact = {
    createElement: (type, props, ...children) => ({ type, props, children }),
    Fragment: Symbol('react.fragment'),
    useState: (init) => [typeof init === 'function' ? init() : init, () => {}],
    useEffect: () => {},
    useRef: () => ({ current: null }),
  }
  const fakeRequire = (id) => {
    if (id === 'react') return fakeReact
    throw new Error('unexpected require in client.js: ' + id)
  }
  const moduleExports = definition.factory(fakeRequire)
  return { id: definition.id, window: win, source, ...moduleExports }
}
