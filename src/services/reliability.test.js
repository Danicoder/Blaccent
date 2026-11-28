import { describe, expect, it } from 'vitest'
import { calculateReliabilityIndicator } from './reliability.js'

describe('indicador agregado de fiabilidad', () => {
  const now = new Date('2026-11-28T12:00:00Z')

  it('calcula completados, cancelaciones ordinarias y tardías', () => {
    const indicator = calculateReliabilityIndicator({
      now,
      cancellations: [
        { bookingId: 'ordinary', cancelledBy: 'passenger', classification: 'ordinary' },
        { bookingId: 'late', cancelledBy: 'passenger', classification: 'late' },
      ],
      results: [
        { bookingId: 'completed-1', result: 'completed' },
        { bookingId: 'completed-2', result: 'completed' },
        { bookingId: 'absence', result: 'absence' },
      ],
    })

    expect(indicator).toEqual({
      evaluableCount: 5,
      percentage: 70,
      enoughData: true,
    })
  })

  it('excluye cancelaciones del conductor y muestra insuficientes con menos de cinco', () => {
    const indicator = calculateReliabilityIndicator({
      now,
      cancellations: [
        { bookingId: 'driver', cancelledBy: 'driver', classification: null },
        { bookingId: 'ordinary', cancelledBy: 'passenger', classification: 'ordinary' },
      ],
      results: [
        { bookingId: 'completed', result: 'completed' },
      ],
    })

    expect(indicator).toEqual({
      evaluableCount: 2,
      percentage: null,
      enoughData: false,
    })
  })

  it('corrige una ausencia a completado para la fiabilidad', () => {
    const indicator = calculateReliabilityIndicator({
      now,
      results: [
        { bookingId: '1', result: 'completed' },
        { bookingId: '2', result: 'completed' },
        { bookingId: '3', result: 'completed' },
        { bookingId: '4', result: 'completed' },
        { bookingId: '5', result: 'absence' },
      ],
      corrections: [{ bookingId: '5', correctedAt: '2026-11-28T12:00:00Z' }],
    })

    expect(indicator.percentage).toBe(100)
  })
})
