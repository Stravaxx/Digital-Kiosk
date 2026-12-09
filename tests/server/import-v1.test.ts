import { spawnSync } from "node:child_process"
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises"
import Database from "better-sqlite3"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { afterEach, describe, expect, it } from "vitest"
import { loadConfig } from "../../server/config.js"
import { createDataSource } from "../../server/db/data-source.js"
import { Asset, ResourceRecord, User } from "../../server/db/entities.js"
import { importV1Snapshot, loadV1Snapshot } from "../../server/db/import-v1.js"

const snapshot = {
  kv: {
    "ds.rooms": JSON.stringify([
      { id: "room-v1-1", name: "Salle 1", number: "A-01" },
    ]),
    "ds.screen-groups": JSON.stringify([{ id: "group-v1-1", name: "Accueil" }]),
    "ds.layouts": JSON.stringify([
      {
        id: "layout-v1-1",
        name: "Accueil",
        resolution: "1920x1080",
        zones: [
          {
            id: "widget-v1-1",
            type: "clock",
            position: { x: 0, y: 0, width: 0.5, height: 0.25 },
          },
        ],
      },
    ]),
    "ds.localEvents": JSON.stringify([
      {
        id: "event-v1-1",
        title: "Réunion",
        roomId: "room-v1-1",
        startAt: "2026-10-21T09:00:00.000Z",
        endAt: "2026-10-21T10:00:00.000Z",
      },
    ]),
  },
} as const

