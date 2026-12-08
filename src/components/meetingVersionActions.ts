import { ApiError, type AdminApi, type ApiRecord } from "../api/adminApi"

export type MeetingVersionConflict = {
  current: ApiRecord
  submitted: ApiRecord
  retried: boolean
  error?: string
}

export function prepareMeetingEditRecord(record: ApiRecord): ApiRecord {
  const data =
    typeof record.data === "object" &&
    record.data !== null &&
    !Array.isArray(record.data)
      ? (record.data as ApiRecord)
      : {}
  const startsAt = data.seriesStartsAt || data.startsAt
  const endsAt = data.seriesEndsAt || data.endsAt
  return {
    ...record,
    id: record.id,
    version: record.version,
    data: {
      ...data,
      startsAt,
      endsAt,
      ...(data.seriesStatus !== undefined
        ? { status: data.seriesStatus }
        : {}),
      ...(data.seriesOrganizerNoShow !== undefined
        ? { organizerNoShow: data.seriesOrganizerNoShow }
        : {}),
    },
  }
}

export function readMeetingVersionConflict(
  cause: unknown,
): MeetingVersionConflict | null {
  if (
    !(cause instanceof ApiError) ||
    cause.status !== 409 ||
    cause.code !== "MEETING_VERSION_CONFLICT"
  ) {
    return null
  }
  const current =
    typeof cause.details?.current === "object" &&
    cause.details.current !== null &&
    !Array.isArray(cause.details.current)
      ? (cause.details.current as ApiRecord)
      : {}
  const submitted =
    typeof cause.details?.submitted === "object" &&
    cause.details.submitted !== null &&
    !Array.isArray(cause.details.submitted)
      ? (cause.details.submitted as ApiRecord)
      : {}
  if (!current.id || !Number.isSafeInteger(Number(current.version))) return null
  return { current, submitted, retried: false }
}

export function saveMeetingVersion(
  api: Pick<AdminApi, "create">,
  draft: ApiRecord,
  id: string,
  expectedVersion: number,
) {
  return api.create("meetings", {
    ...draft,
    id,
    expectedVersion,
  })
}
