import type { ComponentChildren } from 'preact'
import { panelOpen } from './state'
import { Icon } from './icons'

type Props = {
  title: string
  /** Keys the open state in `panelOpen`, so menus can open the panel. */
  id?: string
  open?: boolean
  forceOpen?: boolean
  onTitleClick?: () => void
  class?: string
  children: ComponentChildren
}

export function Panel({ title, id = title, open = true, forceOpen, onTitleClick, class: cls = '', children }: Props) {
  const isOpen = panelOpen.value[id] ?? open
  const shown = forceOpen || isOpen
  const toggle = onTitleClick ?? (() => (panelOpen.value = { ...panelOpen.value, [id]: !isOpen }))
  return (
    <section class={`panel ${cls} ${shown ? '' : 'collapsed'}`} data-panel={id}>
      <div
        class="panel-title"
        role="button"
        tabIndex={0}
        aria-expanded={shown}
        onClick={toggle}
        onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && toggle()}
      >
        <span class="gripper" />
        <span class="arrow" />
        <span>{title}</span>
        <span class="panel-opts">
          <Icon name="options" />
        </span>
      </div>
      {shown && <div class="panel-body">{children}</div>}
    </section>
  )
}
