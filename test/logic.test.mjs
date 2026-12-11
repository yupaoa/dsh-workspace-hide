import test from 'node:test'
import assert from 'node:assert/strict'

import { loadClient, fakeSource } from './harness.mjs'

const client = await loadClient()
const {
  normalizeIds, normalizeMode, parseState, serializeState, filterItems, createHiddenStore, installFilter,
  loadStored, saveStored, purgeStored, STORAGE_KEY, LEGACY_KEYS, PANEL_ID,
} = client.lib

const workspace = (workspaceId, title = workspaceId, path = 'D:\\dsh-ws\\' + workspaceId) => ({
  workspaceId, title, path, sessionIds: [], createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z',
})

const storage = client.window.localStorage

function resetStorage() {
  for (const key of [STORAGE_KEY, ...LEGACY_KEYS]) storage.removeItem(key)
}

test('module registers under the package name and declares the required services', () => {
  assert.equal(client.id, '@yupaoa/dsh-workspace-hide')
  assert.ok(Array.isArray(client.inject))
  for (const service of ['slots', 'locale', 'contextMenus', 'workspaces']) {
    assert.ok(client.inject.includes(service), `inject should include ${service}`)
  }
  assert.equal(typeof client.apply, 'function')
  assert.equal(PANEL_ID, 'workspaceHide')
})

test('normalizeIds keeps plain ids, accepts legacy records, dedupes and drops garbage', () => {
  assert.deepEqual(normalizeIds([
    'a',
    { id: 'b' },
    { workspaceId: 'c' },
    'a',
    { id: '' },
    null,
    42,
    { id: 7 },
  ]), ['a', 'b', 'c'])
  assert.deepEqual(normalizeIds(undefined), [])
  assert.deepEqual(normalizeIds({}), [])
})

test('normalizeMode only allows the three documented modes', () => {
  assert.equal(normalizeMode('hide'), 'hide')
  assert.equal(normalizeMode('all'), 'all')
  assert.equal(normalizeMode('only'), 'only')
  assert.equal(normalizeMode('bogus'), 'hide')
  assert.equal(normalizeMode(undefined), 'hide')
})

test('parseState reads v2, migrates the v1 envelope and a bare legacy array, tolerates garbage', () => {
  assert.deepEqual(parseState(undefined), { ids: [], mode: 'hide' })
  assert.deepEqual(parseState(''), { ids: [], mode: 'hide' })
  assert.deepEqual(parseState('{oops'), { ids: [], mode: 'hide' })
  assert.deepEqual(parseState('42'), { ids: [], mode: 'hide' })

  // v2
  assert.deepEqual(
    parseState(JSON.stringify({ v: 2, ids: ['a', 'b', 'a'], mode: 'only' })),
    { ids: ['a', 'b'], mode: 'only' },
  )

  // v1：带 path/title 的记录（旧版本真实形状）
  assert.deepEqual(
    parseState(JSON.stringify({
      version: 1,
      hidden: [{ id: 'a', path: 'p', title: 'A', at: 't' }, { workspaceId: 'b' }],
    })),
    { ids: ['a', 'b'], mode: 'hide' },
  )

  // 更早的裸数组
  assert.deepEqual(parseState(JSON.stringify(['x', 'y'])), { ids: ['x', 'y'], mode: 'hide' })
})

test('serializeState round-trips through parseState and never carries extra fields', () => {
  const state = { ids: ['a', 'b'], mode: 'all' }
  const raw = serializeState(state)
  assert.deepEqual(parseState(raw), state)
  const parsed = JSON.parse(raw)
  assert.equal(parsed.v, 2)
  assert.deepEqual(Object.keys(parsed).sort(), ['ids', 'mode', 'v'])
  assert.equal(raw.includes('path'), false)
  assert.equal(raw.includes('title'), false)
})

test('filterItems keeps the array identity whenever the result is unchanged', () => {
  const items = [workspace('a'), workspace('b')]

  // hide
  assert.equal(filterItems(items, new Set(), 'hide'), items)
  assert.equal(filterItems(items, new Set(['zzz']), 'hide'), items)
  assert.deepEqual(filterItems(items, new Set(['a']), 'hide').map((item) => item.workspaceId), ['b'])

  // all：永远原样
  assert.equal(filterItems(items, new Set(['a']), 'all'), items)

  // only：只留隐藏项，没有隐藏项时返回空数组
  assert.deepEqual(filterItems(items, new Set(['a']), 'only').map((item) => item.workspaceId), ['a'])
  assert.deepEqual(filterItems(items, new Set(), 'only'), [])
})

