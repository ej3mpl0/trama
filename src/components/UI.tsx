import { autoUpdate, computePosition, flip, offset, shift } from '@floating-ui/react'
import {
  type ButtonHTMLAttributes,
  type ReactNode,
  type RefObject,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  useEffect,
} from 'react'
import { createPortal } from 'react-dom'
import { Check, X, type LucideIcon } from 'lucide-react'

export function Logo() {
  return (
    <span className="logo">
      <svg width="33" height="31" viewBox="0 0 34 32" aria-hidden="true">
        <g fill="none" stroke="currentColor" strokeWidth="3.6">
          <path d="M1 4h31M1 10h8a5 5 0 0 1 5 5v15M1 16h4a3 3 0 0 1 3 3v11" />
          <path d="M33 10h-8a5 5 0 0 0-5 5v15M33 16h-4a3 3 0 0 0-3 3v11" />
        </g>
      </svg>
      <strong>Trama</strong>
    </span>
  )
}
type IconBtnProps = Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'title'> & {
  icon: LucideIcon
  label: string
  active?: boolean
  size?: number
}
export function IconBtn({
  icon: Icon,
  label,
  active = false,
  size = 17,
  className = '',
  ...props
}: IconBtnProps) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      className={'icon-btn nodrag ' + (active ? 'active ' : '') + className}
      {...props}
    >
      <Icon size={size} />
    </button>
  )
}
export function Divider() {
  return <div className="divider" role="separator" />
}
export function Item({
  children,
  icon: Icon,
  onClick,
  hint,
  danger,
  disabled,
  active,
  title,
}: {
  children: ReactNode
  icon?: LucideIcon
  onClick?: () => void
  hint?: string
  danger?: boolean
  disabled?: boolean
  active?: boolean
  title?: string
}) {
  return (
    <button
      type="button"
      className={'menu-item ' + (danger ? 'danger ' : '') + (active ? 'chosen' : '')}
      disabled={disabled}
      onClick={onClick}
      title={title}
    >
      {Icon && <Icon size={16} />}
      <span>{children}</span>
      {hint && <kbd aria-hidden="true">{hint}</kbd>}
      {active && <Check size={15} />}
    </button>
  )
}
const focusable =
  'button:not(:disabled),[href],input:not(:disabled),select:not(:disabled),textarea:not(:disabled),[tabindex="0"]'
