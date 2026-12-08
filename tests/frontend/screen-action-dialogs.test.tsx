import { createElement, type ReactNode } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it, vi } from "vitest"
import { LocaleProvider } from "../../localization/react"
import {
  ScreenDeleteDialog,
  ScreenTransferDialog,
} from "../../src/components/ScreenActionDialogs"

const renderAdminDialog = (dialog: ReactNode) =>
  renderToStaticMarkup(
    createElement(LocaleProvider, { app: "admin" }, dialog),
  )

describe("screen action dialogs", () => {
  it("shows a destination selector and confirmation before transferring", () => {
    const markup = renderAdminDialog(
      createElement(ScreenTransferDialog, {
        screenName: "Lobby display",
        targetInstances: [{ id: "instance-2", name: "North campus" }],
        targetInstanceId: "",
        pending: false,
        error: "",
        onTargetChange: vi.fn(),
        onConfirm: vi.fn(),
        onClose: vi.fn(),
      }),
    )

    expect(markup).toContain('role="dialog"')
    expect(markup).toMatch(/(Transfer|Transférer) Lobby display/)
    expect(markup).toMatch(
      /(Destination instance for|Instance de destination pour) Lobby display/,
    )
    expect(markup).toContain("North campus")
    expect(markup).toMatch(
      /(The transfer clears room and layout assignments|Le transfert effacera les affectations)/,
    )
    expect(markup).toContain('disabled=""')
  })

  it("requires explicit confirmation before deleting a display", () => {
    const markup = renderAdminDialog(
      createElement(ScreenDeleteDialog, {
        screenName: "Lobby display",
        pending: false,
        error: "",
        onConfirm: vi.fn(),
        onClose: vi.fn(),
      }),
    )

    expect(markup).toContain('role="dialog"')
    expect(markup).toMatch(/(Delete display|Supprimer l’écran)/)
    expect(markup).toMatch(
      /(Delete “Lobby display” and revoke its Player tokens|Supprimer « Lobby display » et révoquer ses jetons Player)/,
    )
    expect(markup).toMatch(/class="button button--danger[^"]*">(?:Delete|Supprimer)</)
    expect(markup).toMatch(/class="button button--secondary[^"]*">(?:Cancel|Annuler)</)
  })
})
