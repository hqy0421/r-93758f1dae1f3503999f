import assert from 'node:assert/strict'
import test from 'node:test'
import { baseEdition, rapidRevisions, revisions } from '../samples/tidal.mjs'
import { findCard, printText, readEdition } from '../src/manuscript/edition.mjs'
import { editionDelta, prepareRevision } from '../src/manuscript/revision.mjs'
import { reviewRoutes, transcription } from '../src/delivery/documents.mjs'
import { archiveRecord } from '../src/delivery/archive.mjs'
import { readerDifferences } from '../src/reader/controls.mjs'
import { compareReports } from '../src/measure/compare.mjs'
import { RevisionInbox } from '../src/workflow/inbox.mjs'
import { PressHistory, dispositions } from '../src/workflow/history.mjs'
import { PressSession } from '../src/workflow/session.mjs'

const opening = readEdition(baseEdition)
const byId = Object.fromEntries(revisions.map(batch => [batch.id, batch]))

test('opening manuscript validates and normalizes the intended set of lanes and tables', () => {
  assert.equal(opening.lanes.length, 3)
  assert.equal(opening.lanes.flatMap(lane => lane.cards).length, 12)
  assert.equal(findCard(opening, 'stations').card.table.rows.length, 5)
  assert.match(printText(findCard(opening, 'coordinates').card), /三号标尺/)
})

test('all independent incoming revisions can be prepared against the opening draft', () => {
  for (const batch of revisions) {
    const next = prepareRevision(opening, batch)
    assert.equal(next.revision, batch.id)
    assert.equal(next.id, opening.id)
  }
  assert.equal(opening.revision, 'opening')
  assert.equal(findCard(opening, 'mud-mark').lane.id, 'foreshore')
})

test('a chained receipt must have the indicated base', () => {
  assert.throws(() => prepareRevision(opening, rapidRevisions[1]), /基版/)
  const trial = prepareRevision(opening, rapidRevisions[0])
  const release = prepareRevision(trial, rapidRevisions[1])
  assert.equal(release.revision, 'copy-release')
  assert.equal(findCard(release, 'coordinates').card.tone, 'brass')
})

test('transfers, additions and removals are represented in the logical change inventory', () => {
  const moved = prepareRevision(opening, byId['move-plate'])
  const transfer = editionDelta(opening, moved).find(change => change.kind === 'transferred')
  assert.deepEqual([transfer.id, transfer.from, transfer.to], ['mud-mark', 'foreshore', 'crossings'])
  const swapped = prepareRevision(opening, byId['swap-plate'])
  const change = editionDelta(opening, swapped)
  assert.ok(change.some(value => value.kind === 'removed' && value.id === 'mud-mark'))
  assert.ok(change.some(value => value.kind === 'added' && value.id === 'sand-glint'))
})

test('revisions reject invalid order and duplicate manuscript identity', () => {
  const invalid = structuredClone(byId['lane-order'])
  invalid.ops[0].order[0] = invalid.ops[0].order[1]
  assert.throws(() => prepareRevision(opening, invalid), /重复/)
  const duplicate = structuredClone(opening)
  duplicate.lanes[1].cards[0].id = duplicate.lanes[0].cards[0].id
  assert.throws(() => readEdition(duplicate), /卡片 重复/)
})

test('review routing groups records and transcription emits quoted tabular cells', () => {
  const entries = [
    { id: 'first', title: '首件', lane: 'lane', laneTitle: '栏目', slot: 2, filedAt: 'opening' },
    { id: 'second', title: '次件', lane: 'lane', laneTitle: '栏目', slot: 4, filedAt: 'opening' }
  ]
  assert.deepEqual(reviewRoutes({ review: new Map(entries.map(item => [item.id, item])) })[0]
    .items.map(item => item.position), [3, 5])
  const draft = structuredClone(opening)
  findCard(draft, 'stations').card.table.rows[0].cells.note = '逗号,引号"'
  const extract = transcription(draft, 'stations')
  assert.equal(extract.rows[0][0], '站位')
  assert.match(extract.csv, /"逗号,引号"""/)
})

test('reader state differences separate native focus, note and table losses', () => {
  const before = {
    position: { card: 'stations', top: 30 },
    controls: { stations: { note: 'draft', read: false, rows: ['pier'], tableLeft: 90 } },
    focus: { id: 'stations', field: 'note', start: 0, end: 3 },
    selection: null
  }
  const after = structuredClone(before)
  after.controls.stations.note = ''
  after.controls.stations.tableLeft = 0
  after.focus.end = 0
  assert.deepEqual(readerDifferences(before, after), {
    draftLosses: ['stations'], readLosses: [], tableLosses: ['stations'], focusLost: true,
    selectionLost: false, anchorChanged: false, scrollDelta: 0
  })
})

test('comparison measures direct mutations and uses immediate write time as a tie-breaker', () => {
  const report = (mode, cost, writeMs) => ({
    mode,
    measurements: { mutations: { added: cost, removed: 0, attributes: 0, text: 0 }, writeMs }
  })
  assert.equal(compareReports(report('incremental', 2, 3), report('rebuild', 6, 1)).mode, 'incremental')
  assert.equal(compareReports(report('incremental', 2, 3), report('rebuild', 2, 1)).mode, 'rebuild')
})

function memoryStorage() {
  const map = new Map()
  return {
    getItem: key => (map.has(key) ? map.get(key) : null),
    setItem: (key, value) => map.set(key, String(value))
  }
}

