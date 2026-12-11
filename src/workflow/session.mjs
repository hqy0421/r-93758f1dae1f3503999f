import { prepareRevision, editionDelta } from '../manuscript/revision.mjs'
import { compareReports } from '../measure/compare.mjs'
import { SerialDesk } from './inbox.mjs'

export class PressSession {
  constructor({ opening, board, inbox, recorder, history, busy, onReport }) {
    this.opening = opening
    this.board = board
    this.inbox = inbox
    this.recorder = recorder
    this.history = history
    this.serial = new SerialDesk(busy)
    this.onReport = onReport
    this.current = opening
    this.latest = null
    this.comparison = null
    this.board.rebuild(opening)
  }

  reset() {
    if (this.serial.running) return false
    this.inbox.reset()
    this.current = this.opening
    this.latest = null
    this.comparison = null
    this.board.rebuild(this.opening)
    this.board.setFilter('all')
    this.board.frame.scrollTop = 0
    return true
  }

  apply(id, mode) {
    return this.serial.submit(async () => {
      const batch = this.inbox.get(id)
      if (!batch) throw new RangeError('来稿栏没有这份修订')
      return this.commit(batch, mode, '手动来稿')
    })
  }

  stream(mode) {
    return this.serial.submit(() => this.runStream(mode))
  }

  async runStream(mode) {
    const batches = this.inbox.stream()
    if (!batches.length) return []
    // 先在离屏状态下走完整条承接链：任一基版不符即整组拒收，板面保持原状。
    const stages = []
    let edition = this.current
    for (const batch of batches) {
      if (this.inbox.wasApplied(batch.id)) throw new RangeError('该修订已使用')
      edition = prepareRevision(edition, batch)
      stages.push({ batch, edition })
    }
    // 链上各稿的有效修订已累积进末稿，只让定稿真正上屏一次。
    const finalStage = stages[stages.length - 1]
    const report = await this.recorder.record(finalStage.edition, mode)
    const chain = stages.map((stage, index) => ({
      batch: stage.batch,
      role: index === stages.length - 1 ? '呈现' : '试排',
      carriedInto: index === stages.length - 1 ? null : finalStage.batch.id
    }))
    for (const { batch } of stages) this.inbox.applied(batch.id)
    this.finishStream(chain, finalStage.edition, report)
    return chain.map(item => ({
      id: item.batch.id,
      status: 'fulfilled',
      value: item.role === '呈现' ? report : null,
      role: item.role
    }))
  }

  async commit(batch, mode, channel) {
    if (this.inbox.wasApplied(batch.id)) throw new RangeError('该修订已使用')
    const target = prepareRevision(this.current, batch)
    const report = await this.recorder.record(target, mode)
    this.finish(batch, target, report, channel)
    return report
  }

  finish(batch, target, report, channel) {
    this.current = target
    this.latest = report
    this.inbox.applied(batch.id)
    report.editionDelta = editionDelta(report.beforeEdition, report.afterEdition)
    this.history.add(batch, report, channel)
    this.onReport(report)
  }

  finishStream(chain, target, report) {
    this.current = target
    this.latest = report
    report.editionDelta = editionDelta(report.beforeEdition, report.afterEdition)
    this.history.addStream(chain, report)
    this.onReport(report)
  }

  compare(id) {
    return this.serial.submit(async () => {
      const batch = this.inbox.get(id)
      if (!batch || this.inbox.wasApplied(id)) throw new RangeError('请选择一份未采用的修订')
      const target = prepareRevision(this.current, batch)
      const first = await this.recorder.record(target, 'incremental')
      const second = await this.recorder.record(target, 'rebuild')
      this.comparison = compareReports(first, second)
      this.finish(batch, target, second, '双策略对照')
      return this.comparison
    })
  }
}
