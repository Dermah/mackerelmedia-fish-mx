import { Icon, type IconName } from './icons'
import { actions } from './commands'
import { ColorButton } from './ColorButton'
import { gapSize, lassoPolygon, lockFill, magicWand, wandThreshold } from './stageTools'
import { snapOn, activeColor, brushSize, eraserSize, fillColor, mods, setColor, strokeColor, tool } from './state'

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

const Flat = ({ icon, label, run, on }: { icon: IconName; label: string; run?: () => void; on?: boolean }) => (
  <button class={'tool' + (on ? ' active' : '')} title={label} aria-label={label} aria-pressed={on} onClick={run}>
    <Icon name={icon} />
  </button>
)

const blackAndWhite = () => (setColor('stroke', '#000000'), setColor('fill', '#ffffff'))
const noColor = () => setColor(activeColor.value, null)
const swapColors = () => {
  const [s, f] = [strokeColor.value, fillColor.value]
  setColor('stroke', f)
  setColor('fill', s)
}

const Mod = ({ k }: { k: 'shift' | 'alt' | 'ctrl' }) => (
  <button
    class={'mod' + (mods.value[k] ? ' active' : '')}
    aria-pressed={mods.value[k]}
    onClick={() => (mods.value = { ...mods.value, [k]: !mods.value[k] })}
  >
    {k[0].toUpperCase() + k.slice(1)}
  </button>
)

const sizes = [1, 2, 4, 6, 8, 10, 14, 18, 25, 35]
const SizeMenu = ({ size }: { size: typeof brushSize }) => (
  <select class="field tool-size" aria-label={tool.value === 'brush' ? 'Brush size' : 'Eraser size'} value={size.value} onChange={(e) => (size.value = +e.currentTarget.value)}>
    {sizes.map((s) => <option value={s}>{s} px</option>)}
  </select>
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
        <ColorButton which="stroke" icon="pencil" />
        <ColorButton which="fill" icon="paintBucket" />
        <div class="tool-grid three">
          <Flat icon="defaultColors" label="Black and White" run={blackAndWhite} />
          <Flat icon="noColor" label="No Color" run={noColor} />
          <Flat icon="swap" label="Swap Colors" run={swapColors} />
        </div>
      </div>
      <div class="tools-title">Options</div>
      {(tool.value === 'brush' || tool.value === 'eraser') && <SizeMenu size={tool.value === 'brush' ? brushSize : eraserSize} />}
      {tool.value === 'paintBucket' && (
        <select class="field tool-size" aria-label="Gap Size" value={gapSize.value} onChange={(e) => (gapSize.value = +e.currentTarget.value)}>
          <option value={0}>Don't Close Gaps</option>
          <option value={4}>Close Small Gaps</option>
          <option value={10}>Close Medium Gaps</option>
          <option value={20}>Close Large Gaps</option>
        </select>
      )}
      <div class="tool-grid">
        <Flat icon="magnet" label="Snap to Objects" on={snapOn.value} run={() => (snapOn.value = !snapOn.value)} />
        {tool.value === 'lasso' ? <Flat icon="lassoPolygon" label="Polygon Mode" on={lassoPolygon.value} run={() => (lassoPolygon.value = !lassoPolygon.value)} />
          : tool.value === 'brush' || tool.value === 'paintBucket' ? <Flat icon="lockFill" label="Lock Fill" on={lockFill.value} run={() => (lockFill.value = !lockFill.value)} />
          : <span />}
        {tool.value === 'lasso' ? (
          <>
            <Flat icon="magicWand" label="Magic Wand" on={magicWand.value} run={() => (magicWand.value = !magicWand.value)} />
            <span />
          </>
        ) : (
          <>
            <Flat icon="smooth" label="Smooth" run={actions.Smooth} />
            <Flat icon="straighten" label="Straighten" run={actions.Straighten} />
          </>
        )}
      </div>
      {tool.value === 'lasso' && magicWand.value && (
        <label class="wand-threshold">Threshold: <input class="field" type="number" aria-label="Magic Wand threshold" min="0" max="200" size={3} value={wandThreshold.value}
          onChange={(e) => (wandThreshold.value = Math.max(0, Math.min(200, Math.round(+e.currentTarget.value) || 0)))} /></label>
      )}
      <div class="mods" role="group" aria-label="Modifier keys">
        <Mod k="shift" />
        <Mod k="alt" />
        <Mod k="ctrl" />
      </div>
    </aside>
  )
}
