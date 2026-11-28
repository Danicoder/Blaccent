import { createClient } from '@supabase/supabase-js'
import { classifyPassengerCancellation } from './cancellations.js'
import { calculateReliabilityIndicator } from './reliability.js'

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY

export const supabase = createClient(supabaseUrl, supabaseAnonKey)

const allowedEmailDomain = (import.meta.env.VITE_ALLOWED_EMAIL_DOMAIN || 'accenture.com')
  .trim()
  .toLowerCase()

export function isAllowedAccentureEmail(email) {
  if (typeof email !== 'string') return false
  const domain = email.trim().toLowerCase().split('@')[1]
  return Boolean(domain && domain === allowedEmailDomain)
}

export async function signInWithOtp(email) {
  if (!isAllowedAccentureEmail(email)) {
    throw new Error(`Solo se permiten correos @${allowedEmailDomain}`)
  }

const siteUrl = import.meta.env.VITE_SITE_URL || window.location.origin

  const { error } = await supabase.auth.signInWithOtp({
    email: email.trim(),
    options: {
      emailRedirectTo: siteUrl,
    },
  })
  if (error) throw error
}

export async function getCurrentSession() {
  const { data, error } = await supabase.auth.getSession()
  if (error) throw error
  return data.session
}

export async function signOut() {
  const { error } = await supabase.auth.signOut()
  if (error) throw error
}

function getLocalDemoTrips() {
  const savedTrips = localStorage.getItem('blaccent-demo-trips')
  if (!savedTrips) return []

  const trips = JSON.parse(savedTrips)
  if (!Array.isArray(trips)) {
    throw new Error('Los viajes locales de demostracion no tienen un formato valido')
  }
  return trips
}

function saveLocalDemoTrip(trip) {
  const outbound = trip.mode === 'outbound' || trip.mode === 'both'
  const inbound = trip.mode === 'inbound' || trip.mode === 'both'
  const trips = getLocalDemoTrips()
  const latestCreatedAt = trips.reduce((latest, savedTrip) => {
    const timestamp = Date.parse(savedTrip.created_at || '')
    return Number.isFinite(timestamp) ? Math.max(latest, timestamp) : latest
  }, 0)
  const createdAt = Math.max(Date.now(), latestCreatedAt + 1)
  const demoTrip = {
    id: `demo-${createdAt}-${Math.random().toString(36).slice(2)}`,
    created_at: new Date(createdAt).toISOString(),
    origin: trip.origin.trim(),
    destination: 'Panoramis',
    travel_date: trip.travelDate,
    departure_time: trip.departureTime,
    arrival_time: null,
    return_time: trip.mode === 'both' ? trip.returnTime || null : null,
    mode: trip.mode,
    outbound_seats: outbound ? trip.seats : 0,
    return_seats: inbound ? trip.seats : 0,
    parking: trip.parking,
    distance_km: trip.distanceKm ?? trip.distance_km ?? null,
    outbound_distance_km: trip.outboundDistanceKm ?? trip.outbound_distance_km ?? null,
    return_distance_km: trip.returnDistanceKm ?? trip.return_distance_km ?? null,
  }
  trips.push(demoTrip)
  localStorage.setItem('blaccent-demo-trips', JSON.stringify(trips))
  return demoTrip
}

export async function publishTrip(trip) {
  if (!trip.origin?.trim()) throw new Error('Indica el origen')
  if (!trip.travelDate) throw new Error('Indica la fecha')
  if (!trip.departureTime) throw new Error('Indica la hora de salida')
  if (!Number.isInteger(trip.seats) || trip.seats < 1) {
    throw new Error('Indica al menos una plaza')
  }

  const mode = trip.mode
  const outbound = mode === 'outbound' || mode === 'both'
  const inbound = mode === 'inbound' || mode === 'both'

  const { data: sessionData, error: sessionError } = await supabase.auth.getSession()
  if (sessionError) throw sessionError
  if (!sessionData.session) {
    if (import.meta.env.DEV) return saveLocalDemoTrip(trip)
    throw new Error('Debes iniciar sesion')
  }

  const { data, error } = await supabase
    .from('trips')
    .insert({
      origin: trip.origin.trim(),
      destination: 'Panoramis',
      travel_date: trip.travelDate,
      departure_time: trip.departureTime,
      arrival_time: trip.arrivalTime || null,
      return_time: trip.returnTime || null,
      mode,
      seats: trip.seats,
      outbound_seats: outbound ? trip.seats : 0,
      return_seats: inbound ? trip.seats : 0,
      parking: trip.parking,
      distance_km: trip.distanceKm ?? trip.distance_km ?? null,
      outbound_distance_km: trip.outboundDistanceKm ?? trip.outbound_distance_km ?? null,
      return_distance_km: trip.returnDistanceKm ?? trip.return_distance_km ?? null,
    })
    .select()
    .single()
  if (error) throw error
  return data
}

export async function getPublishedTrips() {
  const { data: sessionData, error: sessionError } = await supabase.auth.getSession()
  if (sessionError) throw sessionError
  if (!sessionData.session) {
    if (import.meta.env.DEV) {
      return getLocalDemoTrips()
        .sort((left, right) => {
          const leftCreatedAt = Date.parse(left.created_at || '') || 0
          const rightCreatedAt = Date.parse(right.created_at || '') || 0
          return rightCreatedAt - leftCreatedAt
        })
    }
    throw new Error('Debes iniciar sesion')
  }

  const { data, error } = await supabase
    .from('trips')
    .select('id, origin, destination, travel_date, departure_time, arrival_time, return_time, mode, outbound_seats, return_seats, parking, distance_km, outbound_distance_km, return_distance_km, created_at')
    .eq('destination', 'Panoramis')
    .order('created_at', { ascending: false })

  if (error) throw error
  return data
}

export async function searchTrips({ origin, travelDate }) {
  if (!origin?.trim()) throw new Error('Indica el origen')
  if (!travelDate) throw new Error('Indica la fecha')

  const { data: sessionData, error: sessionError } = await supabase.auth.getSession()
  if (sessionError) throw sessionError
  if (!sessionData.session) {
    if (import.meta.env.DEV) {
      return getLocalDemoTrips()
        .filter((trip) => trip.travel_date === travelDate
          && trip.origin.toLowerCase().includes(origin.trim().toLowerCase()))
        .sort((left, right) => left.departure_time.localeCompare(right.departure_time))
    }
    throw new Error('Debes iniciar sesion')
  }

  const { data, error } = await supabase
    .from('trips')
    .select('id, origin, destination, travel_date, departure_time, arrival_time, return_time, mode, outbound_seats, return_seats, parking, distance_km, outbound_distance_km, return_distance_km, created_at')
    .eq('destination', 'Panoramis')
    .eq('travel_date', travelDate)
    .ilike('origin', `%${origin.trim()}%`)
    .order('departure_time', { ascending: true })

  if (error) throw error
  return data
}

const demoEstimateAcceptancesKey = 'blaccent-demo-estimate-acceptances'

function getDemoEstimateAcceptances() {
  const acceptances = JSON.parse(localStorage.getItem(demoEstimateAcceptancesKey) || '[]')
  if (!Array.isArray(acceptances)) {
    throw new Error('Las aceptaciones locales tienen un formato invalido')
  }
  return acceptances
}

