import { dispositions } from '../workflow/history.mjs'

// 复校卷宗：呈现记录给出真正上屏与并入后稿的承接链，
// 来稿清单补齐尚未采用的稿件，三类处置在此处闭合。
export function archiveRecord(history, inbox) {
  const dispositionById = new Map(
    history.entries.map(entry => [entry.revision, entry.disposition])
  )
  const manuscripts = inbox.catalog().map(item => {
    const disposition = item.consumed
      ? (dispositionById.get(item.id) ?? dispositions.presented)
      : dispositions.pending
    const entry = history.entries.find(record => record.revision === item.id) ?? null
    return {
      id: item.id,
      title: item.title,
      hint: item.hint,
      stream: item.stream,
      base: item.base,
      disposition,
      displayed: entry ? entry.displayed : false,
      carriedInto: entry?.carriedInto ?? null,
      streamGroup: entry?.streamGroup ?? null,
      sequence: entry?.sequence ?? null
    }
  })
  return {
    suite: 'DomReconcilePress',
    format: 'press-archive-1',
    exportedAt: new Date().toISOString(),
    dispositions: {
      presented: dispositions.presented,
      merged: dispositions.merged,
      pending: dispositions.pending
    },
    manuscripts,
    presentations: history.entries
  }
}
