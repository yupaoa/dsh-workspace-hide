import test from 'node:test'
import assert from 'node:assert/strict'

import { loadClient } from './harness.mjs'

const { source } = await loadClient()
const match = source.match(/const STYLES = `([\s\S]*?)`\n\n\s+function ensureStyles/)
assert.ok(match, 'client.js should expose its embedded stylesheet')
const styles = match[1].replace(/\/\*[\s\S]*?\*\//g, '')

const rules = new Map()
for (const [, rawSelector, body] of styles.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
  const selector = rawSelector.trim().replace(/\s+/g, ' ')
  const declarations = new Map()
  for (const line of body.split(';')) {
    const colon = line.indexOf(':')
    if (colon === -1) continue
    const property = line.slice(0, colon).trim()
    const value = line.slice(colon + 1).trim().replace(/\s+/g, ' ')
    if (property.startsWith('--')) continue
    declarations.set(property, value)
  }
  if (declarations.size === 0) continue
  if (!rules.has(selector)) rules.set(selector, [])
  rules.get(selector).push(declarations)
}

function declarations(selector, index = -1) {
  const found = rules.get(selector)?.at(index)
  assert.ok(found, `stylesheet should define ${selector}`)
  return found
}

function assertTypography(selector, expected, index = -1) {
  const actual = declarations(selector, index)
  for (const [property, value] of Object.entries(expected)) {
    assert.equal(actual.get(property), value, `${selector} ${property}`)
  }
}

test('workspace-hide page uses the official task page 960px responsive column', () => {
  const inner = declarations('.dsh-wsh-inner')
  assert.equal(inner.get('width'), '100%')
  assert.equal(inner.get('max-width'), '960px')

  const page = rules.get('.dsh-wsh-page')
  assert.equal(page.length, 2, 'page should have a base rule and one narrow-screen rule')
  assert.equal(page[0].get('padding'), '28px clamp(24px, 4vw, 48px) 48px')
  assert.equal(page[1].get('padding-inline'), '20px')

  const macos = declarations('html[data-platform="darwin"] .dsh-wsh-page')
  assert.equal(macos.get('padding-top'), 'calc(28px + var(--dsh-frame-top-clearance, 0px))')
})

test('workspace-hide page uses the official task page type scale', () => {
  assertTypography('.dsh-wsh-page', { 'font-size': '14px', 'line-height': '1.6' }, 0)
  assertTypography('.dsh-wsh-title', { 'font-size': '20px', 'line-height': '28px', 'font-weight': '500' })
  assertTypography('.dsh-wsh-name', { 'font-size': '14px', 'line-height': '23px', 'font-weight': '500' })
  assertTypography('.dsh-wsh-sub', { 'font-size': '13px', 'line-height': '21px' })
})

test('workspace-hide page controls and helper copy use official reading sizes', () => {
  assertTypography('.dsh-wsh-mode', { 'font-size': '14px', 'line-height': '22px' })
  assertTypography('.dsh-wsh-searchInput', { 'font-size': '14px' })
  assertTypography('.dsh-wsh-idleLabel', { 'font-size': '14px' })
  assertTypography('.dsh-wsh-number', { 'font-size': '14px' })
  assertTypography('.dsh-wsh-empty', { 'font-size': '14px' })
  assertTypography('.dsh-wsh-hint', { 'font-size': '13px', 'line-height': '20px' })
  assertTypography('.dsh-wsh-done', { 'font-size': '13px', 'line-height': '20px' })
  assertTypography('.dsh-wsh-action', { 'font-size': '13px', 'line-height': '20px' })
  assertTypography('.dsh-wsh-danger', { 'font-size': '13px', 'line-height': '20px' })
  assertTypography('.dsh-wsh-primary', { 'font-size': '13px', 'line-height': '20px' })
})