function saveDemoEstimateAcceptances(acceptances) {
  localStorage.setItem(demoEstimateAcceptancesKey, JSON.stringify(acceptances))
  return acceptances
}

async function getEstimateAcceptanceSession() {
  const { data, error } = await supabase.auth.getSession()
  if (error) throw error
  if (data.session) return data.session
  if (import.meta.env.DEV) return null
  throw new Error('Debes iniciar sesion para aceptar las estimaciones')
}

export async function acceptEstimate({ tripId, leg, snapshot }) {
  if (!tripId) throw new Error('Selecciona un viaje')
  if (!['outbound', 'return', 'both'].includes(leg)) {
    throw new Error('Selecciona un tramo valido')
  }
  if (!snapshot || !Number.isInteger(snapshot.fareCents)
    || !Number.isInteger(snapshot.parkingCents)
    || !Number.isInteger(snapshot.totalCents)) {
    throw new Error('Las estimaciones no estan disponibles')
  }

  const session = await getEstimateAcceptanceSession()
  if (!session) {
    const acceptances = getDemoEstimateAcceptances()
      .filter((acceptance) => !(acceptance.tripId === tripId && acceptance.leg === leg))
    const acceptance = {
      tripId,
      leg,
      status: 'accepted',
      snapshot,
      accepted_at: new Date().toISOString(),
      withdrawn_at: null,
    }
    saveDemoEstimateAcceptances([...acceptances, acceptance])
    return acceptance
  }

  const { data, error } = await supabase
    .from('estimate_acceptances')
    .upsert({
      trip_id: tripId,
      leg,
      status: 'accepted',
      snapshot,
      accepted_at: new Date().toISOString(),
      withdrawn_at: null,
    }, { onConflict: 'passenger_id,trip_id,leg' })
    .select()
    .single()
  if (error) throw error
  return data
}

export async function withdrawEstimate({ tripId, leg }) {
  if (!tripId) throw new Error('Selecciona un viaje')
  if (!['outbound', 'return', 'both'].includes(leg)) {
    throw new Error('Selecciona un tramo valido')
  }

  const session = await getEstimateAcceptanceSession()
  if (!session) {
    const acceptances = getDemoEstimateAcceptances()
      .filter((acceptance) => !(acceptance.tripId === tripId && acceptance.leg === leg))
    saveDemoEstimateAcceptances(acceptances)
    return null
  }

  const { data, error } = await supabase
    .from('estimate_acceptances')
    .update({
      status: 'withdrawn',
      withdrawn_at: new Date().toISOString(),
    })
    .eq('trip_id', tripId)
    .eq('leg', leg)
    .eq('passenger_id', session.user.id)
    .select()
    .maybeSingle()
  if (error) throw error
  return data
}

const demoBookingsKey = 'blaccent-demo-bookings'

function getDemoBookings() {
  const bookings = JSON.parse(localStorage.getItem(demoBookingsKey) || '[]')
  if (!Array.isArray(bookings)) {
    throw new Error('Las solicitudes locales tienen un formato invalido')
  }
  return bookings
}

function saveDemoBookings(bookings) {
  localStorage.setItem(demoBookingsKey, JSON.stringify(bookings))
  return bookings
}

export async function requestTripSeat({ tripId, leg, snapshot }) {
  if (!tripId) throw new Error('Selecciona un viaje')
  if (!['outbound', 'return', 'both'].includes(leg)) {
    throw new Error('Selecciona un tramo valido')
  }
  if (!snapshot) throw new Error('Debes aceptar las estimaciones antes de solicitar plaza')

  const { data: sessionData, error: sessionError } = await supabase.auth.getSession()
  if (sessionError) throw sessionError
  const legs = leg === 'both' ? ['outbound', 'return'] : [leg]

  if (!sessionData.session) {
    if (!import.meta.env.DEV) throw new Error('Debes iniciar sesion para solicitar plaza')
    const bookings = getDemoBookings()
    const created = legs.map((bookingLeg) => {
      const existing = bookings.find((booking) =>
        booking.tripId === tripId
        && booking.passengerId === 'demo-passenger'
        && booking.leg === bookingLeg)
      if (existing) return existing
      return {
        id: `demo-booking-${Date.now()}-${Math.random().toString(36).slice(2)}`,
        tripId,
        passengerId: 'demo-passenger',
        leg: bookingLeg,
        status: 'pending',
        estimate_snapshot: snapshot,
        created_at: new Date().toISOString(),
        decided_at: null,
      }
    })
    const next = [...bookings]
    created.forEach((booking) => {
      if (!next.some((item) => item.id === booking.id)) next.push(booking)
    })
    saveDemoBookings(next)
    return created
  }

  const created = []
  for (const bookingLeg of legs) {
    const { data, error } = await supabase
      .from('bookings')
      .upsert({
        trip_id: tripId,
        leg: bookingLeg,
        status: 'pending',
        estimate_snapshot: snapshot,
      }, { onConflict: 'trip_id,passenger_id,leg' })
      .select()
      .single()
    if (error) throw error
    created.push(data)
  }
  return created
}

export async function getBookingRequests() {
  const { data: sessionData, error: sessionError } = await supabase.auth.getSession()
  if (sessionError) throw sessionError
  if (!sessionData.session) {
    if (!import.meta.env.DEV) throw new Error('Debes iniciar sesion')
    return getDemoBookings()
  }

  const { data: trips, error: tripsError } = await supabase
    .from('trips')
    .select('id, driver_id, origin, destination, travel_date, departure_time, return_time, mode, outbound_seats, return_seats')
    .eq('driver_id', sessionData.session.user.id)
  if (tripsError) throw tripsError
  if (!trips.length) return []

  const tripIds = trips.map((trip) => trip.id)
  const { data, error } = await supabase
    .from('bookings')
    .select('id, trip_id, passenger_id, leg, status, estimate_snapshot, created_at, decided_at')
    .in('trip_id', tripIds)
    .order('created_at', { ascending: true })
  if (error) throw error

  const tripsById = new Map(trips.map((trip) => [trip.id, trip]))
  return data.map((booking) => ({
    ...booking,
    trip: tripsById.get(booking.trip_id) ?? null,
  }))
}

export async function respondToBooking({ bookingId, status }) {
  if (!bookingId) throw new Error('Selecciona una solicitud')
  if (!['confirmed', 'rejected'].includes(status)) {
    throw new Error('Selecciona confirmar o rechazar')
  }

  const { data: sessionData, error: sessionError } = await supabase.auth.getSession()
  if (sessionError) throw sessionError
  if (!sessionData.session) {
    if (!import.meta.env.DEV) throw new Error('Debes iniciar sesion')
    const bookings = getDemoBookings()
    const updated = bookings.map((booking) =>
      booking.id === bookingId
        ? { ...booking, status, decided_at: new Date().toISOString() }
        : booking)
    saveDemoBookings(updated)
    return updated.find((booking) => booking.id === bookingId) ?? null
  }

  const { data, error } = await supabase
    .from('bookings')
    .update({
      status,
      decided_at: new Date().toISOString(),
    })
    .eq('id', bookingId)
    .select()
    .single()
  if (error) throw error
  return data
}

