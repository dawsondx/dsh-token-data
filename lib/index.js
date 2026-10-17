/**
 * dsh-token-data — server half.
 *
 * Registers five read-only, loopback-only endpoints on the web server:
 *   GET /api/usage-stats/usage         — per-day token usage across every session
 *   GET /api/usage-stats/providers     — configured providers + balance schemes
 *   GET /api/usage-stats/balance       — balance for one provider (?provider=<id>)
 *   GET /api/usage-stats/subscriptions — OpenCode Go + Z.ai quota windows
 *   GET /api/usage-stats/account       — unified account snapshot for one provider
 *
 * Provider configuration is read straight from the harness settings
 * (`llm-deepseek` for the official DeepSeek route, `llm-pi-ai` for every
 * configured pi-ai provider profile), and each provider's API key is resolved
 * through the credentials seam at request time — nothing is stored by this
 * plugin.
 *
 * The endpoints live under the `/api` prefix as exact routes, so they win
 * over the connection plugin's `/api` prefix handler; each handler applies
 * its own peer-socket loopback fence (the exact routes bypass the RPC trust
 * fence); Host is checked only as an additional defense.
 *
 * Usage aggregation is INCREMENTAL: per-session fold state (day/model
 * buckets plus the last usage sample) is cached in memory and persisted to
 * `<DSH_HOME>/storages/usage-stats-cache.json`. Each request folds only the
 * events added since the last fold, gated on a stable per-artifact key, so
 * steady-state cost stays O(new events) no matter how large the logs grow.
 *
 * @module dsh-usage-stats
 */

import { homedir } from "node:os";
import { join, dirname } from "node:path";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { applyUsageDelta, createUsageState, mergeInto, renderUsage, totalTokens, zeroBuckets } from "./usage.js";
import { ACCOUNT_REFRESH_MS, createAccountService, validateAccountConfig } from "./accounts.js";

/** Stable Cordis plugin name. */
const name = "usage-stats";

/** Services required before this plugin activates. */
const inject = ["webServer", "credentials", "sessions", "sessionPersistence", "settings", "llm"];

const USAGE_PATH = "/api/usage-stats/usage";
const PROVIDERS_PATH = "/api/usage-stats/providers";
const BALANCE_PATH = "/api/usage-stats/balance";
const SUBSCRIPTIONS_PATH = "/api/usage-stats/subscriptions";
const ACCOUNT_PATH = "/api/usage-stats/account";
const UPSTREAM_TIMEOUT_MS = 15000;
const CACHE_VERSION = 5;

/** Default DeepSeek connection facts when the settings namespace is absent. */
const DEEPSEEK_DEFAULTS = {
	apiKeyEnv: "DEEPSEEK_API_KEY",
	baseURL: "https://api.deepseek.com"
};

/** Write a JSON response. */
function json(res, status, value) {
	const body = JSON.stringify(value);
	res.writeHead(status, {
		"content-type": "application/json; charset=utf-8",
		"cache-control": "no-cache"
	});
	res.end(body);
}

/**
 * Loopback fence, primary on the PEER SOCKET address (not the
 * client-controllable Host header): the request must come from a loopback
 * interface. IPv4-mapped IPv6 (`::ffff:127.0.0.1`) is normalized. The Host
 * header is kept as an additional check, never as the deciding one.
 */
function isLoopbackAddress(address) {
	if (typeof address !== "string") return false;
	const a = address.toLowerCase();
	if (a === "::1") return true;
	const ipv4 = a.startsWith("::ffff:") ? a.slice(7) : a;
	const octets = ipv4.split(".");
	return octets.length === 4 && octets[0] === "127" && octets.every((part) => /^\d{1,3}$/.test(part) && Number(part) <= 255);
}

