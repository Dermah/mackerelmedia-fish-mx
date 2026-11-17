import { signal } from '@preact/signals'
import { actions } from './commands'
import { menus } from './menus'

const open = signal<number | null>(null)
addEventListener('pointerdown', () => (open.value = null))
addEventListener('keydown', (e) => e.key === 'Escape' && (open.value = null))

export function MenuBar() {
  return (
    <nav class="menubar" onPointerDown={(e) => e.stopPropagation()}>
      {menus.map(([title, items], i) => (
        <div
          class={'menu-title' + (open.value === i ? ' open' : '')}
          onPointerDown={() => (open.value = open.value === i ? null : i)}
          onPointerEnter={() => open.value !== null && (open.value = i)}
        >
          {title}
          {open.value === i && (
            <div class="menu" role="menu" onPointerDown={(e) => e.stopPropagation()}>
              {items.map((item) => {
                if (item === '-') return <div class="menu-sep" />
                const sub = item.endsWith('>')
                const [label, key] = (sub ? item.slice(0, -1) : item).split('\t')
                const run = !sub && actions[label]
                return run ? (
                  <div class="menu-item" role="menuitem" onClick={() => (run(), (open.value = null))}>
                    <span>{label}</span>
                    <span>{key}</span>
                  </div>
                ) : (
                  <div class="menu-item disabled" role="menuitem" aria-disabled="true">
                    <span>{label}</span>
                    <span>{sub ? '▸' : key}</span>
                  </div>
                )
              })}
            </div>
          )}
        </div>
      ))}
    </nav>
  )
}
