import { expect, test } from 'vitest'
import { parseScript, runCalls, safeURL, type Playhead } from './script'

test('frame actions and button handlers parse', () => {
  const s = parseScript(`// comment
stop();
_root.gotoAndPlay("Scene 2", 5)
on (release, rollOver) { this.gotoAndStop('it\\'s'); getURL("https://x.org", "_self"); }`)
  expect(s.calls).toEqual([{ fn: 'stop', args: [] }, { fn: 'gotoAndPlay', args: ['Scene 2', 5], root: true }])
  expect(s.handlers).toEqual([{ events: ['release', 'rollOver'], calls: [{ fn: 'gotoAndStop', args: ["it's"] }, { fn: 'getURL', args: ['https://x.org', '_self'] }] }])
})

test('mistakes are reported with their line', () => {
  expect(() => parseScript('stop();\nfoo();')).toThrow('Line 2: unknown action foo')
  expect(() => parseScript('gotoAndPlay();')).toThrow('takes 1 or 2')
  expect(() => parseScript('on (click) { stop(); }')).toThrow('unknown button event click')
  expect(() => parseScript('stop(')).toThrow('at the end')
  expect(() => parseScript('stop() #')).toThrow('unexpected "#"')
})

test('calls drive the playhead they target, with frames counted from 1', () => {
  const log: string[] = []
  const head = (n: string): Playhead => ({
    stop: () => log.push(n + ' stop'), play: () => log.push(n + ' play'),
    goto: (f, p, sc) => log.push(`${n} goto ${f} ${p} ${sc}`), step: (b) => log.push(`${n} step ${b}`), scene: (b) => log.push(`${n} scene ${b}`),
  })
  const urls: string[] = []
  runCalls(parseScript('gotoAndStop(3); _root.gotoAndPlay("go"); gotoAndPlay(2, 1); prevFrame(); getURL("a")').calls, head('own'), head('root'), (u, t) => urls.push(u + ' ' + t))
  expect(log).toEqual(['own goto 2 false undefined', 'root goto go true undefined', 'own goto 0 true 1', 'own step -1'])
  expect(urls).toEqual(['a _blank'])
  expect([safeURL('https://a.b'), safeURL('mailto:x@y'), safeURL('javascript:alert(1)'), safeURL(' JavaScript:x')]).toEqual([true, true, false, false])
})