/** Parse a Host header without breaking bracketed or bare IPv6 literals. */
function hostNameOf(value) {
	if (typeof value !== "string") return null;
	const host = value.trim().toLowerCase();
	if (host.startsWith("[")) {
		const close = host.indexOf("]");
		if (close <= 1) return null;
		const suffix = host.slice(close + 1);
		if (suffix !== "" && !/^:\d+$/.test(suffix)) return null;
		return host.slice(1, close);
	}
	const firstColon = host.indexOf(":");
	const lastColon = host.lastIndexOf(":");
	if (firstColon !== lastColon) return host;
	if (lastColon === -1) return host.replace(/\.$/, "");
	if (!/^\d+$/.test(host.slice(lastColon + 1))) return null;
	return host.slice(0, lastColon).replace(/\.$/, "");
}

function isLoopbackHostHeader(req) {
	const name = hostNameOf(req.headers.host);
	return name === "localhost" || isLoopbackAddress(name);
}

/** Refuse non-loopback callers and non-GET methods before any work. */
function rejectForeignCaller(req, res) {
	if (req.method !== "GET") {
		res.writeHead(405, { "content-type": "application/json; charset=utf-8" });
		res.end(JSON.stringify({ ok: false, error: "method-not-allowed" }));
		return true;
	}
	const peer = req.socket?.remoteAddress;
	if (isLoopbackAddress(peer) && isLoopbackHostHeader(req)) return false;
	json(res, 403, { ok: false, error: "forbidden" });
	return true;
}

//#region incremental cache
/** Cache file location under the dsh home. */
function cachePath() {
	const home = process.env.DSH_HOME ?? join(homedir(), ".dsh");
	return join(home, "storages", "usage-stats-cache.json");
}

let loadedCache = null;
let loadPromise = null;
let inflight = null;

/** Reset one session's fold state so the next slice starts from `from` untouched. */
function resetState(state, from = 0) {
	state.days = new Map();
	state.lastSample = null;
	state.currentModel = null;
	state.consumed = from;
}

/**
 * The change token this plugin gates one stored session on.
 *
 * `SessionPersistenceSnapshot.revision` is documented as opaque and comparable
 * only within one service instance, and the JSONL backend folds a
 * corpus-wide hash into the revision of every pre-current-format artifact — so
 * one append in an unrelated session invalidates the revision of every legacy
 * log, which would re-decode dozens of old files on every refresh. The
 * physical artifact size (plus `eventCount` when a backend supplies it) is
 * stable across processes and changes exactly when the log grows or is
 * rewritten, which is the question this plugin actually asks.
 *
 * @returns the token, or undefined when the backend exposes neither fact (an
 *   unmaterialized session, whose read is cheap, is then re-read each run).
 */
function snapshotKey(snapshot) {
	const size = Number.isSafeInteger(snapshot.sizeBytes) ? snapshot.sizeBytes : void 0;
	const count = Number.isSafeInteger(snapshot.eventCount) ? snapshot.eventCount : void 0;
	if (size === void 0 && count === void 0) return void 0;
	return `${count === void 0 ? "" : count}:${size === void 0 ? "" : size}`;
}

/** Serialize one session's fold state (Maps → plain objects). */
function serializeSession(state) {
	const days = {};
	for (const [date, entry] of state.days) {
		const models = {};
		for (const [model, buckets] of entry.models) models[model] = { ...buckets };
		days[date] = { totals: { ...entry.totals }, models };
	}
	return {
		kind: state.kind ?? "persisted",
		consumed: state.consumed ?? 0,
		...(state.logKey === void 0 ? {} : { logKey: state.logKey }),
		...(state.failedKey === void 0 ? {} : { failedKey: state.failedKey }),
		days,
		lastSample: state.lastSample === null ? null : {
			key: state.lastSample.key,
			day: state.lastSample.day,
			model: state.lastSample.model,
			buckets: { ...state.lastSample.buckets }
		},
		currentModel: state.currentModel
	};
}

