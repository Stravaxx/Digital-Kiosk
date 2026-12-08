import MarkdownIt from "markdown-it"
import sanitizeHtml from "sanitize-html"

const markdown = new MarkdownIt({
  html: true,
  linkify: true,
  breaks: true,
})

const richContentOptions: sanitizeHtml.IOptions = {
  allowedTags: [
    "a",
    "blockquote",
    "br",
    "code",
    "em",
    "h2",
    "h3",
    "h4",
    "li",
    "ol",
    "p",
    "pre",
    "s",
    "strong",
    "u",
    "ul",
  ],
  allowedAttributes: {
    a: ["href", "title"],
  },
  allowedSchemes: ["http", "https", "mailto"],
}

export function renderRichContent(content: string) {
  return sanitizeHtml(markdown.render(content), richContentOptions)
}