const demoBookingCancellationsKey = 'blaccent-demo-booking-cancellations'

function getDemoBookingCancellations() {
  const cancellations = JSON.parse(localStorage.getItem(demoBookingCancellationsKey) || '[]')
  if (!Array.isArray(cancellations)) {
    throw new Error('Las cancelaciones locales tienen un formato invalido')
  }
  return cancellations
}

function saveDemoBookingCancellations(cancellations) {
  localStorage.setItem(demoBookingCancellationsKey, JSON.stringify(cancellations))
  return cancellations
}

const demoBookingNotificationsKey = 'blaccent-demo-booking-notifications'

function getDemoBookingNotifications() {
  const notifications = JSON.parse(localStorage.getItem(demoBookingNotificationsKey) || '[]')
  if (!Array.isArray(notifications)) {
    throw new Error('Los avisos locales tienen un formato invalido')
  }
  return notifications
}

function saveDemoBookingNotifications(notifications) {
  localStorage.setItem(demoBookingNotificationsKey, JSON.stringify(notifications))
  return notifications
}

const demoBookingResultsKey = 'blaccent-demo-booking-results'
const demoBookingResultCorrectionsKey = 'blaccent-demo-booking-result-corrections'

function getDemoBookingResults() {
  return JSON.parse(localStorage.getItem(demoBookingResultsKey) || '[]')
}

function saveDemoBookingResults(results) {
  localStorage.setItem(demoBookingResultsKey, JSON.stringify(results))
  return results
}

function getDemoBookingResultCorrections() {
  return JSON.parse(localStorage.getItem(demoBookingResultCorrectionsKey) || '[]')
}

function saveDemoBookingResultCorrections(corrections) {
  localStorage.setItem(demoBookingResultCorrectionsKey, JSON.stringify(corrections))
  return corrections
}

export async function getMyBookings() {
  const { data: sessionData, error: sessionError } = await supabase.auth.getSession()
  if (sessionError) throw sessionError
  if (!sessionData.session) {
    if (!import.meta.env.DEV) throw new Error('Debes iniciar sesion')
    const bookings = getDemoBookings()
    const trips = getLocalDemoTrips()
    const tripsById = new Map(trips.map((trip) => [trip.id, trip]))
    return bookings
      .filter((booking) => booking.passengerId === 'demo-passenger')
      .map((booking) => ({ ...booking, trip: tripsById.get(booking.tripId) ?? null }))
  }

  const { data, error } = await supabase
    .from('bookings')
    .select('id, trip_id, passenger_id, leg, status, estimate_snapshot, created_at, decided_at')
    .eq('passenger_id', sessionData.session.user.id)
    .order('created_at', { ascending: true })
  if (error) throw error
  if (!data.length) return []

  const tripIds = [...new Set(data.map((booking) => booking.trip_id))]
  const { data: trips, error: tripsError } = await supabase
    .from('trips')
    .select('id, driver_id, origin, destination, travel_date, departure_time, return_time, mode, outbound_seats, return_seats')
    .in('id', tripIds)
  if (tripsError) throw tripsError
  const tripsById = new Map(trips.map((trip) => [trip.id, trip]))
  return data.map((booking) => ({
    ...booking,
    trip: tripsById.get(booking.trip_id) ?? null,
  }))
}

export async function getPassengerNotices() {
  const { data: sessionData, error: sessionError } = await supabase.auth.getSession()
  if (sessionError) throw sessionError
  if (!sessionData.session) {
    if (!import.meta.env.DEV) throw new Error('Debes iniciar sesion')
    return getDemoBookingNotifications()
      .filter((notice) => notice.passengerId === 'demo-passenger')
      .sort((left, right) => right.createdAt.localeCompare(left.createdAt))
  }

  const { data, error } = await supabase
    .from('booking_notifications')
    .select('id, booking_id, trip_id, leg, kind, message, read_at, created_at, retained_until')
    .eq('passenger_id', sessionData.session.user.id)
    .order('created_at', { ascending: false })
  if (error) throw error
  return data
}

export async function markPassengerNoticeRead(noticeId) {
  if (!noticeId) throw new Error('Selecciona un aviso')
  const { data: sessionData, error: sessionError } = await supabase.auth.getSession()
  if (sessionError) throw sessionError
  if (!sessionData.session) {
    if (!import.meta.env.DEV) throw new Error('Debes iniciar sesion')
    const notifications = getDemoBookingNotifications()
    const updated = notifications.map((notice) =>
      notice.id === noticeId
        ? { ...notice, readAt: new Date().toISOString() }
        : notice)
    saveDemoBookingNotifications(updated)
    return updated.find((notice) => notice.id === noticeId) ?? null
  }

  const { data, error } = await supabase
    .from('booking_notifications')
    .update({ read_at: new Date().toISOString() })
    .eq('id', noticeId)
    .select()
    .single()
  if (error) throw error
  return data
}

export async function cancelPassengerBooking({ bookingId, now = new Date() }) {
  if (!bookingId) throw new Error('Selecciona una reserva')

  const { data: sessionData, error: sessionError } = await supabase.auth.getSession()
  if (sessionError) throw sessionError
  if (!sessionData.session) {
    if (!import.meta.env.DEV) throw new Error('Debes iniciar sesion')
    const bookings = getDemoBookings()
    const booking = bookings.find((item) => item.id === bookingId)
    if (!booking) throw new Error('No se encontro la reserva')
    if (!['pending', 'confirmed'].includes(booking.status)) {
      throw new Error('Esta reserva ya no se puede cancelar')
    }

    const trip = getLocalDemoTrips().find((item) => item.id === booking.tripId)
    if (!trip) throw new Error('No se encontro el viaje')
    const departureTime = booking.leg === 'return'
      ? trip.return_time
      : trip.departure_time
    const departure = new Date(`${trip.travel_date}T${departureTime}:00`)
    if (now.getTime() >= departure.getTime()) {
      throw new Error('La reserva solo puede cancelarse hasta la salida')
    }
    const classification = classifyPassengerCancellation({
      travelDate: trip.travel_date,
      departureTime: trip.departure_time,
      returnTime: trip.return_time,
      leg: booking.leg,
      now,
    })

    const updated = bookings.map((item) =>
      item.id === bookingId
        ? { ...item, status: 'cancelled_by_passenger', decided_at: now.toISOString() }
        : item)
    saveDemoBookings(updated)
    const occurredAt = now.toISOString()
    const retainedUntil = new Date(now)
    retainedUntil.setMonth(retainedUntil.getMonth() + 6)
    saveDemoBookingCancellations([
      ...getDemoBookingCancellations(),
      {
        id: `demo-cancellation-${Date.now()}`,
        bookingId,
        tripId: booking.tripId,
        passengerId: 'demo-passenger',
        leg: booking.leg,
        cancelledBy: 'passenger',
        classification,
        occurredAt,
        retainedUntil: retainedUntil.toISOString(),
      },
    ])
    return updated.find((item) => item.id === bookingId)
  }

  const { data: booking, error: bookingError } = await supabase
    .from('bookings')
    .select('id, trip_id, passenger_id, leg, status')
    .eq('id', bookingId)
    .eq('passenger_id', sessionData.session.user.id)
    .single()
  if (bookingError) throw bookingError
  if (!['pending', 'confirmed'].includes(booking.status)) {
    throw new Error('Esta reserva ya no se puede cancelar')
  }

  const { data: trip, error: tripError } = await supabase
    .from('trips')
    .select('travel_date, departure_time, return_time')
    .eq('id', booking.trip_id)
    .single()
  if (tripError) throw tripError
  const time = booking.leg === 'return' ? trip.return_time : trip.departure_time
  const departure = new Date(`${trip.travel_date}T${time}:00`)
  if (now.getTime() >= departure.getTime()) {
    throw new Error('La reserva solo puede cancelarse hasta la salida')
  }
  const classification = classifyPassengerCancellation({
    travelDate: trip.travel_date,
    departureTime: trip.departure_time,
    returnTime: trip.return_time,
    leg: booking.leg,
    now,
  })

  const { data: updated, error: updateError } = await supabase
    .from('bookings')
    .update({
      status: 'cancelled_by_passenger',
      decided_at: now.toISOString(),
    })
    .eq('id', bookingId)
    .select()
    .single()
  if (updateError) throw updateError

  const retainedUntil = new Date(now)
  retainedUntil.setMonth(retainedUntil.getMonth() + 6)
  const { error: cancellationError } = await supabase
    .from('booking_cancellations')
    .insert({
      booking_id: bookingId,
      trip_id: booking.trip_id,
      passenger_id: booking.passenger_id,
      leg: booking.leg,
      cancelled_by: 'passenger',
      classification,
      occurred_at: now.toISOString(),
      retained_until: retainedUntil.toISOString(),
    })
  if (cancellationError) throw cancellationError
  return updated
}