describe("V1 to V2 data import", () => {
  let dataSource: ReturnType<typeof createDataSource> | undefined
  let directory: string | undefined

  afterEach(async () => {
    if (dataSource?.isInitialized) await dataSource.destroy()
    if (directory) await rm(directory, { recursive: true, force: true })
    dataSource = undefined
    directory = undefined
  })

  it("dry-runs without a database or filesystem setup", async () => {
    const stats = await importV1Snapshot(null, snapshot, { dryRun: true })
    expect(stats.imported).toEqual({})
    expect(stats.skipped).toMatchObject({
      rooms: 1,
      screenGroups: 1,
      layouts: 1,
      meetings: 1,
    })
  })

  it("supports a SQLite-only command-line dry run", async () => {
    directory = await mkdtemp(join(tmpdir(), "digital-kiosk-v1-cli-"))
    const sqlitePath = join(directory, "digital-signage.sqlite")
    const database = new Database(sqlitePath)
    database.exec(`
      CREATE TABLE Room (id TEXT PRIMARY KEY, name TEXT, location TEXT);
      CREATE TABLE LocalCalendarEvent (
        id TEXT PRIMARY KEY,
        title TEXT,
        roomId TEXT,
        startAt TEXT,
        endAt TEXT,
        status TEXT
      );
      INSERT INTO Room (id, name, location)
        VALUES ('cli-room', 'Salle CLI', 'Nord');
      INSERT INTO LocalCalendarEvent (
        id, title, roomId, startAt, endAt, status
      ) VALUES (
        'cli-event',
        'Réunion CLI',
        'cli-room',
        '2026-10-21T09:00:00.000Z',
        '2026-10-21T10:00:00.000Z',
        'scheduled'
      );
    `)
    database.close()

    const result = spawnSync(
      process.execPath,
      [
        resolve("node_modules/tsx/dist/cli.mjs"),
        resolve("server/db/import-v1.ts"),
        "--sqlite-source",
        sqlitePath,
        "--dry-run",
      ],
      { cwd: process.cwd(), encoding: "utf8" },
    )

    expect(result.status).toBe(0)
    expect(JSON.parse(result.stdout)).toMatchObject({
      source: "digital-signage.sqlite",
      dryRun: true,
      skipped: { rooms: 1, meetings: 1 },
    })
  })

  it("merges V1 SQLite records without importing legacy player credentials", async () => {
    directory = await mkdtemp(join(tmpdir(), "digital-kiosk-v1-sqlite-"))
    const sqlitePath = join(directory, "digital-signage.sqlite")
    const database = new Database(sqlitePath)
    database.exec(`
      CREATE TABLE Room (id TEXT PRIMARY KEY, name TEXT, location TEXT);
      CREATE TABLE LocalCalendarEvent (
        id TEXT PRIMARY KEY,
        title TEXT,
        roomId TEXT,
        startAt TEXT,
        endAt TEXT,
        status TEXT
      );
      CREATE TABLE Screen (
        id TEXT PRIMARY KEY,
        deviceId TEXT,
        deviceToken TEXT,
        name TEXT,
        resolution TEXT,
        osInfo TEXT
      );
      CREATE TABLE SystemSetting (key TEXT PRIMARY KEY, value TEXT);
      INSERT INTO Room (id, name, location) VALUES ('sqlite-room-1', 'Salle SQL', 'Nord');
      INSERT INTO LocalCalendarEvent (
        id, title, roomId, startAt, endAt, status
      ) VALUES (
        'sqlite-event-1',
        'Réunion annulée',
        'sqlite-room-1',
        '2026-10-21T09:00:00.000Z',
        '2026-10-21T10:00:00.000Z',
        'cancelled'
      );
      INSERT INTO Screen (id, deviceId, deviceToken, name, resolution, osInfo)
        VALUES ('sqlite-screen-1', 'device-1', 'do-not-import-this-token', 'Écran SQL', '1920x1080', 'Linux');
      INSERT INTO SystemSetting (key, value)
        VALUES ('instance.displayName', '"Instance V1"');
    `)
    database.close()

    const targetDirectory = join(directory, "v2")
    await mkdir(targetDirectory)
    const config = loadConfig({
      NODE_ENV: "test",
      DK_DATA_DIR: targetDirectory,
      DB_SYNCHRONIZE: "true",
    })
    dataSource = createDataSource(config)
    await dataSource.initialize()
    const sqliteOnly = loadV1Snapshot({}, sqlitePath)
    const merged = loadV1Snapshot(snapshot, sqlitePath)
    await importV1Snapshot(dataSource, sqliteOnly)
    const rooms = await dataSource.getRepository(ResourceRecord).findBy({
      kind: "room",
    })
    const screens = await dataSource.getRepository(ResourceRecord).findBy({
      kind: "screen",
    })
    const meetings = await dataSource.getRepository(ResourceRecord).findBy({
      kind: "meeting",
    })

    expect(rooms.map((room) => room.name)).toContain("Salle SQL")
    expect(meetings).toHaveLength(1)
    expect(meetings[0]).toMatchObject({
      instanceId: "default",
      data: {
        roomId: rooms.find((room) => room.name === "Salle SQL")?.id,
        status: "cancelled",
      },
    })
    expect(screens[0].data).not.toHaveProperty("deviceToken")
    expect(JSON.stringify(screens[0].data)).not.toContain(
      "do-not-import-this-token",
    )
    expect(merged.kv?.["instance.displayName"]).toBe("Instance V1")
    expect(merged.collections?.events).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: "sqlite-event-1" }),
      ]),
    )
  })

  it("imports linked records idempotently", async () => {
    directory = await mkdtemp(join(tmpdir(), "digital-kiosk-import-"))
    const config = loadConfig({
      NODE_ENV: "test",
      DK_DATA_DIR: directory,
      DB_SYNCHRONIZE: "true",
    })
    dataSource = createDataSource(config)
    await dataSource.initialize()

    const first = await importV1Snapshot(dataSource, snapshot)
    const second = await importV1Snapshot(dataSource, snapshot)
    const records = await dataSource.getRepository(ResourceRecord).find()
    const meetings = records.filter((record) => record.kind === "meeting")
    const rooms = records.filter((record) => record.kind === "room")

    expect(first.imported).toMatchObject({
      room: 1,
      "screen-group": 1,
      layout: 1,
      meeting: 1,
    })
    expect(second.imported).toEqual({})
    expect(second.skipped).toMatchObject({
      room: 1,
      "screen-group": 1,
      layout: 1,
      meeting: 1,
    })
    expect(meetings[0].data.roomId).toBe(rooms[0].id)
    expect(meetings[0].instanceId).toBe("default")
  })

  it("migrates a representative V1 dataset and reports invalid records without leaking secrets", async () => {
    directory = await mkdtemp(
      join(tmpdir(), "digital-kiosk-representative-v1-"),
    )
    const sourceAssets = join(directory, "source-assets")
    const targetDirectory = join(directory, "v2")
    const importsDirectory = join(targetDirectory, "imports")
    await mkdir(sourceAssets)
    await mkdir(targetDirectory)
    await writeFile(
      join(sourceAssets, "poster.png"),
      Buffer.from(
        "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/p4sAAAAASUVORK5CYII=",
        "base64",
      ),
    )
    const config = loadConfig({
      NODE_ENV: "test",
      DK_DATA_DIR: targetDirectory,
      DB_SYNCHRONIZE: "true",
    })
    dataSource = createDataSource(config)
    await dataSource.initialize()

    const representative = {
      users: [
        {
          username: "legacy-operator",
          displayName: "Opérateur V1",
          passwordHash: "scrypt$legacy-hash",
          role: "operator",
          permissions: ["screens:read"],
        },
      ],
      collections: {
        rooms: [{ id: "room-legacy", name: "Salle V1", number: "A-04" }],
        screenGroups: [{ id: "group-legacy", name: "Bâtiment A" }],
        layouts: [
          {
            id: "layout-legacy",
            name: "Accueil V1",
            resolution: "1920x1080",
            zones: [
              {
                id: "widget-legacy",
                type: "media",
                position: { x: 0, y: 0, width: 1, height: 1 },
                config: { roomIds: ["room-legacy"] },
              },
            ],
          },
        ],
        playlists: [
          {
            id: "playlist-legacy",
            name: "Boucle",
            items: [
              { id: "item-legacy", assetId: "asset-legacy", duration: 15 },
            ],
          },
        ],
        screens: [
          {
            id: "screen-legacy",
            name: "Écran V1",
            roomId: "room-legacy",
            groupId: "group-legacy",
            layoutId: "layout-legacy",
            deviceToken: "never-import-this-token",
          },
        ],
        events: [
          {
            id: "event-legacy",
            title: "Événement V1",
            roomId: "room-legacy",
            layoutId: "layout-legacy",
            startsAt: "2026-10-21T09:00:00.000Z",
            endsAt: "2026-10-21T10:30:00.000Z",
          },
          {
            id: "invalid-event",
            title: "Invalid",
            roomId: "room-legacy",
            startsAt: "not-a-date",
            endsAt: "also-not-a-date",
          },
        ],
      },
      assets: [
        {
          id: "asset-legacy",
          originalName: "poster.png",
          systemPath: "poster.png",
        },
      ],
      kv: {
        "ds.system-settings": JSON.stringify({
          instanceName: "Instance V1",
          clientSecret: "never-import-this-secret",
        }),
      },
    }
    const stats = await importV1Snapshot(dataSource, representative, {
      assetsDirectory: sourceAssets,
      importsDirectory,
    })
    const users = await dataSource.getRepository(User).find()
    const records = await dataSource.getRepository(ResourceRecord).find()
    const assets = await dataSource.getRepository(Asset).find()
    const getRecord = (kind: string) =>
      records.find((record) => record.kind === kind)

    expect(stats.imported).toMatchObject({
      users: 1,
      room: 1,
      "screen-group": 1,
      layout: 1,
      playlist: 1,
      screen: 1,
      meeting: 1,
      assets: 1,
    })
    expect(stats.skipped.meetingsInvalid).toBe(1)
    expect(users[0]).toMatchObject({
      username: "legacy-operator",
      role: "operator",
      passwordHash: "scrypt$legacy-hash",
    })
    expect(getRecord("layout")?.data.widgets).toMatchObject([
      { config: { roomIds: [getRecord("room")?.id] } },
    ])
    expect(getRecord("meeting")?.data).toMatchObject({
      roomId: getRecord("room")?.id,
      layoutId: getRecord("layout")?.id,
    })
    expect(getRecord("screen")?.data).not.toHaveProperty("deviceToken")
    expect(JSON.stringify(getRecord("screen")?.data)).not.toContain(
      "never-import-this-token",
    )
    expect(JSON.stringify(getRecord("setting")?.data)).not.toContain(
      "never-import-this-secret",
    )
    expect(assets).toHaveLength(1)
    expect(assets[0].mime).toBe("image/png")
    expect(
      await importV1Snapshot(dataSource, representative, {
        assetsDirectory: sourceAssets,
        importsDirectory,
      }),
    ).toMatchObject({ imported: {}, skipped: expect.any(Object) })
  })
})
