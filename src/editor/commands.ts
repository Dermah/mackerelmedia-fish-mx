import { translate } from '../core/geom'
import { emptyDoc, parseDoc, type Layer } from '../core/model'
import { addLayer, clearKeyframe, deleteLayer, insertFrame, insertKeyframe, removeFrame, updateLayer } from '../core/timeline'
import {
  basePaths, commit, committed, editPaths, loadDoc, loc, loopPlayback, play, playing, redo, selection, setLoc, stop, totalFrames, undo,
} from './state'

const clear = () => {
  const sel = selection.value
  if (!sel.size) return
  editPaths(basePaths.value.filter((p) => !sel.has(p.id)), true)
  selection.value = new Set()
}
const selectAll = () => (selection.value = new Set(basePaths.value.map((p) => p.id)))
const deselect = () => (selection.value = new Set())
const nudge = (dx: number, dy: number) => {
  const sel = selection.value
  if (sel.size) editPaths(basePaths.value.map((p) => (sel.has(p.id) ? { ...p, cmds: translate(p.cmds, dx, dy) } : p)), true)
}

const newDoc = () => {
  if (!basePaths.value.length || confirm('Discard the current document and start a new one?')) loadDoc(emptyDoc())
}
const save = () => {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob([JSON.stringify(committed.value)], { type: 'application/json' }))
  a.download = 'Untitled-1.fish'
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 1000)
}
const open = () => {
  const input = document.createElement('input')
  input.type = 'file'
  input.accept = '.fish,application/json'
  input.onchange = async () => {
    const file = input.files?.[0]
    if (!file) return
    try {
      loadDoc(parseDoc(await file.text()))
    } catch (e) {
      alert(`Could not open "${file.name}".\n${(e as Error).message}`)
    }
  }
  input.click()
}

// Timeline commands act on the current layer at the frame under the playhead.
const onLayer = (fn: (l: Layer, frame: number) => Layer) => () => {
  stop()
  const { scene, layer, frame } = loc.value
  commit(updateLayer(committed.value, scene, layer, (l) => fn(l, frame)))
  selection.value = new Set()
}
const frame = onLayer(insertFrame)
const removeFrames = onLayer(removeFrame)
const keyframe = onLayer((l, f) => insertKeyframe(l, f, false))
const blankKeyframe = onLayer((l, f) => insertKeyframe(l, f, true))
const clearKey = onLayer(clearKeyframe)
const insertLayer = () => {
  stop()
  commit(addLayer(committed.value, loc.value.scene, loc.value.layer)) // takes the current index, so it becomes current
  selection.value = new Set()
}
const removeLayer = () => {
  stop()
  commit(deleteLayer(committed.value, loc.value.scene, loc.value.layer))
  selection.value = new Set()
  setLoc({})
}
const togglePlay = () => (playing.value ? stop() : play())
const rewind = () => (stop(), setLoc({ frame: 0 }))
const stepBy = (d: number) => () => {
  stop()
  setLoc({ frame: Math.min(loc.value.frame + d, Math.max(0, totalFrames.value - 1)) })
}

/** Menu items that do something, by label. Anything not listed here shows greyed out. */
export const actions: Record<string, () => void> = {
  New: newDoc,
  'Open...': open,
  Save: save,
  'Save As...': save,
  Undo: undo,
  Redo: redo,
  Clear: clear,
  'Select All': selectAll,
  'Deselect All': deselect,
  Layer: insertLayer,
  Frame: frame,
  'Remove Frames': removeFrames,
  Keyframe: keyframe,
  'Blank Keyframe': blankKeyframe,
  'Clear Keyframe': clearKey,
  Play: togglePlay,
  Rewind: rewind,
  'Step Forward': stepBy(1),
  'Step Backward': stepBy(-1),
  'Loop Playback': () => (loopPlayback.value = !loopPlayback.value),
  // the same commands under their right-click names
  'Insert Layer': insertLayer,
  'Delete Layer': removeLayer,
  'Insert Frame': frame,
  'Insert Keyframe': keyframe,
  'Insert Blank Keyframe': blankKeyframe,
}

/** Menu items that show a tick. */
export const checks: Record<string, () => boolean> = { 'Loop Playback': () => loopPlayback.value }

const arrows: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }

addEventListener('keydown', (e) => {
  const target = e.target as Element
  if (target.closest?.('input, select, textarea') || (e.key === 'Enter' && target.closest?.('button, [role=button]'))) return
  const ctrl = e.ctrlKey || e.metaKey
  const k = e.key.toLowerCase()
  const run =
    k === 'f5' ? (e.shiftKey ? removeFrames : frame)
    : k === 'f6' ? (e.shiftKey ? clearKey : keyframe)
    : k === 'f7' ? blankKeyframe
    : k === 'enter' && !ctrl ? togglePlay
    : k === ',' ? stepBy(-1)
    : k === '.' ? stepBy(1)
    : ctrl && e.altKey && k === 'r' ? rewind
    :
    ctrl && k === 'z' ? (e.shiftKey ? redo : undo)
    : ctrl && k === 'y' ? redo
    : ctrl && k === 's' ? save
    : ctrl && k === 'o' ? open
    : ctrl && k === 'a' ? (e.shiftKey ? deselect : selectAll)
    : k === 'delete' || k === 'backspace' ? clear
    : k === 'escape' ? deselect
    : arrows[e.key] ? () => nudge(arrows[e.key][0] * (e.shiftKey ? 10 : 1), arrows[e.key][1] * (e.shiftKey ? 10 : 1))
    : null
  if (run) {
    e.preventDefault()
    run()
  }
})
