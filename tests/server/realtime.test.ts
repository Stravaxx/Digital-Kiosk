import { describe, expect, it } from "vitest"
import { PlayerRealtimeHub } from "../../server/realtime.js"

describe("player realtime invalidation", () => {
  it("creates short-lived tickets bound to the paired screen", () => {
    const hub = new PlayerRealtimeHub()
    const issued = hub.createTicket({
      deviceId: "device-a",
      screenId: "screen-a",
      instanceId: "instance-a",
    })

    expect(issued.expiresInSeconds).toBe(30)
    expect(typeof issued.ticket).toBe("string")
    expect(hub.consumeTicket(issued.ticket)).toMatchObject({
      deviceId: "device-a",
      screenId: "screen-a",
      instanceId: "instance-a",
    })
    expect(hub.consumeTicket(issued.ticket)).toBeNull()
  })

  it("broadcasts only a lightweight invalidation and respects screen targeting", () => {
    const hub = new PlayerRealtimeHub()
    const received: string[] = []
    const otherReceived: string[] = []
    const socket = (target: string[]) =>
      ({
        readyState: 1,
        send: (payload: string) => target.push(payload),
        ping: () => {},
        terminate: () => {},
        on: () => {},
      }) as any

    hub.connect("instance-a", "screen-a", socket(received))
    hub.connect("instance-a", "screen-b", socket(otherReceived))

    hub.publish("instance-a", "screen", "screen-a")
    expect(received).toHaveLength(1)
    expect(otherReceived).toHaveLength(0)
    expect(JSON.parse(received[0])).toEqual({
      type: "config-invalidate",
      revision: "1",
      kind: "screen",
      screenId: "screen-a",
    })
  })
})
