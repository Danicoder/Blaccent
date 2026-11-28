export function fareCentsForDistance(distanceKm) {
  if (!Number.isFinite(distanceKm) || distanceKm < 0) {
    throw new Error('La distancia debe ser un numero valido')
  }
  if (distanceKm <= 10) return 100
  if (distanceKm <= 20) return 200
  if (distanceKm <= 35) return 300
  if (distanceKm <= 50) return 400
  return 500
}

export function parkingCentsForLeg(parking) {
  return parking === 'panoramis' ? 200 : 0
}

export function estimateForLeg(trip, leg) {
  const outboundDistance = trip.outbound_distance_km ?? trip.distance_km
  const returnDistance = trip.return_distance_km ?? trip.distance_km
  const outboundDistanceKm = Number(outboundDistance)
  const returnDistanceKm = Number(returnDistance)
  const isBoth = leg === 'both'

  const hasOutboundDistance = Number.isFinite(outboundDistanceKm)
  const hasReturnDistance = Number.isFinite(returnDistanceKm)
  const hasDistance = isBoth
    ? hasOutboundDistance && hasReturnDistance
    : leg === 'outbound'
      ? hasOutboundDistance
      : hasReturnDistance

  let fareCents = null
  if (hasDistance) {
    fareCents = isBoth
      ? (fareCentsForDistance(outboundDistanceKm) + fareCentsForDistance(returnDistanceKm))
      : fareCentsForDistance(leg === 'outbound'
        ? outboundDistanceKm
        : returnDistanceKm)
  }

  const participationCount = isBoth ? 2 : 1
  const vehicleParkingCents = isBoth
    ? parkingCentsForLeg(trip.parking) * 2
    : parkingCentsForLeg(trip.parking)
  const parkingPerParticipationCents = participationCount > 0
    ? vehicleParkingCents / participationCount
    : 0

  const passengerParkingCents = isBoth
    ? parkingPerParticipationCents * participationCount
    : parkingPerParticipationCents

  return {
    distanceKm: isBoth
      ? (hasDistance ? outboundDistanceKm + returnDistanceKm : null)
      : (hasDistance
        ? (leg === 'outbound' ? outboundDistanceKm : returnDistanceKm)
        : null),
    fareCents: hasDistance ? fareCents : null,
    parkingCents: passengerParkingCents,
    vehicleParkingCents,
    participationCount,
    parkingPerParticipationCents,
  }
}
