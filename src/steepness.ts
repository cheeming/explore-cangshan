import type { ProfilePoint } from './routing'

export const steepnessBands = [
  { level: 'gentle', label: 'Gentle', range: '0–5%' },
  { level: 'moderate', label: 'Moderate', range: '5–10%' },
  { level: 'steep', label: 'Steep', range: '10–20%' },
  { level: 'very-steep', label: 'Very steep', range: '20–30%' },
  { level: 'extreme', label: 'Extreme', range: '30%+' },
] as const

export type SteepnessLevel = typeof steepnessBands[number]['level'] | 'unknown'
export type SteepnessSegment = { level: SteepnessLevel; points: ProfilePoint[] }

const gradeSmoothingRadius = 150

export const steepnessColors: Record<SteepnessLevel, string> = {
  gentle: '#2e8b57',
  moderate: '#c49200',
  steep: '#e47722',
  'very-steep': '#d74736',
  extreme: '#7651a1',
  unknown: '#687780',
}

export function classifySteepness(grade: number | null): SteepnessLevel {
  if (grade === null || !Number.isFinite(grade)) return 'unknown'
  const slope = Math.abs(grade)
  if (slope <= 5) return 'gentle'
  if (slope <= 10) return 'moderate'
  if (slope <= 20) return 'steep'
  if (slope <= 30) return 'very-steep'
  return 'extreme'
}

/** Estimate signed local grade with a 300 m linear-regression window. */
export function smoothedGradeAt(profile: ProfilePoint[], distance: number): number | null {
  if (profile.length < 2) return null

  let low = 0, high = profile.length
  while (low < high) {
    const middle = (low + high) >>> 1
    if (profile[middle].distance < distance) low = middle + 1
    else high = middle
  }
  const right = Math.min(low, profile.length - 1)
  const left = Math.max(0, right - 1)
  const center = Math.abs(profile[left].distance - distance) <= Math.abs(profile[right].distance - distance)
    ? left : right
  if (profile[center].elevation === null) return null

  const samples = [profile[center]]
  for (const direction of [-1, 1]) {
    for (let index = center + direction; index >= 0 && index < profile.length; index += direction) {
      const sample = profile[index]
      if (sample.elevation === null) break
      if (Math.abs(sample.distance - distance) > gradeSmoothingRadius) break
      samples.push(sample)
    }
  }

  // Sparse mapped profiles still get a useful estimate from the closest
  // neighboring point in the same continuous elevation-data section.
  if (samples.length < 2) {
    for (const direction of [-1, 1]) {
      for (let index = center + direction; index >= 0 && index < profile.length; index += direction) {
        if (profile[index].elevation !== null) {
          samples.push(profile[index])
          break
        }
        break
      }
    }
  }
  if (samples.length < 2) return null

  const meanDistance = samples.reduce((sum, sample) => sum + sample.distance, 0) / samples.length
  const meanElevation = samples.reduce((sum, sample) => sum + sample.elevation!, 0) / samples.length
  let covariance = 0, variance = 0
  for (const sample of samples) {
    const offset = sample.distance - meanDistance
    covariance += offset * (sample.elevation! - meanElevation)
    variance += offset * offset
  }
  return variance > 0 ? covariance / variance * 100 : null
}

export function steepnessSegments(
  profile: ProfilePoint[],
  includeUnknownElevationGaps = false,
): SteepnessSegment[] {
  const segments: SteepnessSegment[] = []
  let current: SteepnessSegment | null = null

  function append(level: SteepnessLevel, from: ProfilePoint, to: ProfilePoint) {
    const last = current?.points.at(-1)
    if (current && current.level === level && last &&
      last.point[0] === from.point[0] && last.point[1] === from.point[1]) {
      current.points.push(to)
    } else {
      current = { level, points: [from, to] }
      segments.push(current)
    }
  }

  for (let index = 1; index < profile.length; index++) {
    const from = profile[index - 1], to = profile[index]
    if (to.distance <= from.distance) {
      current = null
      continue
    }
    if (from.elevation === null || to.elevation === null) {
      if (includeUnknownElevationGaps) append('unknown', from, to)
      else current = null
      continue
    }
    const midpoint = (from.distance + to.distance) / 2
    append(classifySteepness(smoothedGradeAt(profile, midpoint)), from, to)
  }
  return segments
}
