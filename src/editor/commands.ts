import { translate } from '../core/geom'
import { emptyDoc, parseDoc } from '../core/model'
import { basePaths, committed, editPaths, loadDoc, redo, selection, undo } from './state'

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
}

const arrows: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }

addEventListener('keydown', (e) => {
  if ((e.target as Element).closest?.('input, select, textarea')) return
  const ctrl = e.ctrlKey || e.metaKey
  const k = e.key.toLowerCase()
  const run =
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