/** Parse a serialized session entry back into fold state (lenient). */
function parseSession(raw) {
	const state = createUsageState();
	if (raw === null || typeof raw !== "object") return state;
	state.kind = typeof raw.kind === "string" ? raw.kind : "persisted";
	state.consumed = Number.isSafeInteger(raw.consumed) ? raw.consumed : 0;
	if (typeof raw.logKey === "string") state.logKey = raw.logKey;
	if (typeof raw.failedKey === "string") state.failedKey = raw.failedKey;
	if (raw.days !== null && typeof raw.days === "object") {
		for (const [date, entry] of Object.entries(raw.days)) {
			if (entry === null || typeof entry !== "object") continue;
			const target = { totals: zeroBuckets(), models: new Map() };
			const totals = entry.totals;
			if (totals !== null && typeof totals === "object") {
				target.totals.inputTokens = Number.isFinite(totals.inputTokens) ? totals.inputTokens : 0;
				target.totals.outputTokens = Number.isFinite(totals.outputTokens) ? totals.outputTokens : 0;
				target.totals.cacheReadTokens = Number.isFinite(totals.cacheReadTokens) ? totals.cacheReadTokens : 0;
				target.totals.cacheWriteTokens = Number.isFinite(totals.cacheWriteTokens) ? totals.cacheWriteTokens : 0;
			}
			if (entry.models !== null && typeof entry.models === "object") {
				for (const [model, buckets] of Object.entries(entry.models)) {
					if (buckets === null || typeof buckets !== "object") continue;
					target.models.set(model, {
						inputTokens: Number.isFinite(buckets.inputTokens) ? buckets.inputTokens : 0,
						outputTokens: Number.isFinite(buckets.outputTokens) ? buckets.outputTokens : 0,
						cacheReadTokens: Number.isFinite(buckets.cacheReadTokens) ? buckets.cacheReadTokens : 0,
						cacheWriteTokens: Number.isFinite(buckets.cacheWriteTokens) ? buckets.cacheWriteTokens : 0
					});
				}
			}
			state.days.set(date, target);
		}
	}
	if (raw.lastSample !== null && raw.lastSample !== void 0 && typeof raw.lastSample === "object" && typeof raw.lastSample.key === "string" && typeof raw.lastSample.day === "string") {
		const buckets = raw.lastSample.buckets ?? {};
		state.lastSample = {
			key: raw.lastSample.key,
			day: raw.lastSample.day,
			model: typeof raw.lastSample.model === "string" ? raw.lastSample.model : "unknown",
			buckets: {
				inputTokens: Number.isFinite(buckets.inputTokens) ? buckets.inputTokens : 0,
				outputTokens: Number.isFinite(buckets.outputTokens) ? buckets.outputTokens : 0,
				cacheReadTokens: Number.isFinite(buckets.cacheReadTokens) ? buckets.cacheReadTokens : 0,
				cacheWriteTokens: Number.isFinite(buckets.cacheWriteTokens) ? buckets.cacheWriteTokens : 0
			}
		};
	}
	if (typeof raw.currentModel === "string") state.currentModel = raw.currentModel;
	return state;
}

/** Load the cache once per process; any corruption degrades to a fresh cache. */
async function loadCache() {
	if (loadedCache !== null) return loadedCache;
	loadPromise ??= (async () => {
		const fresh = { version: CACHE_VERSION, sessions: {} };
		try {
			const raw = await readFile(cachePath(), "utf8");
			const parsed = JSON.parse(raw);
			if (parsed !== null && typeof parsed === "object" && parsed.version === CACHE_VERSION && parsed.sessions !== null && typeof parsed.sessions === "object") {
				const sessions = {};
				for (const [id, entry] of Object.entries(parsed.sessions)) {
					if (typeof id === "string" && id.length > 0) sessions[id] = parseSession(entry);
				}
				return { version: CACHE_VERSION, sessions };
			}
		} catch {
			/* first run or corrupt cache */
		}
		return fresh;
	})();
	loadedCache = await loadPromise;
	return loadedCache;
}

/** Persist the cache atomically (temp + rename); failures are logged, never fatal. */
async function saveCache(ctx, cache) {
	try {
		const path = cachePath();
		await mkdir(dirname(path), { recursive: true });
		const serialized = { version: CACHE_VERSION, sessions: {} };
		for (const [id, state] of Object.entries(cache.sessions)) serialized.sessions[id] = serializeSession(state);
		const tmp = `${path}.tmp`;
		await writeFile(tmp, JSON.stringify(serialized), "utf8");
		await rename(tmp, path);
	} catch (error) {
		ctx.logger.warn(`usage-stats: saving usage cache failed: ${String(error)}`);
	}
}

