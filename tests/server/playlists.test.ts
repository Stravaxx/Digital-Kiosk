import { describe, expect, it } from "vitest"
import type { ResourceEntity } from "../../server/db/entities.js"
import { visiblePlayerPlaylists } from "../../server/modules/player/routes.js"

const timestamp = new Date("2026-11-09T12:00:00.000Z")

function playlist(
  id: string,
  data: Record<string, unknown>,
  publishedData: Record<string, unknown> | null = null,
  publishedName: string | null = null,
): ResourceEntity {
  return {
    id,
    instanceId: "instance-a",
    kind: "playlist",
    name: id,
    data,
    version: 2,
    publishedData,
    publishedName,
    publishedVersion: publishedData ? 1 : null,
    publishedAt: publishedData ? timestamp : null,
    createdAt: timestamp,
    updatedAt: timestamp,
  }
}

describe("Player playlist delivery", () => {
  it("uses the published snapshot and excludes new drafts", () => {
    const records = [
      playlist(
        "published",
        { items: [{ id: "new-item" }], state: "draft" },
        { items: [{ id: "published-item" }], state: "published" },
        "Published name",
      ),
      playlist("draft", { items: [], state: "draft" }),
      playlist("legacy", { items: [{ id: "legacy-item" }] }),
    ]

    expect(
      visiblePlayerPlaylists(
        records,
        "screen-a",
        [],
        new Set(["published", "draft", "legacy"]),
      ),
    ).toMatchObject([
      {
        id: "published",
        name: "Published name",
        data: { items: [{ id: "published-item" }], state: "published" },
      },
      {
        id: "legacy",
        data: { items: [{ id: "legacy-item" }] },
      },
    ])
  })

  it("delivers only referenced playlists targeted to the screen or its groups", () => {
    const records = [
      playlist("direct-screen", {
        items: [],
        screenIds: ["screen-a"],
      }),
      playlist("matching-group", {
        items: [],
        screenIds: [],
        groupIds: ["group-a"],
      }),
      playlist("other-target", {
        items: [],
        screenIds: ["screen-b"],
        groupIds: ["group-b"],
      }),
      playlist("unassigned", { items: [] }),
    ]

    expect(
      visiblePlayerPlaylists(
        records,
        "screen-a",
        ["group-a"],
        new Set(["direct-screen", "matching-group", "other-target"]),
      ).map(({ id }) => id),
    ).toEqual(["direct-screen", "matching-group"])
  })
})
