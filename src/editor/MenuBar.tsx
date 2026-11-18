import { signal } from '@preact/signals'
import { actions, checks, dynamicSubs, menuRuns } from './commands'
import { menus, submenus } from './menus'
import { macTheme } from './state'

// Mac menus show modifier symbols (Cmd does whatever Ctrl does)
const keyLabel = (k?: string) => (k && macTheme.value ? k.replace(/Ctrl\+/g, '⌘').replace(/Alt\+/g, '⌥').replace(/Shift\+/g, '⇧') : k)

const open = signal<number | null>(null)
export type Runs = Record<string, () => void>
const context = signal<{ x: number; y: number; items: string[]; runs?: Runs } | null>(null)
const closeAll = () => ((open.value = null), (context.value = null))
addEventListener('pointerdown', closeAll)
addEventListener('keydown', (e) => e.key === 'Escape' && closeAll())

/** Right-click (or long-press) menu built from the same commands as the menu bar, plus any `runs` of its own. */
export function showContext(e: MouseEvent, items: string[], runs?: Runs) {
  e.preventDefault()
  context.value = { x: e.clientX, y: e.clientY, items, runs }
}

function MenuItems({ items, runs, menu }: { items: readonly string[]; runs?: Runs; menu?: string }) {
  return (
    <>
      {items.map((item) => {
        if (item === '-') return <div class="menu-sep" />
        const sub = item.endsWith('>')
        const [label, key] = (sub ? item.slice(0, -1) : item).split('\t')
        const run = !sub && (runs?.[label] ?? actions[label])
        const dyn = sub ? dynamicSubs[label]?.() : undefined
        const kids = dyn?.items ?? (sub && (submenus[`${menu}/${label}`] ?? submenus[label]))
        if (kids)
          return (
            <div class="menu-item has-sub" role="menuitem" aria-haspopup="true" tabIndex={0}>
              <span>{label}</span>
              <span>▸</span>
              <div class="menu sub" role="menu">
                <MenuItems items={kids} runs={dyn?.runs} menu={menu} />
              </div>
            </div>
          )
        return run ? (
          <div class="menu-item" role="menuitem" onClick={() => (run(), closeAll())}>
            <span>{checks[label]?.() && <b class="menu-check">✓</b>}{label}</span>
            <span>{keyLabel(key)}</span>
          </div>
        ) : (
          <div class="menu-item disabled" role="menuitem" aria-disabled="true">
            <span>{label}</span>
            <span>{sub ? '▸' : keyLabel(key)}</span>
          </div>
        )
      })}
    </>
  )
}

// opens under its title, shifted left only as far as needed to stay on screen
const keepOnScreen = (el: HTMLElement | null) => {
  if (!el) return
  const over = el.getBoundingClientRect().right - (document.documentElement.clientWidth - 2) // innerWidth grows with the overflow on phones
  if (over > 0) el.style.left = `${-Math.min(over, el.parentElement!.getBoundingClientRect().left)}px`
}

export function MenuBar() {
  return (
    <nav class="menubar" onPointerDown={(e) => e.stopPropagation()}>
      {menus.map(([title, items], i) => (
        <div
          class={'menu-title' + (open.value === i ? ' open' : '')}
          onPointerDown={() => ((context.value = null), (open.value = open.value === i ? null : i))}
          onPointerEnter={() => open.value !== null && (open.value = i)}
        >
          {title}
          {open.value === i && (
            <div class="menu" role="menu" ref={keepOnScreen} onPointerDown={(e) => e.stopPropagation()}>
              <MenuItems items={items} runs={menuRuns[title]} menu={title} />
            </div>
          )}
        </div>
      ))}
    </nav>
  )
}

/** Rendered once at the app root. */
export function ContextMenu() {
  const c = context.value
  if (!c) return null
  const left = Math.max(2, Math.min(c.x, innerWidth - 190))
  const top = Math.max(2, Math.min(c.y, innerHeight - c.items.length * 24 - 10))
  return (
    <div class="menu context" role="menu" style={`left:${left}px;top:${top}px`} onPointerDown={(e) => e.stopPropagation()}>
      <MenuItems items={c.items} runs={c.runs} />
    </div>
  )
}