/** Single-flight guard: concurrent requests share one aggregation run. */
function withLock(run) {
	if (inflight !== null) return inflight;
	inflight = run().finally(() => {
		inflight = null;
	});
	return inflight;
}
//#endregion

/**
 * Collect per-day usage across every stored session, incrementally.
 *
 * The authoritative source is `sessionPersistence`: `list()` yields one
 * snapshot per stored session and `open(id, "read")` + `handle.read(offset)`
 * hands back the log from a logical seq. A session whose artifact is unchanged
 * (see {@link snapshotKey}) is skipped entirely, so steady-state cost stays
 * O(new events) no matter how large the logs grow. A live session is covered by
 * the same path — it is listed from the moment it is created — so the read is
 * uniform and never touches the deprecated synchronous `Session` readers.
 *
 * Three guards keep the fold exact:
 *   - a session's fork-inherited prefix (`handle.inheritedEventCount`) belongs
 *     to its ancestor and was already counted there, so folding starts after
 *     it instead of double counting a fork;
 *   - an artifact that changed but yields no tail was truncated or rewritten,
 *     so the session is refolded from scratch;
 *   - a session switching between live/persisted (or read from a backend with
 *     no stable token) is refolded from scratch.
 *
 * `sessions` is only a fallback for a session that has no stored counterpart
 * (a composition without persistence, or a session published outside the
 * agent lifecycle); nothing from that path is counted twice because stored
 * ids win.
 */
export async function collectUsage(ctx) {
	return withLock(async () => {
		const cache = await loadCache();
		const persistence = ctx.get("sessionPersistence");
		const live = ctx.get("sessions");
		const stored = new Map();
		const failures = [];
		if (persistence !== void 0) {
			let snapshots = null;
			try {
				snapshots = typeof persistence.list === "function" ? await persistence.list() : null;
			} catch (error) {
				ctx.logger.warn(`usage-stats: listing stored sessions failed: ${String(error)}`);
			}
			for (const snapshot of snapshots ?? []) {
				const id = snapshot?.header?.id;
				if (typeof id !== "string" || id.length === 0) continue;
				stored.set(id, snapshot);
			}
		}
		for (const id of stored.keys()) {
			const snapshot = stored.get(id);
			const state = cache.sessions[id] ?? createUsageState();
			const logKey = snapshotKey(snapshot);
			const unchanged = state.kind === "persisted" && logKey !== void 0 && state.logKey === logKey;
			// Nothing the plugin reads has changed since the last fold.
			if (unchanged) continue;
			// A stored log this plugin cannot open (an artifact in a format the
			// backend refuses to migrate, for instance) is remembered for that exact
			// artifact: retrying it on every refresh would cost seconds each time
			// without ever succeeding, while a repaired or appended log changes its
			// size and is retried exactly once more.
			if (logKey !== void 0 && state.failedKey === logKey) continue;
			let reset = state.kind !== "persisted";
			let firstOwn = state.consumed;
			let handle = null;
			try {
				handle = await persistence.open(id, "read");
				firstOwn = Number.isSafeInteger(handle.inheritedEventCount) ? handle.inheritedEventCount : 0;
				if (reset || state.consumed < firstOwn) {
					reset = true;
					resetState(state, firstOwn);
				}
				if (state.consumed === firstOwn) {
					// First fold of this session: read it from the end of its inherited prefix.
					const { events } = await handle.read(firstOwn);
					applyUsageDelta(state, events);
					state.consumed = firstOwn + events.length;
				} else {
					const { events } = await handle.read(state.consumed);
					if (events.length > 0) {
						applyUsageDelta(state, events);
						state.consumed += events.length;
					} else {
						// The artifact changed but holds nothing past the folded prefix:
						// it was truncated or rewritten, so the earlier fold is stale.
						resetState(state, firstOwn);
						const { events: all } = await handle.read(firstOwn);
						applyUsageDelta(state, all);
						state.consumed = firstOwn + all.length;
					}
				}
				state.kind = "persisted";
				delete state.failedKey;
				if (logKey !== void 0) state.logKey = logKey;
				else delete state.logKey;
			} catch (error) {
				failures.push(`${id}: ${error instanceof Error ? error.message : String(error)}`);
				if (reset) resetState(state, firstOwn);
				if (logKey !== void 0) state.failedKey = logKey;
			} finally {
				if (handle !== null) {
					try {
						await handle.close();
					} catch {
						/* a close failure must not fail the whole aggregation */
					}
				}
			}
			cache.sessions[id] = state;
		}
		// Only sessions with no stored counterpart are folded from the live store.
		const attached = new Set();
		if (live !== void 0 && typeof live.list === "function") {
			for (const session of live.list()) {
				if (stored.has(session.id)) continue;
				attached.add(session.id);
				const state = cache.sessions[session.id] ?? createUsageState();
				const firstOwn = Number.isSafeInteger(session.inheritedEventCount) ? session.inheritedEventCount : 0;
				const total = Number.isSafeInteger(session.seq) ? session.seq : 0;
				if (state.kind !== "live" || state.consumed < firstOwn || state.consumed > total) resetState(state, firstOwn);
				if (state.consumed < total) {
					applyUsageDelta(state, session.snapshotEvents(state.consumed));
					state.consumed = total;
				}
				state.kind = "live";
				cache.sessions[session.id] = state;
			}
		}
		for (const id of Object.keys(cache.sessions)) {
			if (!attached.has(id) && !stored.has(id)) delete cache.sessions[id];
		}
		const byDay = new Map();
		for (const state of Object.values(cache.sessions)) mergeInto(byDay, state.days);
		// One aggregated notice per run: a store can hold dozens of legacy
		// artifacts the backend refuses to open, and one line per session would
		// drown the log without adding information.
		if (failures.length > 0) {
			const sample = failures.slice(0, 3).join(" | ");
			ctx.logger.warn(`usage-stats: ${failures.length} stored session(s) could not be read and stay excluded from the totals (${sample}${failures.length > 3 ? " | …" : ""})`);
		}
		// Keep the atomic cache write inside the single-flight section. Otherwise
		// overlapping saves can race on the same temporary file.
		await saveCache(ctx, cache);
		return renderUsage(byDay, Date.now());
	});
}