function fakeBoard(opening) {
  return {
    edition: opening,
    frame: { scrollTop: 0 },
    rebuildCalls: [],
    updateCalls: [],
    rebuild(edition) {
      this.edition = edition
      this.rebuildCalls.push(edition.revision)
    },
    update(edition) {
      this.edition = edition
      this.updateCalls.push(edition.revision)
    },
    setFilter() {}
  }
}

function fakeRecorder(board) {
  return {
    renders: 0,
    async record(target, mode) {
      this.renders += 1
      const beforeEdition = board.edition
      board.update(target, mode)
      return {
        mode,
        from: beforeEdition.revision,
        to: target.revision,
        beforeEdition,
        afterEdition: target,
        measurements: {
          mutations: { added: 2, removed: 1, attributes: 0, text: 0, records: 3 },
          marks: [{}, {}, {}],
          writeMs: 1,
          firstMs: 2,
          observedMs: 3,
          beforeLayout: { visible: 12 },
          afterLayout: { visible: 12 },
          movement: { extentDelta: 0, largestShift: 0 }
        },
        continuity: {
          before: {},
          after: {},
          changes: {
            draftLosses: [], readLosses: [], tableLosses: [],
            focusLost: false, selectionLost: false, anchorChanged: false, scrollDelta: 0
          }
        }
      }
    }
  }
}

function newSession() {
  const opening = readEdition(baseEdition)
  const board = fakeBoard(opening)
  const inbox = new RevisionInbox(revisions, rapidRevisions)
  const history = new PressHistory(memoryStorage())
  const recorder = fakeRecorder(board)
  const session = new PressSession({
    opening, board, inbox, recorder, history,
    busy: () => {}, onReport: () => {}
  })
  return { opening, board, inbox, history, recorder, session }
}

test('a consecutive stream renders only the final release and keeps every revision in the chain', async () => {
  const { board, inbox, history, recorder, session } = newSession()

  const results = await session.stream('incremental')
  assert.deepEqual(results.map(item => [item.id, item.role]), [
    ['copy-trial', '试排'],
    ['copy-release', '呈现']
  ])

  // 板面只写入一次，且直接是定稿；试排从未单独上屏。
  assert.equal(recorder.renders, 1)
  const writes = [...board.rebuildCalls, ...board.updateCalls].filter(id => id !== 'opening')
  assert.deepEqual(writes, ['copy-release'])
  assert.equal(board.edition.revision, 'copy-release')
  assert.ok(inbox.wasApplied('copy-trial'))
  assert.ok(inbox.wasApplied('copy-release'))

  const tideWindow = findCard(board.edition, 'tide-window').card
  assert.equal(tideWindow.title, '清晨潮窗 · 定稿')
  // 定稿包含本组两份来稿的有效修订（试排的 tone 与定稿的题注）。
  assert.equal(tideWindow.tone, 'indigo')
  assert.equal(findCard(board.edition, 'coordinates').card.tone, 'brass')

  const [release, trial] = history.entries
  assert.equal(release.disposition, dispositions.presented)
  assert.equal(release.displayed, true)
  assert.equal(release.carriedInto, null)
  assert.equal(release.revision, 'copy-release')
  assert.equal(trial.disposition, dispositions.merged)
  assert.equal(trial.displayed, false)
  assert.equal(trial.carriedInto, 'copy-release')
  assert.equal(trial.revision, 'copy-trial')
  assert.equal(trial.summary, null)
  assert.equal(trial.streamGroup, release.streamGroup)
  assert.equal(trial.from, 'opening')
})

test('a stream whose base chain is broken rejects the whole group without touching the board', async () => {
  const { board, history, recorder, session } = newSession()
  const broken = [
    { id: 'copy-release', title: '题注定版', base: 'copy-trial',
      ops: rapidRevisions[1].ops }
  ]
  session.inbox.rapid = broken
  session.inbox.byId = new Map(broken.map(item => [item.id, item]))

  await assert.rejects(() => session.stream('incremental'), /基版/)
  assert.equal(recorder.renders, 0)
  assert.deepEqual(board.updateCalls, [])
  assert.deepEqual(board.rebuildCalls, ['opening'])
  assert.equal(board.edition.revision, 'opening')
  assert.equal(history.entries.length, 0)
})

test('the archive separates presented, merged and never-adopted manuscripts with chain links', async () => {
  const { inbox, history, session } = newSession()
  await session.stream('incremental')

  const archive = archiveRecord(history, inbox)
  assert.equal(archive.format, 'press-archive-1')
  const byId = Object.fromEntries(archive.manuscripts.map(item => [item.id, item]))

  const trial = byId['copy-trial']
  assert.equal(trial.disposition, dispositions.merged)
  assert.equal(trial.displayed, false)
  assert.equal(trial.carriedInto, 'copy-release')
  assert.equal(trial.base, 'opening')

  const release = byId['copy-release']
  assert.equal(release.disposition, dispositions.presented)
  assert.equal(release.displayed, true)
  assert.equal(release.base, 'copy-trial')

  const untouched = byId['two-pass']
  assert.equal(untouched.disposition, dispositions.pending)
  assert.equal(untouched.displayed, false)
  assert.equal(untouched.carriedInto, null)

  assert.ok(archive.presentations.some(entry => entry.revision === 'copy-trial'))
})