export async function cancelBookingByDriver({ bookingId, now = new Date() }) {
  if (!bookingId) throw new Error('Selecciona una reserva')
  const { data: sessionData, error: sessionError } = await supabase.auth.getSession()
  if (sessionError) throw sessionError
  if (!sessionData.session) {
    if (!import.meta.env.DEV) throw new Error('Debes iniciar sesion')
    const bookings = getDemoBookings()
    const updated = bookings.map((booking) =>
      booking.id === bookingId
        ? { ...booking, status: 'cancelled_by_driver', decided_at: now.toISOString() }
        : booking)
    saveDemoBookings(updated)
    const cancelled = updated.find((booking) => booking.id === bookingId)
    if (!cancelled) return null
    const legLabel = cancelled.leg === 'outbound' ? 'ida' : 'vuelta'
    const retainedUntil = new Date(now)
    retainedUntil.setMonth(retainedUntil.getMonth() + 6)
    saveDemoBookingNotifications([
      ...getDemoBookingNotifications(),
      {
        id: `demo-notice-${Date.now()}`,
        passengerId: 'demo-passenger',
        bookingId,
        tripId: cancelled.tripId,
        leg: cancelled.leg,
        kind: 'cancelled_by_driver',
        message: `El conductor ha cancelado tu tramo de ${legLabel}. Esta cancelación no afecta a tu fiabilidad.`,
        readAt: null,
        createdAt: now.toISOString(),
        retainedUntil: retainedUntil.toISOString(),
      },
    ])
    saveDemoBookingCancellations([
      ...getDemoBookingCancellations(),
      {
        id: `demo-cancellation-${Date.now()}`,
        bookingId,
        tripId: cancelled.tripId,
        passengerId: 'demo-passenger',
        leg: cancelled.leg,
        cancelledBy: 'driver',
        classification: null,
        occurredAt: now.toISOString(),
        retainedUntil: retainedUntil.toISOString(),
      },
    ])
    return cancelled
  }

  const { data: booking, error: bookingError } = await supabase
    .from('bookings')
    .select('id, trip_id, passenger_id, leg, status')
    .eq('id', bookingId)
    .single()
  if (bookingError) throw bookingError
  if (!['pending', 'confirmed'].includes(booking.status)) {
    throw new Error('Esta reserva ya no se puede cancelar')
  }

  const { data: updated, error: updateError } = await supabase
    .from('bookings')
    .update({
      status: 'cancelled_by_driver',
      decided_at: now.toISOString(),
    })
    .eq('id', bookingId)
    .select()
    .single()
  if (updateError) throw updateError

  const retainedUntil = new Date(now)
  retainedUntil.setMonth(retainedUntil.getMonth() + 6)
  const { error: cancellationError } = await supabase
    .from('booking_cancellations')
    .insert({
      booking_id: bookingId,
      trip_id: booking.trip_id,
      passenger_id: booking.passenger_id,
      leg: booking.leg,
      cancelled_by: 'driver',
      classification: null,
      occurred_at: now.toISOString(),
      retained_until: retainedUntil.toISOString(),
    })
  if (cancellationError) throw cancellationError

  const legLabel = booking.leg === 'outbound' ? 'ida' : 'vuelta'
  const { error: noticeError } = await supabase
    .from('booking_notifications')
    .insert({
      passenger_id: booking.passenger_id,
      booking_id: bookingId,
      trip_id: booking.trip_id,
      leg: booking.leg,
      kind: 'cancelled_by_driver',
      message: `El conductor ha cancelado tu tramo de ${legLabel}. Esta cancelación no afecta a tu fiabilidad.`,
      created_at: now.toISOString(),
      retained_until: retainedUntil.toISOString(),
    })
  if (noticeError) throw noticeError
  return updated
}

export async function closeBookingLeg({ bookingId, result, now = new Date() }) {
  if (!bookingId) throw new Error('Selecciona una reserva')
  if (!['completed', 'absence'].includes(result)) {
    throw new Error('Selecciona viaje completado o ausencia')
  }

  const { data: sessionData, error: sessionError } = await supabase.auth.getSession()
  if (sessionError) throw sessionError
  if (!sessionData.session) {
    if (!import.meta.env.DEV) throw new Error('Debes iniciar sesion')
    const bookings = getDemoBookings()
    const booking = bookings.find((item) => item.id === bookingId)
    if (!booking) throw new Error('No se encontro la reserva')
    if (booking.status !== 'confirmed') {
      throw new Error('Solo pueden cerrarse reservas confirmadas')
    }

    const results = getDemoBookingResults()
      .filter((item) => item.bookingId !== bookingId)
    const recordedAt = now.toISOString()
    const retainedUntil = new Date(now)
    retainedUntil.setMonth(retainedUntil.getMonth() + 6)
    const undoDeadline = result === 'absence'
      ? new Date(now.getTime() + 10 * 60 * 1000).toISOString()
      : null
    const outcome = {
      id: `demo-result-${Date.now()}`,
      bookingId,
      tripId: booking.tripId,
      passengerId: 'demo-passenger',
      leg: booking.leg,
      result,
      recordedBy: 'demo-driver',
      recordedAt,
      undoDeadline,
      retainedUntil: retainedUntil.toISOString(),
    }
    saveDemoBookingResults([...results, outcome])
    return outcome
  }

  const { data: booking, error: bookingError } = await supabase
    .from('bookings')
    .select('id, trip_id, passenger_id, leg, status')
    .eq('id', bookingId)
    .single()
  if (bookingError) throw bookingError
  if (booking.status !== 'confirmed') {
    throw new Error('Solo pueden cerrarse reservas confirmadas')
  }

  const { data: trip, error: tripError } = await supabase
    .from('trips')
    .select('id, driver_id')
    .eq('id', booking.trip_id)
    .single()
  if (tripError) throw tripError
  if (trip.driver_id !== sessionData.session.user.id) {
    throw new Error('Solo el conductor puede cerrar este tramo')
  }

  const recordedAt = now.toISOString()
  const retainedUntil = new Date(now)
  retainedUntil.setMonth(retainedUntil.getMonth() + 6)
  const undoDeadline = result === 'absence'
    ? new Date(now.getTime() + 10 * 60 * 1000).toISOString()
    : null
  const { data, error } = await supabase
    .from('booking_results')
    .upsert({
      booking_id: bookingId,
      trip_id: booking.trip_id,
      passenger_id: booking.passenger_id,
      leg: booking.leg,
      result,
      recorded_by: sessionData.session.user.id,
      recorded_at: recordedAt,
      undo_deadline: undoDeadline,
      retained_until: retainedUntil.toISOString(),
    }, { onConflict: 'booking_id' })
    .select()
    .single()
  if (error) throw error
  return data
}

