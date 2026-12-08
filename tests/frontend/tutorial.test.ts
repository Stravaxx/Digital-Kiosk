import { readFileSync } from "node:fs"
import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it, vi } from "vitest"
import { Notice } from "../../src/components/ui"
import { translate } from "../../localization/runtime"
import {
  filterTutorialSteps,
  findTutorialTarget,
  isolateTutorialBackground,
  getTutorialRouteTransition,
  findTutorialStepIndexForPath,
  waitForTutorialTarget,
} from "../../src/components/AboutPage"

const appSource = readFileSync(
  new URL("../../src/App.tsx", import.meta.url),
  "utf8",
)
const aboutSource = readFileSync(
  new URL("../../src/components/AboutPage.tsx", import.meta.url),
  "utf8",
)

describe("interactive tutorial", () => {
  it("does not expose steps before effective permissions are known", () => {
    expect(filterTutorialSteps(null)).toEqual([])
  })

  it("uses unique stable data-tour selectors for rendered controls", () => {
    const steps = filterTutorialSteps(["*"])
    const selectors = steps.flatMap((step) => step.targets)

    expect(steps).toHaveLength(13)
    expect(new Set(selectors).size).toBe(selectors.length)
    expect(selectors.every((selector) => /^\[data-tour="[\w-]+"\]$/.test(selector)))
      .toBe(true)
    expect(steps.some((step) => step.path === "/layouts")).toBe(false)

    for (const selector of selectors) {
      const name = selector.match(/data-tour="([^"]+)"/)?.[1]
      if (name === "navigation-dashboard") continue
      expect(appSource + aboutSource).toContain(`data-tour="${name}"`)
    }
    expect(
      filterTutorialSteps(["assets:read"]).find(
        (step) => step.id === "media-search",
      )?.allowTargetInteraction,
    ).toBe(true)
    expect(appSource).toContain('item.path.slice(1).replace(/\\//g, "-")')
  })

  it("filters read and write affordances by the complete required permission set", () => {
    const readOnly = filterTutorialSteps(["assets:read"])
    expect(readOnly.map((step) => step.id)).toContain("media-search")
    expect(readOnly.map((step) => step.id)).not.toContain("media-import")

    const writeOnly = filterTutorialSteps(["assets:write"])
    expect(writeOnly).toEqual([])
    expect(
      filterTutorialSteps(["screens:write"]).map((step) => step.id),
    ).toEqual(["pair-player-pin"])

    const writableMedia = filterTutorialSteps(["assets:read", "assets:write"])
      .find((step) => step.id === "media-search")
    expect(writableMedia?.targets).toEqual(['[data-tour="media-import"]'])
    expect(writableMedia?.allowTargetInteraction).toBe(false)
  })

  it("keeps controls inside allowed tutorial targets and the tooltip interactive", () => {
    class FakeElement {
      children: FakeElement[] = []
      inert = false
      isConnected = true

      contains(candidate: FakeElement) {
        return this.children.some(
          (child) => child === candidate || child.contains(candidate),
        )
      }
    }

    const body = new FakeElement()
    const app = new FakeElement()
    const target = new FakeElement()
    const targetControl = new FakeElement()
    const appSibling = new FakeElement()
    const portal = new FakeElement()
    const tooltip = new FakeElement()
    const tooltipControl = new FakeElement()
    const unrelated = new FakeElement()
    target.children.push(targetControl)
    app.children.push(target, appSibling)
    tooltip.children.push(tooltipControl)
    portal.children.push(tooltip)
    body.children.push(app, portal, unrelated)

    vi.stubGlobal("HTMLElement", FakeElement)
    vi.stubGlobal("document", { body })
    vi.stubGlobal(
      "MutationObserver",
      class {
        constructor(_callback: () => void) {}
        observe() {}
        disconnect() {}
      },
    )
    try {
      const restore = isolateTutorialBackground(
        () => [target as HTMLElement, tooltip as HTMLElement],
      )

      expect(targetControl.inert).toBe(false)
      expect(tooltipControl.inert).toBe(false)
      expect(appSibling.inert).toBe(true)
      expect(unrelated.inert).toBe(true)

      restore()
      expect(unrelated.inert).toBe(false)
    } finally {
      vi.unstubAllGlobals()
    }

    expect(aboutSource).toContain(
      'document.querySelector<HTMLElement>(".tutorial-tooltip")',
    )
  })

  it("keeps the route index aligned when navigation changes to a permitted page", () => {
    const steps = filterTutorialSteps([
      "screens:read",
      "assets:read",
      "playlists:read",
      "meetings:read",
    ])

    expect(findTutorialStepIndexForPath(steps, "/screens")).toBe(0)
    expect(findTutorialStepIndexForPath(steps, "/calendar")).toBe(4)
    expect(findTutorialStepIndexForPath(steps, "/layouts")).toBe(-1)
  })

  it("pauses on routes without a step instead of treating departure as completion", () => {
    const steps = filterTutorialSteps(["dashboard:read", "screens:read"])

    expect(getTutorialRouteTransition(steps, "/alerts", 1)).toEqual({
      type: "pause",
      stepIndex: 1,
    })
    expect(getTutorialRouteTransition(steps, "/screens", 1)).toEqual({
      type: "step",
      stepIndex: 1,
    })
    expect(getTutorialRouteTransition(steps, "/layouts", 1)).toEqual({
      type: "pause",
      stepIndex: 1,
    })
  })

  it("preserves same-route progress and advances to the next matching route step", () => {
    const steps = filterTutorialSteps(["dashboard:read", "screens:read"])

    expect(getTutorialRouteTransition(steps, "/screens", 1)).toEqual({
      type: "step",
      stepIndex: 1,
    })
    expect(getTutorialRouteTransition(steps, "/screens", 2)).toEqual({
      type: "step",
      stepIndex: 2,
    })
    expect(getTutorialRouteTransition(steps, "/screens", 0)).toEqual({
      type: "step",
      stepIndex: 1,
    })
  })

  it("does not treat Joyride teardown as completion", () => {
    expect(aboutSource).not.toContain("event.type === EVENTS.TOUR_END")
    expect(aboutSource).toContain("localStorage.setItem(tutorialKey(username), \"true\")")
  })

  it("persists the tutorial skip as completion", () => {
    expect(aboutSource).toContain("function handleSkipClick(event:")
    expect(aboutSource).toContain("skipProps.onClick(event)")
    expect(aboutSource).toContain("onClick={handleSkipClick}")
    expect(aboutSource).toContain("if (username) localStorage.setItem(tutorialKey(username), \"true\")")
  })

  it("finds visible targets and rejects a missing target without advancing", async () => {
    const visibleTarget = {
      getBoundingClientRect: () => ({
        width: 20,
        height: 20,
        right: 20,
        left: 0,
      }),
    } as HTMLElement
    const root = {
      querySelector: (selector: string) =>
        selector === '[data-tour="visible"]' ? visibleTarget : null,
    } as unknown as ParentNode
    vi.stubGlobal("window", {
      innerWidth: 100,
      getComputedStyle: () => ({ display: "block", visibility: "visible" }),
    })
    try {
      expect(
        findTutorialTarget(
          ['[data-tour="missing"]', '[data-tour="visible"]'],
          root,
        ),
      ).toBe(visibleTarget)

      vi.stubGlobal("document", {
        querySelector: () => null,
        documentElement: {},
      })
      vi.stubGlobal(
        "MutationObserver",
        class {
          constructor(_callback: () => void) {}
          observe() {}
          disconnect() {}
        },
      )
      vi.stubGlobal("window", {
        innerWidth: 100,
        getComputedStyle: () => ({ display: "block", visibility: "visible" }),
        setInterval: () => 1,
        clearInterval: () => {},
      })
      await expect(
        waitForTutorialTarget(['[data-tour="missing"]'], 0),
      ).rejects.toThrow("Tour target unavailable")
    } finally {
      vi.unstubAllGlobals()
    }

    const targetFailureHandler = aboutSource
      .split('} else if (event.type === EVENTS.TARGET_NOT_FOUND) {')[1]
      ?.split('} else if (event.type === EVENTS.TOUR_END) {')[0]
    expect(targetFailureHandler).toContain("setTargetUnavailable(true)")
    expect(targetFailureHandler).toContain("setOpen(false)")
    expect(targetFailureHandler).not.toContain("finishTour")
    expect(aboutSource).toContain('event.origin === "button_primary"')
    expect(translate("fr-FR", "common.retry")).toBe("Réessayer")
    expect(translate("fr-FR", "admin.about.tutorial.skipStep")).toBe(
      "Ignorer cette étape",
    )
    expect(translate("fr-FR", "common.close")).toBe("Fermer")
    expect(aboutSource.match(/targetWaitTimeout: 1000/g)).toHaveLength(2)
    expect(aboutSource).not.toMatch(/targetWaitTimeout: 0[,\n]/)
    expect(aboutSource).toContain("scrollOffset: 96")
  })

  it("waits for a tutorial target rendered after route navigation", async () => {
    const target = {
      getBoundingClientRect: () => ({
        width: 40,
        height: 20,
        right: 40,
        left: 0,
      }),
    } as HTMLElement
    let targetAvailable = false
    vi.stubGlobal("document", {
      querySelector: () =>
        targetAvailable ? target : null,
      documentElement: {},
    })
    vi.stubGlobal(
      "MutationObserver",
      class {
        constructor(_callback: () => void) {}
        observe() {}
        disconnect() {}
      },
    )
    vi.stubGlobal("window", {
      innerWidth: 100,
      getComputedStyle: () => ({ display: "block", visibility: "visible" }),
      setInterval,
      clearInterval,
    })
    const appearanceTimer = setTimeout(() => {
      targetAvailable = true
    }, 10)
    try {
      await expect(
        waitForTutorialTarget(['[data-tour="late-target"]'], 500),
      ).resolves.toBe(target)
    } finally {
      clearTimeout(appearanceTimer)
      vi.unstubAllGlobals()
    }
  })

  it("renders rich notice content without invalid nested paragraphs", () => {
    const markup = renderToStaticMarkup(
      createElement(
        Notice,
        { tone: "warning", title: "Étape indisponible" },
        createElement("p", null, "Le contrôle est momentanément absent."),
        createElement("div", null, "Actions"),
      ),
    )

    expect(markup).toContain("<p>Le contrôle est momentanément absent.</p>")
    expect(markup).toContain("<div>Actions</div>")
    expect(markup).not.toContain("<p><p>")
  })

  it("gates write-flow stages and targets only safe, user-controlled controls", () => {
    const readOnly = filterTutorialSteps([
      "dashboard:read",
      "screens:read",
      "rooms:read",
    ])
    expect(readOnly.map((step) => step.id)).not.toContain("pair-player-entry")
    expect(readOnly.map((step) => step.id)).not.toContain("pair-player-pin")
    expect(readOnly.map((step) => step.id)).not.toContain("room-create-entry")
    expect(readOnly.map((step) => step.id)).not.toContain("room-create-form")

    const screenWriter = filterTutorialSteps(["screens:write"])
    expect(screenWriter.map((step) => step.id)).toContain("pair-player-pin")
    expect(screenWriter.map((step) => step.id)).not.toContain(
      "pair-player-entry",
    )

    const roomWriter = filterTutorialSteps(["rooms:read", "rooms:write"])
    const roomEntry = roomWriter.find((step) => step.id === "room-create-entry")
    const roomForm = roomWriter.find((step) => step.id === "room-create-form")
    const pairPin = filterTutorialSteps(["screens:write"]).find(
      (step) => step.id === "pair-player-pin",
    )
    expect(roomEntry?.targets).toEqual(['[data-tour="room-create-entry"]'])
    expect(roomForm?.targets).toEqual(['[data-tour="room-create-form"]'])
    expect(pairPin?.targets).toEqual(['[data-tour="pair-player-pin"]'])
    expect(roomEntry?.allowTargetInteraction).toBe(true)
    expect(roomForm?.allowTargetInteraction).toBe(true)
    expect(pairPin?.allowTargetInteraction).toBe(true)
    expect(roomForm?.content).toContain("ne remplit ni n’enregistre rien")
    expect(roomForm?.content).toContain("validation finale")
    expect(pairPin?.content).toContain("n’approuve pas l’association")
    expect(appSource).toContain('data-tour="room-create-form"')
    expect(appSource).toContain('data-tour="pair-player-pin"')
    expect(aboutSource).toContain('tutorialStep.id === "room-create-form"')
    expect(aboutSource).toContain('createEntry.click()')
    expect(appSource).not.toContain('data-tour="room-create-submit"')
    expect(appSource).not.toContain('data-tour="pair-player-approve"')
    expect(aboutSource.match(/dismissKeyAction: "close"/g)).toHaveLength(2)
    expect(roomEntry?.targets.concat(roomForm?.targets || [], pairPin?.targets || []))
      .not.toContain('[data-tour="room-create-submit"]')
    expect(roomEntry?.targets.concat(roomForm?.targets || [], pairPin?.targets || []))
      .not.toContain('[data-tour="pair-player-approve"]')
  })

  it("allows users to try safe view controls while protecting write actions", () => {
    const steps = filterTutorialSteps(["*"])
    for (const id of [
      "screens-search",
      "screens-refresh",
      "playlists-search",
      "rooms-search",
      "calendar-view",
      "calendar-period",
    ]) {
      expect(steps.find((step) => step.id === id)?.allowTargetInteraction).toBe(
        true,
      )
    }
    const writableMedia = filterTutorialSteps(["assets:read", "assets:write"])
      .find((step) => step.id === "media-search")
    expect(writableMedia?.allowTargetInteraction).toBe(false)
    expect(writableMedia?.targets).toEqual(['[data-tour="media-import"]'])
  })
})
