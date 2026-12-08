import { describe, expect, it, vi } from "vitest"
import { ApiError } from "../../src/api/adminApi"
import {
  prepareMeetingEditRecord,
  readMeetingVersionConflict,
  saveMeetingVersion,
} from "../../src/components/meetingVersionActions"

const conflict = (version: number, title: string) =>
  new ApiError("conflict", "Version conflict", undefined, 409, "MEETING_VERSION_CONFLICT", {
    current: { id: "meeting-1", version, title: "Server title" },
    submitted: { title },
  })

describe("meeting optimistic version actions", () => {
  it("uses series timestamps and retains the resource version for recurring occurrences", () => {
    const record = prepareMeetingEditRecord({
      id: "meeting-1",
      version: 12,
      occurrenceId: "meeting-1@2026-04-04T10:00:00.000Z",
      data: {
        startsAt: "2026-04-04T10:00:00.000Z",
        endsAt: "2026-04-04T11:00:00.000Z",
        seriesStartsAt: "2026-04-01T10:00:00.000Z",
        seriesEndsAt: "2026-04-01T11:00:00.000Z",
      },
    })

    expect(record).toMatchObject({
      id: "meeting-1",
      version: 12,
      data: {
        startsAt: "2026-04-01T10:00:00.000Z",
        endsAt: "2026-04-01T11:00:00.000Z",
      },
    })
  })

  it("parses current server content and the submitted local draft from a conflict", () => {
    expect(readMeetingVersionConflict(conflict(4, "Local title"))).toMatchObject({
      current: { id: "meeting-1", version: 4, title: "Server title" },
      submitted: { title: "Local title" },
      retried: false,
    })
  })

  it("does not mistake unrelated or incomplete errors for version conflicts", () => {
    expect(
      readMeetingVersionConflict(
        new ApiError("conflict", "Conflict", undefined, 409, "OTHER_CONFLICT"),
      ),
    ).toBeNull()
    expect(
      readMeetingVersionConflict(
        new ApiError(
          "conflict",
          "Conflict",
          undefined,
          409,
          "MEETING_VERSION_CONFLICT",
          { current: { id: "meeting-1" }, submitted: { title: "Local title" } },
        ),
      ),
    ).toBeNull()
  })

  it("saves edits and explicit retries against the selected expected version", async () => {
    const api = { create: vi.fn().mockResolvedValue({ id: "meeting-1" }) }
    const firstDraft = { title: "Local title", roomId: "room-1" }
    await saveMeetingVersion(api, firstDraft, "meeting-1", 3)

    const latestConflict = readMeetingVersionConflict(conflict(7, "Local title"))
    if (!latestConflict) throw new Error("Expected a version conflict")
    await saveMeetingVersion(
      api,
      latestConflict.submitted,
      String(latestConflict.current.id),
      Number(latestConflict.current.version),
    )

    expect(api.create).toHaveBeenNthCalledWith(1, "meetings", {
      ...firstDraft,
      id: "meeting-1",
      expectedVersion: 3,
    })
    expect(api.create).toHaveBeenNthCalledWith(2, "meetings", {
      title: "Local title",
      id: "meeting-1",
      expectedVersion: 7,
    })
  })
})
