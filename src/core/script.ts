// A small subset of Flash MX's ActionScript: the timeline actions of "Simple Frame Actions" and
// button handlers. Frame scripts are a list of calls; button scripts are `on (event) { calls }`.
//   stop(); play(); gotoAndPlay(5); gotoAndStop("label"); gotoAndPlay("Scene 2", 1);
//   nextFrame(); prevFrame(); nextScene(); prevScene(); getURL("https://..."[, "_blank"]);
// A call may start with `_root.` (the main timeline) or `this.` (the timeline the script is on).

export type Arg = string | number
export type Call = { fn: string; args: Arg[]; root?: boolean }
export type Handler = { events: string[]; calls: Call[] }
export type Script = { calls: Call[]; handlers: Handler[] }

/** How many arguments each function takes. */
const fns: Record<string, number[]> = {
  stop: [0], play: [0], nextFrame: [0], prevFrame: [0], nextScene: [0], prevScene: [0], stopAllSounds: [0],
  gotoAndPlay: [1, 2], gotoAndStop: [1, 2], getURL: [1, 2],
}
export const buttonEvents = ['press', 'release', 'releaseOutside', 'rollOver', 'rollOut']

const tokenRe = /\s+|\/\/[^\n]*|\/\*[\s\S]*?\*\/|"(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*'|-?\d+(?:\.\d+)?|[A-Za-z_$][\w$]*|[(){};,.]/y

/** Parses a script; throws an Error whose message says what's wrong and on which line. */
export function parseScript(src: string): Script {
  const toks: { t: string; line: number }[] = []
  let line = 1
  tokenRe.lastIndex = 0
  while (tokenRe.lastIndex < src.length) {
    const at = tokenRe.lastIndex
    const m = tokenRe.exec(src)
    if (!m) throw new Error(`Line ${line}: unexpected "${src[at]}"`)
    if (!/^(\s|\/[/*])/.test(m[0])) toks.push({ t: m[0], line })
    line += m[0].split('\n').length - 1
  }
  let i = 0
  const peek = () => toks[i]?.t
  const fail = (what: string): never => {
    throw new Error(toks[i] ? `Line ${toks[i].line}: ${what}, found "${toks[i].t}"` : `${what} at the end`)
  }
  const eat = (t: string) => (peek() === t ? toks[i++].t : fail(`expected "${t}"`))
  const word = () => (/^[A-Za-z_$]/.test(peek() ?? '') ? toks[i++].t : fail('expected a name'))

  const call = (): Call => {
    let fn = word(), root: boolean | undefined
    if (fn === '_root' || fn === 'this') {
      root = fn === '_root' || undefined
      eat('.')
      fn = word()
    }
    if (!fns[fn]) throw new Error(`Line ${toks[i - 1].line}: unknown action ${fn}`)
    eat('(')
    const args: Arg[] = []
    while (peek() !== ')') {
      if (args.length) eat(',')
      const t = peek() ?? fail('expected a value')
      if (/^["']/.test(t)) args.push(t.slice(1, -1).replace(/\\(.)/g, (_, c: string) => ({ n: '\n', t: '\t' } as Record<string, string>)[c] ?? c))
      else if (/^-?\d/.test(t)) args.push(Number(t))
      else fail('expected a number or a "string"')
      i++
    }
    eat(')')
    if (!fns[fn].includes(args.length)) throw new Error(`Line ${toks[i - 1].line}: ${fn} takes ${fns[fn].join(' or ')} argument(s)`)
    if (peek() === ';') i++
    return root ? { fn, args, root } : { fn, args }
  }

  const out: Script = { calls: [], handlers: [] }
  while (i < toks.length) {
    if (peek() !== 'on') {
      out.calls.push(call())
      continue
    }
    i++
    eat('(')
    const events = [word()]
    while (peek() === ',') (i++, events.push(word()))
    for (const e of events) if (!buttonEvents.includes(e)) throw new Error(`Line ${toks[i - 1].line}: unknown button event ${e}`)
    eat(')')
    eat('{')
    const calls: Call[] = []
    while (peek() !== '}') calls.push(call())
    eat('}')
    out.handlers.push({ events, calls })
  }
  return out
}

/** What a script can do to a timeline. Frames are 0-based here; ActionScript counts from 1. */
export type Playhead = {
  stop(): void
  play(): void
  /** `frame` is a 0-based number or a label; `scene` a name or a 0-based index. */
  goto(frame: Arg, play: boolean, scene?: Arg): void
  step(by: 1 | -1): void
  scene(by: 1 | -1): void
}

/** Runs calls against the timeline they're on (`own`) or the main timeline (`root`). */
export function runCalls(calls: Call[], own: Playhead, root: Playhead, openURL: (url: string, target: string) => void, stopSounds = () => {}) {
  for (const c of calls) {
    const h = c.root ? root : own
    const [a, b] = c.args
    const frame = (f: Arg) => (typeof f === 'number' ? f - 1 : f)
    if (c.fn === 'stop') h.stop()
    else if (c.fn === 'play') h.play()
    else if (c.fn === 'gotoAndPlay' || c.fn === 'gotoAndStop') {
      const play = c.fn === 'gotoAndPlay'
      if (b === undefined) h.goto(frame(a), play)
      else h.goto(frame(b), play, typeof a === 'number' ? a - 1 : a)
    } else if (c.fn === 'nextFrame' || c.fn === 'prevFrame') h.step(c.fn === 'nextFrame' ? 1 : -1)
    else if (c.fn === 'nextScene' || c.fn === 'prevScene') h.scene(c.fn === 'nextScene' ? 1 : -1)
    else if (c.fn === 'getURL') openURL(String(a), b === undefined ? '_blank' : String(b))
    else if (c.fn === 'stopAllSounds') stopSounds()
  }
}

/** Only web and mail links: a `javascript:` URL would run code inside the page playing the movie. */
export const safeURL = (url: string) => /^(https?:|mailto:)/i.test(url.trim())
