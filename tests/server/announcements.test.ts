import { describe, expect, it } from "vitest"
import type { ResourceEntity } from "../../server/db/entities.js"
import {
  currentAnnouncements,
  currentNews,
} from "../../server/modules/player/routes.js"

function announcement(
  id: string,
  publishedData: Record<string, unknown> | null,
  data: Record<string, unknown> = publishedData ?? {},
): ResourceEntity {
  const timestamp = new Date("2026-10-26T08:00:00.000Z")
  return {
    id,
    instanceId: "instance-a",
    kind: "announcement",
    name: id,
    data,
    version: 1,
    publishedData,
    publishedName: id,
    publishedVersion: publishedData ? 1 : null,
    publishedAt: publishedData ? timestamp : null,
    createdAt: timestamp,
    updatedAt: timestamp,
  }
}

const activeAnnouncement = {
  title: "Information",
  message: "Message actif",
  priority: "normal",
  startsAt: "2026-10-26T08:00:00.000Z",
  endsAt: "2026-10-26T10:00:00.000Z",
  screenIds: ["00000000-0000-4000-8000-000000000001"],
  groupIds: [],
  enabled: true,
}

describe("scheduled Player announcements", () => {
  it("only returns active saved content targeted to the current screen", () => {
    const records = [
      announcement("matching", activeAnnouncement),
      announcement("other-screen", {
        ...activeAnnouncement,
        screenIds: ["00000000-0000-4000-8000-000000000002"],
      }),
      announcement("disabled", {
        ...activeAnnouncement,
        enabled: false,
      }),
      announcement("expired", {
        ...activeAnnouncement,
        endsAt: "2026-10-26T09:00:00.000Z",
      }),
      announcement("draft", null),
    ]

    expect(
      currentAnnouncements(
        records,
        "00000000-0000-4000-8000-000000000001",
        new Date("2026-10-26T09:30:00.000Z"),
      ),
    ).toMatchObject([
      {
        id: "matching",
        title: "Information",
        message: "Message actif",
      },
    ])
  })

  it("activates scheduled announcements from saved data without a publication snapshot", () => {
    const records = [
      announcement("scheduled", null, activeAnnouncement),
      announcement(
        "disabled",
        null,
        { ...activeAnnouncement, enabled: false },
      ),
      announcement(
        "future",
        null,
        { ...activeAnnouncement, startsAt: "2026-10-26T10:00:00.000Z" },
      ),
    ]

    expect(
      currentAnnouncements(
        records,
        "00000000-0000-4000-8000-000000000001",
        new Date("2026-10-26T09:30:00.000Z"),
      ).map(({ id }) => id),
    ).toEqual(["scheduled"])
  })

  it("orders urgent announcements ahead of high and normal priorities", () => {
    const records = [
      announcement("normal", activeAnnouncement),
      announcement("high", {
        ...activeAnnouncement,
        priority: "high",
      }),
      announcement("urgent", {
        ...activeAnnouncement,
        priority: "urgent",
      }),
    ]

    expect(
      currentAnnouncements(
        records,
        "00000000-0000-4000-8000-000000000001",
        new Date("2026-10-26T09:30:00.000Z"),
      )
        .map(({ id }) => id),
    ).toEqual(["urgent", "high", "normal"])
  })

  it("returns announcements targeted to a group assigned to the screen room", () => {
    const records = [
      announcement("matching-group", {
        ...activeAnnouncement,
        screenIds: [],
        groupIds: ["00000000-0000-4000-8000-000000000003"],
      }),
      announcement("other-group", {
        ...activeAnnouncement,
        screenIds: [],
        groupIds: ["00000000-0000-4000-8000-000000000004"],
      }),
    ]

    expect(
      currentAnnouncements(
        records,
        "screen-without-direct-target",
        new Date("2026-10-26T09:30:00.000Z"),
        ["00000000-0000-4000-8000-000000000003"],
      ).map(({ id }) => id),
    ).toEqual(["matching-group"])
  })
})

describe("Player news", () => {
  it("returns only news in their display window and sanitizes rich content", () => {
    const createdAt = new Date("2026-10-26T08:00:00.000Z")
    const records: ResourceEntity[] = [
      {
        id: "second",
        instanceId: "instance-a",
        kind: "news",
        name: "Second",
        data: {
          title: "Deuxième actualité",
          message: "<strong>Seconde.</strong><script>alert(1)</script>",
          startsAt: "2026-10-26T09:00:00.000Z",
          endsAt: "2026-10-26T11:00:00.000Z",
          appearance: "alert",
        },
        version: 1,
        publishedData: null,
        publishedName: null,
        publishedVersion: null,
        publishedAt: null,
        createdAt: new Date(createdAt.getTime() + 1_000),
        updatedAt: createdAt,
      },
      {
        id: "first",
        instanceId: "instance-a",
        kind: "news",
        name: "First",
        data: {
          title: "Première actualité",
          message: "**Première.** <em>en HTML</em>",
          startsAt: "2026-10-26T08:00:00.000Z",
          endsAt: "2026-10-26T10:30:00.000Z",
          appearance: "warning",
        },
        version: 1,
        publishedData: null,
        publishedName: null,
        publishedVersion: null,
        publishedAt: null,
        createdAt,
        updatedAt: createdAt,
      },
      {
        id: "invalid",
        instanceId: "instance-a",
        kind: "news",
        name: "Invalid",
        data: {
          title: "Période invalide",
          message: "Ignorée.",
          startsAt: "2026-10-26T11:00:00.000Z",
          endsAt: "2026-10-26T10:00:00.000Z",
          appearance: "default",
        },
        version: 1,
        publishedData: null,
        publishedName: null,
        publishedVersion: null,
        publishedAt: null,
        createdAt,
        updatedAt: createdAt,
      },
      {
        id: "legacy",
        instanceId: "instance-a",
        kind: "news",
        name: "Legacy",
        data: {
          title: "Ancienne actualité",
          message: "Ancienne.",
          durationSeconds: 30,
        },
        version: 1,
        publishedData: null,
        publishedName: null,
        publishedVersion: null,
        publishedAt: null,
        createdAt: new Date(createdAt.getTime() + 3_000),
        updatedAt: createdAt,
      },
    ]

    const news = currentNews(records, new Date("2026-10-26T10:00:00.000Z"))
    expect(news.map(({ id }) => id)).toEqual(["first", "second", "legacy"])
    expect(news[0]).toMatchObject({
      contentHtml: "<p><strong>Première.</strong> <em>en HTML</em></p>\n",
      appearance: "warning",
      startsAt: "2026-10-26T08:00:00.000Z",
      endsAt: "2026-10-26T10:30:00.000Z",
    })
    expect(news[1]).toMatchObject({
      contentHtml: "<p><strong>Seconde.</strong></p>\n",
      appearance: "alert",
    })
    expect(news[1].contentHtml).not.toContain("<script>")
    expect(news[2]).toMatchObject({
      contentHtml: "<p>Ancienne.</p>\n",
      appearance: "default",
    })
    expect(news[2]).not.toHaveProperty("startsAt")
  })
})
