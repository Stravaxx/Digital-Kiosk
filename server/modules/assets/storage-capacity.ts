import { statfs } from "node:fs/promises"

export interface StorageCapacity {
  diskCapacityBytes: number
  diskAvailableBytes: number
  quotaLimitBytes: number
}

export async function storageCapacity(
  importsDirectory: string,
  usedBytes: number,
): Promise<StorageCapacity> {
  const filesystem = await statfs(importsDirectory)
  const diskCapacityBytes = Number(filesystem.blocks) * Number(filesystem.bsize)
  const diskAvailableBytes = Number(filesystem.bavail) * Number(filesystem.bsize)
  if (
    !Number.isSafeInteger(diskCapacityBytes) ||
    !Number.isSafeInteger(diskAvailableBytes) ||
    diskCapacityBytes < 1 ||
    diskAvailableBytes < 0
  ) {
    throw new Error("La capacité du stockage local n’a pas pu être déterminée.")
  }
  return {
    diskCapacityBytes,
    diskAvailableBytes,
    quotaLimitBytes: Math.min(diskCapacityBytes, diskAvailableBytes + usedBytes),
  }
}
