import { describe, expect, it, vi } from "vitest"
import {
  deleteScreenFromInstance,
  transferScreenToInstance,
} from "../../src/components/screenActions"

describe("screen action API flows", () => {
  it("transfers the screen and refreshes the list after success", async () => {
    const record = { id: "display-1", instanceId: "instance-2" }
    const api = { transferScreen: vi.fn().mockResolvedValue(record) }
    const refresh = vi.fn()

    await expect(
      transferScreenToInstance(api, "display-1", "instance-2", refresh),
    ).resolves.toEqual(record)

    expect(api.transferScreen).toHaveBeenCalledWith(
      "display-1",
      "instance-2",
    )
    expect(refresh).toHaveBeenCalledOnce()
  })

  it("keeps the list unchanged and surfaces transfer failures", async () => {
    const failure = new Error("Transfer forbidden")
    const api = { transferScreen: vi.fn().mockRejectedValue(failure) }
    const refresh = vi.fn()

    await expect(
      transferScreenToInstance(api, "display-1", "instance-2", refresh),
    ).rejects.toBe(failure)

    expect(refresh).not.toHaveBeenCalled()
  })

  it("deletes the screen through the API and refreshes the list", async () => {
    const api = { remove: vi.fn().mockResolvedValue(undefined) }
    const refresh = vi.fn()

    await deleteScreenFromInstance(api, "display-1", refresh)

    expect(api.remove).toHaveBeenCalledWith("screens", "display-1")
    expect(refresh).toHaveBeenCalledOnce()
  })
})
