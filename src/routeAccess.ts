export interface RoutePermission {
  path: string
  permission: string
}

export function requiredPermissionForPath(
  pathname: string,
  routes: readonly RoutePermission[],
  exactOverrides: Readonly<Record<string, string>> = {},
): string | undefined {
  const override = Object.entries(exactOverrides)
    .filter(
      ([path]) =>
        pathname === path || (path !== "/" && pathname.startsWith(`${path}/`)),
    )
    .sort(([left], [right]) => right.length - left.length)[0]?.[1]
  if (override) return override
  if (pathname === "/") {
    return routes.find((route) => route.path === "/")?.permission
  }

  return routes
    .filter(
      (route) =>
        route.path !== "/" &&
        (pathname === route.path || pathname.startsWith(`${route.path}/`)),
    )
    .sort((left, right) => right.path.length - left.path.length)[0]?.permission
}

export function hasRoutePermission(
  permissions: readonly string[] | null,
  requiredPermission: string | undefined,
): boolean {
  return (
    permissions !== null &&
    (!requiredPermission ||
      permissions.includes("*") ||
      permissions.includes(requiredPermission))
  )
}