async function handleUsage(ctx, req, res) {
	if (rejectForeignCaller(req, res)) return;
	try {
		const result = await collectUsage(ctx);
		json(res, 200, { ok: true, ...result });
	} catch (error) {
		ctx.logger.warn(`usage-stats: usage aggregation failed: ${String(error)}`);
		json(res, 500, { ok: false, error: "internal", message: error instanceof Error ? error.message : String(error) });
	}
}

/** Normalize one provider profile into the connection facts a balance query needs. */
function providerEntry(id, displayName, apiKeyEnv, baseURL) {
	return {
		id,
		displayName: typeof displayName === "string" && displayName.length > 0 ? displayName : id,
		...(typeof apiKeyEnv === "string" && apiKeyEnv !== "" ? { apiKeyEnv } : {}),
		...(typeof baseURL === "string" && baseURL !== "" ? { baseURL } : {})
	};
}

/**
 * Live plugin configuration values, keyed by profile entry id.
 *
 * Harness 0.2 removed the `settings.get(ns)` document read: `settings` is now a
 * form surface over the profile patch, and the only supported read is
 * `describe()`, which projects every ACTIVE entry's live Config through that
 * entry's form schema. A provider profile's connection facts (`apiKeyEnv`,
 * `baseURL`, `displayName`) therefore come from here — the values the running
 * llm adapters themselves resolved, not a re-parse of the YAML.
 *
 * The read is best-effort: a harness without `describe()` yields no sections and
 * the llm directory alone still answers.
 */
async function settingsSections(settings) {
	const sections = new Map();
	if (typeof settings?.describe !== "function") return sections;
	try {
		const descriptors = await settings.describe();
		for (const descriptor of descriptors ?? []) {
			if (descriptor === null || typeof descriptor !== "object") continue;
			if (typeof descriptor.ns !== "string" || descriptor.ns === "") continue;
			sections.set(descriptor.ns, descriptor.value);
		}
	} catch (error) {
		warnDirectoryRead(error);
	}
	return sections;
}

