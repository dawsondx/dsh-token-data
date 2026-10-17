/**
 * dsh-token-data — browser half.
 *
 * Hand-written `__ModuleLoader__` bundle (no build step): a sidebar footer
 * action that opens a floating panel with provider balances, subscription
 * quota windows, a Codex-style daily token-usage heatmap, per-day per-model
 * breakdowns, and a cc-switch-inspired Hero summary + SVG trend chart.
 *
 * This fork improves on dsh-usage-stats in three ways:
 *   1. Robust fetching — network/timeout/HTTP errors are classified into
 *      friendly, localized messages, transient failures are retried with
 *      backoff, and the last good payload is cached so a hiccup never blanks
 *      the panel (no more bare "Failed to fetch").
 *   2. Locale-aware compact formatting — cc-switch's `formatTokensShort`
 *      logic: 亿/万 for zh/ja, K/M/B for en.
 *   3. A cc-switch-inspired glass motion design: Hero summary cards, an SVG
 *      stacked-area trend chart, and tabular numerals throughout.
 */
window.__ModuleLoader__.load({
	id: "dsh-token-data",
	factory: (require) => {
		var module = { exports: {} };
		var exports = module.exports;
		Object.defineProperty(exports, Symbol.toStringTag, { value: "Module" });

		/** Displayed plugin version (kept in step with package.json). */
		const VERSION = "0.2.0";

		let react = require("react");
		let react_jsx_runtime = require("react/jsx-runtime");

		//#region icons
		/**
		 * Inline line icons.
		 *
		 * The plugin deliberately imports no harness Client package: only React is
		 * guaranteed on the Web module table, and the primitives icon set is an
		 * internal surface whose `*14`/`*12` variants were removed in 0.2 (a
		 * missing export renders `undefined` and crashes the slot entry with
		 * React error #130). These glyphs are drawn here instead, sized to the
		 * same 16px grid and colored by `currentColor`.
		 */
		function iconBase(size, paths, extra) {
			return react_jsx_runtime.jsx("svg", {
				width: size,
				height: size,
				viewBox: "0 0 16 16",
				fill: "none",
				"aria-hidden": true,
				focusable: "false",
				style: { display: "block", flex: "none" },
				...extra,
				children: paths
			});
		}

		/** Data/chart glyph: one bar group inside a rounded frame. */
		function IconData({ size = 16 }) {
			return iconBase(size, [
				react_jsx_runtime.jsx("rect", { key: "f", x: 2, y: 2.75, width: 12, height: 10.5, rx: 2.5, stroke: "currentColor", strokeWidth: 1.3 }),
				react_jsx_runtime.jsx("path", { key: "b", d: "M5.75 10.5V8.25M8 10.5V5.75M10.25 10.5V7", stroke: "currentColor", strokeWidth: 1.3, strokeLinecap: "round" })
			]);
		}

		/** Circular refresh arrow. */
		function IconRefresh({ size = 14 }) {
			return iconBase(size, [
				react_jsx_runtime.jsx("path", {
					key: "a",
					d: "M13 8a5 5 0 1 1-1.7-3.76",
					stroke: "currentColor",
					strokeWidth: 1.4,
					strokeLinecap: "round"
				}),
				react_jsx_runtime.jsx("path", { key: "b", d: "M13.1 2.6v3.1H10", stroke: "currentColor", strokeWidth: 1.4, strokeLinecap: "round", strokeLinejoin: "round" })
			]);
		}

		/** Dismiss cross. */
		function IconClose({ size = 14 }) {
			return iconBase(size, [
				react_jsx_runtime.jsx("path", { key: "a", d: "M4 4l8 8M12 4l-8 8", stroke: "currentColor", strokeWidth: 1.4, strokeLinecap: "round" })
			]);
		}

		/** Left chevron. */
		function IconChevronLeft({ size = 14 }) {
			return iconBase(size, [
				react_jsx_runtime.jsx("path", { key: "a", d: "M9.75 3.5L5.5 8l4.25 4.5", stroke: "currentColor", strokeWidth: 1.5, strokeLinecap: "round", strokeLinejoin: "round" })
			]);
		}

		/** Right chevron. */
		function IconChevronRight({ size = 14 }) {
			return iconBase(size, [
				react_jsx_runtime.jsx("path", { key: "a", d: "M6.25 3.5L10.5 8l-4.25 4.5", stroke: "currentColor", strokeWidth: 1.5, strokeLinecap: "round", strokeLinejoin: "round" })
			]);
		}
		//#endregion

		//#region css
		const css = [
			".tdt_layer{flex:none;align-items:center;width:100%;height:49px;margin:8px 0 0;display:flex;position:relative}",
			".tdt_footerButtons{align-items:center;width:100%;display:flex}",
			".tdt_badge{width:100%;height:49px;color:var(--dsw-alias-label-primary);cursor:pointer;background:0 0;border:none;border-radius:12px;align-items:center;gap:8px;padding:0 8px 0 6px;font-family:inherit;font-size:14px;display:inline-flex;overflow:hidden}",
			".tdt_badge:hover{background:var(--dsw-alias-interactive-bg-hover-solid)}",
			".tdt_badge[data-active]{background:var(--dsw-alias-interactive-bg-hover)}",
			".tdt_badgeLabel{text-overflow:ellipsis;white-space:nowrap;min-width:0;overflow:hidden}",
			".tdt_badgeCount{color:var(--dsw-alias-label-tertiary);font-variant-numeric:tabular-nums;flex:none;margin-left:auto;font-size:12px;line-height:16px}",
			".tdt_layer.tdt_rail{width:36px;height:36px;margin:0}",
			".tdt_layer.tdt_rail .tdt_badge{border-radius:50%;justify-content:center;gap:0;width:36px;height:36px;padding:0}",
			".tdt_layer.tdt_rail .tdt_footerButtons{flex-direction:column;gap:2px}",
			".tdt_panel{z-index:30;box-sizing:border-box;border:1px solid var(--dsw-alias-border-l1);background:var(--dsw-alias-bg-layer-1,var(--dsw-alias-bg-base));width:432px;max-width:calc(100vw - 24px);max-height:76vh;box-shadow:var(--dsw-shadow-lv3,var(--dsw-shadow-lv2));--dsh-scrollbar-thumb:var(--dsw-alias-scrollbar-bg-l2);--dsh-scrollbar-thumb-hover:var(--dsw-alias-scrollbar-hover-l2);--tdt-fill-1:var(--dsw-alias-bg-layer-2,var(--dsw-alias-bg-base));--tdt-fill-2:var(--dsw-alias-bg-skeleton,rgba(128,128,128,.12));--tdt-blue:#1f6feb;--tdt-green:#22c55e;--tdt-orange:#f97316;--tdt-purple:#a855f7;--tdt-rose:#f43f5e;border-radius:14px;flex-direction:column;display:flex;position:fixed;bottom:128px;left:12px;overflow:hidden}",
			".tdt_header{box-sizing:border-box;border-bottom:1px solid var(--dsw-alias-border-l2);background:var(--dsw-alias-bg-base);backdrop-filter:blur(12px);flex:none;justify-content:space-between;align-items:center;min-height:46px;padding:10px 12px;display:flex}",
			".tdt_headerLeft{align-items:center;gap:8px;display:flex}",
			".tdt_title{color:var(--dsw-alias-label-primary);font-size:13px;font-weight:600;line-height:20px}",
			".tdt_headerActions{align-items:center;gap:2px;display:flex}",
			".tdt_iconButton{cursor:pointer;width:26px;height:26px;color:var(--dsw-alias-label-tertiary);background:0 0;border:none;border-radius:7px;justify-content:center;align-items:center;padding:0;display:inline-flex}",
			".tdt_iconButton:hover{color:var(--dsw-alias-label-secondary);background:var(--dsw-alias-interactive-bg-hover)}",
			".tdt_refreshSpin{animation:tdt-spin .8s linear infinite}",
			"@keyframes tdt-spin{to{transform:rotate(360deg)}}",
			".tdt_body{flex:1;min-height:0;padding:6px 12px 12px;overflow-y:auto}",
			".tdt_section{margin-top:12px}",
			".tdt_sectionTitle{color:var(--dsw-alias-label-tertiary);font-size:11px;font-weight:600;letter-spacing:.04em;line-height:16px;margin:0 0 8px;text-transform:uppercase}",
			".tdt_note{color:var(--dsw-alias-label-tertiary);margin:4px 0;font-size:12px;line-height:18px}",
			".tdt_error{background:var(--dsw-alias-interactive-bg-hover-danger);color:var(--dsw-alias-state-error-primary);border-radius:9px;justify-content:space-between;align-items:flex-start;gap:8px;margin:4px 0;padding:7px 9px;font-size:12px;line-height:18px;display:flex}",
			".tdt_retry{color:inherit;font:inherit;cursor:pointer;background:0 0;border:none;flex:none;padding:0;text-decoration:underline;text-underline-offset:2px}",
			".tdt_stale{color:var(--dsw-alias-label-caption);margin:3px 1px 0;font-size:11px;line-height:16px}",
			// Hero
			".tdt_hero{display:grid;grid-template-columns:repeat(3,1fr);gap:8px}",
			".tdt_heroCard{box-sizing:border-box;position:relative;overflow:hidden;border:1px solid var(--dsw-alias-border-l2);background:var(--tdt-fill-1);border-radius:12px;padding:9px 10px;display:flex;flex-direction:column;gap:3px}",
			".tdt_heroCard::before{content:'';position:absolute;inset:0;pointer-events:none;background:linear-gradient(135deg,color-mix(in srgb,var(--tdt-accent,var(--tdt-blue)) 9%,transparent),transparent 55%)}",
			".tdt_heroValue{color:var(--dsw-alias-label-primary);font-size:19px;font-weight:700;line-height:24px;font-variant-numeric:tabular-nums;white-space:nowrap}",
			".tdt_heroExact{color:var(--dsw-alias-label-tertiary);background:var(--tdt-fill-2);border-radius:5px;padding:0 5px;font-size:10px;line-height:15px;font-variant-numeric:tabular-nums;align-self:flex-start}",
			".tdt_heroLabel{color:var(--dsw-alias-label-tertiary);font-size:11px;line-height:16px}",
			".tdt_heroHit{box-sizing:border-box;border:1px solid var(--dsw-alias-border-l2);background:var(--tdt-fill-1);border-radius:12px;margin-top:10px;padding:9px 11px;display:flex;flex-direction:column;gap:6px}",
			".tdt_heroHitHead{justify-content:space-between;align-items:center;display:flex}",
			".tdt_heroHitLabel{color:var(--dsw-alias-label-secondary);font-size:11px;line-height:16px}",
			".tdt_heroHitValue{color:var(--dsw-alias-state-success-primary);font-size:12px;font-weight:700;line-height:16px;font-variant-numeric:tabular-nums}",
			".tdt_heroHitTrack{height:6px;background:var(--tdt-fill-2);border-radius:999px;overflow:hidden}",
			".tdt_heroHitFill{height:100%;background:linear-gradient(90deg,var(--tdt-green),color-mix(in srgb,var(--tdt-green) 60%,#fff));border-radius:inherit;min-width:2px;transition:width .35s ease}",
			// Trend chart
			".tdt_trend{box-sizing:border-box;border:1px solid var(--dsw-alias-border-l2);background:var(--tdt-fill-1);border-radius:12px;padding:10px 8px 6px;display:flex;flex-direction:column;gap:6px}",
			".tdt_legendRow{display:flex;gap:10px;align-items:center;padding:0 4px;flex-wrap:wrap}",
			".tdt_legendItem{display:inline-flex;align-items:center;gap:5px;color:var(--dsw-alias-label-tertiary);font-size:10px;line-height:14px}",
			".tdt_legendDot{width:8px;height:8px;border-radius:3px;flex:none}",
			".tdt_chartWrap{position:relative;width:100%}",
			".tdt_chartTooltip{position:absolute;z-index:5;pointer-events:none;border:1px solid var(--dsw-alias-border-l2);background:var(--dsw-alias-bg-base);border-radius:9px;box-shadow:var(--dsw-shadow-lv1);padding:6px 8px;font-size:11px;line-height:16px;white-space:nowrap;transform:translate(-50%,calc(-100% - 8px))}",
			".tdt_chartTipTitle{color:var(--dsw-alias-label-primary);font-weight:600;margin-bottom:2px}",
			".tdt_chartTipRow{display:flex;align-items:center;gap:5px;color:var(--dsw-alias-label-secondary);font-variant-numeric:tabular-nums}",
			".tdt_chartTipDot{width:7px;height:7px;border-radius:2px;flex:none}",
			// Account
			".tdt_providerPicker{align-items:center;gap:8px;margin:2px 0 8px;font-size:12px;line-height:18px;display:flex}",
			".tdt_providerPickerLabel{color:var(--dsw-alias-label-tertiary);flex:none}",
			".tdt_accountGrid{flex-direction:column;gap:8px;display:flex}",
			".tdt_providerSelect{box-sizing:border-box;min-width:0;flex:1;color:var(--dsw-alias-label-primary);background:var(--dsw-alias-bg-base);border:1px solid var(--dsw-alias-border-l2);border-radius:8px;padding:4px 6px;font:inherit;font-size:12px;line-height:18px}",
			".tdt_accountCard{--tdt-providerAccent:#1f6feb;box-sizing:border-box;border:1px solid var(--dsw-alias-border-l2);background:linear-gradient(135deg,color-mix(in srgb,var(--tdt-providerAccent) 8%,transparent),transparent 42%);border-radius:12px;padding:10px 11px;display:flex;flex-direction:column;gap:9px}",
			".tdt_accountCard[data-provider=deepseek],.tdt_accountCard[data-provider=deepseek-official]{--tdt-providerAccent:#1f6feb}",
			".tdt_accountCard[data-provider=opencode-go]{--tdt-providerAccent:#00a67d}",
			".tdt_accountCard[data-provider=zai],.tdt_accountCard[data-provider=zai-coding-cn]{--tdt-providerAccent:#7656e8}",
			".tdt_accountCard[data-provider=openrouter]{--tdt-providerAccent:#6366f1}",
			".tdt_accountCard[data-provider=moonshotai],.tdt_accountCard[data-provider=moonshotai-cn],.tdt_accountCard[data-provider=kimi],.tdt_accountCard[data-provider=kimi-coding]{--tdt-providerAccent:#e07a1f}",
			".tdt_accountHead{align-items:center;gap:8px;display:flex}",
			".tdt_accountMark{width:24px;height:24px;color:#fff;background:var(--tdt-providerAccent);border-radius:7px;justify-content:center;align-items:center;font-size:10px;font-weight:700;display:flex;box-shadow:0 4px 12px color-mix(in srgb,var(--tdt-providerAccent) 25%,transparent)}",
			".tdt_accountIdentity{min-width:0;flex:1;display:flex;flex-direction:column}",
			".tdt_accountName{color:var(--dsw-alias-label-primary);font-size:13px;font-weight:600;line-height:18px}",
			".tdt_accountPlan{color:var(--dsw-alias-label-tertiary);text-overflow:ellipsis;white-space:nowrap;font-size:10px;line-height:14px;overflow:hidden}",
			".tdt_accountStatus{color:var(--dsw-alias-label-tertiary);background:var(--tdt-fill-2);border-radius:999px;padding:2px 7px;font-size:10px;line-height:16px;white-space:nowrap}",
			".tdt_accountStatus[data-status=ok]{color:var(--tdt-providerAccent);background:color-mix(in srgb,var(--tdt-providerAccent) 12%,transparent)}",
			".tdt_balanceMain{align-items:baseline;gap:8px;display:flex}",
			".tdt_balanceAmount{color:var(--dsw-alias-label-primary);font-size:24px;font-weight:700;line-height:32px;font-variant-numeric:tabular-nums}",
			".tdt_balanceStatus{align-items:center;gap:5px;font-size:12px;line-height:18px;display:inline-flex}",
			".tdt_balanceOk{color:var(--dsw-alias-state-success-primary)}",
			".tdt_balanceBad{color:var(--dsw-alias-state-error-primary)}",
			".tdt_balanceRows{color:var(--dsw-alias-label-secondary);flex-direction:column;gap:2px;font-size:12px;line-height:18px;display:flex}",
			".tdt_balanceRow{justify-content:space-between;display:flex}",
			".tdt_quotaList{flex-direction:column;gap:8px;display:flex}",
			".tdt_quotaRow{display:flex;flex-direction:column;gap:4px}",
			".tdt_quotaMeta{align-items:baseline;gap:8px;display:flex}",
			".tdt_quotaLabel{color:var(--dsw-alias-label-secondary);font-size:11px;line-height:16px}",
			".tdt_quotaValue{color:var(--dsw-alias-label-primary);margin-left:auto;font-size:12px;font-weight:600;line-height:16px;font-variant-numeric:tabular-nums}",
			".tdt_quotaReset{color:var(--dsw-alias-label-caption);font-size:9px;line-height:14px;white-space:nowrap}",
			".tdt_quotaTrack{height:6px;background:var(--tdt-fill-2);border-radius:999px;overflow:hidden}",
			".tdt_quotaFill{height:100%;background:var(--tdt-providerAccent);border-radius:inherit;min-width:2px;transition:width .2s ease}",
			".tdt_quotaEmpty{color:var(--dsw-alias-label-tertiary);margin:0;font-size:11px;line-height:17px}",
			// Heatmap
			".tdt_heat{overflow-x:auto}",
			".tdt_heatHeader{justify-content:space-between;align-items:center;margin-bottom:6px;display:flex}",
			".tdt_heatHeader .tdt_sectionTitle{flex:none;margin:0}",
			".tdt_monthNav{align-items:center;gap:2px;display:flex}",
			".tdt_navButton{cursor:pointer;width:24px;height:24px;color:var(--dsw-alias-label-secondary);background:0 0;border:none;border-radius:6px;justify-content:center;align-items:center;padding:0;display:inline-flex}",
			".tdt_navButton:hover:not(:disabled){color:var(--dsw-alias-label-primary);background:var(--dsw-alias-interactive-bg-hover)}",
			".tdt_navButton:disabled{color:var(--dsw-alias-label-caption);cursor:default}",
			".tdt_monthTitle{color:var(--dsw-alias-label-primary);min-width:88px;font-size:12px;font-weight:500;line-height:24px;text-align:center;font-variant-numeric:tabular-nums}",
			".tdt_todayButton{cursor:pointer;color:var(--dsw-alias-label-secondary);background:0 0;border:none;border-radius:6px;padding:0 6px;font-size:11px;line-height:24px}",
			".tdt_todayButton:hover{color:var(--dsw-alias-label-primary);background:var(--dsw-alias-interactive-bg-hover)}",
			".tdt_monthGrid{flex-direction:column;gap:4px;width:100%;display:flex}",
			".tdt_weekHeader{color:var(--dsw-alias-label-tertiary);grid-template-columns:repeat(7,1fr);gap:4px;display:grid}",
			".tdt_weekLabel{font-size:10px;line-height:16px;text-align:center}",
			".tdt_heatRow{grid-template-columns:repeat(7,1fr);gap:4px;display:grid}",
			".tdt_cell{aspect-ratio:1/1;min-width:0;width:100%;border-radius:8px;background:var(--tdt-cellEmpty);border:0;padding:0;cursor:pointer;justify-content:center;align-items:center;font-family:inherit;display:flex}",
			".tdt_cell:hover{box-shadow:0 0 0 1px var(--dsw-alias-label-secondary)}",
			".tdt_cellToday{box-shadow:0 0 0 1px var(--tdt-blue)}",
			".tdt_cellToday:hover{box-shadow:0 0 0 1px var(--tdt-blue)}",
			".tdt_cellSelected{box-shadow:0 0 0 2px var(--dsw-alias-label-primary)}",
			".tdt_cellSelected:hover{box-shadow:0 0 0 2px var(--dsw-alias-label-primary)}",
			".tdt_cellDay{font-size:12px;font-weight:700;line-height:1;font-variant-numeric:tabular-nums;pointer-events:none}",
			".tdt_emptyCell{aspect-ratio:1/1;min-width:0;width:100%}",
			".tdt_legend{align-items:center;gap:4px;margin-top:6px;font-size:10px;line-height:14px;color:var(--dsw-alias-label-tertiary);display:flex}",
			".tdt_legendSwatch{width:10px;height:10px;border-radius:2px;background:var(--tdt-fill-2)}",
			".tdt_days{flex-direction:column;display:flex}",
			".tdt_day{width:100%;min-height:30px;align-items:center;gap:8px;border:0;background:0 0;border-bottom:1px solid var(--dsw-alias-border-l1);padding:5px 0;font:inherit;text-align:left;cursor:pointer;display:flex}",
			".tdt_day:last-child{border-bottom:0}",
			".tdt_day:hover{background:var(--dsw-alias-interactive-bg-hover)}",
			".tdt_dayDate{color:var(--dsw-alias-label-secondary);flex:none;width:104px;font-size:12px;line-height:18px;font-variant-numeric:tabular-nums}",
			".tdt_dayTokens{color:var(--dsw-alias-label-primary);flex:none;font-size:12px;line-height:18px;font-variant-numeric:tabular-nums}",
			".tdt_dayHit{color:var(--dsw-alias-label-tertiary);flex:none;width:52px;font-size:11px;line-height:18px;font-variant-numeric:tabular-nums;text-align:right}",
			".tdt_dayBarTrack{flex:1;min-width:24px;height:6px;background:var(--tdt-fill-2);border-radius:2px;overflow:hidden}",
			".tdt_dayBar{background:var(--tdt-blue);border-radius:2px;height:100%;min-width:4px;opacity:.7}",
			// Day detail
			".tdt_detailHeader{align-items:center;gap:8px;display:flex}",
			".tdt_back{cursor:pointer;width:26px;height:26px;color:var(--dsw-alias-label-secondary);background:0 0;border:none;border-radius:6px;justify-content:center;align-items:center;padding:0;display:inline-flex;flex:none}",
			".tdt_back:hover{color:var(--dsw-alias-label-primary);background:var(--dsw-alias-interactive-bg-hover)}",
			".tdt_detailDate{color:var(--dsw-alias-label-primary);font-size:13px;font-weight:500;line-height:20px}",
			".tdt_detailHit{color:var(--dsw-alias-label-tertiary);margin-left:auto;font-size:11px;line-height:20px;font-variant-numeric:tabular-nums}",
			".tdt_detailSummary{color:var(--dsw-alias-label-secondary);margin:6px 0 8px;font-size:12px;line-height:18px;font-variant-numeric:tabular-nums}",
			".tdt_modelRow{border:1px solid var(--dsw-alias-border-l2);border-radius:10px;margin-bottom:8px;padding:8px 10px;display:flex;flex-direction:column;gap:4px}",
			".tdt_modelRow:last-child{margin-bottom:0}",
			".tdt_modelHead{align-items:center;gap:8px;display:flex}",
			".tdt_modelName{color:var(--dsw-alias-label-primary);min-width:0;text-overflow:ellipsis;white-space:nowrap;flex:1;font-size:12px;font-weight:500;line-height:18px;overflow:hidden}",
			".tdt_modelTokens{color:var(--dsw-alias-label-primary);flex:none;font-size:12px;line-height:18px;font-variant-numeric:tabular-nums}",
			".tdt_modelHit{color:var(--dsw-alias-label-tertiary);flex:none;width:56px;font-size:11px;line-height:18px;font-variant-numeric:tabular-nums;text-align:right}",
			".tdt_modelBarTrack{background:var(--tdt-fill-2);border-radius:2px;height:5px;overflow:hidden}",
			".tdt_modelBar{background:var(--tdt-blue);border-radius:2px;height:5px}",
			".tdt_modelMeta{color:var(--dsw-alias-label-tertiary);font-size:11px;line-height:16px;font-variant-numeric:tabular-nums}",
			".tdt_footerNote{color:var(--dsw-alias-label-caption);margin-top:10px;font-size:11px;line-height:16px;font-variant-numeric:tabular-nums}",
			".tdt_version{color:var(--dsw-alias-label-caption);margin-top:2px;font-size:10px;line-height:14px;opacity:.7}"
		].join("");
		const tagId = "dsh-token-data/TokenData.module.css";
		if (typeof document !== "undefined" && document.querySelector("style[data-plugin-css=" + JSON.stringify(tagId) + "]") === null) {
			const tag = document.createElement("style");
			tag.dataset.plugin = "dsh-token-data";
			tag.dataset.pluginCss = tagId;
			tag.textContent = css;
			document.head.appendChild(tag);
		}
		const S = {
			layer: "tdt_layer",
			rail: "tdt_rail",
			footerButtons: "tdt_footerButtons",
			badge: "tdt_badge",
			badgeLabel: "tdt_badgeLabel",
			badgeCount: "tdt_badgeCount",
			panel: "tdt_panel",
			header: "tdt_header",
			headerLeft: "tdt_headerLeft",
			title: "tdt_title",
			headerActions: "tdt_headerActions",
			iconButton: "tdt_iconButton",
			refreshSpin: "tdt_refreshSpin",
			body: "tdt_body",
			section: "tdt_section",
			sectionTitle: "tdt_sectionTitle",
			note: "tdt_note",
			error: "tdt_error",
			retry: "tdt_retry",
			stale: "tdt_stale",
			hero: "tdt_hero",
			heroCard: "tdt_heroCard",
			heroValue: "tdt_heroValue",
			heroExact: "tdt_heroExact",
			heroLabel: "tdt_heroLabel",
			heroHit: "tdt_heroHit",
			heroHitHead: "tdt_heroHitHead",
			heroHitLabel: "tdt_heroHitLabel",
			heroHitValue: "tdt_heroHitValue",
			heroHitTrack: "tdt_heroHitTrack",
			heroHitFill: "tdt_heroHitFill",
			trend: "tdt_trend",
			legendRow: "tdt_legendRow",
			legendItem: "tdt_legendItem",
			legendDot: "tdt_legendDot",
			chartWrap: "tdt_chartWrap",
			chartTooltip: "tdt_chartTooltip",
			chartTipTitle: "tdt_chartTipTitle",
			chartTipRow: "tdt_chartTipRow",
			chartTipDot: "tdt_chartTipDot",
			providerPicker: "tdt_providerPicker",
			providerPickerLabel: "tdt_providerPickerLabel",
			providerSelect: "tdt_providerSelect",
			accountCard: "tdt_accountCard",
			accountHead: "tdt_accountHead",
			accountMark: "tdt_accountMark",
			accountIdentity: "tdt_accountIdentity",
			accountName: "tdt_accountName",
			accountPlan: "tdt_accountPlan",
			accountStatus: "tdt_accountStatus",
			balanceMain: "tdt_balanceMain",
			balanceAmount: "tdt_balanceAmount",
			balanceStatus: "tdt_balanceStatus",
			balanceOk: "tdt_balanceOk",
			balanceBad: "tdt_balanceBad",
			balanceRows: "tdt_balanceRows",
			balanceRow: "tdt_balanceRow",
			quotaList: "tdt_quotaList",
			quotaRow: "tdt_quotaRow",
			quotaMeta: "tdt_quotaMeta",
			quotaLabel: "tdt_quotaLabel",
			quotaValue: "tdt_quotaValue",
			quotaReset: "tdt_quotaReset",
			quotaTrack: "tdt_quotaTrack",
			quotaFill: "tdt_quotaFill",
			quotaEmpty: "tdt_quotaEmpty",
			heat: "tdt_heat",
			heatHeader: "tdt_heatHeader",
			monthNav: "tdt_monthNav",
			navButton: "tdt_navButton",
			monthTitle: "tdt_monthTitle",
			todayButton: "tdt_todayButton",
			monthGrid: "tdt_monthGrid",
			weekHeader: "tdt_weekHeader",
			weekLabel: "tdt_weekLabel",
			heatRow: "tdt_heatRow",
			cell: "tdt_cell",
			cellSelected: "tdt_cellSelected",
			cellToday: "tdt_cellToday",
			cellDay: "tdt_cellDay",
			emptyCell: "tdt_emptyCell",
			legend: "tdt_legend",
			legendSwatch: "tdt_legendSwatch",
			days: "tdt_days",
			day: "tdt_day",
			dayDate: "tdt_dayDate",
			dayTokens: "tdt_dayTokens",
			dayHit: "tdt_dayHit",
			dayBar: "tdt_dayBar",
			dayBarTrack: "tdt_dayBarTrack",
			detailHeader: "tdt_detailHeader",
			back: "tdt_back",
			detailDate: "tdt_detailDate",
			detailHit: "tdt_detailHit",
			detailSummary: "tdt_detailSummary",
			modelRow: "tdt_modelRow",
			modelHead: "tdt_modelHead",
			modelName: "tdt_modelName",
			modelTokens: "tdt_modelTokens",
			modelHit: "tdt_modelHit",
			modelBarTrack: "tdt_modelBarTrack",
			modelBar: "tdt_modelBar",
			modelMeta: "tdt_modelMeta",
			footerNote: "tdt_footerNote",
			version: "tdt_version"
		};
		//#endregion

		//#region helpers
		/** Local `YYYY-MM-DD` for a Date. */
		function dayKeyOf(date) {
			const month = String(date.getMonth() + 1).padStart(2, "0");
			const day = String(date.getDate()).padStart(2, "0");
			return `${date.getFullYear()}-${month}-${day}`;
		}

		/** Today's local `YYYY-MM-DD`. */
		function todayKey() {
			return dayKeyOf(new Date());
		}

		/** Current month key `YYYY-MM`. */
		function currentMonthKey() {
			const now = new Date();
			return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
		}

		/** Shift a `YYYY-MM` key by a signed month delta. */
		function shiftMonth(key, delta) {
			const [year, month] = key.split("-").map(Number);
			const date = new Date(year, month - 1 + delta, 1);
			return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`;
		}

		/** Localized `YYYY-MM` → e.g. "2026年8月" / "Aug 2026". */
		function monthLabelOf(key, translate) {
			const [year, month] = key.split("-").map(Number);
			return translate("month.year", { year, month: monthName(month - 1, translate) });
		}

		/** Group thousands. */
		function fmt(n) {
			return String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ",");
		}

		/**
		 * cc-switch-style locale-aware compact formatting:
		 *   zh/ja → 亿 / 万 ; en/other → B / M / K.
		 * Hero headlines pass shortDecimals=1; the exact secondary badge uses 2.
		 */
		function formatTokensShort(value, lang, shortDecimals) {
			const decimals = shortDecimals === 2 ? 2 : 1;
			if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) return "0";
			const zhLanguage = /^zh|^ja/i.test(String(lang || ""));
			if (zhLanguage) {
				if (value >= 1e8) return `${(value / 1e8).toFixed(2)} 亿`;
				if (value >= 1e4) return `${(value / 1e4).toFixed(decimals)} 万`;
				return fmt(Math.round(value));
			}
			if (value >= 1e9) return `${(value / 1e9).toFixed(2)}B`;
			if (value >= 1e6) return `${(value / 1e6).toFixed(2)}M`;
			if (value >= 1e3) return `${(value / 1e3).toFixed(decimals)}K`;
			return fmt(Math.round(value));
		}

		/** One-decimal compact form for the footer badge (`39.7M`), locale-neutral. */
		function fmtCompact(n) {
			if (typeof n !== "number" || !Number.isFinite(n) || n <= 0) return "0";
			if (n >= 1e9) return `${(n / 1e9).toFixed(2)}B`;
			if (n >= 1e6) return `${(n / 1e6).toFixed(1)}M`;
			if (n >= 1e3) return `${(n / 1e3).toFixed(1)}K`;
			return String(Math.round(n));
		}

		/** Hit-rate display: null/undefined → "—". */
		function fmtHit(hitRate, digits) {
			if (hitRate === null || hitRate === void 0) return "—";
			const d = digits === void 0 ? 0 : digits;
			return `${hitRate.toFixed(d)}%`;
		}

		/** Currency-aware amount: `¥ 36.44` / `$ 12.00` (Intl, fallback keeps raw value). */
		function fmtCurrency(amount, currency) {
			if (amount === void 0 || amount === null) return "—";
			const numeric = Number(amount);
			if (!Number.isFinite(numeric)) return "—";
			try {
				return new Intl.NumberFormat(undefined, { style: "currency", currency: currency ?? "CNY" }).format(numeric);
			} catch {
				return `${currency ?? "CNY"} ${amount}`;
			}
		}

		/** Per-request staleness guard: only the most recent start may isCurrent(). */
		function createLoader() {
			let current = 0;
			return {
				start: () => ++current,
				isCurrent: (id) => id === current
			};
		}

		/**
		 * Normalize the server's provider directory into selector choices.
		 *
		 * The Harness provider catalogue lists every route a family could serve
		 * (dozens of `pending` entries with no adapter and no credential), which
		 * would bury the two or three accounts this panel can actually report. A
		 * choice must therefore either carry an account adapter or be a configured
		 * route; the unfiltered catalogue stays available through `{ all: true }`.
		 */
		function buildProviderChoices(providers, options = {}) {
			if (!Array.isArray(providers)) return [];
			const normalized = providers
				.filter((provider) => provider !== null && typeof provider === "object" && typeof provider.id === "string")
				.map((provider) => ({
					...provider,
					displayName: typeof provider.displayName === "string" && provider.displayName.length > 0 ? provider.displayName : provider.id,
					accountMode: provider.accountMode ?? "balance"
				}));
			if (options.all === true) return normalized;
			const relevant = normalized.filter((provider) => (provider.adapter !== void 0 && provider.adapter !== null) || provider.configured === true);
			// Configured accounts are the only ones worth a selector row. When the
			// install has none, fall back to every adapter-bearing route so the panel
			// still explains what it can report instead of showing an empty box.
			const configured = relevant.filter((provider) => provider.configured === true);
			const pool = configured.length > 0 ? configured : relevant;
			return pool
				.map((provider, index) => ({ provider, index }))
				.sort((left, right) => Number(right.provider.configured === true) - Number(left.provider.configured === true) || left.index - right.index)
				.map((entry) => entry.provider);
		}

		/** Locale-safe template interpolation: `t("key", {a})` replaces `{a}`. */
		function interpolate(template, params) {
			if (params === void 0) return template;
			return template.replace(/\{(\w+)\}/g, (match, key) => (Object.hasOwn(params, key) ? String(params[key]) : match));
		}
		//#endregion

		//#region robust fetch
		/** Classified client-side fetch failures → friendly, localized messages. */
		function fetchErrorKind(error) {
			if (error && error.kind) return error.kind;
			if (error && (error.name === "AbortError" || error.name === "TimeoutError")) return "timeout";
			if (error instanceof TypeError) return "network";
			if (error && error.httpStatus) return "http";
			if (error instanceof DOMException && error.name === "AbortError") return "timeout";
			return "unknown";
		}

		/** Build a categorized Error carrying `kind` and optional `httpStatus`. */
		function categoryError(kind, message, httpStatus) {
			const error = new Error(message);
			error.kind = kind;
			if (httpStatus !== void 0) error.httpStatus = httpStatus;
			return error;
		}

		/**
		 * Fetch a JSON endpoint with a timeout, classified error messages, and
		 * transparent retry-with-backoff for transient (network/timeout) failures.
		 * HTTP-level errors (4xx/5xx) are surfaced immediately — they represent a
		 * real server response, not a flaky connection.
		 */
		async function fetchJsonWithRetry(path, { retries = 2, timeoutMs = 15000 } = {}) {
			const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
			let lastError = null;
			for (let attempt = 0; attempt <= retries; attempt += 1) {
				if (attempt > 0) await sleep(350 * attempt);
				const controller = new AbortController();
				const timer = setTimeout(() => controller.abort(), timeoutMs);
				try {
					const response = await fetch(path, {
						headers: { accept: "application/json" },
						signal: controller.signal,
						cache: "no-store"
					});
					if (!response.ok) throw categoryError("http", `HTTP ${response.status}`, response.status);
					const payload = await response.json();
					if (payload === null || typeof payload !== "object") throw categoryError("parse", "unexpected response");
					return payload;
				} catch (error) {
					clearTimeout(timer);
					const kind = fetchErrorKind(error);
					if (kind === "http" || kind === "parse") throw error; // real response → no retry
					lastError = error;
					if (attempt < retries) continue;
				}
			}
			throw categoryError(fetchErrorKind(lastError), lastError instanceof Error ? lastError.message : String(lastError));
		}

		/** Map a classified fetch error to a localized message. */
		function fetchErrorLabel(error, translate, fallback) {
			if (error === null || error === void 0) return fallback;
			const kind = fetchErrorKind(error);
			if (kind === "network") return translate("error.network");
			if (kind === "timeout") return translate("error.timeout");
			if (kind === "http") return translate("error.http", { status: error.httpStatus ?? "?" });
			if (kind === "parse") return translate("error.parse");
			return error instanceof Error ? error.message : String(error);
		}

		/** Module-level cache so a transient failure never blanks the panel. */
		let lastUsagePayload = null;
		let lastAccountPayloads = {};
		//#endregion

		//#region heatmap
		/**
		 * Build one month's calendar heatmap: weeks as rows (Mon-first), only
		 * the month's own days, padded with null placeholders.
		 */
		function buildMonthHeatmap(dayMap, year, month) {
			const first = new Date(year, month, 1);
			const daysInMonth = new Date(year, month + 1, 0).getDate();
			const lead = (first.getDay() + 6) % 7; // Monday = 0
			const weeks = [];
			let max = 0;
			for (let w = 0; w * 7 < lead + daysInMonth; w += 1) {
				const week = [];
				for (let d = 0; d < 7; d += 1) {
					const dayNum = w * 7 + d - lead + 1;
					if (dayNum < 1 || dayNum > daysInMonth) {
						week.push(null);
						continue;
					}
					const date = new Date(year, month, dayNum);
					const key = dayKeyOf(date);
					const entry = dayMap.get(key);
					const tokens = entry?.tokens ?? 0;
					week.push({ key, day: dayNum, tokens, hitRate: entry?.cacheHitRate ?? null });
					if (tokens > max) max = tokens;
				}
				weeks.push(week);
			}
			return { weeks, max };
		}

		/** Codex-style blue cell color: continuous square-root mapping, rgba for multi-theme. */
		const BLUE_RGB = [31, 111, 235];
		const CELL_EMPTY = "rgba(128,128,128,0.16)";
		function cellColor(tokens, max) {
			if (tokens <= 0) {
				return { background: CELL_EMPTY, color: "var(--dsw-alias-label-secondary)" };
			}
			const ratio = max > 0 ? Math.sqrt(tokens / max) : 1;
			const alpha = Math.min(1, 0.22 + 0.78 * ratio);
			return {
				background: `rgba(${BLUE_RGB[0]}, ${BLUE_RGB[1]}, ${BLUE_RGB[2]}, ${alpha.toFixed(3)})`,
				color: alpha >= 0.6 ? "rgba(255,255,255,0.95)" : "var(--dsw-alias-label-primary)"
			};
		}
		//#endregion

		//#region trend chart
		/**
		 * Compact stacked-area SVG chart for the last N days' token usage.
		 * Series are normalized to the day with the largest combined total.
		 * Hovering shows a vertical guide line + floating tooltip.
		 */
		function TrendChart({ items, labels, translate, onSelect, selectedKey }) {
			const W = 396, H = 128;
			const padL = 34, padR = 8, padT = 10, padB = 18;
			const innerW = W - padL - padR;
			const innerH = H - padT - padB;
			const n = items.length;
			const [hover, setHover] = react.useState(null);
			const series = [
				{ key: "input", color: "var(--tdt-blue)", label: translate("usage.input") },
				{ key: "output", color: "var(--tdt-green)", label: translate("usage.output") },
				{ key: "cacheRead", color: "var(--tdt-purple)", label: translate("usage.cacheRead") }
			];
			const totals = items.map((item) => series.reduce((sum, s) => sum + (item[s.key] ?? 0), 0));
			const maxTotal = Math.max(1, ...totals);
			const x = (i) => padL + (n <= 1 ? innerW / 2 : innerW * i / (n - 1));
			const y = (v) => padT + innerH - Math.max(0, v) / maxTotal * innerH;
			// Cumulative stack per series (bottom-up).
			const cum = series.map((_, si) => items.map((_, i) => {
				let acc = 0;
				for (let k = 0; k <= si; k += 1) acc += items[i][series[k].key] ?? 0;
				return acc;
			}));
			const areaPath = (si) => {
				const top = cum[si];
				const bottom = si === 0 ? items.map(() => 0) : cum[si - 1];
				let path = `M ${x(0).toFixed(1)} ${y(top[0]).toFixed(1)}`;
				for (let i = 1; i < n; i += 1) path += ` L ${x(i).toFixed(1)} ${y(top[i]).toFixed(1)}`;
				for (let i = n - 1; i >= 0; i -= 1) path += ` L ${x(i).toFixed(1)} ${y(bottom[i]).toFixed(1)}`;
				path += " Z";
				return path;
			};
			const gridLine = (fraction) => y(maxTotal * fraction);
			const hoverItem = hover !== null && items[hover] ? {
				item: items[hover],
				label: labels[hover],
				index: hover
			} : null;
			return react_jsx_runtime.jsxs("div", {
				className: S.trend,
				children: [
					react_jsx_runtime.jsxs("div", {
						className: S.legendRow,
						children: series.map((s) => react_jsx_runtime.jsxs("span", {
							className: S.legendItem,
							children: [
								react_jsx_runtime.jsx("span", { className: S.legendDot, style: { background: s.color } }),
								s.label
							]
						}, s.key))
					}),
					react_jsx_runtime.jsxs("div", {
						className: S.chartWrap,
						onMouseLeave: () => setHover(null),
						children: [
							react_jsx_runtime.jsx("svg", {
								viewBox: `0 0 ${W} ${H}`,
								width: "100%",
								height: H,
								"aria-label": translate("usage.trend"),
								role: "img",
								children: [
									[0.25, 0.5, 0.75, 1].map((f) => react_jsx_runtime.jsx("line", {
										x1: padL, x2: W - padR, y1: gridLine(f), y2: gridLine(f),
										stroke: "var(--dsw-alias-border-l1)", strokeWidth: 1, strokeDasharray: "3 3"
									}, `grid-${f}`)),
									series.map((s, si) => react_jsx_runtime.jsx("path", {
										d: areaPath(si),
										fill: s.color,
										fillOpacity: 0.28,
										stroke: s.color,
										strokeWidth: 1.4,
										strokeLinejoin: "round"
									}, `area-${s.key}`)),
									labels.map((label, i) => (i === 0 || i === n - 1 || i % Math.max(1, Math.ceil(n / 7)) === 0) ? react_jsx_runtime.jsx("text", {
										x: x(i), y: H - 5,
										// Edge labels anchor inward so the viewBox never clips them.
										textAnchor: i === 0 ? "start" : i === n - 1 ? "end" : "middle",
										fill: "var(--dsw-alias-label-caption)", fontSize: 9,
										children: label
									}, `xlabel-${i}`) : null),
									padL > 0 && react_jsx_runtime.jsx("text", {
										x: 2, y: y(maxTotal), fill: "var(--dsw-alias-label-caption)", fontSize: 9,
										children: formatTokensShort(maxTotal, null, 1)
									}, "ymax"),
									hover !== null && react_jsx_runtime.jsx("line", {
										x1: x(hover), x2: x(hover), y1: padT, y2: padT + innerH,
										stroke: "var(--dsw-alias-label-tertiary)", strokeWidth: 1, strokeDasharray: "2 2"
									}, "guide"),
									react_jsx_runtime.jsx("rect", {
										x: padL, y: padT, width: innerW, height: innerH,
										fill: "transparent", style: { cursor: "crosshair" },
										onMouseMove: (event) => {
											const rect = event.currentTarget.getBoundingClientRect();
											const rel = (event.clientX - rect.left) / rect.width * innerW;
											const idx = Math.min(n - 1, Math.max(0, Math.round(rel / (innerW / Math.max(1, n - 1)))));
											setHover(idx);
										},
										onClick: () => {
											if (hoverItem !== null && typeof onSelect === "function") onSelect(items[hoverItem.index].date);
										}
									}, "hit")
								]
							}),
							hoverItem !== null && react_jsx_runtime.jsx("div", {
								className: S.chartTooltip,
								style: { left: `${x(hoverItem.index) / W * 100}%`, top: `${padT / H * 100}%` },
								children: [
									react_jsx_runtime.jsx("div", { className: S.chartTipTitle, children: hoverItem.label }),
									series.map((s) => react_jsx_runtime.jsxs("div", {
										className: S.chartTipRow,
										children: [
											react_jsx_runtime.jsx("span", { className: S.chartTipDot, style: { background: s.color } }),
											react_jsx_runtime.jsx("span", { children: `${s.label} ${fmt(hoverItem.item[s.key] ?? 0)}` })
										]
									}, s.key))
								]
							})
						]
					})
				]
			});
		}
		//#endregion

		//#region TokenDataPanel
		/**
		 * Sidebar footer action: badge + floating panel with balances, quota,
		 * Hero summary, trend chart, heatmap and per-day model breakdowns.
		 */
		function TokenDataPanel({ wide, t }) {
			const translate = (key, params) => interpolate(t !== void 0 ? t(key) : key, params);
			const [open, setOpen] = react.useState(false);
			const [usage, setUsage] = react.useState(lastUsagePayload);
			const [usageError, setUsageError] = react.useState(null);
			const [usageStale, setUsageStale] = react.useState(false);
			const [refreshing, setRefreshing] = react.useState(false);
			const [selectedDay, setSelectedDay] = react.useState(null);
			const [viewMonth, setViewMonth] = react.useState(() => currentMonthKey());
			const [providers, setProviders] = react.useState([]);
			const [providersLoaded, setProvidersLoaded] = react.useState(false);
			const [selectedProvider, setSelectedProvider] = react.useState(null);
			const [account, setAccount] = react.useState(null);
			const [accountLoading, setAccountLoading] = react.useState(false);
			const [accountError, setAccountError] = react.useState(null);
			const [refreshedAt, setRefreshedAt] = react.useState(null);
			const mountedRef = react.useRef(true);
			const usageLoaderRef = react.useRef(null);
			const accountLoaderRef = react.useRef(null);
			if (usageLoaderRef.current === null) usageLoaderRef.current = createLoader();
			if (accountLoaderRef.current === null) accountLoaderRef.current = createLoader();
			const providerChoices = react.useMemo(() => buildProviderChoices(providers), [providers]);
			const selectedProviderInfo = providerChoices.find((provider) => provider.id === selectedProvider) ?? null;

			const markError = (translateFn, error) => `${translateFn("error.prefix")}${fetchErrorLabel(error, translateFn, "")}`;

			const loadUsage = react.useCallback((opts = {}) => {
				const seq = usageLoaderRef.current.start();
				setUsageError(null);
				setRefreshing(true);
				// The aggregation is incremental, so a warm server answers in
				// milliseconds; the long ceiling exists for the ONE cold run after a
				// restart (a first-ever fold decodes every stored session log).
				fetchJsonWithRetry("/api/usage-stats/usage", { retries: 1, timeoutMs: 45000 }).then((payload) => {
					if (!mountedRef.current || !usageLoaderRef.current.isCurrent(seq)) return;
					if (payload.ok !== true) {
						setUsageError(payload.message ?? translate("usage.errorGeneric"));
						return;
					}
					lastUsagePayload = payload;
					setUsage(payload);
					setUsageStale(false);
					setRefreshedAt(Date.now());
				}).catch((error) => {
					if (!mountedRef.current || !usageLoaderRef.current.isCurrent(seq)) return;
					if (lastUsagePayload !== null) {
						setUsage(lastUsagePayload);
						setUsageStale(true);
						setUsageError(null);
					} else {
						setUsageError(markError(translate, error));
					}
				}).finally(() => {
					if (mountedRef.current && usageLoaderRef.current.isCurrent(seq)) setRefreshing(false);
				});
			}, []);

			const loadProviders = react.useCallback(() => {
				fetchJsonWithRetry("/api/usage-stats/providers", { retries: 1, timeoutMs: 25000 }).then((payload) => {
					if (!mountedRef.current) return;
					if (payload.ok !== true) { setProvidersLoaded(true); return; }
					const list = Array.isArray(payload.providers) ? payload.providers : [];
					setProviders(list);
					setProvidersLoaded(true);
				}).catch(() => { setProvidersLoaded(true); });
			}, []);

			const loadAccount = react.useCallback((providerId, force = false) => {
				const seq = accountLoaderRef.current.start();
				setAccountLoading(true);
				setAccountError(null);
				const target = providerId;
				if (target === null) { setAccountLoading(false); setAccountError(translate("account.noProviders")); return; }
				const query = `?provider=${encodeURIComponent(target)}${force ? "&refresh=1" : ""}`;
				fetchJsonWithRetry(`/api/usage-stats/account${query}`, { retries: 1, timeoutMs: 25000 }).then((payload) => {
					if (!mountedRef.current || !accountLoaderRef.current.isCurrent(seq)) return;
					if (payload.ok !== true) { setAccountError(payload.message ?? translate("account.errorGeneric")); return; }
					lastAccountPayloads[target] = payload.account;
					setAccount(payload.account);
					setRefreshedAt(payload.account?.fetchedAt ?? Date.now());
				}).catch((error) => {
					if (!mountedRef.current || !accountLoaderRef.current.isCurrent(seq)) return;
					if (lastAccountPayloads[target] !== void 0) {
						setAccount(lastAccountPayloads[target]);
						setAccountError(null);
					} else {
						setAccountError(markError(translate, error));
					}
				}).finally(() => {
					if (mountedRef.current && accountLoaderRef.current.isCurrent(seq)) setAccountLoading(false);
				});
			}, []);

			react.useEffect(() => {
				mountedRef.current = true;
				return () => { mountedRef.current = false; };
			}, []);

			// Keep exactly one valid provider selected across responses.
			react.useEffect(() => {
				if (!providersLoaded || providerChoices.length === 0) return;
				setSelectedProvider((current) => {
					if (current !== null && providerChoices.some((provider) => provider.id === current)) return current;
					return providerChoices.find((provider) => provider.id === "deepseek-official" && provider.configured)?.id
						?? providerChoices.find((provider) => provider.id === "deepseek")?.id
						?? providerChoices.find((provider) => provider.configured)?.id
						?? providerChoices[0].id;
				});
			}, [providerChoices, providersLoaded]);

			// The footer badge shows today's total without the panel being opened, so
			// the first load happens on mount; opening the panel refreshes it again.
			react.useEffect(() => {
				loadUsage();
				loadProviders();
			}, [loadUsage, loadProviders]);

			react.useEffect(() => {
				if (!open) return;
				loadUsage();
				loadProviders();
				const usageTimer = window.setInterval(() => loadUsage(), 60000);
				const providerTimer = window.setInterval(loadProviders, 300000);
				return () => {
					window.clearInterval(usageTimer);
					window.clearInterval(providerTimer);
				};
			}, [open, loadUsage, loadProviders]);

			react.useEffect(() => {
				if (!open || selectedProvider === null) return;
				loadAccount(selectedProvider);
				const timer = window.setInterval(() => loadAccount(selectedProvider), 300000);
				return () => { window.clearInterval(timer); };
			}, [open, selectedProvider, loadAccount]);

			const dayMap = react.useMemo(() => {
				const map = new Map();
				if (usage !== null && Array.isArray(usage.days)) {
					for (const day of usage.days) map.set(day.date, day);
				}
				return map;
			}, [usage]);

			react.useEffect(() => {
				if (selectedDay !== null && !dayMap.has(selectedDay)) setSelectedDay(null);
			}, [dayMap, selectedDay]);

			react.useEffect(() => {
				const current = currentMonthKey();
				if (viewMonth > current) setViewMonth(current);
			}, [viewMonth]);

			const heat = react.useMemo(() => {
				const [year, monthOneBased] = viewMonth.split("-").map(Number);
				return buildMonthHeatmap(dayMap, year, monthOneBased - 1);
			}, [dayMap, viewMonth]);

			const stats = react.useMemo(() => {
				if (usage === null || !Array.isArray(usage.days)) return null;
				const today = todayKey();
				const month = today.slice(0, 7);
				let dayTokens = 0;
				let monthTokens = 0;
				let total = usage.total?.tokens ?? 0;
				let todayHit = null;
				for (const day of usage.days) {
					if (day.date === today) { dayTokens = day.tokens ?? 0; todayHit = day.cacheHitRate ?? null; }
					if (day.date.startsWith(month)) monthTokens += day.tokens ?? 0;
				}
				return { dayTokens, monthTokens, total, todayHit };
			}, [usage]);

			// Trend series: last 28 calendar days, ascending, each with input/output/cacheRead.
			const trend = react.useMemo(() => {
				if (usage === null || !Array.isArray(usage.days)) return { items: [], labels: [] };
				const map = new Map();
				for (const day of usage.days) map.set(day.date, day);
				const items = [];
				const labels = [];
				const now = new Date();
				for (let back = 27; back >= 0; back -= 1) {
					const date = new Date(now.getFullYear(), now.getMonth(), now.getDate() - back);
					const key = dayKeyOf(date);
					const entry = map.get(key);
					items.push({
						date: key,
						input: entry?.inputTokens ?? 0,
						output: entry?.outputTokens ?? 0,
						cacheRead: entry?.cacheReadTokens ?? 0
					});
					labels.push(`${String(date.getMonth() + 1).padStart(2, "0")}/${String(date.getDate()).padStart(2, "0")}`);
				}
				return { items, labels };
			}, [usage]);

			const recent = react.useMemo(() => {
				if (usage === null || !Array.isArray(usage.days)) return [];
				const cutoff = new Date();
				cutoff.setDate(cutoff.getDate() - 13);
				const cutoffKey = dayKeyOf(cutoff);
				return usage.days.filter((day) => day.date >= cutoffKey && day.date <= todayKey()).reverse();
			}, [usage]);

			const selectedEntry = selectedDay !== null ? dayMap.get(selectedDay) ?? null : null;
			const badgeCount = stats !== null ? fmtCompact(stats.dayTokens) : null;

			const retry = () => {
				loadUsage({ force: true });
				loadProviders();
				if (selectedProvider !== null) loadAccount(selectedProvider, true);
			};

			const updatedLabel = refreshedAt === null ? "" : translate("panel.updatedAt", {
				time: new Date(refreshedAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })
			});

			return react_jsx_runtime.jsxs("div", {
				className: wide ? S.layer : `${S.layer} ${S.rail}`,
				children: [
					open && react_jsx_runtime.jsxs("section", {
						className: S.panel,
						"data-token-data-panel": true,
						"aria-label": translate("panel.title"),
						children: [
							react_jsx_runtime.jsxs("header", {
								className: S.header,
								children: [
									react_jsx_runtime.jsxs("div", {
										className: S.headerLeft,
										children: [
											react_jsx_runtime.jsx(IconData, { size: 16 }),
											react_jsx_runtime.jsx("span", { className: S.title, children: translate("panel.title") })
										]
									}),
									react_jsx_runtime.jsxs("div", {
										className: S.headerActions,
										children: [
											react_jsx_runtime.jsx("button", {
												type: "button",
												className: S.iconButton,
												title: translate("action.refresh"),
												"aria-label": translate("action.refresh"),
												onClick: retry,
												children: react_jsx_runtime.jsx("span", { className: refreshing ? S.refreshSpin : void 0, children: react_jsx_runtime.jsx(IconRefresh, { size: 14 }) })
											}),
											react_jsx_runtime.jsx("button", {
												type: "button",
												className: S.iconButton,
												title: translate("action.close"),
												"aria-label": translate("action.close"),
												onClick: () => setOpen(false),
												children: react_jsx_runtime.jsx(IconClose, { size: 14 })
											})
										]
									})
								]
							}),
							react_jsx_runtime.jsxs("div", {
								className: S.body,
								children: [
									selectedEntry !== null ? react_jsx_runtime.jsx(DayDetail, {
										day: selectedEntry,
										translate,
										onBack: () => setSelectedDay(null)
									}) : react_jsx_runtime.jsxs(react_jsx_runtime.Fragment, {
										children: [
											// Hero summary
											usageError !== null ? react_jsx_runtime.jsxs("div", {
												className: S.error,
												children: [
													react_jsx_runtime.jsx("span", { children: usageError }),
													react_jsx_runtime.jsx("button", { type: "button", className: S.retry, onClick: loadUsage, children: translate("action.retry") })
												]
											}) : null,
											usageStale ? react_jsx_runtime.jsx("p", { className: S.stale, children: translate("error.stale") }) : null,
											stats !== null ? react_jsx_runtime.jsxs(react_jsx_runtime.Fragment, {
												children: [
													react_jsx_runtime.jsxs("div", {
														className: S.hero,
														children: [
															react_jsx_runtime.jsx("div", { className: S.heroCard, style: { "--tdt-accent": "var(--tdt-blue)" }, children: [react_jsx_runtime.jsx("span", { className: S.heroValue, title: `${fmt(stats.dayTokens)}`, children: formatTokensShort(stats.dayTokens, null, 1) }), react_jsx_runtime.jsx("span", { className: S.heroExact, children: fmt(stats.dayTokens) }), react_jsx_runtime.jsx("span", { className: S.heroLabel, children: translate("usage.hero.today") })] }),
															react_jsx_runtime.jsx("div", { className: S.heroCard, style: { "--tdt-accent": "var(--tdt-purple)" }, children: [react_jsx_runtime.jsx("span", { className: S.heroValue, title: `${fmt(stats.monthTokens)}`, children: formatTokensShort(stats.monthTokens, null, 1) }), react_jsx_runtime.jsx("span", { className: S.heroExact, children: fmt(stats.monthTokens) }), react_jsx_runtime.jsx("span", { className: S.heroLabel, children: translate("usage.hero.month") })] }),
															react_jsx_runtime.jsx("div", { className: S.heroCard, style: { "--tdt-accent": "var(--tdt-green)" }, children: [react_jsx_runtime.jsx("span", { className: S.heroValue, title: `${fmt(stats.total)}`, children: formatTokensShort(stats.total, null, 1) }), react_jsx_runtime.jsx("span", { className: S.heroExact, children: fmt(stats.total) }), react_jsx_runtime.jsx("span", { className: S.heroLabel, children: translate("usage.hero.total") })] })
														]
													}),
													stats.todayHit !== null && react_jsx_runtime.jsxs("div", {
														className: S.heroHit,
														children: [
															react_jsx_runtime.jsxs("div", {
																className: S.heroHitHead,
																children: [
																	react_jsx_runtime.jsx("span", { className: S.heroHitLabel, children: translate("usage.hit.today") }),
																	react_jsx_runtime.jsx("span", { className: S.heroHitValue, children: fmtHit(stats.todayHit, 1) })
																]
															}),
															react_jsx_runtime.jsx("div", {
																className: S.heroHitTrack,
																children: react_jsx_runtime.jsx("div", {
																	className: S.heroHitFill,
																	style: { width: `${Math.min(100, stats.todayHit)}%` }
																})
															})
														]
													})
												]
											}) : stats === null && usageError === null ? react_jsx_runtime.jsx("p", { className: S.note, children: translate("usage.loading") }) : null,
											// Trend chart
											usage !== null && usageError === null && trend.items.length > 0 ? react_jsx_runtime.jsxs("div", {
												className: S.section,
												children: [
													react_jsx_runtime.jsx("h3", { className: S.sectionTitle, children: translate("usage.trend") }),
													react_jsx_runtime.jsx(TrendChart, {
														items: trend.items,
														labels: trend.labels,
														translate,
														onSelect: (date) => setSelectedDay(date),
														selectedKey: selectedDay
													})
												]
											}) : null,
											// Account
											react_jsx_runtime.jsx("section", {
												className: S.section,
												children: react_jsx_runtime.jsx("h3", { className: S.sectionTitle, children: translate("account.title") })
											}),
											react_jsx_runtime.jsx(ProviderPicker, {
												providers: providerChoices,
												selectedProvider,
												onSelect: (id) => setSelectedProvider(id),
												translate
											}),
											providerChoices.length === 0 && providersLoaded ? react_jsx_runtime.jsx("p", { className: S.note, children: translate("account.noProviders") }) : selectedProviderInfo === null ? react_jsx_runtime.jsx("p", { className: S.note, children: translate("account.loading") }) : react_jsx_runtime.jsx("div", {
												className: "tdt_accountGrid",
											children: react_jsx_runtime.jsx(ProviderAccountCard, {
												provider: selectedProviderInfo,
												account: account?.id === selectedProvider ? account : null,
												accountLoading,
												accountError,
												translate,
												onRetry: () => loadAccount(selectedProvider, true)
											}, selectedProviderInfo.id)
											}),
											// Heatmap
											usage !== null && usageError === null && react_jsx_runtime.jsxs("section", {
												className: S.section,
												children: [
													react_jsx_runtime.jsxs("div", {
														className: S.heatHeader,
														children: [
															react_jsx_runtime.jsx("h3", { className: S.sectionTitle, children: translate("usage.heatmap") }),
															react_jsx_runtime.jsxs("div", {
																className: S.monthNav,
																children: [
																	react_jsx_runtime.jsx("button", {
																		type: "button",
																		className: S.navButton,
																		"aria-label": translate("action.prevMonth"),
																		onClick: () => setViewMonth((month) => shiftMonth(month, -1)),
																		children: react_jsx_runtime.jsx(IconChevronLeft, { size: 13 })
																	}),
																	react_jsx_runtime.jsx("span", { className: S.monthTitle, children: monthLabelOf(viewMonth, translate) }),
																	react_jsx_runtime.jsx("button", {
																		type: "button",
																		className: S.navButton,
																		"aria-label": translate("action.nextMonth"),
																		disabled: viewMonth >= currentMonthKey(),
																		onClick: () => setViewMonth((month) => shiftMonth(month, 1)),
																		children: react_jsx_runtime.jsx(IconChevronRight, { size: 13 })
																	}),
																	viewMonth !== currentMonthKey() && react_jsx_runtime.jsx("button", {
																		type: "button",
																		className: S.todayButton,
																		onClick: () => setViewMonth(currentMonthKey()),
																		children: translate("action.today")
																	})
																]
															})
														]
													}),
													react_jsx_runtime.jsx(MonthHeatmap, {
														heat,
														translate,
														selectedKey: selectedDay,
														onSelect: setSelectedDay
													})
												]
											}),
											recent.length > 0 && react_jsx_runtime.jsxs("section", {
												className: S.section,
												children: [
													react_jsx_runtime.jsx("h3", { className: S.sectionTitle, children: translate("usage.recent") }),
													react_jsx_runtime.jsx("div", {
														className: S.days,
														children: recent.map((day) => {
															const maxRecent = Math.max(...recent.map((d) => d.tokens ?? 0), 1);
															return react_jsx_runtime.jsxs("button", {
																type: "button",
																className: S.day,
																onClick: () => setSelectedDay(day.date),
																children: [
																	react_jsx_runtime.jsx("span", { className: S.dayDate, children: dayLabel(day.date, translate) }),
																	react_jsx_runtime.jsx("span", { className: S.dayTokens, children: formatTokensShort(day.tokens ?? 0, null, 1) }),
																	react_jsx_runtime.jsx("span", { className: S.dayHit, children: fmtHit(day.cacheHitRate) }),
																	react_jsx_runtime.jsx("div", {
																		className: S.dayBarTrack,
																		children: react_jsx_runtime.jsx("div", {
																			className: S.dayBar,
																			style: { width: `${Math.max(3, Math.round(100 * (day.tokens ?? 0) / maxRecent))}%` }
																		})
																	})
																]
															}, day.date);
														})
													})
												]
											}),
											updatedLabel !== "" && react_jsx_runtime.jsx("p", { className: S.footerNote, children: updatedLabel }),
											react_jsx_runtime.jsx("p", { className: S.version, children: `dsh-token-data v${VERSION}` })
										]
									})
								]
							})
						]
					}),
					react_jsx_runtime.jsx("div", {
						className: S.footerButtons,
						children: react_jsx_runtime.jsxs("button", {
							type: "button",
							className: S.badge,
							"data-token-data-badge": true,
							"data-active": open ? "" : void 0,
							title: translate("panel.title"),
							"aria-label": translate("panel.badge"),
							"aria-expanded": open,
							onClick: () => setOpen((value) => !value),
							children: [
								react_jsx_runtime.jsx(IconData, { size: wide ? 15 : 18 }),
								wide ? react_jsx_runtime.jsxs(react_jsx_runtime.Fragment, {
									children: [
										react_jsx_runtime.jsx("span", { className: S.badgeLabel, children: translate("panel.badge") }),
										badgeCount !== null && react_jsx_runtime.jsx("span", { className: S.badgeCount, children: badgeCount })
									]
								}) : null
							]
						})
					})
				]
			});
		}

		function providerMark(provider) {
			const known = {
				"deepseek-official": "DS",
				deepseek: "DS",
				"opencode-go": "GO",
				openrouter: "OR",
				moonshotai: "K",
				"moonshotai-cn": "K",
				kimi: "K",
				"kimi-coding": "K",
				zai: "Z",
				"zai-coding-cn": "Z"
			};
			return known[provider.id] ?? String(provider.displayName ?? provider.id).replace(/[^A-Za-z0-9]/g, "").slice(0, 2).toUpperCase();
		}

		/**
		 * Whether a balance snapshot is usable.
		 *
		 * `/api/usage-stats/balance` (the legacy route) reports `isAvailable`, while
		 * `/api/usage-stats/account` carries the provider adapter's own snapshot,
		 * which names the same fact `available`. Accept both, then fall back to a
		 * positive remaining amount so a provider that reports no flag still reads
		 * as funded.
		 */
		function balanceAvailable(balance) {
			if (balance === null || balance === void 0) return false;
			if (balance.unlimited === true) return true;
			if (typeof balance.isAvailable === "boolean") return balance.isAvailable;
			if (typeof balance.available === "boolean") return balance.available;
			return typeof balance.remaining === "number" && balance.remaining > 0;
		}

		/** Balance-mode body rendered inside the shared provider account frame. */
		function BalanceContent({ balance, state, message, translate, onRetry }) {
			if (state === "loading" || balance === null && state === "ok") return react_jsx_runtime.jsx("p", { className: S.quotaEmpty, children: translate("balance.loading") });
			if (state === "unsupported") return react_jsx_runtime.jsx("p", { className: S.quotaEmpty, children: translate("balance.unsupported") });
			if (state === "no-credential") return react_jsx_runtime.jsx("p", { className: S.quotaEmpty, children: translate("balance.noCredential", { ref: message ?? "" }) });
			if (state === "error") return react_jsx_runtime.jsxs("div", {
				className: S.error,
				children: [
					react_jsx_runtime.jsx("span", { children: translate("balance.error", { message: message ?? "" }) }),
					react_jsx_runtime.jsx("button", { type: "button", className: S.retry, onClick: onRetry, children: translate("action.retry") })
				]
			});
			return react_jsx_runtime.jsxs(react_jsx_runtime.Fragment, {
				children: [
					react_jsx_runtime.jsxs("div", {
						className: S.balanceMain,
						children: [
							react_jsx_runtime.jsx("span", { className: S.balanceAmount, children: balance.unlimited ? "∞" : fmtCurrency(balance.remaining, balance.currency) }),
							react_jsx_runtime.jsx("span", { className: `${S.balanceStatus} ${balanceAvailable(balance) ? S.balanceOk : S.balanceBad}`, children: balanceAvailable(balance) ? translate("balance.available") : translate("balance.unavailable") })
						]
					}),
					react_jsx_runtime.jsx("div", {
						className: S.balanceRows,
						children: [
							{ value: balance.used, label: translate("balance.used") },
							{ value: balance.total, label: translate("balance.total") },
							{ value: balance.breakdown?.toppedUp, label: translate("balance.toppedUp") },
							{ value: balance.breakdown?.granted, label: translate("balance.granted") }
						].filter((row) => row.value !== null && row.value !== void 0).map((row, index) => react_jsx_runtime.jsxs("div", {
							className: S.balanceRow,
							children: [
								react_jsx_runtime.jsx("span", { children: row.label }),
								react_jsx_runtime.jsx("span", { children: fmtCurrency(row.value, balance.currency) })
							]
						}, `${row.label}-${index}`))
					})
				]
			});
		}

		/** Provider selector shared by monetary and subscription account modes. */
		function ProviderPicker({ providers, selectedProvider, onSelect, translate }) {
			if (providers.length === 0) return null;
			return react_jsx_runtime.jsxs("label", {
				className: S.providerPicker,
				children: [
					react_jsx_runtime.jsx("span", { className: S.providerPickerLabel, children: translate("account.provider") }),
					react_jsx_runtime.jsx("select", {
						className: S.providerSelect,
						value: selectedProvider ?? "",
						"aria-label": translate("account.provider"),
						onChange: (event) => onSelect(event.target.value),
						children: providers.map((provider) => react_jsx_runtime.jsx("option", {
							value: provider.id,
							children: provider.displayName
						}, provider.id))
					})
				]
			});
		}

		function subscriptionStatusLabel(status, translate) {
			if (status === "ok") return translate("subscription.status.ok");
			if (status === "not-configured") return translate("subscription.status.notConfigured");
			if (status === "unauthorized") return translate("subscription.status.unauthorized");
			if (status === "rate-limited") return translate("subscription.status.rateLimited");
			if (status === "invalid-response") return translate("account.status.invalidResponse");
			if (status === "unsupported") return translate("account.status.unsupported");
			return translate("subscription.status.unavailable");
		}

		function quotaLabel(kind, translate) {
			if (kind === "session") return translate("subscription.window.session");
			if (kind === "daily") return translate("subscription.window.daily");
			if (kind === "weekly") return translate("subscription.window.weekly");
			if (kind === "monthly") return translate("subscription.window.monthly");
			if (kind === "quota") return translate("subscription.window.quota");
			if (kind === "billing") return translate("subscription.window.mcp");
			return kind;
		}

		function resetLabel(resetsAt, translate) {
			if (typeof resetsAt !== "string") return "";
			const date = new Date(resetsAt);
			if (Number.isNaN(date.getTime())) return "";
			return translate("subscription.resets", {
				time: date.toLocaleString([], { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" })
			});
		}

		/** Percentage-window body rendered inside the shared provider account frame. */
		function SubscriptionContent({ provider, translate }) {
			const windows = Array.isArray(provider.windows) ? provider.windows : [];
			const status = typeof provider.status === "string" ? provider.status : "unavailable";
			const emptyMessage = status === "not-configured"
				? translate("subscription.notConfigured", { refs: Array.isArray(provider.missingCredentials) ? provider.missingCredentials.join(" + ") : "" })
				: status === "unauthorized" ? translate("subscription.unauthorized")
					: status === "rate-limited" ? translate("subscription.rateLimited")
						: status === "invalid-response" ? translate("account.invalidResponse")
							: status === "unsupported" ? translate("balance.unsupported")
								: translate("subscription.unavailable");
			return (status === "ok" || provider.stale === true) && windows.length > 0 ? react_jsx_runtime.jsx("div", {
						className: S.quotaList,
						children: windows.map((window) => {
							const used = Math.max(0, Math.min(100, Number(window.usedPercent) || 0));
							return react_jsx_runtime.jsxs("div", {
								className: S.quotaRow,
								children: [
									react_jsx_runtime.jsxs("div", {
										className: S.quotaMeta,
										children: [
											react_jsx_runtime.jsx("span", { className: S.quotaLabel, children: quotaLabel(window.kind, translate) }),
											react_jsx_runtime.jsx("span", { className: S.quotaReset, children: resetLabel(window.resetsAt, translate) }),
											react_jsx_runtime.jsx("span", { className: S.quotaValue, children: translate("subscription.used", { value: used.toFixed(used % 1 === 0 ? 0 : 1) }) })
										]
									}),
									react_jsx_runtime.jsx("div", {
										className: S.quotaTrack,
										role: "progressbar",
										"aria-label": quotaLabel(window.kind, translate),
										"aria-valuemin": 0,
										"aria-valuemax": 100,
										"aria-valuenow": used,
										children: react_jsx_runtime.jsx("div", { className: S.quotaFill, style: { width: `${used}%` } })
									})
								]
							}, window.kind);
						})
					}) : react_jsx_runtime.jsx("p", { className: S.quotaEmpty, children: emptyMessage });
		}

		/**
		 * The single account-card interface. Provider identity/colour/status live
		 * in the shared frame; only the inner balance/quota data varies by mode.
		 */
		function ProviderAccountCard({ provider, account, accountLoading, accountError, translate, onRetry }) {
			const mode = account?.mode ?? provider.accountMode ?? "balance";
			const subscriptionMode = mode === "subscription";
			const status = accountLoading && account === null ? "loading" : account?.status ?? "unavailable";
			const statusText = status === "loading" ? translate("account.status.loading")
				: status === "unsupported" ? translate("account.status.unsupported")
					: subscriptionStatusLabel(status, translate);
			const subtitle = account?.plan ?? (subscriptionMode ? translate("subscription.planUnknown") : translate("account.balanceMode"));
			const balanceState = accountLoading && account === null ? "loading"
				: accountError !== null ? "error"
					: status === "not-configured" ? "no-credential"
						: status === "unsupported" ? "unsupported"
							: account?.balance !== null && account?.balance !== void 0 ? "ok" : "error";
			const balanceMessage = accountError ?? account?.missingCredentials?.[0] ?? status;
			return react_jsx_runtime.jsxs("article", {
				className: S.accountCard,
				"data-provider": provider.id,
				"data-account-mode": mode,
				children: [
					react_jsx_runtime.jsxs("div", {
						className: S.accountHead,
						children: [
							react_jsx_runtime.jsx("span", { className: S.accountMark, "aria-hidden": true, children: providerMark(provider) }),
							react_jsx_runtime.jsxs("span", {
								className: S.accountIdentity,
								children: [
									react_jsx_runtime.jsx("span", { className: S.accountName, children: provider.displayName }),
									react_jsx_runtime.jsx("span", { className: S.accountPlan, children: subtitle })
								]
							}),
							react_jsx_runtime.jsx("span", { className: S.accountStatus, "data-status": status, children: statusText })
						]
					}),
					subscriptionMode
						? accountError !== null ? react_jsx_runtime.jsxs("div", {
							className: S.error,
							children: [
								react_jsx_runtime.jsx("span", { children: translate("subscription.error", { message: accountError }) }),
								react_jsx_runtime.jsx("button", { type: "button", className: S.retry, onClick: onRetry, children: translate("action.retry") })
							]
						}) : accountLoading && account === null
							? react_jsx_runtime.jsx("p", { className: S.quotaEmpty, children: translate("subscription.loading") })
							: react_jsx_runtime.jsx(SubscriptionContent, { provider: account ?? { status: "unavailable", windows: [] }, translate })
						: react_jsx_runtime.jsx(BalanceContent, { balance: account?.balance ?? null, state: balanceState, message: balanceMessage, translate, onRetry })
				]
			});
		}

		/**
		 * One day's per-model breakdown. `day` is the wire day entry carrying
		 * `tokens`, `cacheHitRate`, and `models` (descending by tokens).
		 */
		function DayDetail({ day, translate, onBack }) {
			const models = Array.isArray(day.models) ? day.models : [];
			const totalTokens = day.tokens ?? 0;
			return react_jsx_runtime.jsxs(react_jsx_runtime.Fragment, {
				children: [
					react_jsx_runtime.jsxs("div", {
						className: S.detailHeader,
						children: [
							react_jsx_runtime.jsx("button", {
								type: "button",
								className: S.back,
								"aria-label": translate("usage.back"),
								onClick: onBack,
								children: react_jsx_runtime.jsx(IconChevronLeft, { size: 14 })
							}),
							react_jsx_runtime.jsx("span", { className: S.detailDate, children: dayLabel(day.date, translate) }),
							react_jsx_runtime.jsx("span", { className: S.detailHit, children: `${translate("usage.hitRate")} ${fmtHit(day.cacheHitRate)}` })
						]
					}),
					react_jsx_runtime.jsx("p", {
						className: S.detailSummary,
						children: `${translate("usage.total")} ${formatTokensShort(totalTokens, null, 1)} · ${translate("usage.input")} ${formatTokensShort(day.inputTokens ?? 0, null, 1)} · ${translate("usage.output")} ${formatTokensShort(day.outputTokens ?? 0, null, 1)} · ${translate("usage.cacheRead")} ${formatTokensShort(day.cacheReadTokens ?? 0, null, 1)}`
					}),
					react_jsx_runtime.jsx("div", {
						className: S.days,
						children: models.length === 0 ? react_jsx_runtime.jsx("p", { className: S.note, children: translate("usage.noModels") }) : models.map((model) => {
							const share = totalTokens > 0 ? Math.max(3, Math.round(100 * (model.tokens ?? 0) / totalTokens)) : 0;
							return react_jsx_runtime.jsxs("div", {
								className: S.modelRow,
								children: [
									react_jsx_runtime.jsxs("div", {
										className: S.modelHead,
										children: [
											react_jsx_runtime.jsx("span", { className: S.modelName, title: model.model, children: modelLabelOf(model.model, translate) }),
											react_jsx_runtime.jsx("span", { className: S.modelTokens, children: formatTokensShort(model.tokens ?? 0, null, 1) }),
											react_jsx_runtime.jsx("span", { className: S.modelHit, children: fmtHit(model.cacheHitRate) })
										]
									}),
									react_jsx_runtime.jsx("div", {
										className: S.modelBarTrack,
										children: react_jsx_runtime.jsx("div", { className: S.modelBar, style: { width: `${share}%` } })
									}),
									react_jsx_runtime.jsx("div", {
										className: S.modelMeta,
										children: `${translate("usage.input")} ${formatTokensShort(model.inputTokens ?? 0, null, 1)} · ${translate("usage.output")} ${formatTokensShort(model.outputTokens ?? 0, null, 1)} · ${translate("usage.cacheRead")} ${formatTokensShort(model.cacheReadTokens ?? 0, null, 1)}`
									})
								]
							}, model.model);
						})
					})
				]
			});
		}

		/** Codex-style blue calendar heatmap for one month (Mon-first). */
		function MonthHeatmap({ heat, translate, selectedKey, onSelect }) {
			const select = typeof onSelect === "function" ? onSelect : () => {};
			const weekdayLabels = [
				translate("weekday.mon"),
				translate("weekday.tue"),
				translate("weekday.wed"),
				translate("weekday.thu"),
				translate("weekday.fri"),
				translate("weekday.sat"),
				translate("weekday.sun")
			];
			return react_jsx_runtime.jsxs("div", {
				className: S.heat,
				children: [
					react_jsx_runtime.jsxs("div", {
						className: S.monthGrid,
						children: [
							react_jsx_runtime.jsx("div", {
								className: S.weekHeader,
								children: weekdayLabels.map((label) => react_jsx_runtime.jsx("span", { className: S.weekLabel, children: label }, label))
							}),
							heat.weeks.map((week, weekIndex) => react_jsx_runtime.jsx("div", {
								className: S.heatRow,
								children: week.map((cell, dayIndex) => {
									if (cell === null) return react_jsx_runtime.jsx("span", { className: S.emptyCell, "aria-hidden": true }, `${weekIndex}-${dayIndex}`);
									const style = cellColor(cell.tokens, heat.max);
									const hit = cell.hitRate === null || cell.hitRate === void 0 ? "" : ` · ${translate("usage.hitRate")} ${cell.hitRate}%`;
									const isToday = cell.key === todayKey();
									return react_jsx_runtime.jsx("button", {
										type: "button",
										className: `${S.cell}${isToday ? ` ${S.cellToday}` : ""}${selectedKey === cell.key ? ` ${S.cellSelected}` : ""}`,
										style: { background: style.background, color: style.color },
										title: `${cell.key} · ${formatTokensShort(cell.tokens, null, 1)}${hit}`,
										"aria-label": `${cell.key} · ${formatTokensShort(cell.tokens, null, 1)}`,
										onClick: () => select(cell.key),
										children: react_jsx_runtime.jsx("span", { className: S.cellDay, children: cell.day })
									}, cell.key);
								})
							}, weekIndex))
						]
					}),
					react_jsx_runtime.jsxs("div", {
						className: S.legend,
						children: [
							react_jsx_runtime.jsx("span", { children: translate("usage.legendLess") }),
							[0.22, 0.42, 0.6, 0.8, 1].map((alpha, index) => react_jsx_runtime.jsx("span", {
								className: S.legendSwatch,
								style: { background: `rgba(${BLUE_RGB[0]}, ${BLUE_RGB[1]}, ${BLUE_RGB[2]}, ${alpha})` }
							}, index)),
							react_jsx_runtime.jsx("span", { children: translate("usage.legendMore") })
						]
					})
				]
			});
		}

		/** `YYYY-MM-DD` → `MM-DD 周X` display label. */
		function dayLabel(key, translate) {
			const [, month, day] = key.split("-");
			const date = new Date(Number(key.slice(0, 4)), Number(month) - 1, Number(day));
			const weekdays = [translate("weekday.sun"), translate("weekday.mon"), translate("weekday.tue"), translate("weekday.wed"), translate("weekday.thu"), translate("weekday.fri"), translate("weekday.sat")];
			return `${month}-${day} ${weekdays[date.getDay()]}`;
		}

		function monthName(month, translate) {
			const names = translate("month.names").split(",");
			return names[month] ?? String(month + 1);
		}

		/** Display label for a `provider/model` attribution key. */
		function modelLabelOf(key, translate) {
			if (typeof key !== "string") return "";
			const slash = key.indexOf("/");
			if (slash === -1) return key;
			const provider = key.slice(0, slash);
			const model = key.slice(slash + 1);
			const providerLabel = provider === "unknown" ? translate("usage.unknownModel") : provider;
			const modelLabel = model === "unknown" || model === "" ? translate("usage.unknownModel") : model;
			return `${providerLabel} · ${modelLabel}`;
		}
		//#endregion

		//#region locales
		/** `tokenData` namespace dictionaries (the zh key set is the source of truth). */
		const NS = "tokenData";
		const zh = {
			"panel.title": "Token 用量",
			"panel.badge": "Token 用量",
			"account.title": "供应商账户",
			"account.provider": "当前供应商",
			"account.balanceMode": "API 余额",
			"account.loading": "正在加载供应商…",
			"account.noProviders": "没有可用的供应商",
			"account.status.loading": "查询中",
			"account.status.unsupported": "不支持余额",
			"account.status.invalidResponse": "响应异常",
			"account.invalidResponse": "供应商返回了无法识别的额度数据。",
			"account.errorGeneric": "账户获取失败",
			"balance.title": "账户余额",
			"balance.provider": "供应商",
			"balance.noSchemeTag": "无余额接口",
			"balance.unsupported": "该供应商没有公开的余额查询接口。",
			"balance.total": "总余额",
			"balance.remaining": "可用余额",
			"balance.used": "已使用",
			"balance.toppedUp": "充值余额",
			"balance.granted": "赠送余额",
			"balance.available": "可用",
			"balance.unavailable": "不可用",
			"balance.loading": "正在查询余额…",
			"balance.noCredential": "未配置 {ref}（请编辑 ~/.dsh/.credentials.yaml）",
			"balance.error": "余额获取失败：{message}",
			"subscription.title": "订阅额度",
			"subscription.loading": "正在查询订阅额度…",
			"subscription.error": "订阅额度获取失败：{message}",
			"subscription.status.ok": "实时",
			"subscription.status.notConfigured": "未配置",
			"subscription.status.unauthorized": "需重新登录",
			"subscription.status.rateLimited": "请求受限",
			"subscription.status.unavailable": "暂不可用",
			"subscription.window.session": "5 小时窗口",
			"subscription.window.daily": "每日窗口",
			"subscription.window.weekly": "每周窗口",
			"subscription.window.monthly": "每月窗口",
			"subscription.window.quota": "总额度",
			"subscription.window.mcp": "MCP 月度额度",
			"subscription.used": "已用 {value}%",
			"subscription.resets": "{time} 重置",
			"subscription.notConfigured": "配置 {refs} 后显示真实订阅比例。",
			"subscription.unauthorized": "凭据已失效，请更新后重试。",
			"subscription.rateLimited": "供应商暂时限制查询，请稍后重试。",
			"subscription.unavailable": "供应商没有返回可识别的额度窗口。",
			"subscription.planUnknown": "订阅计划",
			"usage.title": "Token 用量",
			"usage.today": "今日",
			"usage.month": "本月",
			"usage.total": "累计",
			"usage.hero.today": "今日用量",
			"usage.hero.month": "本月用量",
			"usage.hero.total": "累计用量",
			"usage.trend": "近 28 天用量趋势",
			"usage.loading": "正在统计用量…",
			"usage.errorGeneric": "用量统计失败",
			"usage.heatmap": "当月每日用量",
			"usage.recent": "最近 14 天",
			"usage.legendLess": "少",
			"usage.legendMore": "多",
			"usage.back": "返回",
			"usage.hitRate": "缓存命中",
			"usage.hit.today": "今日缓存命中率",
			"usage.input": "输入",
			"usage.output": "输出",
			"usage.cacheRead": "缓存读",
			"usage.unknownModel": "未知模型",
			"usage.noModels": "这一天没有分模型数据。",
			"month.year": "{year}年{month}",
			"error.prefix": "",
			"error.network": "网络连接失败，请检查网络后重试",
			"error.timeout": "请求超时，请稍后重试",
			"error.http": "服务返回异常（HTTP {status}）",
			"error.parse": "响应格式异常",
			"error.stale": "连接波动，正在显示上次成功的数据",
			"action.refresh": "刷新",
			"action.retry": "重试",
			"action.close": "关闭",
			"action.prevMonth": "上个月",
			"action.nextMonth": "下个月",
			"action.today": "回到今天",
			"panel.updatedAt": "更新于 {time}",
			"weekday.mon": "一",
			"weekday.tue": "二",
			"weekday.wed": "三",
			"weekday.thu": "四",
			"weekday.fri": "五",
			"weekday.sat": "六",
			"weekday.sun": "日",
			"month.names": "1月,2月,3月,4月,5月,6月,7月,8月,9月,10月,11月,12月"
		};
		const en = {
			"panel.title": "Token Usage",
			"panel.badge": "Token Usage",
			"account.title": "Provider account",
			"account.provider": "Current provider",
			"account.balanceMode": "API balance",
			"account.loading": "Loading providers…",
			"account.noProviders": "No providers available",
			"account.status.loading": "Loading",
			"account.status.unsupported": "Balance unsupported",
			"account.status.invalidResponse": "Invalid response",
			"account.invalidResponse": "The provider returned unrecognized quota data.",
			"account.errorGeneric": "Account fetch failed",
			"balance.title": "Account balance",
			"balance.provider": "Provider",
			"balance.noSchemeTag": "no balance API",
			"balance.unsupported": "This provider has no public balance interface.",
			"balance.total": "Total balance",
			"balance.remaining": "Available balance",
			"balance.used": "Used",
			"balance.toppedUp": "Topped up",
			"balance.granted": "Granted",
			"balance.available": "available",
			"balance.unavailable": "unavailable",
			"balance.loading": "Fetching balance…",
			"balance.noCredential": "{ref} is not configured (edit ~/.dsh/.credentials.yaml)",
			"balance.error": "Balance fetch failed: {message}",
			"subscription.title": "Subscription usage",
			"subscription.loading": "Fetching subscription usage…",
			"subscription.error": "Subscription usage failed: {message}",
			"subscription.status.ok": "Live",
			"subscription.status.notConfigured": "Not configured",
			"subscription.status.unauthorized": "Sign in again",
			"subscription.status.rateLimited": "Rate limited",
			"subscription.status.unavailable": "Unavailable",
			"subscription.window.session": "5-hour window",
			"subscription.window.daily": "Daily window",
			"subscription.window.weekly": "Weekly window",
			"subscription.window.monthly": "Monthly window",
			"subscription.window.quota": "Total quota",
			"subscription.window.mcp": "Monthly MCP quota",
			"subscription.used": "{value}% used",
			"subscription.resets": "Resets {time}",
			"subscription.notConfigured": "Configure {refs} to show live subscription usage.",
			"subscription.unauthorized": "The credential has expired; update it and retry.",
			"subscription.rateLimited": "The provider is rate limiting checks; retry later.",
			"subscription.unavailable": "The provider returned no recognizable quota windows.",
			"subscription.planUnknown": "Subscription plan",
			"usage.title": "Token usage",
			"usage.today": "Today",
			"usage.month": "This month",
			"usage.total": "All time",
			"usage.hero.today": "Used today",
			"usage.hero.month": "Used this month",
			"usage.hero.total": "All-time usage",
			"usage.trend": "Usage trend · last 28 days",
			"usage.loading": "Aggregating usage…",
			"usage.errorGeneric": "Usage aggregation failed",
			"usage.heatmap": "Daily usage this month",
			"usage.recent": "Last 14 days",
			"usage.legendLess": "Less",
			"usage.legendMore": "More",
			"usage.back": "Back",
			"usage.hitRate": "Cache hit",
			"usage.hit.today": "Today's cache hit rate",
			"usage.input": "Input",
			"usage.output": "Output",
			"usage.cacheRead": "Cache read",
			"usage.unknownModel": "Unknown model",
			"usage.noModels": "No per-model data for this day.",
			"month.year": "{month} {year}",
			"error.prefix": "",
			"error.network": "Network connection failed, please check and retry",
			"error.timeout": "Request timed out, please retry",
			"error.http": "Service returned an error (HTTP {status})",
			"error.parse": "Unexpected response format",
			"error.stale": "Connection hiccup — showing last successful data",
			"action.refresh": "Refresh",
			"action.retry": "Retry",
			"action.close": "Close",
			"action.prevMonth": "Previous month",
			"action.nextMonth": "Next month",
			"action.today": "Today",
			"panel.updatedAt": "Updated at {time}",
			"weekday.mon": "M",
			"weekday.tue": "T",
			"weekday.wed": "W",
			"weekday.thu": "T",
			"weekday.fri": "F",
			"weekday.sat": "S",
			"weekday.sun": "S",
			"month.names": "Jan,Feb,Mar,Apr,May,Jun,Jul,Aug,Sep,Oct,Nov,Dec"
		};
		//#endregion

		//#region plugin body
		/** Services required by the client plugin body. */
		const inject = ["slots", "locale"];

		/**
		 * Client plugin body: register the dictionaries and the sidebar footer action.
		 * @param ctx - client root context.
		 */
		function apply(ctx) {
			ctx.effect(() => ctx.locale.register(NS, { zh, en }), "token-data: dictionaries");
			ctx.slots.inject("sidebar.footer.action", () => ctx.slots.register({
				name: "sidebar.footer.action",
				id: "token-data",
				locale: NS,
				order: 10
			}, TokenDataPanel));
		}
		//#endregion

		exports.apply = apply;
		exports.inject = inject;
		exports.TokenDataPanel = TokenDataPanel;
		exports.DayDetail = DayDetail;
		exports.ProviderAccountCard = ProviderAccountCard;
		exports.MonthHeatmap = MonthHeatmap;
		exports.TrendChart = TrendChart;
		exports.buildMonthHeatmap = buildMonthHeatmap;
		exports.cellColor = cellColor;
		exports.createLoader = createLoader;
		exports.buildProviderChoices = buildProviderChoices;
		exports.modelLabelOf = modelLabelOf;
		exports.fmt = fmt;
		exports.fmtCurrency = fmtCurrency;
		exports.formatTokensShort = formatTokensShort;
		exports.fetchJsonWithRetry = fetchJsonWithRetry;
		exports.fetchErrorLabel = fetchErrorLabel;
		return module.exports;
	}
});