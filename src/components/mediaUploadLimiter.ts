export function createMediaUploadLimiter(limit: number) {
  if (!Number.isInteger(limit) || limit < 1) {
    throw new RangeError("Upload concurrency limit must be a positive integer.")
  }

  let active = 0
  const waiters: Array<() => void> = []

  return {
    async acquire() {
      if (active < limit) {
        active += 1
      } else {
        await new Promise<void>((resolve) => waiters.push(resolve))
      }

      let released = false
      return () => {
        if (released) return
        released = true
        const next = waiters.shift()
        if (next) next()
        else active -= 1
      }
    },
  }
}