/** Follow a config path (`["providers", "minimax-cn"]`) inside one section value. */
function followPath(root, path) {
	let current = root;
	for (const key of path ?? []) {
		if (current === null || typeof current !== "object" || !Object.hasOwn(current, key)) return void 0;
		current = current[key];
	}
	return current;
}

/** One provider profile object → the connection facts a balance query needs. */
function profileEntry(id, profile, fallbackName) {
	return providerEntry(
		id,
		typeof profile?.displayName === "string" && profile.displayName !== "" ? profile.displayName : fallbackName,
		profile?.apiKeyEnv,
		profile?.baseURL
	);
}

/** Every provider profile an `llm-pi-ai`-shaped config section declares. */
function sectionProfiles(section) {
	const providers = section !== null && typeof section === "object" ? section.providers : void 0;
	if (providers === null || typeof providers !== "object") return [];
	return Object.entries(providers).map(([route, profile]) => profileEntry(route, profile));
}

/**
 * Provider routes the llm service itself knows about: `listConfigurableProviders()`
 * for routes a directory declares (each naming the settings namespace and path
 * that configures it), `listProviders()` for routes with a live adapter.
 */
function llmDirectory(llm) {
	const routes = new Map();
	try {
		for (const kept of llm?.listConfigurableProviders?.() ?? []) {
			if (kept === null || typeof kept !== "object" || typeof kept.provider !== "string") continue;
			routes.set(kept.provider, {
				displayName: kept.displayName,
				settingsNs: typeof kept.settingsNs === "string" && kept.settingsNs !== "" ? kept.settingsNs : void 0,
				settingsPath: Array.isArray(kept.settingsPath) ? kept.settingsPath : void 0,
				dormant: true
			});
		}
	} catch (error) {
		warnDirectoryRead(error);
	}
	try {
		for (const live of llm?.listProviders?.() ?? []) {
			if (live === null || typeof live !== "object" || typeof live.id !== "string") continue;
			routes.set(live.id, { ...(routes.get(live.id) ?? {}), displayName: live.name });
		}
	} catch (error) {
		warnDirectoryRead(error);
	}
	return [...routes.entries()].map(([id, facts]) => ({ id, ...facts }));
}

/** Report a provider-directory read failure without a logger to hand. */
function warnDirectoryRead(error) {
	process.emitWarning(`usage-stats: provider directory read failed: ${error instanceof Error ? error.message : String(error)}`);
}

/**
 * Enumerate the harness's configured providers: the official DeepSeek route
 * plus every pi-ai provider profile. Each entry carries whatever connection
 * facts (credential ref + base URL) the running harness exposes — never a key.
 *
 * Source order matters. The live config sections win because they carry the
 * credential ref and base URL the balance query needs; the llm directory then
 * supplies route ids and display names for anything the sections do not name,
 * so a dormant catalog route still appears (as not-configured) instead of
 * disappearing.
 */
async function configuredProviders(ctx) {
	const llm = ctx.get("llm");
	const sections = await settingsSections(ctx.get("settings"));
	const providers = [];
	const seen = new Set();
	const push = (provider) => {
		if (provider === void 0 || provider === null || seen.has(provider.id)) return;
		seen.add(provider.id);
		providers.push(provider);
	};
	// 1. The official DeepSeek route, whose config carries the API key ref and base URL.
	const deepseek = sections.get("llm-deepseek");
	push(providerEntry(
		"deepseek-official",
		"DeepSeek",
		typeof deepseek?.apiKeyEnv === "string" ? deepseek.apiKeyEnv : DEEPSEEK_DEFAULTS.apiKeyEnv,
		typeof deepseek?.baseURL === "string" ? deepseek.baseURL : DEEPSEEK_DEFAULTS.baseURL
	));
	// 2. Every configured pi-ai profile, in config order.
	for (const provider of sectionProfiles(sections.get("llm-pi-ai"))) push(provider);
	// 3. Remaining routes the llm directory declares, resolved through their config path.
	for (const route of llmDirectory(llm)) {
		if (seen.has(route.id)) continue;
		const profile = route.settingsNs === void 0 ? void 0 : followPath(sections.get(route.settingsNs), route.settingsPath);
		push({
			...profileEntry(route.id, profile, route.displayName),
			adapterRegistered: route.dormant !== true,
			...(route.settingsNs === void 0 ? {} : { settingsNs: route.settingsNs }),
			...(route.settingsPath === void 0 ? {} : { settingsPath: route.settingsPath })
		});
	}
	return providers;
}

