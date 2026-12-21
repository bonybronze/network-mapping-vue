import assert from 'node:assert/strict'
import test from 'node:test'
import { statusPopoverOffset } from './statusPopover.js'

test('status panel fits beside both viewport edges on mobile and desktop', () => {
  const gutter = 16
  for (const viewport of [320, 375, 1024, 1440]) {
    const width = Math.min(320, viewport - 2 * gutter)
    for (const anchor of [4, 100, viewport - 40]) {
      const left = anchor + statusPopoverOffset(anchor, width, viewport, gutter)
      assert.ok(left >= gutter)
      assert.ok(left + width <= viewport - gutter)
    }
  }
  assert.equal(statusPopoverOffset(180, 320, 1024, gutter), 0)
})
