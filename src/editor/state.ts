import { signal } from '@preact/signals'

export const tool = signal('arrow')
// On-screen modifier keys for touch devices; tools read these alongside real key state.
export const mods = signal({ shift: false, alt: false, ctrl: false })

const phoneQuery = matchMedia('(max-width: 700px)')
export const isPhone = signal(phoneQuery.matches)
phoneQuery.addEventListener('change', (e) => (isPhone.value = e.matches))