async function handleProviders(ctx, accounts, req, res) {
	if (rejectForeignCaller(req, res)) return;
	try {
		json(res, 200, { ok: true, providers: await accounts.providerViews() });
	} catch (error) {
		ctx.logger.warn(`usage-stats: providers enumeration failed: ${String(error)}`);
		json(res, 500, { ok: false, error: "internal", message: error instanceof Error ? error.message : String(error) });
	}
}

async function selectedProviderId(req, accounts) {
	const url = new URL(req.url ?? "/", "http://x");
	const requested = url.searchParams.get("provider");
	if (requested !== null && requested !== "") return requested;
	const providers = await accounts.providerViews();
	return providers.find((entry) => entry.id === "deepseek-official")?.id
		?? providers.find((entry) => entry.configured)?.id
		?? providers[0]?.id
		?? null;
}

/** Unified account endpoint; cached by default, `refresh=1` forces upstream. */
async function handleAccount(ctx, accounts, req, res) {
	if (rejectForeignCaller(req, res)) return;
	try {
		const url = new URL(req.url ?? "/", "http://x");
		const providerId = await selectedProviderId(req, accounts);
		const account = providerId === null ? null : await accounts.get(providerId, { force: url.searchParams.get("refresh") === "1" });
		if (account === null) {
			json(res, 200, { ok: false, error: "unknown-provider", message: `provider "${providerId}" is not configured` });
			return;
		}
		json(res, 200, { ok: true, account });
	} catch (error) {
		ctx.logger.warn(`usage-stats: account fetch failed: ${String(error)}`);
		json(res, 500, { ok: false, error: "internal", message: error instanceof Error ? error.message : String(error) });
	}
}

/** Backward-compatible balance route delegated to the account registry. */
async function handleBalance(ctx, accounts, req, res) {
	if (rejectForeignCaller(req, res)) return;
	try {
		const providerId = await selectedProviderId(req, accounts);
		const account = providerId === null ? null : await accounts.get(providerId);
		if (account === null) {
			json(res, 200, { ok: false, error: "unknown-provider", message: `provider "${providerId}" is not configured` });
			return;
		}
		if (account.mode !== "balance" || account.status === "unsupported") {
			json(res, 200, {
				ok: false,
				error: "unsupported",
				message: `${account.displayName} has no public balance interface`,
				provider: account.id
			});
			return;
		}
		if (account.status === "not-configured") {
			json(res, 200, {
				ok: false,
				error: "no-credential",
				message: account.missingCredentials?.[0] ?? "api key",
				provider: account.id
			});
			return;
		}
		if (account.balance === null || account.balance === void 0) {
			json(res, 502, { ok: false, error: "failed", message: account.status });
			return;
		}
		json(res, 200, {
			ok: true,
			provider: account.id,
			balance: {
				isAvailable: account.status === "ok" || account.stale === true,
				currency: account.balance.currency,
				total: account.balance.remaining,
				granted: account.balance.breakdown?.granted,
				toppedUp: account.balance.breakdown?.toppedUp
			},
			fetchedAt: account.fetchedAt
		});
	} catch (error) {
		ctx.logger.warn(`usage-stats: balance fetch failed: ${String(error)}`);
		json(res, 502, { ok: false, error: "failed", message: error instanceof Error ? error.message : String(error) });
	}
}

/** Query normalized percentage windows for subscription-style providers. */
async function handleSubscriptions(ctx, accounts, req, res) {
	if (rejectForeignCaller(req, res)) return;
	try {
		const subscriptions = (await accounts.subscriptionAccounts()).filter(Boolean).map((account) => (
			account.adapter === "zai-token-plan" ? { ...account, id: "zai" } : account
		));
		json(res, 200, { ok: true, subscriptions, fetchedAt: Date.now() });
	} catch (error) {
		ctx.logger.warn(`usage-stats: subscription usage failed: ${String(error)}`);
		json(res, 500, { ok: false, error: "internal", message: error instanceof Error ? error.message : String(error) });
	}
}

