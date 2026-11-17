import { translate } from '../core/geom'
import { basePaths, editPaths, redo, selection, undo } from './state'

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

/** Menu items that do something, by label. Anything not listed here shows greyed out. */
export const actions: Record<string, () => void> = {
  Undo: undo,
  Redo: redo,
  Clear: clear,
  'Select All': selectAll,
  'Deselect All': deselect,
}

const arrows: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }

addEventListener('keydown', (e) => {
  if ((e.target as Element).closest?.('input, select, textarea')) return
  const ctrl = e.ctrlKey || e.metaKey
  const k = e.key.toLowerCase()
  const run =
    ctrl && k === 'z' ? (e.shiftKey ? redo : undo)
    : ctrl && k === 'y' ? redo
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
