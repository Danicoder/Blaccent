export function classifyPassengerCancellation({
  travelDate,
  departureTime,
  returnTime,
  leg,
  now = new Date(),
}) {
  if (!travelDate) throw new Error('La fecha del viaje no está disponible')

  const time = leg === 'return' ? returnTime : departureTime
  if (!time) throw new Error('La hora de salida no está disponible')

  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(time)
  if (!match) throw new Error('La hora de salida no tiene un formato válido')

  const departure = new Date(`${travelDate}T${time}:00`)
  if (!Number.isFinite(departure.getTime())) {
    throw new Error('La hora de salida no es válida')
  }

  return departure.getTime() - now.getTime() >= 2 * 60 * 60 * 1000
    ? 'ordinary'
    : 'late'
}