/** Start an immediate refresh and repeat account + local usage refresh every 5 minutes. */
export function startBackgroundRefresh(ctx, accounts, deps = {}) {
	let running = false;
	let stopped = false;
	let active = Promise.resolve();
	const run = async () => {
		if (running || stopped) return;
		running = true;
		active = (async () => {
			const results = await Promise.allSettled([accounts.refreshAll(), collectUsage(ctx)]);
			for (const result of results) if (result.status === "rejected") ctx.logger.warn(`usage-stats: background refresh failed: ${String(result.reason)}`);
		})().finally(() => {
			running = false;
		});
		return active;
	};
	void run();
	const setTimer = deps.setInterval ?? setInterval;
	const clearTimer = deps.clearInterval ?? clearInterval;
	const timer = setTimer(run, deps.intervalMs ?? ACCOUNT_REFRESH_MS);
	timer?.unref?.();
	const stop = async () => {
		stopped = true;
		clearTimer(timer);
		await active;
	};
	stop.refreshNow = async () => {
		await active;
		return run();
	};
	return stop;
}

/**
 * Plugin body: register the five exact routes and start background refresh.
 * @param ctx - plugin context carrying webServer, credentials, sessions, sessionPersistence, settings, and llm.
 */
const Config = {
	"~standard": {
		version: 1,
		vendor: "dsh-token-data",
		validate(value) {
			try {
				return { value: validateAccountConfig(value ?? {}) };
			} catch (error) {
				return { issues: [{ message: error instanceof Error ? error.message : String(error) }] };
			}
		}
	}
};

async function apply(ctx, rawConfig = {}, deps = {}) {
	const config = validateAccountConfig(rawConfig);
	const accounts = deps.accounts ?? createAccountService({
		credentials: ctx.get("credentials") ?? ctx.credentials,
		getProviders: () => configuredProviders(ctx),
		config,
		deps: {
			timeoutMs: UPSTREAM_TIMEOUT_MS,
			onWarning: (message) => ctx.logger.warn(message)
		}
	});
	// Provider ids come from the async Harness capability services, so this
	// dynamic part of config validation must finish before any routes or timers
	// start. A monitor whose provider is gone is reported and dropped rather
	// than thrown, so a stale entry cannot fail the whole plugin tree.
	await accounts.validate();
	ctx.effect(() => ctx.webServer.register({
		kind: "exact",
		path: USAGE_PATH,
		handler: (req, res) => handleUsage(ctx, req, res)
	}), "usage-stats: usage route");
	ctx.effect(() => ctx.webServer.register({
		kind: "exact",
		path: PROVIDERS_PATH,
		handler: (req, res) => handleProviders(ctx, accounts, req, res)
	}), "usage-stats: providers route");
	ctx.effect(() => ctx.webServer.register({
		kind: "exact",
		path: ACCOUNT_PATH,
		handler: (req, res) => handleAccount(ctx, accounts, req, res)
	}), "usage-stats: account route");
	ctx.effect(() => ctx.webServer.register({
		kind: "exact",
		path: BALANCE_PATH,
		handler: (req, res) => handleBalance(ctx, accounts, req, res)
	}), "usage-stats: balance route");
	ctx.effect(() => ctx.webServer.register({
		kind: "exact",
		path: SUBSCRIPTIONS_PATH,
		handler: (req, res) => handleSubscriptions(ctx, accounts, req, res)
	}), "usage-stats: subscriptions route");
	if (deps.disableBackgroundRefresh !== true) ctx.effect(() => startBackgroundRefresh(ctx, accounts), "usage-stats: background account refresh");
}

export { apply, Config, inject, name, USAGE_PATH, PROVIDERS_PATH, BALANCE_PATH, SUBSCRIPTIONS_PATH, ACCOUNT_PATH, configuredProviders, totalTokens, zeroBuckets };
