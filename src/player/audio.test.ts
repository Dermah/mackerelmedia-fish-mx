import { expect, test } from 'vitest'
import { envelopeOf, volumeAt } from './audio'

test('sound effects as volume envelopes', () => {
  expect(volumeAt(envelopeOf({ effect: 'left' }, 3), 1, 'r')).toBe(0)
  const lr = envelopeOf({ effect: 'fadeLR' }, 4)
  expect([volumeAt(lr, 0, 'l'), volumeAt(lr, 2, 'l'), volumeAt(lr, 2, 'r'), volumeAt(lr, 4, 'r')]).toEqual([1, 0.5, 0.5, 1])
  expect(volumeAt(envelopeOf({ effect: 'fadeIn' }, 10), 1, 'l')).toBe(0.5) // two seconds in
  expect(volumeAt(envelopeOf({ effect: 'fadeOut' }, 10), 9, 'r')).toBe(0.5)
  const custom = [{ t: 0, l: 1, r: 0 }, { t: 2, l: 0, r: 1 }]
  expect(envelopeOf({ effect: 'custom', envelope: custom }, 5)).toBe(custom)
  expect(volumeAt(custom, 3, 'l')).toBe(0) // after the last point it holds
  expect(volumeAt(envelopeOf({}, 5), 2, 'l')).toBe(1)
})
