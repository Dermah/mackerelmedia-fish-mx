import { ColorPopup } from './ColorButton'
import { Icon } from './icons'
import { ContextMenu, MenuBar, showContext } from './MenuBar'
import { Panel } from './Panel'
import { bottomPanels, sidePanels, type PanelDef } from './panels'
import { Stage } from './Stage'
import { HelpDialog, AboutDialog, DocumentDialog, ScaleRotateDialog, TraceDialog, LayerDialog, SymbolDialog } from './Dialog'
import { TestMovie } from './TestMovie'
import './editorSound'
import { EnvelopeDialog } from './SoundDialog'
import { BitmapDialog } from './BitmapDialog'
import { ExportMovieDialog, PublishSettingsDialog } from './PublishDialog'
import { CommonLibraryDialog } from './CommonLibrary'
import { doc, drawer, editSymbol, exitEdit, goScene, hidePanels, showTools, isPhone, loc, parents, showFrame, showTimeline, view } from './state'
import { Timeline } from './Timeline'
import { ToolsPanel } from './ToolsPanel'

const Docked = ({ panels }: { panels: PanelDef[] }) => (
  <>
    {panels.map((p) => (
      <Panel key={p.id} id={p.id} title={p.title} open={p.open}>
        <p.body />
      </Panel>
    ))}
  </>
)

// Phone: every docked panel becomes a tab along the bottom that opens as a drawer over the stage.

function Dock({ panels }: { panels: PanelDef[] }) {
  const p = panels.find((p) => p.id === drawer.value)
  return (
    <div class="dock">
      {p && (
        <div class="drawer">
          <Panel key={p.id} title={p.title} forceOpen onTitleClick={() => (drawer.value = null)}>
            <p.body />
          </Panel>
        </div>
      )}
      <div class="tabs" role="tablist">
        {panels.map((p) => (
          <button
            role="tab"
            aria-selected={drawer.value === p.id}
            class={'tab' + (drawer.value === p.id ? ' active' : '')}
            onClick={() => (drawer.value = drawer.value === p.id ? null : p.id)}
          >
            {p.tab}
          </button>
        ))}
      </div>
    </div>
  )
}

const zooms = [25, 50, 100, 200, 400, 800]

// The info bar's Edit Scene and Edit Symbols buttons: pop-up lists to jump straight to one.
// Labels are numbered so two scenes or symbols with the same name stay distinct.
const pickScene = (e: MouseEvent) => {
  const names = doc.value.scenes.map((s, i) => `${i + 1}. ${s.name}`)
  showContext(e, names, Object.fromEntries(names.map((n, i) => [n, () => goScene(i)])))
}
const pickSymbol = (e: MouseEvent) => {
  const syms = Object.values(doc.value.library).sort((a, b) => a.name.localeCompare(b.name))
  const names = syms.map((s, i) => `${i + 1}. ${s.name}`)
  showContext(e, names, Object.fromEntries(names.map((n, i) => [n, () => editSymbol(syms[i].id)])))
}

function InfoBar() {
  const pct = Math.round(view.value.zoom * 100)
  const trail = [...parents.value, loc.value]
  const pick = (v: string) => {
    if (v === 'frame') showFrame()
    else if (v !== 'now') showFrame(+v / 100)
  }
  return (
    <div class="infobar">
      {trail.length > 1 && (
        <button class="tl-btn" title="Back" aria-label="Back" onClick={() => exitEdit()}>◂</button>
      )}
      {trail.map((at, i) => (
        // Breadcrumb: click an earlier step to go back out to it.
        <button class="crumb" disabled={i === trail.length - 1} onClick={() => exitEdit(trail.length - 1 - i)}>
          <Icon name={at.groups?.length ? 'folder' : at.symbol ? 'symbol' : 'scene'} />
          {at.groups?.length ? 'Group' : at.symbol ? (doc.value.library[at.symbol]?.name ?? '?') : doc.value.scenes[at.scene].name}
        </button>
      ))}
      <span class="spacer" />
      <button class="tl-btn" title="Edit Scene" aria-label="Edit Scene" onClick={pickScene}><Icon name="scene" /></button>
      <button class="tl-btn" title="Edit Symbols" aria-label="Edit Symbols" onClick={pickSymbol} disabled={!Object.keys(doc.value.library).length}><Icon name="symbol" /></button>
      <select class="field" aria-label="Zoom" value="now" onChange={(e) => pick(e.currentTarget.value)}>
        <option value="now" hidden>{pct}%</option>
        <option value="frame">Show Frame</option>
        {zooms.map((z) => <option value={z}>{z}%</option>)}
      </select>
    </div>
  )
}

export function App() {
  const phone = isPhone.value
  return (
    <div class={'app' + (phone ? ' phone' : '') + (hidePanels.value ? ' no-panels' : '')}>
      <div class="titlebar">
        <Icon name="fish" />
        <span>Mackerelmedia Fish MX - [Untitled-1]</span>
        <span class="spacer" />
        <i class="wbtn">_</i>
        <i class="wbtn">□</i>
        <i class="wbtn">×</i>
      </div>
      <MenuBar />
      <div class="main">
        {showTools.value && <ToolsPanel />}
        <div class="center">
          {showTimeline.value && <Timeline />}
          <InfoBar />
          <Stage />
          {!phone && <Docked panels={bottomPanels} />}
        </div>
        {!phone && (
          <div class="right">
            <Docked panels={sidePanels} />
          </div>
        )}
      </div>
      {phone && <Dock panels={[...bottomPanels].reverse().concat(sidePanels)} />}
      <ColorPopup />
      <ContextMenu />
      <SymbolDialog />
      <DocumentDialog />
      <ScaleRotateDialog />
      <TraceDialog />
      <HelpDialog />
      <LayerDialog />
      <EnvelopeDialog />
      <BitmapDialog />
      <PublishSettingsDialog />
      <ExportMovieDialog />
      <CommonLibraryDialog />
      <AboutDialog />
      <TestMovie />
    </div>
  )
}
