import { describe, expect, it } from "vitest"
import {
  announcementLifecycleStatus,
  immediateUrgentSchedule,
} from "../../src/components/AnnouncementsPage"

const start = "2026-12-10T10:00:00.000Z"
const end = "2026-12-10T12:00:00.000Z"

describe("announcement lifecycle status", () => {
  it("builds an immediate urgent send window without changing scheduled editing", () => {
    const now = new Date("2026-12-10T09:30:45.123Z")
    expect(immediateUrgentSchedule(now)).toEqual({
      priority: "urgent",
      startsAt: "2026-12-10T09:30:45.123Z",
      endsAt: "2026-12-10T11:30:45.123Z",
      enabled: true,
    })
  })

  it("derives scheduled and active states from the saved schedule", () => {
    expect(
      announcementLifecycleStatus(
        { startsAt: start, endsAt: end, enabled: true },
        new Date("2026-12-10T09:59:59.999Z"),
      ),
    ).toBe("scheduled")
    expect(
      announcementLifecycleStatus(
        { startsAt: start, endsAt: end, enabled: true },
        new Date("2026-12-10T10:00:00.000Z"),
      ),
    ).toBe("active")
  })

  it("marks disabled announcements paused and expired announcements ended", () => {
    expect(
      announcementLifecycleStatus(
        { startsAt: start, endsAt: end, enabled: false },
        new Date("2026-12-10T11:00:00.000Z"),
      ),
    ).toBe("paused")
    expect(
      announcementLifecycleStatus(
        { startsAt: start, endsAt: end, enabled: true },
        new Date("2026-12-10T12:00:00.000Z"),
      ),
    ).toBe("ended")
  })
})
