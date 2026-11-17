import { Icon, type IconName } from './icons'
import { Panel } from './Panel'

const Btn = ({ icon, label }: { icon: IconName; label: string }) => (
  <button class="tl-btn" title={label} aria-label={label}>
    <Icon name={icon} />
  </button>
)

// Ruler labels: frame 1, then every fifth frame.
const labels = [1, ...Array.from({ length: 120 }, (_, i) => (i + 1) * 5)]

// Static shell: one layer with a blank keyframe on frame 1. Becomes live in M2.
export function Timeline() {
  return (
    <Panel title="Timeline" class="timeline">
      <div class="tl">
        <div class="tl-layers">
          <div class="tl-head">
            <span class="tl-col"><Icon name="eye" /></span>
            <span class="tl-col"><Icon name="lock" /></span>
            <span class="tl-col"><Icon name="box" /></span>
          </div>
          <div class="tl-layer selected">
            <Icon name="layer" />
            <span class="tl-name">Layer 1</span>
            <span class="tl-pencil"><Icon name="pencil" /></span>
            <span class="tl-col"><i class="dot" /></span>
            <span class="tl-col"><i class="dot" /></span>
            <span class="tl-col"><i class="outline-box" /></span>
          </div>
          <div class="tl-fill" />
          <div class="tl-foot">
            <Btn icon="newLayer" label="Insert Layer" />
            <Btn icon="guide" label="Add Motion Guide" />
            <Btn icon="folder" label="Insert Layer Folder" />
            <span class="spacer" />
            <Btn icon="trash" label="Delete Layer" />
          </div>
        </div>
        <div class="tl-frames">
          <div class="tl-ruler">
            {labels.map((n) => (
              <span style={`left:calc(${n - 1} * var(--fw))`}>{n}</span>
            ))}
            <i class="playhead" />
          </div>
          <div class="tl-row">
            <i class="kf blank" />
          </div>
          <div class="tl-fill"><i class="playhead-line" /></div>
          <div class="tl-foot">
            <Btn icon="center" label="Center Frame" />
            <Btn icon="onion" label="Onion Skin" />
            <Btn icon="onionOutline" label="Onion Skin Outlines" />
            <Btn icon="onionEdit" label="Edit Multiple Frames" />
            <Btn icon="onionMarkers" label="Modify Onion Markers" />
            <span class="tl-stat" title="Current Frame">1</span>
            <span class="tl-stat wide" title="Frame Rate">12.0 fps</span>
            <span class="tl-stat" title="Elapsed Time">0.0s</span>
          </div>
        </div>
      </div>
    </Panel>
  )
}
