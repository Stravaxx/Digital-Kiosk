import { describe, expect, it } from "vitest"
import {
  hasRoutePermission,
  requiredPermissionForPath,
} from "../../src/routeAccess.js"

const routes = [
  { path: "/", permission: "dashboard:read" },
  { path: "/screens", permission: "screens:read" },
  { path: "/settings/general", permission: "security:read" },
  { path: "/templates", permission: "layouts:read" },
  { path: "/playlists", permission: "playlists:read" },
  { path: "/announcements", permission: "assets:read" },
  { path: "/content", permission: "assets:read" },
  { path: "/ops", permission: "operations:read" },
  { path: "/storage", permission: "operations:read" },
]

describe("direct route permissions", () => {
  it("uses the most specific path permission for nested routes", () => {
    expect(requiredPermissionForPath("/screens/abc", routes)).toBe(
      "screens:read",
    )
    expect(
      requiredPermissionForPath("/settings/general/security", routes),
    ).toBe("security:read")
  })

  it("requires write access for player pairing", () => {
    expect(
      requiredPermissionForPath("/screens/pair", routes, {
        "/screens/pair": "screens:write",
      }),
    ).toBe("screens:write")
    expect(
      requiredPermissionForPath("/screens/pair/", routes, {
        "/screens/pair": "screens:write",
      }),
    ).toBe("screens:write")
  })

  it("does not match routes by partial path prefixes", () => {
    expect(requiredPermissionForPath("/screenshots", routes)).toBeUndefined()
    expect(requiredPermissionForPath("/settings", routes)).toBeUndefined()
  })

  it("keeps non-navigation pages protected on direct access", () => {
    expect(requiredPermissionForPath("/templates", routes)).toBe("layouts:read")
    expect(requiredPermissionForPath("/playlists", routes)).toBe(
      "playlists:read",
    )
    expect(requiredPermissionForPath("/announcements", routes)).toBe(
      "assets:read",
    )
    expect(requiredPermissionForPath("/content", routes)).toBe("assets:read")
    expect(requiredPermissionForPath("/ops", routes)).toBe("operations:read")
    expect(requiredPermissionForPath("/storage", routes)).toBe(
      "operations:read",
    )
    expect(
      hasRoutePermission([], requiredPermissionForPath("/ops", routes)),
    ).toBe(false)
  })

  it("requires a resolved permission set and honors explicit grants", () => {
    expect(hasRoutePermission(null, "screens:read")).toBe(false)
    expect(hasRoutePermission([], "screens:read")).toBe(false)
    expect(hasRoutePermission(["screens:read"], "screens:read")).toBe(true)
    expect(hasRoutePermission(["*"], "security:write")).toBe(true)
    expect(hasRoutePermission([], undefined)).toBe(true)
  })
})
