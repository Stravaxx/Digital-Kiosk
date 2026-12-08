import { createElement, type ReactElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { MemoryRouter } from "react-router-dom"
import { describe, expect, it, vi } from "vitest"
import { ScreenRowActions } from "../../src/components/ScreenRowActions"

const labels = {
  screenId: "lobby/display",
  detailsLabel: "Details for Lobby display",
  transferLabel: "Transfer Lobby display",
  deleteLabel: "Delete Lobby display",
  canWrite: true,
  canTransfer: true,
  deletePending: false,
  onTransfer: vi.fn(),
  onDelete: vi.fn(),
}

describe("screen row actions", () => {
  it("renders three icon-only actions with a correctly encoded details route", () => {
    const markup = renderToStaticMarkup(
      createElement(
        MemoryRouter,
        null,
        createElement(ScreenRowActions, labels),
      ),
    )

    expect(markup).toContain('href="/screens/lobby%2Fdisplay"')
    expect(markup).toContain('aria-label="Details for Lobby display"')
    expect(markup).toContain('aria-label="Transfer Lobby display"')
    expect(markup).toContain('aria-label="Delete Lobby display"')
    expect(markup.match(/aria-label="(?:Details|Transfer|Delete) Lobby display"/g))
      .toHaveLength(2)
    expect(markup).not.toContain("Details for Lobby display</a>")
    expect(markup).toContain("<svg")
  })

  it("opens the transfer and delete flows from their icon controls", () => {
    labels.onTransfer.mockClear()
    labels.onDelete.mockClear()
    const root = ScreenRowActions(labels) as ReactElement<{
      children: ReactElement[]
    }>
    const controls = root.props.children[1] as ReactElement<{
      children: ReactElement[]
    }>
    const [transfer, remove] = controls.props.children

    transfer.props.onClick()
    remove.props.onClick()

    expect(labels.onTransfer).toHaveBeenCalledOnce()
    expect(labels.onDelete).toHaveBeenCalledOnce()
  })

  it("keeps the details action available without exposing write actions", () => {
    const markup = renderToStaticMarkup(
      createElement(
        MemoryRouter,
        null,
        createElement(ScreenRowActions, {
          ...labels,
          canWrite: false,
        }),
      ),
    )

    expect(markup).toContain("Details for Lobby display")
    expect(markup).not.toContain("Transfer Lobby display")
    expect(markup).not.toContain("Delete Lobby display")
  })
})
