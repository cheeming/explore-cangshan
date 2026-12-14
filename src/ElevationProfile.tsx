import { useEffect, useState, type PointerEvent, type KeyboardEvent } from 'react'
import type { ElevationStats, ProfilePoint } from './routing'

type Props = {
  profile: ProfilePoint[]
  stats: ElevationStats
  onSelect: (sample: ProfilePoint | null) => void
}

const chart = { left: 43, right: 352, top: 10, bottom: 112 }
const metres = (value: number) => `${Math.round(value).toLocaleString('en')} m`

export function ElevationProfile({ profile, stats, onSelect }: Props) {
  const [selected, setSelected] = useState<ProfilePoint | null>(null)
  useEffect(() => { setSelected(null); onSelect(null) }, [profile, onSelect])
  const elevations = profile.filter(sample => sample.elevation !== null)
  if (elevations.length < 2) return <p>Elevation profile unavailable for this route.</p>

  const distance = profile.at(-1)!.distance
  const range = Math.max(20, stats.max - stats.min)
  const low = stats.min - Math.max(5, range * 0.08)
  const high = stats.max + Math.max(5, range * 0.08)
  const x = (sample: ProfilePoint) => chart.left + (sample.distance / distance) * (chart.right - chart.left)
  const y = (sample: ProfilePoint) => chart.bottom - ((sample.elevation! - low) / (high - low)) * (chart.bottom - chart.top)
  let path = ''
  const paths: string[] = []
  for (const sample of profile) {
    if (sample.elevation === null) {
      if (path) paths.push(path)
      path = ''
      continue
    }
    path += `${path ? ' L' : 'M'}${x(sample).toFixed(2)},${y(sample).toFixed(2)}`
  }
  if (path) paths.push(path)

  function nearestAt(fraction: number) {
    const target = Math.max(0, Math.min(1, fraction)) * distance
    let nearest: ProfilePoint | null = null
    for (const sample of profile) {
      if (sample.elevation === null) continue
      if (!nearest || Math.abs(sample.distance - target) < Math.abs(nearest.distance - target)) nearest = sample
    }
    setSelected(nearest)
    onSelect(nearest)
    return nearest
  }

  function move(event: PointerEvent<SVGSVGElement>) {
    const bounds = event.currentTarget.getBoundingClientRect()
    const fraction = (event.clientX - bounds.left) / bounds.width
    nearestAt(fraction)
  }

  function keyDown(event: KeyboardEvent<SVGSVGElement>) {
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return
    event.preventDefault()
    const current = profile.findIndex(sample => sample === selected)
    const index = event.key === 'Home' ? 0 : event.key === 'End' ? profile.length - 1
      : Math.max(0, Math.min(profile.length - 1, (current < 0 ? 0 : current) + (event.key === 'ArrowRight' ? 1 : -1)))
    nearestAt(profile[index].distance / Math.max(1, distance))
  }

  const startX = chart.left
  const endX = chart.right
  const halfway = Math.round(distance / 2000) * 1000
  const midpoint = halfway > 0 && halfway < distance ? halfway : distance / 2
  const yAxisMid = Math.round((stats.min + stats.max) / 2)
  const grade = selected ? slopeAt(profile, selected) : null
  return <div className="elevation-chart">
    <svg viewBox="0 0 360 142" role="slider" tabIndex={0}
      aria-label="Route elevation profile. Use arrow keys to inspect the route."
      aria-valuemin={0} aria-valuemax={Math.round(distance)} aria-valuenow={Math.round(selected?.distance ?? 0)}
      aria-valuetext={selected
        ? `${(selected.distance / 1000).toFixed(1)} km, ${metres(selected.elevation!)}${grade === null ? '' : `, grade ${grade.toFixed(1)} percent`}`
        : 'Route elevation'}
      onPointerMove={move}
      onPointerDown={event => {
        event.currentTarget.setPointerCapture(event.pointerId)
        move(event)
      }}
      onPointerUp={event => event.currentTarget.releasePointerCapture(event.pointerId)}
      onPointerLeave={event => {
        if (event.pointerType !== 'touch') { setSelected(null); onSelect(null) }
      }}
      onKeyDown={keyDown}>
      <line x1={startX} x2={endX} y1={chart.bottom} y2={chart.bottom} className="elevation-axis" />
      <line x1={startX} x2={endX} y1={chart.top} y2={chart.top} className="elevation-gridline" />
      <line x1={startX} x2={endX} y1={(chart.top + chart.bottom) / 2} y2={(chart.top + chart.bottom) / 2} className="elevation-gridline" />
      <text x="0" y={chart.top + 4}>{metres(stats.max)}</text>
      <text x="0" y={(chart.top + chart.bottom) / 2 + 4}>{metres(yAxisMid)}</text>
      <text x="0" y={chart.bottom + 4}>{metres(stats.min)}</text>
      {paths.map((d, index) => <path key={index} d={d} className="elevation-line" />)}
      <text x={startX} y="136">0 km</text>
      <text x={chart.right} y="136" textAnchor="end">{(distance / 1000).toFixed(distance >= 10000 ? 0 : 1)} km</text>
      {midpoint > 0 && midpoint < distance && <text x={startX + (midpoint / distance) * (endX - startX)} y="136" textAnchor="middle">
        {(midpoint / 1000).toFixed(1)} km
      </text>}
      {selected && <g className="elevation-cursor">
        <line x1={x(selected)} x2={x(selected)} y1={chart.top} y2={chart.bottom} />
        <circle cx={x(selected)} cy={y(selected)} r="4" />
      </g>}
    </svg>
    <p className="elevation-tip">
      {selected
        ? `${(selected.distance / 1000).toFixed(2)} km · ${metres(selected.elevation!)}${grade === null ? '' : ` · ${grade >= 0 ? '+' : ''}${grade.toFixed(1)}% grade`}`
        : 'Drag or hover over the profile to inspect the route.'}
    </p>
  </div>
}

function slopeAt(profile: ProfilePoint[], selected: ProfilePoint) {
  const index = profile.indexOf(selected)
  const from = selected.elevation === null ? undefined : selected
  const next = profile.slice(index + 1).find(sample => sample.elevation !== null)
  const previous = profile.slice(0, index).reverse().find(sample => sample.elevation !== null)
  const to = next ?? previous
  if (!from || !to || from.distance === to.distance) return null
  return (to.elevation! - from.elevation!) / (to.distance - from.distance) * 100
}
