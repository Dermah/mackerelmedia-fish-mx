import { expect, test } from 'vitest'
import { emptyDoc } from './model'
import { addScene, duplicateScene, moveScene, removeScene, renameScene } from './scenes'

test('scene edits', () => {
  let d = addScene(emptyDoc(), 0)
  expect(d.scenes.map((s) => s.name)).toEqual(['Scene 1', 'Scene 2'])
  d = addScene(renameScene(d, 1, 'Intro'), 0)
  expect(d.scenes.map((s) => s.name)).toEqual(['Scene 1', 'Scene 3', 'Intro'])
  d = duplicateScene(d, 0)
  expect(d.scenes[1].name).toBe('Scene 1 copy')
  expect(d.scenes[1].timeline).not.toBe(d.scenes[0].timeline)
  d = moveScene(d, 3, 0)
  expect(d.scenes.map((s) => s.name)).toEqual(['Intro', 'Scene 1', 'Scene 1 copy', 'Scene 3'])
  d = removeScene(removeScene(removeScene(d, 0), 0), 0)
  expect(removeScene(d, 0).scenes.map((s) => s.name)).toEqual(['Scene 3'])
})
