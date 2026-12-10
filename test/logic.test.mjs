import test from 'node:test'
import assert from 'node:assert/strict'

import { loadClient, fakeSource } from './harness.mjs'

const client = await loadClient()
const {
  normalizeRecords, parseHidden, serializeHidden, filterItems, createHiddenStore, installFilter, STORAGE_KEY,
} = client.lib

const workspace = (workspaceId, title = workspaceId, path = 'D:\\dsh-ws\\' + workspaceId) => ({
  workspaceId, title, path, sessionIds: [], createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z',
})

test('module registers under the package name and declares the required services', () => {
  assert.equal(client.id, 'dsh-workspace-hide')
  assert.ok(Array.isArray(client.inject))
  for (const service of ['slots', 'locale', 'contextMenus', 'workspaces']) {
    assert.ok(client.inject.includes(service), `inject should include ${service}`)
  }
  assert.equal(typeof client.apply, 'function')
})

test('normalizeRecords drops invalid entries, dedupes ids and keeps order', () => {
  const records = normalizeRecords([
    { id: 'a', path: 'p', title: 'A', at: 't1' },
    { workspaceId: 'b' },
    { id: 'a', title: 'duplicate' },
    { id: '' },
    null,
    'nope',
    { id: 'c', path: 42, title: null },
  ])
  assert.deepEqual(records, [
    { id: 'a', path: 'p', title: 'A', at: 't1' },
    { id: 'b', path: '', title: '', at: '' },
    { id: 'c', path: '', title: '', at: '' },
  ])
  assert.deepEqual(normalizeRecords(undefined), [])
})

test('parseHidden tolerates garbage, legacy arrays and the versioned envelope', () => {
  assert.deepEqual(parseHidden(undefined), [])
  assert.deepEqual(parseHidden(''), [])
  assert.deepEqual(parseHidden('{oops'), [])
  assert.deepEqual(parseHidden('42'), [])
  assert.deepEqual(parseHidden(JSON.stringify([{ id: 'legacy' }])), [{ id: 'legacy', path: '', title: '', at: '' }])
  assert.deepEqual(
    parseHidden(JSON.stringify({ version: 1, hidden: [{ id: 'a', path: 'p', title: 'A', at: 't' }] })),
    [{ id: 'a', path: 'p', title: 'A', at: 't' }],
  )
})

test('serializeHidden round-trips through parseHidden', () => {
  const records = [{ id: 'a', path: 'p', title: 'A', at: 't' }]
  assert.deepEqual(parseHidden(serializeHidden(records)), records)
  assert.equal(JSON.parse(serializeHidden(records)).version, 1)
})

test('filterItems keeps the array identity when nothing is hidden', () => {
  const items = [workspace('a'), workspace('b')]
  assert.equal(filterItems(items, new Set()), items)
  assert.equal(filterItems(items, new Set(['zzz'])), items)
  const filtered = filterItems(items, new Set(['a']))
  assert.notEqual(filtered, items)
  assert.deepEqual(filtered.map((item) => item.workspaceId), ['b'])
})

test('hidden store: hide / unhide / clear bump the version and persist', () => {
  const saved = []
  const store = createHiddenStore([], (records) => saved.push(records))
  let notified = 0
  const off = store.subscribe(() => { notified += 1 })
  const baseVersion = store.version()

  store.hide({ id: 'b', path: 'p', title: 'B', at: 't' })
  assert.equal(store.version(), baseVersion + 1)
  assert.equal(notified, 1)
  assert.equal(store.isHidden('b'), true)
  assert.deepEqual(saved.at(-1), [{ id: 'b', path: 'p', title: 'B', at: 't' }])

  store.hide({ id: 'b', title: 'again' })          // 重复隐藏不产生新版本
  assert.equal(store.version(), baseVersion + 1)

  store.unhide('b')
  assert.equal(store.isHidden('b'), false)
  assert.equal(store.version(), baseVersion + 2)

  store.hide({ id: 'a' })
  store.hide({ id: 'c' })
  store.clear()
  assert.deepEqual(store.getSnapshot(), [])

  off()
  store.hide({ id: 'd' })
  assert.equal(notified, 5)
})

