import { expect, test } from 'vitest'
import { componentDrop, pressComponent } from './components'

test('components respond to presses', () => {
  expect(pressComponent('CheckBox', {}, 100, 18, {}, 5, 9).checked).toBe(true)
  expect(pressComponent('CheckBox', { params: { initialValue: true } }, 100, 18, {}, 5, 9).checked).toBe(false)
  const combo = { params: { labels: ['red', 'green', 'blue'] } }
  const open = pressComponent('ComboBox', combo, 100, 22, {}, 50, 10)
  expect(open.open).toBe(true)
  expect(componentDrop('ComboBox', combo, open)).toBe(54)
  expect(pressComponent('ComboBox', combo, 100, 22, open, 50, 22 + 18 * 2 + 5)).toEqual({ open: false, selected: [2] })
  const list = { params: { labels: ['a', 'b', 'c'], selectMultiple: true } }
  const one = pressComponent('ListBox', list, 100, 100, {}, 20, 5)
  expect(pressComponent('ListBox', list, 100, 100, one, 20, 25).selected).toEqual([0, 1])
  expect(pressComponent('ScrollBar', {}, 16, 100, {}, 8, 50).scroll).toBeCloseTo(0.5)
  expect(pressComponent('PushButton', {}, 100, 22, {}, 5, 5).down).toBe(true)
})
