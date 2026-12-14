import { describe, expect, it } from "vitest"
import { expandMeetingOccurrences } from "../../server/modules/scheduling/recurrence.js"

function meeting(
  startsAt: string,
  endsAt: string,
  recurrence: Record<string, unknown>,
  timeZone = "Europe/Paris",
) {
  return {
    id: "f13d9de3-273a-431a-99b7-c7701c2fa703",
    name: "Rendez-vous récurrent",
    data: {
      title: "Rendez-vous récurrent",
      startsAt,
      endsAt,
      timeZone,
      recurrence,
    },
  }
}

describe("meeting recurrence", () => {
  it("keeps weekly wall-clock time across daylight-saving changes", () => {
    const record = meeting(
      "2026-03-23T08:00:00.000Z",
      "2026-03-23T09:00:00.000Z",
      { frequency: "weekly", interval: 2, weekdays: [1, 3] },
    )

    const occurrences = expandMeetingOccurrences(record, {
      from: "2026-03-22T00:00:00.000Z",
      to: "2026-04-13T00:00:00.000Z",
    })

    expect(occurrences.map(({ data }) => data.startsAt)).toEqual([
      "2026-03-23T08:00:00.000Z",
      "2026-03-25T08:00:00.000Z",
      "2026-04-06T07:00:00.000Z",
      "2026-04-08T07:00:00.000Z",
    ])
    expect(
      new Set(occurrences.map(({ occurrenceId }) => occurrenceId)).size,
    ).toBe(4)
  })

  it("clamps monthly dates to the last day of shorter months", () => {
    const record = meeting(
      "2026-01-31T09:00:00.000Z",
      "2026-01-31T10:00:00.000Z",
      { frequency: "monthly", interval: 1, count: 3 },
      "UTC",
    )

    expect(
      expandMeetingOccurrences(record, {
        from: "2026-01-01T00:00:00.000Z",
        to: "2026-04-01T00:00:00.000Z",
      }).map(({ data }) => data.startsAt),
    ).toEqual([
      "2026-01-31T09:00:00.000Z",
      "2026-02-28T09:00:00.000Z",
      "2026-03-31T09:00:00.000Z",
    ])
  })

  it("honors selected weekdays, count and inclusive end date", () => {
    const record = meeting(
      "2026-06-01T07:00:00.000Z",
      "2026-06-01T08:00:00.000Z",
      {
        frequency: "weekly",
        interval: 1,
        weekdays: [1, 3],
        count: 3,
        until: undefined,
      },
    )

    expect(
      expandMeetingOccurrences(record, {
        from: "2026-06-01T00:00:00.000Z",
        to: "2026-07-01T00:00:00.000Z",
      }).map(({ data }) => data.startsAt),
    ).toEqual([
      "2026-06-01T07:00:00.000Z",
      "2026-06-03T07:00:00.000Z",
      "2026-06-08T07:00:00.000Z",
    ])
  })

  it("orders Sunday after Monday and counts only occurrences on or after the start", () => {
    const record = meeting(
      "2026-06-03T07:00:00.000Z",
      "2026-06-03T08:00:00.000Z",
      {
        frequency: "weekly",
        interval: 1,
        weekdays: [0, 1, 3],
        count: 4,
      },
      "UTC",
    )

    expect(
      expandMeetingOccurrences(record, {
        from: "2026-06-01T00:00:00.000Z",
        to: "2026-06-20T00:00:00.000Z",
      }).map(({ data }) => data.startsAt),
    ).toEqual([
      "2026-06-03T07:00:00.000Z",
      "2026-06-07T07:00:00.000Z",
      "2026-06-08T07:00:00.000Z",
      "2026-06-10T07:00:00.000Z",
    ])
  })

  it("includes an occurrence that overlaps the requested period", () => {
    const record = meeting(
      "2026-06-01T07:00:00.000Z",
      "2026-06-01T10:00:00.000Z",
      { frequency: "weekly", interval: 1 },
    )

    expect(
      expandMeetingOccurrences(record, {
        from: "2026-06-01T08:00:00.000Z",
        to: "2026-06-01T09:00:00.000Z",
      }),
    ).toHaveLength(1)
  })

  it("applies cancellation and organizer absence to a single occurrence", () => {
    const base = meeting(
      "2026-06-01T07:00:00.000Z",
      "2026-06-01T08:00:00.000Z",
      { frequency: "weekly", interval: 1, count: 3 },
      "UTC",
    )
    const record = {
      ...base,
      data: {
        ...base.data,
        status: "scheduled",
        occurrenceOverrides: [
          {
            occurrenceStartsAt: "2026-06-08T07:00:00.000Z",
            status: "cancelled",
          },
          {
            occurrenceStartsAt: "2026-06-15T07:00:00.000Z",
            organizerNoShow: true,
          },
        ],
      },
    }

    const occurrences = expandMeetingOccurrences(record, {
      from: "2026-06-01T00:00:00.000Z",
      to: "2026-06-22T00:00:00.000Z",
    })

    expect(
      occurrences.map(({ data }) => ({
        startsAt: data.startsAt,
        status: data.status,
        organizerNoShow: data.organizerNoShow,
      })),
    ).toEqual([
      {
        startsAt: "2026-06-01T07:00:00.000Z",
        status: "scheduled",
        organizerNoShow: false,
      },
      {
        startsAt: "2026-06-08T07:00:00.000Z",
        status: "cancelled",
        organizerNoShow: false,
      },
      {
        startsAt: "2026-06-15T07:00:00.000Z",
        status: "scheduled",
        organizerNoShow: true,
      },
    ])
    expect(occurrences[0].data).not.toHaveProperty("occurrenceStartsAt")
  })

  it("moves one occurrence without changing its series or its identity", () => {
    const base = meeting(
      "2026-06-01T07:00:00.000Z",
      "2026-06-01T08:00:00.000Z",
      { frequency: "weekly", interval: 1, count: 3 },
      "UTC",
    )
    const record = {
      ...base,
      data: {
        ...base.data,
        occurrenceOverrides: [
          {
            occurrenceStartsAt: "2026-06-08T07:00:00.000Z",
            startsAt: "2026-06-09T10:00:00.000Z",
            endsAt: "2026-06-09T11:30:00.000Z",
          },
        ],
      },
    }

    const movedIntoPeriod = expandMeetingOccurrences(record, {
      from: "2026-06-09T09:00:00.000Z",
      to: "2026-06-09T12:00:00.000Z",
    })
    expect(movedIntoPeriod).toHaveLength(1)
    expect(movedIntoPeriod[0]).toMatchObject({
      occurrenceId: `${record.id}@2026-06-08T07:00:00.000Z`,
      data: {
        startsAt: "2026-06-09T10:00:00.000Z",
        endsAt: "2026-06-09T11:30:00.000Z",
      },
    })

    const series = expandMeetingOccurrences(record, {
      from: "2026-06-08T06:00:00.000Z",
      to: "2026-06-08T09:00:00.000Z",
    })
    expect(series).toHaveLength(0)
    expect(record.data.startsAt).toBe("2026-06-01T07:00:00.000Z")
  })

  it("keeps all occurrences cancelled when a recurring series is cancelled", () => {
    const base = meeting(
      "2026-06-01T07:00:00.000Z",
      "2026-06-01T08:00:00.000Z",
      { frequency: "weekly", interval: 1, count: 2 },
      "UTC",
    )
    const record = {
      ...base,
      data: {
        ...base.data,
        status: "cancelled",
        occurrenceOverrides: [
          {
            occurrenceStartsAt: "2026-06-08T07:00:00.000Z",
            status: "scheduled",
          },
        ],
      },
    }

    const range = {
      from: "2026-06-01T00:00:00.000Z",
      to: "2026-06-15T00:00:00.000Z",
    }
    expect(
      expandMeetingOccurrences(record, range).map(({ data }) => data.status),
    ).toEqual(["cancelled", "cancelled"])
    expect(
      expandMeetingOccurrences(
        { ...record, data: { ...record.data, status: "scheduled" } },
        range,
      ).map(({ data }) => data.status),
    ).toEqual(["scheduled", "scheduled"])
  })
})
