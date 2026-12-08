interface P {
  className?: string
  size?: number
}

const base = (size?: number): { width?: number; height?: number } =>
  size ? { width: size, height: size } : {}

export function IconGamepad({ className, size }: P): React.JSX.Element {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" className={className} {...base(size)}>
      <path d="M7.5 7h9a5 5 0 0 1 4.9 4.05l.6 4.1A3.1 3.1 0 0 1 17 17.4l-1.6-1.6a3 3 0 0 0-2.1-.9h-2.6a3 3 0 0 0-2.1.9L7 17.4a3.1 3.1 0 0 1-5-2.25l.6-4.1A5 5 0 0 1 7.5 7Z" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M8.2 10.6v2.6M6.9 11.9h2.6" strokeLinecap="round" />
      <circle cx="16" cy="11.4" r=".95" fill="currentColor" stroke="none" />
      <circle cx="17.9" cy="13" r=".95" fill="currentColor" stroke="none" />
    </svg>
  )
}

export function IconGear({ className, size }: P): React.JSX.Element {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" className={className} {...base(size)}>
      <circle cx="12" cy="12" r="3.1" />
      <path d="M19.4 15a1.7 1.7 0 0 0 .34 1.87l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.7 1.7 0 0 0-1.87-.34 1.7 1.7 0 0 0-1 1.55V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.55 1.7 1.7 0 0 0-1.88.34l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.7 1.7 0 0 0 4.6 15a1.7 1.7 0 0 0-1.55-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.55-1.1 1.7 1.7 0 0 0-.34-1.88l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.7 1.7 0 0 0 9 4.6a1.7 1.7 0 0 0 1-1.55V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.55 1.7 1.7 0 0 0 1.88-.34l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06A1.7 1.7 0 0 0 19.4 9v.1a1.7 1.7 0 0 0 1.55 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1Z" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

export function IconMusic({ className, size }: P): React.JSX.Element {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" className={className} {...base(size)}>
      <circle cx="6.5" cy="17.5" r="2.5" />
      <circle cx="17.5" cy="15.5" r="2.5" />
      <path d="M9 17.5V6.5l11-2v11" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

export function IconSearch({ className, size }: P): React.JSX.Element {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" className={className} {...base(size)}>
      <circle cx="11" cy="11" r="6.5" />
      <path d="m16 16 4.5 4.5" strokeLinecap="round" />
    </svg>
  )
}

export function IconClose({ className, size }: P): React.JSX.Element {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" className={className} {...base(size)}>
      <path d="M5.5 5.5l13 13M18.5 5.5l-13 13" strokeLinecap="round" />
    </svg>
  )
}

export function IconPlay({ className, size }: P): React.JSX.Element {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" className={className} {...base(size)}>
      <path d="M8.2 5.4a1 1 0 0 1 1.53-.85l9 6.6a1 1 0 0 1 0 1.7l-9 6.6a1 1 0 0 1-1.53-.85z" />
    </svg>
  )
}

export function IconPause({ className, size }: P): React.JSX.Element {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" className={className} {...base(size)}>
      <rect x="6.5" y="5" width="3.9" height="14" rx="1.3" />
      <rect x="13.6" y="5" width="3.9" height="14" rx="1.3" />
    </svg>
  )
}

export function IconPrev({ className, size }: P): React.JSX.Element {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" className={className} {...base(size)}>
      <path d="M18.4 6.1a1 1 0 0 1 1.6.8v10.2a1 1 0 0 1-1.6.8L11 12.8a1 1 0 0 1 0-1.6z" />
      <rect x="4" y="5.5" width="2.6" height="13" rx="1.2" />
    </svg>
  )
}

export function IconNext({ className, size }: P): React.JSX.Element {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" className={className} {...base(size)}>
      <path d="M5.6 6.1A1 1 0 0 0 4 6.9v10.2a1 1 0 0 0 1.6.8l7.4-5.1a1 1 0 0 0 0-1.6z" />
      <rect x="17.4" y="5.5" width="2.6" height="13" rx="1.2" />
    </svg>
  )
}

export function IconList({ className, size }: P): React.JSX.Element {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className={className} {...base(size)}>
      <path d="M4 7h11M4 12h11M4 17h11" strokeLinecap="round" />
      <circle cx="19" cy="7" r="1.3" fill="currentColor" stroke="none" />
      <circle cx="19" cy="12" r="1.3" fill="currentColor" stroke="none" />
      <circle cx="19" cy="17" r="1.3" fill="currentColor" stroke="none" />
    </svg>
  )
}

export function IconVolume({ className, size }: P): React.JSX.Element {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" className={className} {...base(size)}>
      <path d="M4 9.5h3l4-3.5v12l-4-3.5H4z" strokeLinejoin="round" />
      <path d="M15 8.5a5 5 0 0 1 0 7" strokeLinecap="round" />
    </svg>
  )
}

