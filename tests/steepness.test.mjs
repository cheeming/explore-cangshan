import assert from 'node:assert/strict'
import test from 'node:test'
import {
  classifySteepness, smoothedGradeAt, steepnessSegments,
} from '../src/steepness.ts'

const profile = (samples) => samples.map(([distance, elevation], index) => ({
  point: [100 + index * 0.0001, 25],
  distance,
  elevation,
}))

test('classifies steepness by absolute grade, including downhill slopes', () => {
  assert.equal(classifySteepness(5), 'gentle')
  assert.equal(classifySteepness(-5), 'gentle')
  assert.equal(classifySteepness(5.1), 'moderate')
  assert.equal(classifySteepness(-10), 'moderate')
  assert.equal(classifySteepness(10.1), 'steep')
  assert.equal(classifySteepness(20.1), 'very-steep')
  assert.equal(classifySteepness(-30), 'very-steep')
  assert.equal(classifySteepness(30.1), 'extreme')
  assert.equal(classifySteepness(null), 'unknown')
})

test('smooths local grade over nearby profile samples and falls back for sparse routes', () => {
  const samples = profile([[0, 0], [20, 2], [40, 10], [60, 6], [80, 8]])
  assert.equal(smoothedGradeAt(samples, 40), 10)
  assert.equal(smoothedGradeAt(profile([[0, 100], [100, 120]]), 50), 20)
  assert.equal(smoothedGradeAt(profile([[0, null], [30, null]]), 15), null)
})

test('groups consecutive route profile segments by their smoothed steepness', () => {
  const sections = steepnessSegments(profile([
    [0, 100], [200, 108], [400, 128], [600, 168],
  ]))
  assert.deepEqual(sections.map(({ level }) => level), ['gentle', 'moderate', 'steep'])
  assert.deepEqual(sections.map(({ points }) => points.length), [2, 2, 2])
})

test('does not draw across gaps in elevation coverage', () => {
  const samples = profile([
    [0, 100], [30, 104], [60, null], [90, 120], [120, 124],
  ])
  const sections = steepnessSegments(samples)
  assert.equal(sections.length, 2)
  assert.equal(sections[0].points.length, 2)
  assert.equal(sections[1].points.length, 2)

  const mapSections = steepnessSegments(samples, true)
  assert.deepEqual(mapSections.map(({ level }) => level), ['steep', 'unknown', 'steep'])
  assert.equal(mapSections[1].points.length, 3)
})