test('hidden store prune only drops ids the Host no longer reports', () => {
  const store = createHiddenStore([{ id: 'a' }, { id: 'gone' }])
  store.prune(new Set(['a']))
  assert.deepEqual(store.getSnapshot().map((record) => record.id), ['a'])
  const version = store.version()
  store.prune(new Set(['a']))
  assert.equal(store.version(), version)
})

test('installFilter refuses a source it does not recognize', () => {
  assert.equal(installFilter(undefined, createHiddenStore([])).ok, false)
  assert.equal(installFilter({ list: {} }, createHiddenStore([])).ok, false)
  assert.equal(installFilter({ list: { getSnapshot: () => null, subscribe: () => () => {} } }, createHiddenStore([])).ok, false)
})

test('installFilter hides items, keeps snapshot identity and notifies subscribers', () => {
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

  store.hide({ id: 'b', title: 'B' })
  assert.equal(seen.length, 1, 'hiding must notify the snapshot subscribers')
  assert.deepEqual(seen[0].items.map((item) => item.workspaceId), ['a', 'c'])
  // 同一快照 + 同一隐藏版本 ⇒ 同一个对象，React 不会无限重渲染。
  assert.equal(source.getSnapshot(), source.getSnapshot())
  assert.notEqual(source.getSnapshot(), source.current())
  // 其它字段原样保留。
  assert.equal(source.getSnapshot().phase, 'ready')
  assert.deepEqual(source.getSnapshot().archivedSessionIds, [])

  source.replaceItems([workspace('a'), workspace('c'), workspace('d')])
  assert.deepEqual(source.getSnapshot().items.map((item) => item.workspaceId), ['a', 'c', 'd'])
  store.hide({ id: 'c', title: 'C' })
  assert.deepEqual(source.getSnapshot().items.map((item) => item.workspaceId), ['a', 'd'])

  store.unhide('b')
  store.unhide('c')
  assert.deepEqual(source.getSnapshot().items.map((item) => item.workspaceId), ['a', 'c', 'd'])

  off()
  installed.dispose()
  assert.equal(source.getSnapshot(), source.current())
  assert.deepEqual(source.getSnapshot().items.map((item) => item.workspaceId), ['a', 'c', 'd'])
})

test('installFilter prunes hidden records after the baseline is ready', () => {
  const source = fakeSource([workspace('a')], 'pending')
  const service = { list: source }
  const store = createHiddenStore([{ id: 'a' }, { id: 'deleted' }])
  installFilter(service, store)

  assert.equal(store.isHidden('deleted'), true, 'pending baseline must not prune')

  source.replaceItems([workspace('a')])       // phase 仍是 pending
  assert.equal(store.isHidden('deleted'), true)

  const ready = fakeSource([workspace('a')], 'ready')
  const readyStore = createHiddenStore([{ id: 'a' }, { id: 'deleted' }])
  installFilter({ list: ready }, readyStore)
  ready.emit()
  assert.deepEqual(readyStore.getSnapshot().map((record) => record.id), ['a'])
})

test('storage key stays namespaced and versioned', () => {
  assert.equal(STORAGE_KEY, 'dsh-workspace-hide/v1')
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
  store.hide({ id: 'b' })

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
  const installed = installFilter({ list: source }, store)

  const seen = []
  source.subscribe(() => seen.push(source.getSnapshot()))
  store.hide({ id: 'a' })

  assert.equal(seen.length, 1, 'the tracked subscriber is woken when the controller path fails')
  assert.deepEqual(seen[0].items.map((item) => item.workspaceId), ['b'])
  installed.dispose()
})

test('installFilter falls back to local notifications without an invalidate method', () => {
  const source = fakeSource([workspace('a'), workspace('b')])
  const store = createHiddenStore([])
  installFilter({ list: source }, store)
  const seen = []
  source.subscribe(() => seen.push(source.getSnapshot()))
  store.hide({ id: 'a' })
  assert.equal(seen.length, 1)
  assert.deepEqual(seen[0].items.map((item) => item.workspaceId), ['b'])
})
