import { renderMarkdown } from "./markdown"

export function MarkdownPreview({
  content,
  label,
  emptyMessage,
}: {
  content: string
  label: string
  emptyMessage: string
}) {
  return (
    <section
      className="logo-banner-caption-preview"
      aria-label={label}
      aria-live="polite"
    >
      {content.trim() ? (
        <div dangerouslySetInnerHTML={{ __html: renderMarkdown(content) }} />
      ) : (
        <p>{emptyMessage}</p>
      )}
    </section>
  )
}