export async function undoBookingAbsence({ bookingId, now = new Date() }) {
  if (!bookingId) throw new Error('Selecciona una reserva')

  const { data: sessionData, error: sessionError } = await supabase.auth.getSession()
  if (sessionError) throw sessionError
  if (!sessionData.session) {
    if (!import.meta.env.DEV) throw new Error('Debes iniciar sesion')
    const result = getDemoBookingResults().find((item) => item.bookingId === bookingId)
    if (!result || result.result !== 'absence') {
      throw new Error('No existe una ausencia que deshacer')
    }
    if (new Date(result.undoDeadline).getTime() < now.getTime()) {
      throw new Error('La ventana de diez minutos ha terminado')
    }

    const corrected = { ...result, result: 'completed', undoDeadline: null }
    saveDemoBookingResults(getDemoBookingResults().map((item) =>
      item.bookingId === bookingId ? corrected : item))
    const corrections = getDemoBookingResultCorrections()
    saveDemoBookingResultCorrections([
      ...corrections,
      {
        id: `demo-correction-${Date.now()}`,
        resultId: result.id,
        bookingId,
        correctedBy: 'demo-driver',
        previousResult: 'absence',
        correctedResult: 'completed',
        correctedAt: now.toISOString(),
        retainedUntil: result.retainedUntil,
      },
    ])
    return corrected
  }

  const { data: result, error: resultError } = await supabase
    .from('booking_results')
    .select('id, booking_id, trip_id, passenger_id, leg, result, recorded_by, undo_deadline')
    .eq('booking_id', bookingId)
    .single()
  if (resultError) throw resultError
  if (result.result !== 'absence') {
    throw new Error('No existe una ausencia que deshacer')
  }
  if (!result.undo_deadline || new Date(result.undo_deadline).getTime() < now.getTime()) {
    throw new Error('La ventana de diez minutos ha terminado')
  }
  if (result.recorded_by !== sessionData.session.user.id) {
    throw new Error('Solo el conductor que registró la ausencia puede deshacerla')
  }

  const { data: updated, error: updateError } = await supabase
    .from('booking_results')
    .update({
      result: 'completed',
      undo_deadline: null,
    })
    .eq('id', result.id)
    .select()
    .single()
  if (updateError) throw updateError

  const { error: correctionError } = await supabase
    .from('booking_result_corrections')
    .insert({
      result_id: result.id,
      booking_id: bookingId,
      corrected_by: sessionData.session.user.id,
      previous_result: 'absence',
      corrected_result: 'completed',
      corrected_at: now.toISOString(),
    })
  if (correctionError) throw correctionError
  return updated
}

export async function getBookingResults() {
  const { data: sessionData, error: sessionError } = await supabase.auth.getSession()
  if (sessionError) throw sessionError
  if (!sessionData.session) {
    if (!import.meta.env.DEV) throw new Error('Debes iniciar sesion')
    return getDemoBookingResults()
  }

  const { data, error } = await supabase
    .from('booking_results')
    .select('id, booking_id, trip_id, passenger_id, leg, result, recorded_by, recorded_at, undo_deadline, retained_until')
    .order('recorded_at', { ascending: false })
  if (error) throw error
  return data
}

export async function getReliabilityIndicator({ targetUserId }) {
  if (!targetUserId) throw new Error('Selecciona el usuario cuyo indicador quieres consultar')

  const { data: sessionData, error: sessionError } = await supabase.auth.getSession()
  if (sessionError) throw sessionError
  if (!sessionData.session) {
    if (!import.meta.env.DEV) throw new Error('Debes iniciar sesion')
    const targetPassengerId = targetUserId === 'demo-driver'
      ? 'demo-passenger'
      : targetUserId
    const cancellations = getDemoBookingCancellations()
      .filter((item) => (item.passengerId || item.passenger_id) === targetPassengerId)
    const results = getDemoBookingResults()
      .filter((item) => (item.passengerId || item.passenger_id) === targetPassengerId)
    const targetBookingIds = new Set([
      ...cancellations.map((item) => item.bookingId || item.booking_id),
      ...results.map((item) => item.bookingId || item.booking_id),
    ])
    const corrections = getDemoBookingResultCorrections()
      .filter((item) => targetBookingIds.has(item.bookingId || item.booking_id))
    return calculateReliabilityIndicator({ cancellations, results, corrections })
  }

  const { data, error } = await supabase
    .rpc('get_reliability_indicator', { target_user_id: targetUserId })
    .maybeSingle()
  if (error) throw error
  if (!data) return { evaluableCount: 0, percentage: null, enoughData: false }
  return {
    evaluableCount: data.evaluable_count,
    percentage: data.enough_data ? data.reliability_percentage : null,
    enoughData: data.enough_data,
  }
}

export async function getAdminProfile() {
  const { data: sessionData, error: sessionError } = await supabase.auth.getSession()
  if (sessionError) throw sessionError
  if (!sessionData.session) {
    if (import.meta.env.DEV) return { isAdmin: true }
    throw new Error('Debes iniciar sesión')
  }
  const { data, error } = await supabase.rpc('get_admin_profile').maybeSingle()
  if (error) throw error
  return { isAdmin: data?.is_admin === true }
}

export async function getAdminUsers() {
  const { data: sessionData, error: sessionError } = await supabase.auth.getSession()
  if (sessionError) throw sessionError
  if (!sessionData.session) {
    if (import.meta.env.DEV) return []
  }
  const { data, error } = await supabase.rpc('admin_get_users')
  if (error) throw error
  return data || []
}

export async function getAdminTrips() {
  const { data: sessionData, error: sessionError } = await supabase.auth.getSession()
  if (sessionError) throw sessionError
  if (!sessionData.session) {
    if (import.meta.env.DEV) return getLocalDemoTrips()
  }
  const { data, error } = await supabase.rpc('admin_get_trips')
  if (error) throw error
  return data || []
}

