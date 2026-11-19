// Sound in the editor's own playback (Enter), as in Flash: frame sounds start as their keyframes play,
// Stream sounds keep pace with the playhead, and dragging the playhead plays a frame's worth of them.
import { effect } from '@preact/signals'
import { keyframeAt } from '../core/model'
import { soundPlayer } from '../player/audio'
import { committed, layers, loc, playing } from './state'
import { muted } from './TestMovie'

const sounds = soundPlayer((id) => committed.peek().sounds?.[id]?.src, () => muted.value)
let last = { where: '', frame: -1, on: false }
effect(() => {
  const l = loc.value, on = playing.value, ls = layers.value, fps = committed.peek().fps
  const where = `${l.scene}/${l.symbol ?? ''}/${(l.groups ?? []).join('/')}`
  const moved = where !== last.where || l.frame !== last.frame
  if (on && (moved || !last.on))
    for (const layer of ls) {
      const k = keyframeAt(layer, l.frame)
      if (k?.sound && k.index === l.frame) sounds.sound(k.sound)
    }
  sounds.sync(ls, l.frame, on && !muted.value, fps)
  if (!on && !last.on && moved && last.frame >= 0) sounds.scrub(ls, l.frame, fps)
  last = { where, frame: l.frame, on }
})
