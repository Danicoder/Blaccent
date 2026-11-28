import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest'
import {
  checkSupabaseConnection,
  deleteOriginFavorite,
  acceptEstimate,
  withdrawEstimate,
  requestTripSeat,
  getBookingRequests,
  getMyBookings,
  getPassengerNotices,
  respondToBooking,
  cancelPassengerBooking,
  cancelBookingByDriver,
  closeBookingLeg,
  undoBookingAbsence,
  getBookingResults,
  getReliabilityIndicator,
  getDetailedHistory,
  getLiveLegSessions,
  startLiveLeg,
  updateLiveLegLocation,
  endLiveLeg,
  getOriginFavorites,
  getPublishedTrips,
  isAllowedAccentureEmail,
  renameOriginFavorite,
  publishTrip,
  saveOriginFavorite,
  searchTrips,
  signInWithOtp,
} from './supabase.js'

let localTrips

beforeEach(() => {
  localTrips = new Map()
  vi.stubGlobal('localStorage', {
    getItem: vi.fn((key) => localTrips.get(key) ?? null),
    setItem: vi.fn((key, value) => localTrips.set(key, value)),
    clear: vi.fn(() => localTrips.clear()),
  })
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
  vi.useRealTimers()
})

describe('checkSupabaseConnection', () => {
  it('resuelve cuando Supabase responde 200', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, status: 200 }))

    await expect(checkSupabaseConnection()).resolves.toBeUndefined()
  })

  it('rechaza con error cuando Supabase responde 401', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false, status: 401 }))

    await expect(checkSupabaseConnection()).rejects.toThrow('401')
  })
})

describe('Accenture Magic Link', () => {
  it('accepta únicamente direcciones del dominio configurado', () => {
    expect(isAllowedAccentureEmail('empleado@accenture.com')).toBe(true)
    expect(isAllowedAccentureEmail('empleado@gmail.com')).toBe(false)
  })

  it('rechaza el acceso por OTP antes de llamar a Supabase', async () => {
    await expect(signInWithOtp('empleado@gmail.com')).rejects.toThrow('@accenture.com')
  })
})

