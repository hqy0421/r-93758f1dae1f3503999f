import { summarizeReport } from '../measure/compare.mjs'

const historyLimit = 36
const historyStorage = 'dom-reconcile-press:history:1'

export const dispositions = Object.freeze({
  presented: '呈现完成',
  merged: '并入后稿',
  pending: '未采用'
})

function readHistory(storage) {
  try {
    const value = JSON.parse(storage.getItem(historyStorage) ?? '[]')
    if (!Array.isArray(value)) return []
    return value.filter(entry =>
      Number.isInteger(entry?.sequence) &&
      typeof entry.title === 'string' &&
      typeof entry.revision === 'string' &&
      (entry.summary === null || typeof entry.summary?.mode === 'string')
    ).map(entry => ({
      ...entry,
      disposition: typeof entry.disposition === 'string' ? entry.disposition : dispositions.presented,
      displayed: entry.displayed !== false,
      carriedInto: entry.carriedInto ?? null,
      streamGroup: entry.streamGroup ?? null
    })).slice(0, historyLimit)
  } catch {
    return []
  }
}

export class PressHistory {
  constructor(storage) {
    this.storage = storage
    this.entries = readHistory(storage)
    this.sequence = Math.max(0, ...this.entries.map(entry => entry.sequence))
    this.persistent = true
  }

  add(batch, report, channel) {
    const entry = {
      sequence: ++this.sequence,
      title: batch.title,
      revision: report.to,
      from: report.from,
      channel,
      disposition: dispositions.presented,
      role: '单稿',
      streamGroup: null,
      base: batch.base ?? null,
      carriedInto: null,
      displayed: true,
      summary: summarizeReport(report),
      visible: report.measurements.afterLayout.visible,
      time: new Date().toISOString()
    }
    this.entries = [entry, ...this.entries].slice(0, historyLimit)
    this.persist()
    return entry
  }

  // 一组连续来稿只让末稿上屏：链上试排记为“并入后稿”，定稿记为“呈现完成”。
  addStream(chain, report) {
    const finalId = chain[chain.length - 1].batch.id
    const group = 'stream:' + finalId
    const time = new Date().toISOString()
    const added = chain.map((item, index) => {
      const { batch, role, carriedInto } = item
      const displayed = carriedInto === null
      return {
        sequence: ++this.sequence,
        title: batch.title,
        revision: batch.id,
        from: displayed ? report.from : (batch.base ?? report.from),
        channel: '连续来稿',
        disposition: displayed ? dispositions.presented : dispositions.merged,
        role,
        streamGroup: group,
        base: batch.base ?? null,
        carriedInto,
        displayed,
        summary: displayed ? summarizeReport(report) : null,
        visible: displayed ? report.measurements.afterLayout.visible : null,
        time
      }
    })
    // 整组同时入列后再裁剪，避免承接链在历史上限处被拆开；列表为时间倒序。
    this.entries = [...added.reverse(), ...this.entries].slice(0, historyLimit)
    this.persist()
    return added
  }

  persist() {
    try {
      this.storage.setItem(historyStorage, JSON.stringify(this.entries))
      this.persistent = true
    } catch {
      this.persistent = false
    }
  }

  clear() {
    this.entries = []
    this.persist()
  }
}