export async function getAdminBookings() {
  const { data: sessionData, error: sessionError } = await supabase.auth.getSession()
  if (sessionError) throw sessionError
  if (!sessionData.session) {
    if (import.meta.env.DEV) return []
  }
  const { data, error } = await supabase.rpc('admin_get_bookings')
  if (error) throw error
  return data || []
}

export async function getAdminStats() {
  const { data: sessionData, error: sessionError } = await supabase.auth.getSession()
  if (sessionError) throw sessionError
  if (!sessionData.session) {
    if (import.meta.env.DEV) {
      const trips = getLocalDemoTrips()
      return {
        users: 0,
        admins: 1,
        trips: trips.length,
        activeTrips: trips.filter((trip) => trip.status !== 'cancelled').length,
        cancelledTrips: trips.filter((trip) => trip.status === 'cancelled').length,
        bookings: 0,
        confirmedBookings: 0,
        pendingBookings: 0,
        cancelledBookings: 0,
      }
    }
  }
  const { data, error } = await supabase.rpc('admin_get_stats')
  if (error) throw error
  return data || {}
}

const demoEstimateConfigKey = 'blaccent-demo-estimate-config'
const defaultEstimateConfig = {
  fare_10_cents: 100,
  fare_20_cents: 200,
  fare_35_cents: 300,
  fare_50_cents: 400,
  fare_over_50_cents: 500,
  parking_leg_cents: 200,
  updated_at: null,
}

export async function getEstimateConfig() {
  const { data: sessionData, error: sessionError } = await supabase.auth.getSession()
  if (sessionError) throw sessionError
  if (!sessionData.session) {
    if (import.meta.env.DEV) {
      const saved = JSON.parse(localStorage.getItem(demoEstimateConfigKey) || 'null')
      return saved && typeof saved === 'object' ? { ...defaultEstimateConfig, ...saved } : defaultEstimateConfig
    }
    throw new Error('Debes iniciar sesión')
  }
  const { data, error } = await supabase.rpc('get_estimate_config').maybeSingle()
  if (error) throw error
  return data || defaultEstimateConfig
}

export async function updateEstimateConfig(config) {
  const values = [
    config.fare_10_cents,
    config.fare_20_cents,
    config.fare_35_cents,
    config.fare_50_cents,
    config.fare_over_50_cents,
    config.parking_leg_cents,
  ]
  if (values.some((value) => !Number.isInteger(value) || value < 0 || value > 100000)) {
    throw new Error('Los importes deben ser valores enteros entre 0 y 1000 euros')
  }

  const { data: sessionData, error: sessionError } = await supabase.auth.getSession()
  if (sessionError) throw sessionError
  if (!sessionData.session) {
    if (import.meta.env.DEV) {
      const saved = { ...config, updated_at: new Date().toISOString() }
      localStorage.setItem(demoEstimateConfigKey, JSON.stringify(saved))
      return saved
    }
    throw new Error('Debes iniciar sesión')
  }
  const { data, error } = await supabase.rpc('admin_update_estimate_config', {
    fare_10_cents: config.fare_10_cents,
    fare_20_cents: config.fare_20_cents,
    fare_35_cents: config.fare_35_cents,
    fare_50_cents: config.fare_50_cents,
    fare_over_50_cents: config.fare_over_50_cents,
    parking_leg_cents: config.parking_leg_cents,
  })
  if (error) throw error
  return data
}

export async function setAdminUserRole({ userId, isAdmin }) {
  if (!userId) throw new Error('Selecciona un usuario')
  const { data: sessionData, error: sessionError } = await supabase.auth.getSession()
  if (sessionError) throw sessionError
  if (!sessionData.session) {
    if (import.meta.env.DEV) return
  }
  const { error } = await supabase.rpc('admin_set_user_admin', {
    target_user_id: userId,
    target_is_admin: isAdmin,
  })
  if (error) throw error
}

export async function cancelAdminTrip(tripId) {
  if (!tripId) throw new Error('Selecciona un viaje')
  const { data: sessionData, error: sessionError } = await supabase.auth.getSession()
  if (sessionError) throw sessionError
  if (!sessionData.session) {
    if (import.meta.env.DEV) {
      const trips = getLocalDemoTrips().map((trip) =>
        trip.id === tripId ? { ...trip, status: 'cancelled' } : trip)
      localStorage.setItem('blaccent-demo-trips', JSON.stringify(trips))
      return
    }
  }
  const { error } = await supabase.rpc('admin_cancel_trip', { target_trip_id: tripId })
  if (error) throw error
}

export async function cancelAdminBooking(bookingId) {
  if (!bookingId) throw new Error('Selecciona una reserva')
  const { data: sessionData, error: sessionError } = await supabase.auth.getSession()
  if (sessionError) throw sessionError
  if (!sessionData.session) {
    if (import.meta.env.DEV) return
  }
  const { error } = await supabase.rpc('admin_cancel_booking', { target_booking_id: bookingId })
  if (error) throw error
}

export async function getDetailedHistory({ includeAdmin = false } = {}) {
  const { data: sessionData, error: sessionError } = await supabase.auth.getSession()
  if (sessionError) throw sessionError
  if (!sessionData.session) {
    if (!import.meta.env.DEV) throw new Error('Debes iniciar sesion')
    const now = Date.now()
    const cancellations = getDemoBookingCancellations()
      .filter((item) => new Date(item.retainedUntil).getTime() > now)
    const results = getDemoBookingResults()
      .filter((item) => new Date(item.retainedUntil).getTime() > now)
    const corrections = getDemoBookingResultCorrections()
      .filter((item) => new Date(item.retainedUntil).getTime() > now)
    return { cancellations, results, corrections, mode: 'owner' }
  }

  let authorizedAdmin = false
  if (includeAdmin) {
    const { data: profile, error: profileError } = await supabase
      .from('profiles')
      .select('is_admin')
      .eq('id', sessionData.session.user.id)
      .maybeSingle()
    if (profileError) throw profileError
    authorizedAdmin = profile?.is_admin === true
  }
  if (includeAdmin && !authorizedAdmin) {
    throw new Error('Solo administración autorizada puede consultar este historial')
  }

  const nowIso = new Date().toISOString()
  let cancellationQuery = supabase
    .from('booking_cancellations')
    .select('id, booking_id, trip_id, passenger_id, leg, cancelled_by, classification, occurred_at, retained_until')
    .gt('retained_until', nowIso)
  let resultQuery = supabase
    .from('booking_results')
    .select('id, booking_id, trip_id, passenger_id, leg, result, recorded_by, recorded_at, undo_deadline, retained_until')
    .gt('retained_until', nowIso)

  if (!authorizedAdmin) {
    cancellationQuery = cancellationQuery.eq('passenger_id', sessionData.session.user.id)
    resultQuery = resultQuery.eq('passenger_id', sessionData.session.user.id)
  }

  const [cancellations, results] = await Promise.all([
    cancellationQuery.order('occurred_at', { ascending: false }),
    resultQuery.order('recorded_at', { ascending: false }),
  ])
  if (cancellations.error) throw cancellations.error
  if (results.error) throw results.error

  let correctionQuery = supabase
    .from('booking_result_corrections')
    .select('id, result_id, booking_id, corrected_by, previous_result, corrected_result, corrected_at, retained_until')
    .gt('retained_until', nowIso)
  if (!authorizedAdmin) {
    const bookingIds = results.data.map((item) => item.booking_id)
    if (bookingIds.length) {
      correctionQuery = correctionQuery.in('booking_id', bookingIds)
    } else {
      correctionQuery = correctionQuery.eq('booking_id', '00000000-0000-0000-0000-000000000000')
    }
  }
  const corrections = await correctionQuery.order('corrected_at', { ascending: false })
  if (corrections.error) throw corrections.error

  return {
    cancellations: cancellations.data,
    results: results.data,
    corrections: corrections.data,
    mode: authorizedAdmin ? 'admin' : 'owner',
  }
}

