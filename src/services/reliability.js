export function calculateReliabilityIndicator({ cancellations = [], results = [], corrections = [], now = new Date() }) {
  const cutoff = new Date(now)
  cutoff.setMonth(cutoff.getMonth() - 6)

  const cancellationByBooking = new Map()
  cancellations.forEach((item) => {
    const bookingId = item.booking_id || item.bookingId
    const timestamp = item.occurred_at || item.occurredAt
    if (!bookingId || item.cancelled_by && item.cancelled_by !== 'passenger') return
    if (!item.cancelled_by && item.cancelledBy !== 'passenger') return
    if (timestamp && new Date(timestamp).getTime() < cutoff.getTime()) return
    cancellationByBooking.set(bookingId, item)
  })

  const correctionBookingIds = new Set(
    corrections
      .filter((item) => {
        const timestamp = item.corrected_at || item.correctedAt
        return !timestamp || new Date(timestamp).getTime() >= cutoff.getTime()
      })
      .map((item) => item.booking_id || item.bookingId)
      .filter(Boolean),
  )

  const resultByBooking = new Map()
  results.forEach((item) => {
    const bookingId = item.booking_id || item.bookingId
    const timestamp = item.recorded_at || item.recordedAt
    if (!bookingId) return
    if (timestamp && new Date(timestamp).getTime() < cutoff.getTime()) return
    resultByBooking.set(bookingId, item)
  })

  const bookingIds = new Set([
    ...cancellationByBooking.keys(),
    ...resultByBooking.keys(),
  ])

  let score = 0
  bookingIds.forEach((bookingId) => {
    const cancellation = cancellationByBooking.get(bookingId)
    if (cancellation) {
      const classification = cancellation.classification
      if (classification === 'ordinary') score += 1
      if (classification === 'late') score += 0.5
      return
    }

    const result = resultByBooking.get(bookingId)
    if (result?.result === 'completed' || correctionBookingIds.has(bookingId)) {
      score += 1
    }
  })

  const evaluableCount = bookingIds.size
  if (evaluableCount < 5) {
    return { evaluableCount, percentage: null, enoughData: false }
  }

  return {
    evaluableCount,
    percentage: Math.round((score / evaluableCount) * 100),
    enoughData: true,
  }
}
