import type { ComponentChildren } from 'preact'
import { useState } from 'preact/hooks'
import { Icon } from './icons'

type Props = {
  title: string
  open?: boolean
  forceOpen?: boolean
  onTitleClick?: () => void
  class?: string
  children: ComponentChildren
}

export function Panel({ title, open = true, forceOpen, onTitleClick, class: cls = '', children }: Props) {
  const [isOpen, setOpen] = useState(open)
  const shown = forceOpen || isOpen
  const toggle = onTitleClick ?? (() => setOpen(!isOpen))
  return (
    <section class={`panel ${cls} ${shown ? '' : 'collapsed'}`}>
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