const demoLiveLegSessionsKey = 'blaccent-demo-live-leg-sessions'
const demoLiveLocationSamplesKey = 'blaccent-demo-live-location-samples'

function getDemoLiveLegSessions() {
  const sessions = JSON.parse(localStorage.getItem(demoLiveLegSessionsKey) || '[]')
  if (!Array.isArray(sessions)) throw new Error('Las sesiones locales no tienen un formato válido')
  return sessions
}

function saveDemoLiveLegSessions(sessions) {
  localStorage.setItem(demoLiveLegSessionsKey, JSON.stringify(sessions))
  return sessions
}

function getDemoLiveLocationSamples() {
  const samples = JSON.parse(localStorage.getItem(demoLiveLocationSamplesKey) || '[]')
  if (!Array.isArray(samples)) throw new Error('Las ubicaciones locales no tienen un formato válido')
  return samples
}

function saveDemoLiveLocationSamples(samples) {
  localStorage.setItem(demoLiveLocationSamplesKey, JSON.stringify(samples))
  return samples
}

export async function getLiveLegSessions({ tripIds = [] } = {}) {
  const { data: sessionData, error: sessionError } = await supabase.auth.getSession()
  if (sessionError) throw sessionError
  if (!sessionData.session) {
    if (!import.meta.env.DEV) throw new Error('Debes iniciar sesion')
    return getDemoLiveLegSessions().filter((session) =>
      !tripIds.length || tripIds.includes(session.trip_id))
  }

  let query = supabase
    .from('trip_live_sessions')
    .select('id, trip_id, driver_id, leg, status, started_at, ended_at, current_lat, current_lng, accuracy, heading, speed, updated_at')
    .order('started_at', { ascending: false })
  if (tripIds.length) query = query.in('trip_id', tripIds)
  const { data, error } = await query
  if (error) throw error
  return data
}

export function subscribeLiveLegSessions({ tripIds = [], onUpdate } = {}) {
  if (typeof supabase.channel !== 'function') return () => {}

  const tripIdSet = new Set(tripIds)
  const channel = supabase
    .channel(`blaccent-live-leg-sessions-${Date.now()}`)
    .on('postgres_changes', {
      event: '*',
      schema: 'public',
      table: 'trip_live_sessions',
    }, (payload) => {
      const session = payload.new && payload.new.status ? payload.new : payload.old
      if (!session || (tripIdSet.size && !tripIdSet.has(session.trip_id))) return
      onUpdate?.(session)
    })
    .subscribe()

  return () => {
    supabase.removeChannel(channel)
  }
}

export async function startLiveLeg({ tripId, leg }) {
  if (!tripId) throw new Error('Selecciona un viaje')
  if (!['outbound', 'return'].includes(leg)) throw new Error('Selecciona un tramo válido')

  const { data: sessionData, error: sessionError } = await supabase.auth.getSession()
  if (sessionError) throw sessionError
  if (!sessionData.session) {
    if (!import.meta.env.DEV) throw new Error('Debes iniciar sesion')
    const sessions = getDemoLiveLegSessions()
    const existing = sessions.find((session) =>
      session.trip_id === tripId && session.leg === leg && session.status === 'active')
    if (existing) return existing
    const startedAt = new Date().toISOString()
    const session = {
      id: `demo-live-${Date.now()}-${Math.random().toString(36).slice(2)}`,
      trip_id: tripId,
      driver_id: 'demo-driver',
      leg,
      status: 'active',
      started_at: startedAt,
      ended_at: null,
      current_lat: null,
      current_lng: null,
      accuracy: null,
      heading: null,
      speed: null,
      updated_at: startedAt,
    }
    saveDemoLiveLegSessions([...sessions, session])
    return session
  }

  const { data: trip, error: tripError } = await supabase
    .from('trips')
    .select('id, driver_id')
    .eq('id', tripId)
    .single()
  if (tripError) throw tripError
  if (trip.driver_id !== sessionData.session.user.id) {
    throw new Error('Solo el conductor puede iniciar la ubicación')
  }

  const { data: existing, error: existingError } = await supabase
    .from('trip_live_sessions')
    .select('id, trip_id, driver_id, leg, status, started_at, ended_at, current_lat, current_lng, accuracy, heading, speed, updated_at')
    .eq('trip_id', tripId)
    .eq('leg', leg)
    .eq('status', 'active')
    .maybeSingle()
  if (existingError) throw existingError
  if (existing) return existing

  const startedAt = new Date().toISOString()
  const { data, error } = await supabase
    .from('trip_live_sessions')
    .insert({
      trip_id: tripId,
      leg,
      status: 'active',
      started_at: startedAt,
      updated_at: startedAt,
    })
    .select()
    .single()
  if (error) throw error
  return data
}

export async function updateLiveLegLocation({ sessionId, tripId, leg, latitude, longitude, accuracy, heading, speed }) {
  if (!sessionId || !tripId) throw new Error('Selecciona un trayecto activo')
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) {
    throw new Error('La ubicación recibida no es válida')
  }
  if (latitude < -90 || latitude > 90 || longitude < -180 || longitude > 180) {
    throw new Error('La ubicación recibida está fuera de rango')
  }

  const updatedAt = new Date().toISOString()
  const { data: sessionData, error: sessionError } = await supabase.auth.getSession()
  if (sessionError) throw sessionError
  if (!sessionData.session) {
    if (!import.meta.env.DEV) throw new Error('Debes iniciar sesion')
    const sessions = getDemoLiveLegSessions()
    const updated = sessions.map((session) =>
      session.id === sessionId && session.status === 'active'
        ? {
            ...session,
            trip_id: tripId,
            leg,
            current_lat: latitude,
            current_lng: longitude,
            accuracy: accuracy ?? null,
            heading: heading ?? null,
            speed: speed ?? null,
            updated_at: updatedAt,
          }
        : session)
    saveDemoLiveLegSessions(updated)
    const location = {
      id: `demo-location-${Date.now()}-${Math.random().toString(36).slice(2)}`,
      session_id: sessionId,
      latitude,
      longitude,
      accuracy: accuracy ?? null,
      heading: heading ?? null,
      speed: speed ?? null,
      recorded_at: updatedAt,
    }
    saveDemoLiveLocationSamples([...getDemoLiveLocationSamples(), location])
    return updated.find((session) => session.id === sessionId) ?? null
  }

  const { data, error } = await supabase
    .from('trip_live_sessions')
    .update({
      current_lat: latitude,
      current_lng: longitude,
      accuracy: accuracy ?? null,
      heading: heading ?? null,
      speed: speed ?? null,
      updated_at: updatedAt,
    })
    .eq('id', sessionId)
    .eq('status', 'active')
    .select()
    .single()
  if (error) throw error

  const { error: sampleError } = await supabase
    .from('trip_live_location_samples')
    .insert({
      session_id: sessionId,
      latitude,
      longitude,
      accuracy: accuracy ?? null,
      heading: heading ?? null,
      speed: speed ?? null,
      recorded_at: updatedAt,
    })
  if (sampleError) throw sampleError
  return data
}