describe('viajes locales sin autenticacion', () => {
  it('permite publicar, listar y buscar viajes solo en modo desarrollo', async () => {
    vi.stubEnv('DEV', true)
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-11-27T10:00:00Z'))
    const newTrip = await publishTrip({
      origin: 'San Vicente',
      travelDate: '2026-11-28',
      departureTime: '08:00',
      returnTime: '17:00',
      mode: 'both',
      seats: 2,
      parking: 'panoramis',
    })
    vi.setSystemTime(new Date('2026-11-27T10:00:00Z'))
    const newerTrip = await publishTrip({
      origin: 'Alicante',
      travelDate: '2026-11-29',
      departureTime: '09:00',
      mode: 'outbound',
      seats: 1,
      parking: 'free',
    })
    localTrips.set('blaccent-demo-trips', JSON.stringify([
      { id: 'legacy-trip', origin: 'Legacy', travel_date: '2026-11-20' },
      ...JSON.parse(localTrips.get('blaccent-demo-trips')),
    ]))

    expect(newTrip.destination).toBe('Panoramis')
    expect(newTrip.outbound_seats).toBe(2)
    expect(newTrip.return_seats).toBe(2)
    await expect(getPublishedTrips()).resolves.toEqual([newerTrip, newTrip, expect.objectContaining({ id: 'legacy-trip' })])
    await expect(searchTrips({ origin: 'Vicente', travelDate: '2026-11-28' }))
      .resolves.toEqual([newTrip])
    await expect(searchTrips({ origin: 'Alicante', travelDate: '2026-11-28' }))
      .resolves.toEqual([])
  })

  it('guarda y retira una instantánea local de estimaciones', async () => {
    vi.stubEnv('DEV', true)
    const snapshot = {
      tripId: 'demo-trip',
      leg: 'outbound',
      parkingAccepted: true,
      parkingOption: 'panoramis',
      fareCents: 200,
      vehicleParkingCents: 200,
      parkingCents: 200,
      participationCount: 1,
      parkingPerParticipationCents: 200,
      totalCents: 400,
    }

    await expect(acceptEstimate({
      tripId: 'demo-trip',
      leg: 'outbound',
      snapshot,
    })).resolves.toEqual(expect.objectContaining({
      status: 'accepted',
      snapshot,
    }))

    await expect(withdrawEstimate({
      tripId: 'demo-trip',
      leg: 'outbound',
    })).resolves.toBeNull()

    expect(localTrips.get('blaccent-demo-estimate-acceptances')).toBe('[]')
  })

  it('crea solicitudes por tramo y permite confirmar o rechazar', async () => {
    vi.stubEnv('DEV', true)
    const snapshot = {
      tripId: 'demo-trip',
      leg: 'both',
      fareCents: 600,
      parkingCents: 400,
      totalCents: 1000,
      participationCount: 2,
      parkingPerParticipationCents: 200,
    }

    await expect(requestTripSeat({
      tripId: 'demo-trip',
      leg: 'both',
      snapshot,
    })).resolves.toHaveLength(2)

    const requests = await getBookingRequests()
    expect(requests.map((request) => request.leg).sort()).toEqual(['outbound', 'return'])

    const responded = await respondToBooking({
      bookingId: requests[0].id,
      status: 'confirmed',
    })
    expect(responded.status).toBe('confirmed')

    const rejected = await respondToBooking({
      bookingId: requests[1].id,
      status: 'rejected',
    })
    expect(rejected.status).toBe('rejected')
  })

  it('cancela una reserva local como ordinaria o tardía', async () => {
    vi.stubEnv('DEV', true)
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-11-28T06:00:00'))
    const trip = await publishTrip({
      origin: 'Alicante',
      travelDate: '2026-11-28',
      departureTime: '08:00',
      returnTime: '17:00',
      mode: 'both',
      seats: 2,
      parking: 'free',
    })
    const [booking] = await requestTripSeat({
      tripId: trip.id,
      leg: 'outbound',
      snapshot: {
        fareCents: 100,
        parkingCents: 0,
        totalCents: 100,
      },
    })

    await expect(cancelPassengerBooking({
      bookingId: booking.id,
      now: new Date('2026-11-28T06:00:00'),
    })).resolves.toEqual(expect.objectContaining({
      status: 'cancelled_by_passenger',
    }))

    const cancellations = JSON.parse(localTrips.get('blaccent-demo-booking-cancellations'))
    expect(cancellations[0]).toEqual(expect.objectContaining({
      leg: 'outbound',
      cancelledBy: 'passenger',
      classification: 'ordinary',
    }))
  })

  it('clasifica completado o ausencia y permite deshacer la ausencia', async () => {
    vi.stubEnv('DEV', true)
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-11-28T06:00:00'))
    const trip = await publishTrip({
      origin: 'Alicante',
      travelDate: '2026-11-28',
      departureTime: '08:00',
      mode: 'outbound',
      seats: 2,
      parking: 'free',
    })
    const [booking] = await requestTripSeat({
      tripId: trip.id,
      leg: 'outbound',
      snapshot: { fareCents: 100, parkingCents: 0, totalCents: 100 },
    })
    const bookings = JSON.parse(localTrips.get('blaccent-demo-bookings'))
    localTrips.set('blaccent-demo-bookings', JSON.stringify(
      bookings.map((item) => item.id === booking.id
        ? { ...item, status: 'confirmed' }
        : item),
    ))

    await expect(closeBookingLeg({
      bookingId: booking.id,
      result: 'absence',
      now: new Date('2026-11-28T06:00:00'),
    })).resolves.toEqual(expect.objectContaining({ result: 'absence' }))

    await vi.advanceTimersByTimeAsync(5 * 60 * 1000)
    await expect(undoBookingAbsence({
      bookingId: booking.id,
      now: new Date('2026-11-28T06:05:00'),
    })).resolves.toEqual(expect.objectContaining({ result: 'completed' }))

    await expect(getBookingResults()).resolves.toEqual([
      expect.objectContaining({ result: 'completed' }),
    ])
  })

  it('devuelve el indicador agregado solo con al menos cinco reservas evaluables', async () => {
    vi.stubEnv('DEV', true)
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-11-28T06:00:00'))
    localTrips.set('blaccent-demo-booking-cancellations', JSON.stringify([
      { bookingId: '1', passengerId: 'demo-passenger', cancelledBy: 'passenger', classification: 'ordinary', occurredAt: '2026-11-28T05:00:00.000Z' },
      { bookingId: '2', passengerId: 'demo-passenger', cancelledBy: 'passenger', classification: 'late', occurredAt: '2026-11-28T05:00:00.000Z' },
      { bookingId: '6', passengerId: 'demo-passenger', cancelledBy: 'driver', classification: null, occurredAt: '2026-11-28T05:00:00.000Z' },
    ]))
    localTrips.set('blaccent-demo-booking-results', JSON.stringify([
      { bookingId: '3', passengerId: 'demo-passenger', result: 'completed', recordedAt: '2026-11-28T05:00:00.000Z' },
      { bookingId: '4', passengerId: 'demo-passenger', result: 'completed', recordedAt: '2026-11-28T05:00:00.000Z' },
      { bookingId: '5', passengerId: 'demo-passenger', result: 'absence', recordedAt: '2026-11-28T05:00:00.000Z' },
    ]))
    localTrips.set('blaccent-demo-booking-result-corrections', '[]')

    await expect(getReliabilityIndicator({ targetUserId: 'demo-passenger' })).resolves.toEqual({
      evaluableCount: 5,
      percentage: 70,
      enoughData: true,
    })
  })

  it('consulta historial privado filtrando eventos vencidos', async () => {
    vi.stubEnv('DEV', true)
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-11-28T06:00:00'))
    localTrips.set('blaccent-demo-booking-cancellations', JSON.stringify([
      {
        id: 'active-cancel',
        cancelledBy: 'passenger',
        classification: 'ordinary',
        leg: 'outbound',
        occurredAt: '2026-11-28T05:00:00.000Z',
        retainedUntil: '2027-05-28T06:00:00.000Z',
      },
      {
        id: 'expired-cancel',
        cancelledBy: 'passenger',
        classification: 'late',
        leg: 'return',
        occurredAt: '2025-11-28T05:00:00.000Z',
        retainedUntil: '2026-01-01T00:00:00.000Z',
      },
    ]))
    localTrips.set('blaccent-demo-booking-results', '[]')
    localTrips.set('blaccent-demo-booking-result-corrections', '[]')

    await expect(getDetailedHistory()).resolves.toEqual(expect.objectContaining({
      mode: 'owner',
      cancellations: [
        expect.objectContaining({ id: 'active-cancel' }),
      ],
    }))
  })

  it('notifica al pasajero cuando el conductor cancela el tramo', async () => {
    vi.stubEnv('DEV', true)
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-11-28T06:00:00'))
    const trip = await publishTrip({
      origin: 'Alicante',
      travelDate: '2026-11-28',
      departureTime: '08:00',
      mode: 'outbound',
      seats: 2,
      parking: 'free',
    })
    const [booking] = await requestTripSeat({
      tripId: trip.id,
      leg: 'outbound',
      snapshot: { fareCents: 100, parkingCents: 0, totalCents: 100 },
    })

    await expect(cancelBookingByDriver({
      bookingId: booking.id,
      now: new Date('2026-11-28T06:00:00'),
    })).resolves.toEqual(expect.objectContaining({
      status: 'cancelled_by_driver',
    }))

    await expect(getPassengerNotices()).resolves.toEqual([
      expect.objectContaining({
        kind: 'cancelled_by_driver',
        message: expect.stringContaining('no afecta a tu fiabilidad'),
      }),
    ])
  })

  it('permite gestionar favoritos de origen en el modo demo local', async () => {
    vi.stubEnv('DEV', true)
    const favorite = await saveOriginFavorite({
      label: 'Casa',
      address: 'San Vicente',
      lat: 38.3,
      lng: -0.4,
    })

    await expect(getOriginFavorites()).resolves.toEqual([favorite])
    await expect(renameOriginFavorite(favorite.id, 'Casa nueva'))
      .resolves.toEqual({ ...favorite, label: 'Casa nueva' })
    await expect(getOriginFavorites()).resolves.toEqual([
      { ...favorite, label: 'Casa nueva' },
    ])
    await expect(deleteOriginFavorite(favorite.id)).resolves.toBeUndefined()
    await expect(getOriginFavorites()).resolves.toEqual([])
  })

  it('valida los datos de favoritos antes de guardarlos', async () => {
    vi.stubEnv('DEV', true)

    await expect(saveOriginFavorite({
      label: ' ',
      address: 'San Vicente',
      lat: 38.3,
      lng: -0.4,
    })).rejects.toThrow('nombre')
    await expect(saveOriginFavorite({
      label: 'Casa',
      address: 'San Vicente',
      lat: 100,
      lng: -0.4,
    })).rejects.toThrow('ubicación válida')
  })

  it('inicia, actualiza y finaliza una sesión de ubicación por tramo', async () => {
    vi.stubEnv('DEV', true)

    const session = await startLiveLeg({
      tripId: 'demo-trip',
      leg: 'outbound',
    })
    expect(session.status).toBe('active')

    await expect(updateLiveLegLocation({
      sessionId: session.id,
      tripId: 'demo-trip',
      leg: 'outbound',
      latitude: 38.345,
      longitude: -0.483,
      accuracy: 12,
      heading: 90,
      speed: 8,
    })).resolves.toEqual(expect.objectContaining({
      status: 'active',
      current_lat: 38.345,
      current_lng: -0.483,
    }))

    await expect(getLiveLegSessions({ tripIds: ['demo-trip'] })).resolves.toEqual([
      expect.objectContaining({
        id: session.id,
        status: 'active',
      }),
    ])

    await expect(endLiveLeg({
      sessionId: session.id,
      tripId: 'demo-trip',
      leg: 'outbound',
    })).resolves.toEqual(expect.objectContaining({
      status: 'ended',
      ended_at: expect.any(String),
    }))
  })

  it('mantiene el requisito de sesion fuera del modo desarrollo', async () => {
    vi.stubEnv('DEV', false)

    await expect(getPublishedTrips()).rejects.toThrow('Debes iniciar sesion')
    await expect(publishTrip({
      origin: 'San Vicente',
      travelDate: '2026-11-28',
      departureTime: '08:00',
      mode: 'outbound',
      seats: 2,
      parking: 'free',
    })).rejects.toThrow('Debes iniciar sesion')
  })
})