test('hidden store: hide / unhide / setMode bump the version and persist ids only', () => {
  const saved = []
  const store = createHiddenStore([], (state) => saved.push(state))
  let notified = 0
  const off = store.subscribe(() => { notified += 1 })
  const base = store.version()

  store.hide('b')
  assert.equal(store.version(), base + 1)
  assert.equal(notified, 1)
  assert.equal(store.isHidden('b'), true)
  assert.deepEqual(saved.at(-1), { ids: ['b'], mode: 'hide' })

  store.hide('b')                                   // 重复隐藏不产生新版本
  assert.equal(store.version(), base + 1)
  store.hide('')                                    // 空 id 直接忽略
  assert.equal(store.version(), base + 1)

  store.setMode('only')
  assert.equal(store.mode(), 'only')
  assert.equal(store.version(), base + 2)
  store.setMode('only')                             // 同一模式不产生新版本
  assert.equal(store.version(), base + 2)

  store.unhide('b')
  assert.equal(store.isHidden('b'), false)
  assert.equal(store.version(), base + 3)

  store.hide('a')
  store.hide('c')
  store.clear()
  assert.deepEqual(store.getSnapshot(), { ids: [], mode: 'only' })
  assert.equal(store.mode(), 'only', 'clearing the list must keep the display mode')

  off()
  const quiet = notified
  store.hide('d')
  assert.equal(notified, quiet)
})

test('hidden store hideMany hides several ids with a single commit', () => {
  const saved = []
  const store = createHiddenStore({ ids: [], mode: 'only' }, (state) => saved.push(state))
  let notified = 0
  store.subscribe(() => { notified += 1 })

  store.hideMany(['a', 'b', 'a', '', 42, null])
  assert.deepEqual(store.getIds(), ['a', 'b'])
  assert.equal(notified, 1, 'one batch must notify once')
  assert.equal(saved.length, 1, 'one batch must persist once')
  assert.equal(store.mode(), 'only', 'batch hiding keeps the display mode')

  store.hideMany(['a'])
  assert.equal(notified, 1, 'a batch with nothing new must not notify')
  store.hideMany([])
  assert.equal(notified, 1)
})

test('hidden store prune only drops ids the Host no longer reports', () => {
  const store = createHiddenStore({ ids: ['a', 'gone'], mode: 'hide' })
  store.prune(new Set(['a']))
  assert.deepEqual(store.getIds(), ['a'])
  const version = store.version()
  store.prune(new Set(['a']))
  assert.equal(store.version(), version)
})

test('loadStored migrates v1 into v2 and deletes the legacy keys', () => {
  resetStorage()
  storage.setItem(LEGACY_KEYS[0], JSON.stringify({
    version: 1,
    hidden: [
      { id: '903875fc', path: 'D:\\projects\\ds-chat', title: 'ds-chat', at: 't' },
      { id: '989a0472', path: 'D:\\dsh-ws\\dsh-wallpaper-engine', title: 'dsh-wallpaper-engine', at: 't' },
    ],
  }))
  storage.setItem(LEGACY_KEYS[1], '1')

  const state = loadStored()
  assert.deepEqual(state.ids, ['903875fc', '989a0472'])
  assert.equal(state.mode, 'hide')
  assert.equal(storage.getItem(LEGACY_KEYS[0]), null, 'the v1 key must be gone')
  assert.equal(storage.getItem(LEGACY_KEYS[1]), null, 'the debug toggle key must be gone')

  const migrated = JSON.parse(storage.getItem(STORAGE_KEY))
  assert.equal(migrated.v, 2)
  assert.deepEqual(migrated.ids, ['903875fc', '989a0472'])
  assert.equal(JSON.stringify(migrated).includes('path'), false)
})

test('saveStored writes the slim payload and purgeStored removes every key', () => {
  resetStorage()
  saveStored({ ids: ['a'], mode: 'all' })
  assert.equal(JSON.parse(storage.getItem(STORAGE_KEY)).mode, 'all')

  purgeStored('all')
  assert.equal(storage.getItem(STORAGE_KEY), null)
  assert.equal(storage.getItem(LEGACY_KEYS[0]), null)
  assert.equal(storage.getItem(LEGACY_KEYS[1]), null)

  // 清空之后照常能再写回来：插件本身没坏。
  saveStored({ ids: ['b'], mode: 'hide' })
  assert.deepEqual(JSON.parse(storage.getItem(STORAGE_KEY)).ids, ['b'])
})

test('installFilter refuses a source it does not recognize', () => {
  const store = createHiddenStore([])
  assert.equal(installFilter(undefined, store).ok, false)
  assert.equal(installFilter({ list: {} }, store).ok, false)
  assert.equal(installFilter({ list: { getSnapshot: () => null, subscribe: () => () => {} } }, store).ok, false)
  assert.equal(installFilter({ list: { getSnapshot: () => ({ items: null }), subscribe: () => () => {} } }, store).ok, false)
})

