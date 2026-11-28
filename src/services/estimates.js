export function fareCentsForDistance(distanceKm, config = null) {
  if (!Number.isFinite(distanceKm) || distanceKm < 0) {
    throw new Error('La distancia debe ser un numero valido')
  }
  const fares = config || {
    fare_10_cents: 100,
    fare_20_cents: 200,
    fare_35_cents: 300,
    fare_50_cents: 400,
    fare_over_50_cents: 500,
  }
  if (distanceKm <= 10) return fares.fare_10_cents
  if (distanceKm <= 20) return fares.fare_20_cents
  if (distanceKm <= 35) return fares.fare_35_cents
  if (distanceKm <= 50) return fares.fare_50_cents
  return fares.fare_over_50_cents
}

export function parkingCentsForLeg(parking, config = null) {
  const parkingCents = config?.parking_leg_cents ?? 200
  return parking === 'panoramis' ? parkingCents : 0
}

export function estimateForLeg(trip, leg, config = null) {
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
      ? (fareCentsForDistance(outboundDistanceKm, config) + fareCentsForDistance(returnDistanceKm, config))
      : fareCentsForDistance(leg === 'outbound'
        ? outboundDistanceKm
        : returnDistanceKm, config)
  }

  const participationCount = isBoth ? 2 : 1
  const vehicleParkingCents = isBoth
    ? parkingCentsForLeg(trip.parking, config) * 2
    : parkingCentsForLeg(trip.parking, config)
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
