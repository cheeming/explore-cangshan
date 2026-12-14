const allowed = new Set(['yes', 'designated', 'permissive', 'official', 'public'])
const walkable = new Set(['path', 'footway', 'pedestrian', 'steps', 'track', 'living_street',
  'residential', 'service', 'unclassified', 'tertiary', 'secondary', 'primary'])
const passable = new Set(['no', 'entrance', 'bollard', 'cycle_barrier', 'kissing_gate', 'stile', 'lift_gate', 'swing_gate', 'gate'])

export function accessible(tags) {
  const access = tags.foot ?? tags.access
  if (access && !allowed.has(access)) return false
  if (tags['access:conditional'] || tags['foot:conditional'] || tags.locked === 'yes') return false
  if (tags.barrier && !passable.has(tags.barrier)) return false
  return tags.ford !== 'yes' && tags.highway !== 'ford'
}

export function walkableWay(tags) {
  const road = tags.highway
  if (!walkable.has(road) && !(['cycleway', 'bridleway'].includes(road) && allowed.has(tags.foot))) return false
  if (!accessible(tags) || tags.area === 'yes' || tags.motorroad === 'yes' || tags.construction) return false
  if (tags.sac_scale && !['hiking', 'mountain_hiking'].includes(tags.sac_scale)) return false
  if (['horrible', 'no'].includes(tags.trail_visibility) || tags.smoothness === 'impassable') return false
  return !tags.via_ferrata_scale && tags.highway !== 'via_ferrata'
}
