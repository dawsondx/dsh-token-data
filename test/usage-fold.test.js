/**
 * Unit checks for the pure usage fold (`lib/usage.js`).
 *
 * Run with `npm test`. No harness, no filesystem: the fold is a pure function
 * over session events, so the replace/retry semantics can be pinned here.
 */
import assert from 'node:assert/strict'
import { applyUsageDelta, createUsageState, renderUsage, totalTokens, zeroBuckets } from '../lib/usage.js'

const AT = Date.parse('2026-10-17T10:00:00Z')

/** One settled assistant message (the current carrier of `data.usage`). */
function message(turn, step, inputTokens, outputTokens, model = { provider: 'p', model: 'm' }) {
	return {
		type: 'assistant/message',
		seq: 0,
		time: AT,
		data: {
			turn,
			step,
			message: { role: 'assistant', content: [], source: { kind: 'model', ...model } },
			stream: [],
			usage: { inputTokens, outputTokens }
		}
	}
}

/** One attempt that committed no surface message, carrying usage in its stream. */
function attempt(turn, step, inputTokens, outputTokens) {
	return {
		type: 'assistant/attempt',
		seq: 0,
		time: AT,
		data: { turn, step, stream: [{ type: 'chunk', time: AT, chunk: { type: 'usage', usage: { inputTokens, outputTokens } } }] }
	}
}

/** A retry marker closing the replacement slot of one `(turn, step)`. */
function retry(turn, step) {
	return { type: 'llm/retry-started', seq: 0, time: AT, data: { turn, step } }
}

/** Fold events into a fresh state and return the summed token total. */
function fold(events) {
	const state = createUsageState()
	applyUsageDelta(state, events)
	const total = zeroBuckets()
	for (const entry of state.days.values()) {
		total.inputTokens += entry.totals.inputTokens
		total.outputTokens += entry.totals.outputTokens
		total.cacheReadTokens += entry.totals.cacheReadTokens
		total.cacheWriteTokens += entry.totals.cacheWriteTokens
	}
	return totalTokens(total)
}

assert.equal(fold([message(1, 1, 10, 5)]), 15, 'one settled message counts once')
assert.equal(fold([message(1, 1, 10, 5), message(1, 1, 12, 6)]), 18, 'a repeated (turn, step) replaces instead of double counting')
assert.equal(fold([attempt(1, 1, 4, 1)]), 5, 'an attempt counts the usage chunk in its stream')
assert.equal(fold([message(1, 1, 10, 5), message(1, 2, 3, 2)]), 20, 'distinct steps add up')
assert.equal(fold([message(1, 1, 10, 5), retry(1, 1), attempt(1, 1, 4, 1)]), 20, 'a retried attempt adds instead of replacing')
assert.equal(fold([message(1, 1, 10, 5), retry(2, 9), message(1, 1, 10, 5)]), 15, 'a retry for another step keeps the slot')
assert.equal(fold([{ type: 'user/message', seq: 0, time: AT, data: { role: 'user', content: [] } }]), 0, 'non-usage events contribute nothing')

const state = createUsageState()
applyUsageDelta(state, [
	{ type: 'request/header', seq: 0, time: AT, data: { header: { config: { provider: 'qwen-token-plan-cn', model: 'glm-5.2' } }, reason: 'initial' } },
	message(1, 1, 10, 0),
	attempt(1, 2, 5, 0)
])
assert.deepEqual(
	[...state.days.values()].flatMap((entry) => [...entry.models.keys()]).sort(),
	['p/m', 'qwen-token-plan-cn/glm-5.2'],
	'a message names its own provider/model; a stream sample falls back to the last request header'
)

const rendered = renderUsage(state.days, AT)
assert.equal(rendered.days.length, 1)
assert.equal(rendered.days[0].tokens, 15)
assert.equal(rendered.days[0].cacheHitRate, 0)
assert.equal(rendered.days[0].models.length, 2)
assert.equal(rendered.total.tokens, 15)
assert.deepEqual(Object.keys(rendered.total).sort(), ['cacheHitRate', 'cacheReadTokens', 'cacheWriteTokens', 'inputTokens', 'outputTokens', 'tokens'])

console.log('usage fold: all assertions passed')
