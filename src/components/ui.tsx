import {
  createContext,
  forwardRef,
  useCallback,
  useContext,
  useEffect,
  useId,
  useRef,
  useState,
  type ButtonHTMLAttributes,
  type InputHTMLAttributes,
  type ReactNode,
  type SelectHTMLAttributes,
  type TextareaHTMLAttributes,
} from "react"
import {
  AlertCircle,
  CheckCircle2,
  Info,
  TriangleAlert,
  X,
} from "lucide-react"
import { useLocale } from "../../localization/react"

type Tone = "neutral" | "accent" | "success" | "warning" | "danger"

export function Text({
  as: Element = "p",
  className = "",
  children,
  ...props
}: {
  as?: "p" | "span" | "div" | "h1" | "h2" | "h3" | "label"
  className?: string
  children: ReactNode
  [key: string]: unknown
}) {
  return (
    <Element className={className} {...props}>
      {children}
    </Element>
  )
}

export const Button =
  forwardRef<HTMLButtonElement, ButtonHTMLAttributes<HTMLButtonElement> & {
    variant?: "primary" | "secondary" | "ghost" | "danger"
    icon?: ReactNode
  }>(function Button(
    {
      variant = "secondary",
      icon,
      className = "",
      children,
      type = "button",
      ...props
    },
    ref,
  ) {
    return (
      <button
        ref={ref}
        type={type}
        className={`button button--${variant} ${className}`}
        {...props}
      >
        {icon}
        {children}
      </button>
    )
  })

