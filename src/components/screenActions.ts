import type { AdminApi } from "../api/adminApi"

export async function transferScreenToInstance(
  api: Pick<AdminApi, "transferScreen">,
  screenId: string,
  targetInstanceId: string,
  refresh: () => void,
) {
  const record = await api.transferScreen(screenId, targetInstanceId)
  refresh()
  return record
}

export async function deleteScreenFromInstance(
  api: Pick<AdminApi, "remove">,
  screenId: string,
  refresh: () => void,
) {
  await api.remove("screens", screenId)
  refresh()
}
