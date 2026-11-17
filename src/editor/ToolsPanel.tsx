import { Icon, type IconName } from './icons'
import { mods, tool } from './state'

type Tool = [id: IconName, name: string, key: string]

const drawTools: Tool[] = [
  ['arrow', 'Arrow Tool', 'V'],
  ['subselect', 'Subselection Tool', 'A'],
  ['line', 'Line Tool', 'N'],
  ['lasso', 'Lasso Tool', 'L'],
  ['pen', 'Pen Tool', 'P'],
  ['text', 'Text Tool', 'T'],
  ['oval', 'Oval Tool', 'O'],
  ['rect', 'Rectangle Tool', 'R'],
  ['pencil', 'Pencil Tool', 'Y'],
  ['brush', 'Brush Tool', 'B'],
  ['freeTransform', 'Free Transform Tool', 'Q'],
  ['fillTransform', 'Fill Transform Tool', 'F'],
  ['inkBottle', 'Ink Bottle Tool', 'S'],
  ['paintBucket', 'Paint Bucket Tool', 'K'],
  ['dropper', 'Eyedropper Tool', 'I'],
  ['eraser', 'Eraser Tool', 'E'],
]
const viewTools: Tool[] = [
  ['hand', 'Hand Tool', 'H'],
  ['zoom', 'Zoom Tool', 'Z'],
]

addEventListener('keydown', (e) => {
  if (e.ctrlKey || e.metaKey || e.altKey || (e.target as Element).closest?.('input, select, textarea')) return
  const hit = [...drawTools, ...viewTools].find((t) => t[2] === e.key.toUpperCase())
  if (hit) tool.value = hit[0]
})

const ToolButton = ({ t: [id, name, key] }: { t: Tool }) => (
  <button
    class={'tool' + (tool.value === id ? ' active' : '')}
    title={`${name} (${key})`}
    aria-label={name}
    aria-pressed={tool.value === id}
    onClick={() => (tool.value = id)}
  >
    <Icon name={id} />
  </button>
)

const Flat = ({ icon, label }: { icon: IconName; label: string }) => (
  <button class="tool" title={label} aria-label={label}>
    <Icon name={icon} />
  </button>
)

const Mod = ({ k }: { k: 'shift' | 'alt' | 'ctrl' }) => (
  <button
    class={'mod' + (mods.value[k] ? ' active' : '')}
    aria-pressed={mods.value[k]}
    onClick={() => (mods.value = { ...mods.value, [k]: !mods.value[k] })}
  >
    {k[0].toUpperCase() + k.slice(1)}
  </button>
)

export function ToolsPanel() {
  return (
    <aside class="tools">
      <div class="tools-title">Tools</div>
      <div class="tool-grid">{drawTools.map((t) => <ToolButton t={t} />)}</div>
      <div class="tools-title">View</div>
      <div class="tool-grid">{viewTools.map((t) => <ToolButton t={t} />)}</div>
      <div class="tools-title">Colors</div>
      <div class="tool-colors">
        <button class="color-row" title="Stroke Color" aria-label="Stroke Color">
          <Icon name="pencil" />
          <span class="swatch" style="background:#000" />
        </button>
        <button class="color-row" title="Fill Color" aria-label="Fill Color">
          <Icon name="paintBucket" />
          <span class="swatch" style="background:#fff" />
        </button>
        <div class="tool-grid three">
          <Flat icon="defaultColors" label="Black and White" />
          <Flat icon="noColor" label="No Color" />
          <Flat icon="swap" label="Swap Colors" />
        </div>
      </div>
      <div class="tools-title">Options</div>
      <div class="tool-grid">
        <Flat icon="magnet" label="Snap to Objects" />
        <span />
        <Flat icon="smooth" label="Smooth" />
        <Flat icon="straighten" label="Straighten" />
      </div>
      <div class="mods" role="group" aria-label="Modifier keys">
        <Mod k="shift" />
        <Mod k="alt" />
        <Mod k="ctrl" />
      </div>
    </aside>
  )
}