export function IconButton({
  label,
  children,
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & {
  label: string
  children: ReactNode
}) {
  return (
    <button
      className="icon-button"
      aria-label={label}
      title={label}
      type="button"
      {...props}
    >
      {children}
    </button>
  )
}

export function Field({
  label,
  hint,
  error,
  children,
}: {
  label: string
  hint?: string
  error?: string
  children: ReactNode
}) {
  return (
    <label className="field">
      <span className="field__label">{label}</span>
      {children}
      {error ? <span className="field__error">{error}</span> : null}
      {!error && hint ? <span className="field__hint">{hint}</span> : null}
    </label>
  )
}

export const Input =
  forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement>>(
    function Input({ className = "", ...props }, ref) {
      return <input ref={ref} className={`control ${className}`} {...props} />
    },
  )

export const Select =
  forwardRef<HTMLSelectElement, SelectHTMLAttributes<HTMLSelectElement>>(
    function Select({ className = "", children, ...props }, ref) {
      return (
        <select
          ref={ref}
          className={`control control--select ${className}`}
          {...props}
        >
          {children}
        </select>
      )
    },
  )

export const Textarea =
  forwardRef<HTMLTextAreaElement, TextareaHTMLAttributes<HTMLTextAreaElement>>(
    function Textarea({ className = "", ...props }, ref) {
      return (
        <textarea
          ref={ref}
          className={`control control--area ${className}`}
          {...props}
        />
      )
    },
  )

export function Card({
  children,
  className = "",
  title,
  action,
}: {
  children: ReactNode
  className?: string
  title?: string
  action?: ReactNode
}) {
  return (
    <section className={`card ${className}`}>
      {title || action ? (
        <div className="card__header">
          {title ? <Text as="h2">{title}</Text> : <span />}
          {action}
        </div>
      ) : null}
      {children}
    </section>
  )
}

export function Badge({
  children,
  tone = "neutral",
}: {
  children: ReactNode
  tone?: Tone
}) {
  return <span className={`badge badge--${tone}`}>{children}</span>
}

export function Notice({
  tone = "neutral",
  title,
  children,
}: {
  tone?: Tone
  title: string
  children?: ReactNode
}) {
  const Icon =
    tone === "success"
      ? CheckCircle2
      : tone === "warning"
        ? TriangleAlert
        : tone === "danger"
          ? AlertCircle
          : Info
  return (
    <div
      className={`notice notice--${tone}`}
      role={tone === "danger" ? "alert" : "status"}
    >
      <Icon aria-hidden="true" />
      <div>
        <Text as="h3">{title}</Text>
        {children ? <Text as="div">{children}</Text> : null}
      </div>
    </div>
  )
}

export function EmptyState({
  title,
  description,
  action,
  loading = false,
}: {
  title: string
  description: string
  action?: ReactNode
  loading?: boolean
}) {
  return (
    <div
      className={`empty-state${loading ? " empty-state--loading" : ""}`}
      role={loading ? "status" : undefined}
      aria-busy={loading || undefined}
      aria-label={loading ? title : undefined}
    >
      {loading ? (
        <div className="empty-state__skeleton" aria-hidden="true">
          <div className="skeleton skeleton--heading" />
          <div className="skeleton skeleton--copy" />
          <div className="empty-state__skeleton-grid">
            <div className="skeleton skeleton--card" />
            <div className="skeleton skeleton--card" />
            <div className="skeleton skeleton--card" />
          </div>
          <div className="skeleton skeleton--line" />
          <div className="skeleton skeleton--line skeleton--line-short" />
        </div>
      ) : (
        <div className="empty-state__icon">
          <Info aria-hidden="true" />
        </div>
      )}
      <Text as="h2" className={loading ? "sr-only" : ""}>
        {title}
      </Text>
      <Text className={loading ? "sr-only" : ""}>{description}</Text>
      {action}
    </div>
  )
}

export function Modal({
  title,
  children,
  onClose,
  wide = false,
}: {
  title: string
  children: ReactNode
  onClose: () => void
  wide?: boolean
}) {
  const { t } = useLocale()
  const dialogRef = useRef<HTMLElement>(null)
  const titleId = useId()

  useEffect(() => {
    const previouslyFocused =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null
    const dialog = dialogRef.current
    const focusable = Array.from(
      dialog?.querySelectorAll<HTMLElement>(
        'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
      ) || [],
    ).find(
      (element) =>
        element.tabIndex >= 0 &&
        element.getAttribute("aria-hidden") !== "true",
    )
    ;(focusable || dialog)?.focus()
    return () => previouslyFocused?.focus()
  }, [])

  return (
    <div
      className="modal-backdrop"
      role="presentation"
      onMouseDown={(event) => event.target === event.currentTarget && onClose()}
    >
      <section
        ref={dialogRef}
        className={`modal ${wide ? "modal--wide" : ""}`}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        onKeyDown={(event) => {
          if (event.key === "Escape") {
            event.preventDefault()
            onClose()
            return
          }
          if (event.key !== "Tab") return
          const dialog = dialogRef.current
          if (!dialog) return
          const focusable = Array.from(
            dialog.querySelectorAll<HTMLElement>(
              'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
            ),
          ).filter(
            (element) =>
              element.tabIndex >= 0 &&
              element.getAttribute("aria-hidden") !== "true",
          )
          if (!focusable.length) {
            event.preventDefault()
            dialog.focus()
            return
          }
          const first = focusable[0]
          const last = focusable[focusable.length - 1]
          if (event.shiftKey && document.activeElement === first) {
            event.preventDefault()
            last.focus()
          } else if (!event.shiftKey && document.activeElement === last) {
            event.preventDefault()
            first.focus()
          }
        }}
      >
        <div className="modal__header">
          <Text as="h2" id={titleId}>
            {title}
          </Text>
          <IconButton label={t("common.close")} onClick={onClose}>
            <X aria-hidden="true" />
          </IconButton>
        </div>
        {children}
      </section>
    </div>
  )
}

type ConfirmOptions = {
  title?: string
  confirmLabel?: string
}

type PromptOptions = ConfirmOptions & {
  defaultValue?: string
  inputType?: "text" | "email"
  placeholder?: string
}

type DialogRequest =
  | {
      kind: "confirm"
      title: string
      message: string
      confirmLabel: string
      resolve: (value: boolean) => void
    }
  | {
      kind: "prompt"
      title: string
      message: string
      confirmLabel: string
      defaultValue: string
      inputType: "text" | "email"
      placeholder: string
      resolve: (value: string | null) => void
    }

type DialogRequestInput =
  | Omit<Extract<DialogRequest, { kind: "confirm" }>, "resolve">
  | Omit<Extract<DialogRequest, { kind: "prompt" }>, "resolve">

type DialogContextValue = {
  confirm: (message: string, options?: ConfirmOptions) => Promise<boolean>
  prompt: (message: string, options?: PromptOptions) => Promise<string | null>
}

const DialogContext = createContext<DialogContextValue | null>(null)

export function DialogProvider({ children }: { children: ReactNode }) {
  const { t } = useLocale()
  const [queue, setQueue] = useState<DialogRequest[]>([])
  const [value, setValue] = useState("")

  const enqueue = useCallback((request: DialogRequestInput) => {
    return new Promise<boolean | string | null>((resolve) => {
      setQueue((current) => [
        ...current,
        { ...request, resolve: resolve as (value: never) => void } as DialogRequest,
      ])
    })
  }, [])

  const confirm = useCallback(
    (message: string, options: ConfirmOptions = {}) =>
      enqueue({
        kind: "confirm",
        title: options.title || t("common.confirmAction"),
        message,
        confirmLabel: options.confirmLabel || t("common.confirm"),
      }) as Promise<boolean>,
    [enqueue, t],
  )

  const prompt = useCallback(
    (message: string, options: PromptOptions = {}) =>
      enqueue({
        kind: "prompt",
        title: options.title || t("common.enterValue"),
        message,
        confirmLabel: options.confirmLabel || t("common.continue"),
        defaultValue: options.defaultValue || "",
        inputType: options.inputType || "text",
        placeholder: options.placeholder || "",
      }) as Promise<string | null>,
    [enqueue, t],
  )

  const current = queue[0]
  useEffect(() => {
    setValue(current?.kind === "prompt" ? current.defaultValue : "")
  }, [current])

  const complete = (accepted: boolean) => {
    if (!current) return
    if (current.kind === "confirm") {
      current.resolve(accepted)
    } else {
      current.resolve(accepted ? value : null)
    }
    setQueue((items) => items.slice(1))
  }

  return (
    <DialogContext.Provider value={{ confirm, prompt }}>
      {children}
      {current ? (
        <Modal title={current.title} onClose={() => complete(false)}>
          <form
            className="stack app-dialog"
            onSubmit={(event) => {
              event.preventDefault()
              complete(true)
            }}
          >
            <Text>{current.message}</Text>
            {current.kind === "prompt" ? (
              <Field label={current.title}>
                <Input
                  autoFocus
                  type={current.inputType}
                  value={value}
                  placeholder={current.placeholder}
                  onChange={(event) => setValue(event.target.value)}
                />
              </Field>
            ) : null}
            <div className="button-row modal__footer">
              <Button variant="secondary" onClick={() => complete(false)}>
                {t("common.cancel")}
              </Button>
              <Button variant="primary" type="submit">
                {current.confirmLabel}
              </Button>
            </div>
          </form>
        </Modal>
      ) : null}
    </DialogContext.Provider>
  )
}

export function useDialogs() {
  const value = useContext(DialogContext)
  if (!value) {
    throw new Error("useDialogs must be used within DialogProvider")
  }
  return value
}

type SegmentedOption = {
  label: string
  value: string
}

export function Segmented({
  options,
  value,
  onChange,
  label,
}: {
  options: SegmentedOption[]
  value: string
  onChange: (value: string) => void
  label: string
}) {
  return (
    <div className="segmented" role="group" aria-label={label}>
      {options.map((option) => (
        <Button
          key={option.value}
          variant={option.value === value ? "primary" : "ghost"}
          aria-pressed={option.value === value}
          onClick={() => onChange(option.value)}
        >
          {option.label}
        </Button>
      ))}
    </div>
  )
}