export async function endLiveLeg({ sessionId, tripId, leg }) {
  if (!sessionId || !tripId) throw new Error('Selecciona un trayecto activo')
  const endedAt = new Date().toISOString()
  const { data: sessionData, error: sessionError } = await supabase.auth.getSession()
  if (sessionError) throw sessionError
  if (!sessionData.session) {
    if (!import.meta.env.DEV) throw new Error('Debes iniciar sesion')
    const sessions = getDemoLiveLegSessions()
    const updated = sessions.map((session) =>
      session.id === sessionId
        ? { ...session, trip_id: tripId, leg, status: 'ended', ended_at: endedAt, updated_at: endedAt }
        : session)
    saveDemoLiveLegSessions(updated)
    return updated.find((session) => session.id === sessionId) ?? null
  }

  const { data, error } = await supabase
    .from('trip_live_sessions')
    .update({
      status: 'ended',
      ended_at: endedAt,
      updated_at: endedAt,
    })
    .eq('id', sessionId)
    .eq('status', 'active')
    .select()
    .single()
  if (error) throw error
  return data
}

export async function purgeExpiredHistory() {
  const { data: sessionData, error: sessionError } = await supabase.auth.getSession()
  if (sessionError) throw sessionError
  if (!sessionData.session) {
    if (!import.meta.env.DEV) throw new Error('Debes iniciar sesion')
    const now = Date.now()
    saveDemoBookingCancellations(getDemoBookingCancellations()
      .filter((item) => new Date(item.retainedUntil).getTime() > now))
    saveDemoBookingResults(getDemoBookingResults()
      .filter((item) => new Date(item.retainedUntil).getTime() > now))
    saveDemoBookingResultCorrections(getDemoBookingResultCorrections()
      .filter((item) => new Date(item.retainedUntil).getTime() > now))
    saveDemoBookingNotifications(getDemoBookingNotifications()
      .filter((item) => new Date(item.retainedUntil).getTime() > now))
    return
  }
  throw new Error('La eliminación vencida debe ejecutarse por una tarea de administración')
}

// Comprueba que el proyecto responde y acepta la clave pública, sin depender de ninguna tabla.
export async function checkSupabaseConnection() {
  const response = await fetch(`${supabaseUrl}/auth/v1/settings`, {
    headers: { apikey: supabaseAnonKey },
  })
  if (!response.ok) throw new Error(`Supabase respondió ${response.status}`)
}

const demoOriginFavoritesKey = 'blaccent-demo-origin-favorites'

function getDemoOriginFavorites() {
  const favorites = JSON.parse(localStorage.getItem(demoOriginFavoritesKey) || '[]')
  if (!Array.isArray(favorites)) {
    throw new Error('Los favoritos locales no tienen un formato válido')
  }
  return favorites
}

function saveDemoOriginFavorites(favorites) {
  localStorage.setItem(demoOriginFavoritesKey, JSON.stringify(favorites))
  return favorites
}

async function getFavoritesSession() {
  const { data, error } = await supabase.auth.getSession()
  if (error) throw error
  if (data.session) return data.session
  if (import.meta.env.DEV) return null
  throw new Error('Debes iniciar sesión para gestionar tus ubicaciones favoritas')
}

export async function getOriginFavorites() {
  const session = await getFavoritesSession()
  if (!session) return getDemoOriginFavorites()

  const { data, error } = await supabase
    .from('origin_favorites')
    .select('id, label, address, lat, lng, created_at')
    .order('created_at', { ascending: true })
  if (error) throw error
  return data
}

export async function saveOriginFavorite({ label, address, lat, lng }) {
  const normalizedLabel = label?.trim()
  const normalizedAddress = address?.trim()
  if (!normalizedLabel) throw new Error('Indica un nombre para la ubicación favorita')
  if (!normalizedAddress) throw new Error('Indica una dirección para la ubicación favorita')
  if (normalizedLabel.length > 60) throw new Error('El nombre del favorito no puede superar 60 caracteres')
  if (normalizedAddress.length > 300) throw new Error('La dirección del favorito no puede superar 300 caracteres')
  if (!Number.isFinite(lat) || lat < -90 || lat > 90
    || !Number.isFinite(lng) || lng < -180 || lng > 180) {
    throw new Error('Selecciona una ubicación válida en el mapa')
  }

  const session = await getFavoritesSession()
  if (!session) {
    const favorites = getDemoOriginFavorites()
    const favorite = {
      id: `demo-favorite-${Date.now()}-${Math.random().toString(36).slice(2)}`,
      label: normalizedLabel,
      address: normalizedAddress,
      lat,
      lng,
      created_at: new Date().toISOString(),
    }
    saveDemoOriginFavorites([...favorites, favorite])
    return favorite
  }

  const { data, error } = await supabase
    .from('origin_favorites')
    .insert({
      label: normalizedLabel,
      address: normalizedAddress,
      lat,
      lng,
    })
    .select('id, label, address, lat, lng, created_at')
    .single()
  if (error) throw error
  return data
}

export async function renameOriginFavorite(id, label) {
  const normalizedLabel = label?.trim()
  if (!normalizedLabel) throw new Error('Indica un nombre para la ubicación favorita')
  if (normalizedLabel.length > 60) throw new Error('El nombre del favorito no puede superar 60 caracteres')
  if (!id) throw new Error('No se pudo identificar la ubicación favorita')

  const session = await getFavoritesSession()
  if (!session) {
    const favorites = getDemoOriginFavorites()
    const updated = favorites.map((favorite) =>
      favorite.id === id ? { ...favorite, label: normalizedLabel } : favorite)
    if (!favorites.some((favorite) => favorite.id === id)) {
      throw new Error('No se encontró la ubicación favorita')
    }
    saveDemoOriginFavorites(updated)
    return updated.find((favorite) => favorite.id === id)
  }

  const { data, error } = await supabase
    .from('origin_favorites')
    .update({ label: normalizedLabel })
    .eq('id', id)
    .select('id, label, address, lat, lng, created_at')
    .single()
  if (error) throw error
  return data
}

export async function deleteOriginFavorite(id) {
  if (!id) throw new Error('No se pudo identificar la ubicación favorita')

  const session = await getFavoritesSession()
  if (!session) {
    const favorites = getDemoOriginFavorites()
    const updated = favorites.filter((favorite) => favorite.id !== id)
    if (favorites.length === updated.length) throw new Error('No se encontró la ubicación favorita')
    saveDemoOriginFavorites(updated)
    return
  }

  const { error } = await supabase
    .from('origin_favorites')
    .delete()
    .eq('id', id)
  if (error) throw error
}