test('installFilter hides items, keeps snapshot identity and resolves names from the raw baseline', () => {
  const source = fakeSource([workspace('a'), workspace('b'), workspace('c')])
  const service = { list: source }
  const store = createHiddenStore([])
  const installed = installFilter(service, store)
  assert.equal(installed.ok, true)

  // 没有隐藏项：完全透传（同一个对象）。
  assert.equal(source.getSnapshot(), source.current())

  const seen = []
  const off = source.subscribe(() => { seen.push(source.getSnapshot()) })
  // 两个：我们的订阅者 + 插件内部的「清理已删除工作区的隐藏记录」监听。
  assert.equal(source.listenerCount(), 2)

  store.hide('b')
  assert.equal(seen.length, 1, 'hiding must notify the snapshot subscribers')
  assert.deepEqual(seen[0].items.map((item) => item.workspaceId), ['a', 'c'])
  // 同一快照 + 同一隐藏版本 ⇒ 同一个对象，React 不会无限重渲染。
  assert.equal(source.getSnapshot(), source.getSnapshot())
  assert.notEqual(source.getSnapshot(), source.current())
  // 其它字段原样保留。
  assert.equal(source.getSnapshot().phase, 'ready')
  assert.deepEqual(source.getSnapshot().archivedSessionIds, [])

  // 名字来自过滤前的基线：被隐藏的行在这里仍然取得到。
  assert.equal(installed.resolve('b').title, 'b')
  assert.equal(installed.resolve('nope'), null)

  // 切到 all：隐藏项重新出现，且原快照引用原样透传。
  store.setMode('all')
  assert.deepEqual(source.getSnapshot().items.map((item) => item.workspaceId), ['a', 'b', 'c'])

  // 切到 only：只剩隐藏项。
  store.setMode('only')
  assert.deepEqual(source.getSnapshot().items.map((item) => item.workspaceId), ['b'])

  store.setMode('hide')
  assert.deepEqual(source.getSnapshot().items.map((item) => item.workspaceId), ['a', 'c'])

  off()
  installed.dispose()
  assert.equal(source.getSnapshot(), source.current())
})

test('installFilter prunes hidden records after the baseline is ready', () => {
  const pending = fakeSource([workspace('a')], 'pending')
  const store = createHiddenStore({ ids: ['a', 'deleted'], mode: 'hide' })
  installFilter({ list: pending }, store)

  assert.equal(store.isHidden('deleted'), true, 'pending baseline must not prune')

  pending.replaceItems([workspace('a')])
  assert.equal(store.isHidden('deleted'), true)

  const ready = fakeSource([workspace('a')], 'ready')
  const readyStore = createHiddenStore({ ids: ['a', 'deleted'], mode: 'hide' })
  installFilter({ list: ready }, readyStore)
  ready.emit()
  assert.deepEqual(readyStore.getIds(), ['a'])
})

/** 控制器带 `invalidate()` 的形状：flush 时遍历自己的 listener 集合。 */
function fakeControllerSource(items, phase = 'ready') {
  const listeners = new Set()
  let snapshot = {
    items, archivedSessionIds: [], pinnedSessionIds: [], state: 'idle', phase, error: null,
  }
  const source = {
    invalidations: 0,
    getSnapshot: () => snapshot,
    subscribe(listener) {
      listeners.add(listener)
      return () => { listeners.delete(listener) }
    },
    // 官方 ClientWorkspaceModel.invalidate()：标脏 + 微任务 flush；这里同步模拟。
    invalidate() {
      source.invalidations += 1
      snapshot = { ...snapshot }
      for (const listener of [...listeners]) listener()
    },
    listeners,
    current: () => snapshot,
  }
  return source
}

test('installFilter broadcasts through the controller invalidate instead of the local store', () => {
  const source = fakeControllerSource([workspace('a'), workspace('b')])
  const store = createHiddenStore([])
  const installed = installFilter({ list: source }, store)
  assert.equal(installed.ok, true)

  const seen = []
  source.subscribe(() => seen.push(source.getSnapshot()))
  store.hide('b')

  assert.equal(source.invalidations, 1, 'hiding must flush through the controller exactly once')
  assert.equal(seen.length, 1, 'the controller broadcast must reach the subscriber once')
  assert.deepEqual(seen[0].items.map((item) => item.workspaceId), ['a'])
  assert.equal(installed.listenerCount, source.listeners.size)

  store.unhide('b')
  assert.equal(source.invalidations, 2)
  assert.deepEqual(source.getSnapshot().items.map((item) => item.workspaceId), ['a', 'b'])

  installed.dispose()
  assert.equal(source.getSnapshot(), source.current())
})

test('installFilter falls back to local notifications when invalidate throws', () => {
  const source = fakeControllerSource([workspace('a'), workspace('b')])
  source.invalidate = () => { throw new Error('boom') }
  const store = createHiddenStore([])
  installFilter({ list: source }, store)

  const seen = []
  source.subscribe(() => seen.push(source.getSnapshot()))
  store.hide('a')

  assert.equal(seen.length, 1, 'the tracked subscriber is woken when the controller path fails')
  assert.deepEqual(seen[0].items.map((item) => item.workspaceId), ['b'])
})

test('installFilter falls back to local notifications without an invalidate method', () => {
  const source = fakeSource([workspace('a'), workspace('b')])
  const store = createHiddenStore([])
  installFilter({ list: source }, store)
  const seen = []
  source.subscribe(() => seen.push(source.getSnapshot()))
  store.hide('a')
  assert.equal(seen.length, 1)
  assert.deepEqual(seen[0].items.map((item) => item.workspaceId), ['b'])
})

test('storage key stays namespaced and versioned', () => {
  assert.equal(STORAGE_KEY, 'dsh-workspace-hide/v2')
  assert.deepEqual(LEGACY_KEYS, ['dsh-workspace-hide/v1', 'dsh-workspace-hide/debug'])
})
