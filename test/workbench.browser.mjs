import assert from 'node:assert/strict'
import test from 'node:test'
import { chromium, eventually } from './chromium.mjs'

test('built workbench exercises native input, mutation observation, layout, and normal delivery', {
  timeout: 45000
}, async t => {
  const browser = await chromium({ output: true })
  t.after(() => browser.close())
  const page = await browser.open()
  const run = expression => page.evaluate(expression)
  t.diagnostic(browser.version.product)

  assert.deepEqual(await run(`[
    document.querySelectorAll('[data-lane]').length,
    document.querySelectorAll('[data-card]').length,
    new URL(location.href).hostname,
    typeof MutationObserver,
    document.querySelector('[data-frame]').clientHeight > 300
  ]`), [3, 12, '127.0.0.1', 'function', true])

  await run(`document.querySelector('[data-card="credits"] [data-note]').focus()`)
  await page.call('Input.insertText', { text: '核对材料出处' })
  await run(`document.querySelector('[data-revision="quote-copy"] [data-action="apply"]').click()`)
  await eventually(() => run(`document.querySelector('[data-current]').dataset.revisionId === 'quote-copy'
    && document.querySelector('[data-current]').dataset.busy === 'false'`))
  assert.equal(await run(`document.querySelector('[data-card="credits"] [data-note]').value`),
    '核对材料出处')
  assert.match(await run(`document.querySelector('[data-card="coordinates"] [data-copy]').textContent`),
    /四号标尺/)
  assert.equal(await run(`document.querySelector('[data-metric="records"] dd').textContent`), '1')

  await run(`document.querySelector('[data-action="verify-press"]').click()`)
  assert.match(await run(`document.querySelector('[data-result="approval"]').textContent`), /可交印/)
  await run(`document.querySelector('[data-action="reset"]').click()
    document.querySelector('[data-field="mode"]').value = 'rebuild'
    document.querySelector('[data-revision="quote-copy"] [data-action="apply"]').click()`)
  await eventually(() => run(`document.querySelector('[data-current]').dataset.revisionId === 'quote-copy'
    && document.querySelector('[data-current]').dataset.busy === 'false'`))
  assert.equal(await run(`document.querySelector('[data-metric="added"] dd').textContent`), '4')
  assert.match(await run(`document.querySelector('[data-pane="report"]').textContent`), /整页重建/)
  assert.equal(await run(`document.querySelector('[data-card="credits"] [data-note]').value`), '')
})

test('consecutive stream presents only the final proof and records trial, release and pending manuscripts', {
  timeout: 45000
}, async t => {
  const browser = await chromium({ output: true })
  t.after(() => browser.close())
  const page = await browser.open()
  const run = expression => page.evaluate(expression)

  const streamButton = '[data-action="stream"]'
  assert.match(await run(`document.querySelector('${streamButton}').textContent`), /连续来稿 \(2\)/)
  await run(`document.querySelector('${streamButton}').click()`)
  await eventually(() => run(`document.querySelector('[data-current]').dataset.revisionId === 'copy-release'
    && document.querySelector('[data-current]').dataset.busy === 'false'`))

  // 清晨潮窗直接是定稿：试排题注从未单独上屏，定稿仍含本组全部有效修订。
  assert.equal(
    await run(`document.querySelector('[data-card="tide-window"] h3').textContent`),
    '清晨潮窗 · 定稿'
  )
  assert.match(
    await run(`document.querySelector('[data-card="tide-window"]').className`),
    /proof-card--indigo/
  )
  assert.match(
    await run(`document.querySelector('[data-card="coordinates"]').className`),
    /proof-card--brass/
  )

  // 呈现记录：定稿“呈现完成”，试排“并入后稿”且带承接目标。
  const historyState = await run(`[...document.querySelectorAll('[data-history]')].map(node => [
    node.dataset.history,
    node.dataset.disposition,
    node.querySelector('.muted')?.textContent ?? ''
  ])`)
  assert.deepEqual(historyState, [
    ['copy-release', '呈现完成', '连续来稿 · DOM 4'],
    ['copy-trial', '并入后稿', '试排未上屏 · 修订并入 copy-release']
  ])

  // 来稿架两份连续来稿都标记为已采用，按钮停用。
  assert.equal(
    await run(`[...document.querySelectorAll('[data-revision="copy-trial"] button, '
      + '[data-revision="copy-release"] button')].every(button => button.disabled)`),
    true
  )
  assert.match(
    await run(`document.querySelector('[data-notice]').textContent`),
    /试排 1 份并入定稿/
  )
})