export function IconVolumeOff({ className, size }: P): React.JSX.Element {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" className={className} {...base(size)}>
      <path d="M4 9.5h3l4-3.5v12l-4-3.5H4z" strokeLinejoin="round" />
      <path d="m15.5 9.5 4.5 5M20 9.5l-4.5 5" strokeLinecap="round" />
    </svg>
  )
}

export function IconInfo({ className, size }: P): React.JSX.Element {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" className={className} {...base(size)}>
      <circle cx="12" cy="12" r="8.4" />
      <path d="M12 11v5.4" strokeLinecap="round" />
      <circle cx="12" cy="7.9" r="1.05" fill="currentColor" stroke="none" />
    </svg>
  )
}

export function IconFolder({ className, size }: P): React.JSX.Element {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.65" className={className} {...base(size)}>
      <path d="M3.5 7.4A1.9 1.9 0 0 1 5.4 5.5h3.4l1.8 2.1h8a1.9 1.9 0 0 1 1.9 1.9v7.6a1.9 1.9 0 0 1-1.9 1.9H5.4a1.9 1.9 0 0 1-1.9-1.9z" strokeLinejoin="round" />
    </svg>
  )
}

export function IconFile({ className, size }: P): React.JSX.Element {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.65" className={className} {...base(size)}>
      <path d="M6 3.8h7.4L18.5 9v11.2H6z" strokeLinejoin="round" />
      <path d="M13 3.8V9h5.3" strokeLinejoin="round" />
    </svg>
  )
}

export function IconPlus({ className, size }: P): React.JSX.Element {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" className={className} {...base(size)}>
      <path d="M12 5.5v13M5.5 12h13" strokeLinecap="round" />
    </svg>
  )
}

export function IconCheck({ className, size }: P): React.JSX.Element {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.3" className={className} {...base(size)}>
      <path d="m5 12.8 4.6 4.6L19 7.4" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

export function IconMinimize({ className, size }: P): React.JSX.Element {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" className={className} {...base(size)}>
      <path d="M5 12h14" strokeLinecap="round" />
    </svg>
  )
}

export function IconMaximize({ className, size }: P): React.JSX.Element {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" className={className} {...base(size)}>
      <rect x="5.8" y="5.8" width="12.4" height="12.4" rx="1.6" />
    </svg>
  )
}

export function IconRestore({ className, size }: P): React.JSX.Element {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" className={className} {...base(size)}>
      <rect x="4.5" y="8" width="11.5" height="11.5" rx="1.6" />
      <path d="M8 8V6.2A1.7 1.7 0 0 1 9.7 4.5h8a1.7 1.7 0 0 1 1.7 1.7v8a1.7 1.7 0 0 1-1.7 1.7H16" strokeLinecap="round" />
    </svg>
  )
}

export function IconExternal({ className, size }: P): React.JSX.Element {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" className={className} {...base(size)}>
      <path d="M14 4.5h5.5V10" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M19.2 4.8 11 13" strokeLinecap="round" />
      <path d="M18 14.5v4a1.5 1.5 0 0 1-1.5 1.5h-11A1.5 1.5 0 0 1 4 18.5v-11A1.5 1.5 0 0 1 5.5 6h4" strokeLinecap="round" />
    </svg>
  )
}

export function IconTrash({ className, size }: P): React.JSX.Element {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" className={className} {...base(size)}>
      <path d="M4.8 7h14.4M9.4 7V5.2a1.2 1.2 0 0 1 1.2-1.2h2.8a1.2 1.2 0 0 1 1.2 1.2V7" strokeLinecap="round" />
      <path d="M6.6 7l.85 11.3a1.7 1.7 0 0 0 1.7 1.6h5.7a1.7 1.7 0 0 0 1.7-1.6L17.4 7" strokeLinejoin="round" />
    </svg>
  )
}

export function IconEdit({ className, size }: P): React.JSX.Element {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" className={className} {...base(size)}>
      <path d="M16.5 4.3l3.2 3.2L8.9 18.3l-4.2 1 1-4.2z" strokeLinejoin="round" />
    </svg>
  )
}

export function IconRefresh({ className, size }: P): React.JSX.Element {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" className={className} {...base(size)}>
      <path d="M20 12a8 8 0 1 1-2.5-5.8" strokeLinecap="round" />
      <path d="M20 4.5V10h-5.3" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

export function IconUp({ className, size }: P): React.JSX.Element {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className={className} {...base(size)}>
      <path d="m6 14.5 6-6 6 6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

export function IconDown({ className, size }: P): React.JSX.Element {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className={className} {...base(size)}>
      <path d="m6 9.5 6 6 6-6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

export function IconStop({ className, size }: P): React.JSX.Element {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" className={className} {...base(size)}>
      <rect x="6" y="6" width="12" height="12" rx="2.4" />
    </svg>
  )
}
