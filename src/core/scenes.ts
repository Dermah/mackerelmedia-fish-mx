// Scene edits (Insert > Scene, Remove Scene, the Scene panel). Each returns a new document.
import { copyTimeline } from './items'
import { newLayer, type Doc } from './model'

const freeName = (doc: Doc, base: string) => {
  const taken = new Set(doc.scenes.map((s) => s.name))
  let n = doc.scenes.length + 1
  while (taken.has(`${base} ${n}`)) n++
  return `${base} ${n}`
}
const insertAt = (doc: Doc, at: number, scene: Doc['scenes'][number]): Doc => ({ ...doc, scenes: [...doc.scenes.slice(0, at), scene, ...doc.scenes.slice(at)] })

/** A new empty scene after scene `after`. */
export const addScene = (doc: Doc, after: number): Doc => insertAt(doc, after + 1, { name: freeName(doc, 'Scene'), timeline: { layers: [newLayer('Layer 1')] } })

/** A copy of scene `i` right after it. */
export const duplicateScene = (doc: Doc, i: number): Doc => insertAt(doc, i + 1, { name: doc.scenes[i].name + ' copy', timeline: copyTimeline(doc.scenes[i].timeline) })

/** Removes scene `i`; the last scene can't be removed. */
export const removeScene = (doc: Doc, i: number): Doc => (doc.scenes.length < 2 ? doc : { ...doc, scenes: doc.scenes.filter((_, j) => j !== i) })

export const renameScene = (doc: Doc, i: number, name: string): Doc => ({ ...doc, scenes: doc.scenes.map((s, j) => (j === i ? { ...s, name } : s)) })

/** Moves scene `from` to position `to`. */
export function moveScene(doc: Doc, from: number, to: number): Doc {
  const scenes = [...doc.scenes]
  scenes.splice(to, 0, ...scenes.splice(from, 1))
  return { ...doc, scenes }
}
