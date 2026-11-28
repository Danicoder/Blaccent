import { describe, expect, it } from 'vitest'
import { classifyPassengerCancellation } from './cancellations.js'

describe('clasificación de cancelaciones', () => {
  const now = new Date('2026-11-28T06:00:00')

  it('clasifica como ordinaria con al menos dos horas', () => {
    expect(classifyPassengerCancellation({
      travelDate: '2026-11-28',
      departureTime: '08:00',
      leg: 'outbound',
      now,
    })).toBe('ordinary')
  })

  it('clasifica como tardía con menos de dos horas', () => {
    expect(classifyPassengerCancellation({
      travelDate: '2026-11-28',
      departureTime: '07:59',
      leg: 'outbound',
      now,
    })).toBe('late')
  })

  it('usa la hora de vuelta para cancelaciones de vuelta', () => {
    expect(classifyPassengerCancellation({
      travelDate: '2026-11-28',
      departureTime: '08:00',
      returnTime: '12:00',
      leg: 'return',
      now,
    })).toBe('ordinary')
  })
})