function trapTab(root: HTMLElement, e: KeyboardEvent) {
  if (e.key !== 'Tab') return
  const buttons = [...root.querySelectorAll<HTMLElement>(focusable)].filter(
    (el) => el.getClientRects().length,
  )
  if (!buttons.length) return
  if (e.shiftKey && (document.activeElement === root || document.activeElement === buttons[0])) {
    buttons.at(-1)?.focus()
    e.preventDefault()
  }
  if (!e.shiftKey && document.activeElement === buttons.at(-1)) {
    buttons[0].focus()
    e.preventDefault()
  }
}
type PopProps = {
  label: string
  nameFromText?: boolean
  trigger: ReactNode
  children: (close: () => void) => ReactNode
  cls?: string
  active?: boolean
  align?: 'left' | 'right' | 'center'
  width?: number
  disabled?: boolean
  placement?: 'bottom' | 'top'
}
export function Pop({
  label,
  nameFromText = false,
  trigger,
  children,
  cls = '',
  active,
  align = 'left',
  width = 232,
  disabled,
  placement = 'bottom',
}: PopProps) {
  const [open, setOpen] = useState(false)
  const btn = useRef<HTMLButtonElement>(null)
  const box = useRef<HTMLDivElement>(null)
  const id = useId()
  const close = () => setOpen(false)
  useLayoutEffect(() => {
    if (!open || !box.current || !btn.current) return
    const panel = box.current,
      button = btn.current
    const side = align === 'left' ? '-start' : align === 'right' ? '-end' : ''
    let disposed = false
    const detach = autoUpdate(button, panel, () => {
      void computePosition(button, panel, {
        strategy: 'fixed',
        placement: (placement + side) as
          'top' | 'bottom' | 'top-start' | 'top-end' | 'bottom-start' | 'bottom-end',
        middleware: [offset(6), flip({ padding: 8 }), shift({ padding: 8, crossAxis: true })],
      }).then(({ x, y }) => {
        if (!disposed)
          Object.assign(panel.style, {
            left: Math.round(x) + 'px',
            top: Math.round(y) + 'px',
            visibility: 'visible',
          })
      })
    })
    const pointer = (ev: Event) => {
      if (!panel.contains(ev.target as Node) && !button.contains(ev.target as Node)) close()
    }
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation()
        e.preventDefault()
        close()
        button.focus({ preventScroll: true })
      }
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        if ((e.target as HTMLElement)?.closest('input,select,textarea')) return
        e.preventDefault()
        const items = [...panel.querySelectorAll<HTMLElement>('button:not([disabled]),a[href]')]
        const i = items.indexOf(document.activeElement as HTMLElement)
        items[
          i < 0
            ? e.key === 'ArrowDown'
              ? 0
              : items.length - 1
            : (i + items.length + (e.key === 'ArrowDown' ? 1 : -1)) % items.length
        ]?.focus()
      }
      trapTab(panel, e)
    }
    document.addEventListener('pointerdown', pointer, true)
    document.addEventListener('keydown', key, true)
    const focus = requestAnimationFrame(() =>
      panel.querySelector<HTMLElement>('[data-autofocus]')?.focus({ preventScroll: true }),
    )
    return () => {
      cancelAnimationFrame(focus)
      disposed = true
      detach()
      document.removeEventListener('pointerdown', pointer, true)
      document.removeEventListener('keydown', key, true)
    }
  }, [open, align, placement])
  return (
    <>
      <button
        ref={btn}
        type="button"
        className={'nodrag ' + cls + (open || active ? ' active' : '')}
        disabled={disabled}
        title={label}
        aria-label={nameFromText ? undefined : label}
        aria-description={nameFromText ? label : undefined}
        aria-expanded={open}
        aria-haspopup="dialog"
        aria-controls={open ? id : undefined}
        onPointerDown={(e) => e.stopPropagation()}
        onClick={(e) => {
          e.stopPropagation()
          setOpen((v) => !v)
          if (e.detail === 0) setTimeout(() => box.current?.querySelector<HTMLElement>(focusable)?.focus(), 0)
        }}
      >
        {trigger}
      </button>
      {open &&
        createPortal(
          <div
            id={id}
            ref={box}
            role="dialog"
            aria-label={label}
            className="pop nowheel nodrag nopan"
            style={{ width, visibility: 'hidden' }}
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => e.stopPropagation()}
          >
            {children(close)}
          </div>,
          document.body,
        )}
    </>
  )
}
export function Modal({
  title,
  sub,
  close,
  children,
  foot,
  className = '',
  icon: Icon,
}: {
  title: string
  sub?: ReactNode
  close: () => void
  children: ReactNode
  foot?: ReactNode
  className?: string
  icon?: LucideIcon
}) {
  const id = useId(),
    panel = useRef<HTMLDivElement>(null)
  const finish = useRef(close)
  finish.current = close
  useLayoutEffect(() => {
    const prev = document.activeElement as HTMLElement | null
    const el = panel.current!
    // Dialogs are portals outside the application. Remove the underlying
    // controls from pointer, keyboard and accessibility navigation together.
    const app = document.getElementById('root')
    const wasInert = app?.inert
    if (app) app.inert = true
    const first = el.querySelector<HTMLElement>('[data-autofocus]') ?? el
    first.focus({ preventScroll: true })
    const keys = (e: KeyboardEvent) => {
      if (document.querySelector('.pop')) return
      if (e.key === 'Escape') {
        e.preventDefault()
        e.stopPropagation()
        finish.current()
      }
      trapTab(el, e)
    }
    document.addEventListener('keydown', keys, true)
    return () => {
      document.removeEventListener('keydown', keys, true)
      if (app) app.inert = Boolean(wasInert)
      if (prev?.isConnected) prev.focus({ preventScroll: true })
    }
  }, [])
  return createPortal(
    <div
      className="scrim"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) close()
      }}
    >
      <div
        className={'modal ' + className}
        ref={panel}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-labelledby={id}
      >
        <div className="modal-head">
          {Icon && (
            <span className="tile">
              <Icon size={21} />
            </span>
          )}
          <div>
            <h2 id={id}>{title}</h2>
            {sub && <div className="sub">{sub}</div>}
          </div>
          <IconBtn label="Close" icon={X} onClick={close} />
        </div>
        <div className="modal-body">{children}</div>
        {foot && <div className="modal-foot">{foot}</div>}
      </div>
    </div>,
    document.body,
  )
}
export function useBox<T extends HTMLElement>(ref: RefObject<T | null>, visible = true) {
  const [size, setSize] = useState({ width: 0, height: 0 })
  useLayoutEffect(() => {
    if (!ref.current) return
    const el = ref.current
    const resize = () => {
      const width = el.clientWidth,
        height = el.clientHeight
      setSize((s) => (s.width === width && s.height === height ? s : { width, height }))
    }
    resize()
    const observer = new ResizeObserver(resize)
    observer.observe(el)
    return () => observer.disconnect()
  }, [ref, visible])
  return size
}
export function useHotkey(cb: (e: KeyboardEvent) => void) {
  const fn = useRef(cb)
  fn.current = cb
  useEffect(() => {
    const listener = (e: KeyboardEvent) => fn.current(e)
    window.addEventListener('keydown', listener)
    return () => window.removeEventListener('keydown', listener)
  }, [])
}
