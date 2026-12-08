import { describe, expect, it } from "vitest"
import { roomSchema } from "../../packages/contracts/src/index.js"

describe("room inline-edit API contract", () => {
  it("accepts updated room fields while preserving group assignments", () => {
    const result = roomSchema.parse({
      id: "c2a8d748-93d4-45b6-9a49-c6310844100a",
      name: "Salle Atlas",
      number: "A-204",
      location: "Bâtiment A · 2e étage",
      groupIds: ["c071b91f-2c55-40fa-8cb7-ec887ac5b33d"],
    })

    expect(result).toMatchObject({
      name: "Salle Atlas",
      number: "A-204",
      location: "Bâtiment A · 2e étage",
      groupIds: ["c071b91f-2c55-40fa-8cb7-ec887ac5b33d"],
    })
  })

  it("rejects a room edit with missing required values or an invalid group id", () => {
    expect(
      roomSchema.safeParse({
        name: "Salle Atlas",
        number: "",
        location: "",
        groupIds: [],
      }).success,
    ).toBe(false)
    expect(
      roomSchema.safeParse({
        name: "Salle Atlas",
        number: "A-204",
        location: "",
        groupIds: ["invalid-id"],
      }).success,
    ).toBe(false)
  })
})
