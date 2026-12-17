const allowed = new Set(['yes', 'designated', 'permissive', 'official', 'public'])
const walkable = new Set(['path', 'footway', 'pedestrian', 'steps', 'track', 'living_street',
  'residential', 'service', 'unclassified', 'tertiary', 'secondary', 'primary'])
const passable = new Set(['no', 'entrance', 'bollard', 'cycle_barrier', 'kissing_gate', 'stile', 'lift_gate', 'swing_gate', 'gate'])

export function accessible(tags, includePermit = false) {
  const access = tags.foot ?? tags.access
  if (access && !allowed.has(access) && !(includePermit && access === 'permit')) return false
  if (tags['access:conditional'] || tags['foot:conditional'] || tags.locked === 'yes') return false
  if (tags.barrier && !passable.has(tags.barrier)) return false
  return tags.ford !== 'yes' && tags.highway !== 'ford'
}

export function permissionDirections(tags) {
  let directions = (tags.foot ?? tags.access) === 'permit' ? 3 : 0
  if (tags['foot:forward'] === 'permit') directions |= 1
  if (tags['foot:backward'] === 'permit') directions |= 2
  return directions
}

export function walkableWay(
  tags,
  includePermit = false,
  includeDemandingHiking = false,
  includeAlpineHiking = false,
  includePoorVisibility = false,
) {
  const road = tags.highway
  const pedestrianAccess = allowed.has(tags.foot) || (includePermit && tags.foot === 'permit')
  if (!walkable.has(road) && !(['cycleway', 'bridleway'].includes(road) && pedestrianAccess)) return false
  if (!accessible(tags, includePermit) || tags.area === 'yes' || tags.motorroad === 'yes' || tags.construction) return false
  const difficultyAllowed = !tags.sac_scale ||
    ['hiking', 'mountain_hiking'].includes(tags.sac_scale) ||
    (includeDemandingHiking && tags.sac_scale === 'demanding_mountain_hiking') ||
    (includeAlpineHiking && tags.sac_scale === 'alpine_hiking')
  if (!difficultyAllowed) return false
  if (!includePoorVisibility && ['horrible', 'no'].includes(tags.trail_visibility)) return false
  if (tags.smoothness === 'impassable') return false
  return !tags.via_ferrata_scale && tags.highway !== 'via_ferrata'
}
