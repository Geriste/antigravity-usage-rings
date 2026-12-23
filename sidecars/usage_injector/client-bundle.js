(() => {
  if (window.__aurInstalled) {
    if (typeof window.__aurEnsureMounted === "function") window.__aurEnsureMounted();
    return;
  }
  window.__aurInstalled = true;

  const CIRCUMFERENCE = 2 * Math.PI * 6; // 37.69911184307752 (matches native r=6 ring)
  const SVG_NS = "http://www.w3.org/2000/svg";
  const STYLE_ID = "aur-native-usage-rings-style";
  const ROOT_ATTR = "data-aur-root";
  const TOOLTIP_ID = "aur-native-tooltip";
  const GRAD_ID = "aur-gemini-ring-grad";

  const cfg = Object.assign(
    { pollIntervalMs: 60000, backgroundPollIntervalMs: 180000 },
    window.__aurConfig || {}
  );

  const state = {
    usageData: null,
    activeModelLabel: "",
    activeTooltipKey: null,
    activeTooltipAnchor: null,
    wasGenerating: false,
    lastResetCheckKey: "",
    pollTimer: null,
    countdownTimer: null,
    replyRefreshTimer: null,
    footerObserver: null,
    bodyObserver: null,
    cleanupFns: [],
  };

  /* -------------------- Pure helpers -------------------- */

  function normalizeRemaining(v) {
    if (typeof v !== "number" || !Number.isFinite(v)) return null;
    return v <= 0 ? 0 : v >= 1 ? 1 : v;
  }

  function computeDashOffset(frac) {
    const f = normalizeRemaining(frac);
    if (f === null || f <= 0) return CIRCUMFERENCE;
    return CIRCUMFERENCE * (1 - f);
  }

  function normalizeModelLabel(raw) {
    let s = String(raw || "").replace(/\s+/g, " ").trim();
    if (!s) return "";
    s = s.replace(/\s*\((?:low|medium|high|xhigh|minimal|max|低|中|高|极高)\)\s*$/i, "");
    s = s.replace(/\s+(?:low|medium|high|xhigh|低|中|高|极高)$/i, "");
    return s.trim();
  }

  function matchGroup(groups, rawModelLabel) {
    if (!Array.isArray(groups) || groups.length === 0) return null;
    if (groups.length === 1) return groups[0];
    const normalized = normalizeModelLabel(rawModelLabel).toLowerCase();
    if (!normalized) return groups[0];
    for (const g of groups) {
      for (const m of g.models || []) {
        const ml = m.toLowerCase();
        if (ml === normalized || normalized.includes(ml) || ml.includes(normalized)) return g;
      }
    }
    const tokens = normalized.split(/[\s\-_()]+/).filter((t) => t.length >= 2);
    for (const g of groups) {
      const hay = `${g.displayName || ""} ${g.description || ""}`.toLowerCase();
      if (tokens.some((tok) => hay.includes(tok))) return g;
    }
    return groups[0];
  }

  function formatResetTimeLocal(isoString, nowMs = Date.now()) {
    if (!isoString) return null;
    const target = new Date(isoString);
    if (Number.isNaN(target.getTime())) return null;
    const now = new Date(nowMs);
    const pad = (n) => String(n).padStart(2, "0");
    const hm = `${pad(target.getHours())}:${pad(target.getMinutes())}`;
    const sameDay =
      target.getFullYear() === now.getFullYear() &&
      target.getMonth() === now.getMonth() &&
      target.getDate() === now.getDate();
    if (sameDay) return `今天 ${hm}`;
    const tomorrow = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
    const isTomorrow =
      target.getFullYear() === tomorrow.getFullYear() &&
      target.getMonth() === tomorrow.getMonth() &&
      target.getDate() === tomorrow.getDate();
    if (isTomorrow) return `明天 ${hm}`;
    return `${target.getMonth() + 1}月${target.getDate()}日 ${hm}`;
  }

  function formatCountdown(isoString, nowMs = Date.now()) {
    if (!isoString) return null;
    const targetMs = Date.parse(isoString);
    if (!Number.isFinite(targetMs)) return null;
    const diffMs = targetMs - nowMs;
    if (diffMs <= 0) return "即将重置";
    const totalMin = Math.floor(diffMs / 60000);
    if (totalMin < 1) return "不足1分钟";
    const d = Math.floor(totalMin / 1440);
    const h = Math.floor((totalMin % 1440) / 60);
    const m = totalMin % 60;
    if (d > 0) return h > 0 ? `${d}天${h}小时` : `${d}天`;
    if (h > 0) return m > 0 ? `${h}小时${m}分钟` : `${h}小时`;
    return `${m}分钟`;
  }

  /* -------------------- Styles -------------------- */

  function injectStyles() {
    if (document.getElementById(STYLE_ID)) return;
    const style = document.createElement("style");
    style.id = STYLE_ID;
    style.textContent = `
      [${ROOT_ATTR}] {
        display: inline-flex;
        align-items: center;
        gap: 16px;
        margin-left: 18px;
        flex-shrink: 1;
        min-width: 0;
        overflow: hidden;
        height: 28px;
        user-select: none;
        -webkit-user-select: none;
      }
      .aur-item {
        display: inline-flex;
        align-items: center;
        gap: 6px;
        height: 28px;
        padding: 0 2px;
        border: none;
        background: transparent;
        color: inherit;
        font: inherit;
        line-height: 1;
        cursor: default;
        flex-shrink: 0;
        white-space: nowrap;
        transition: opacity 180ms ease;
      }
      .aur-item:hover {
        opacity: 1;
      }
      .aur-item.aur-disabled {
        opacity: 0.42;
      }
      .aur-item.aur-unavailable {
        opacity: 0.45;
      }
      .aur-label {
        font-size: 13px;
        font-weight: 350;
        letter-spacing: 0.01em;
        opacity: 0.86;
      }
      .aur-ring-wrap {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        width: 14px;
        height: 14px;
        flex-shrink: 0;
      }
      .aur-progress-circle {
        transition: stroke-dashoffset 280ms ease, stroke 240ms ease;
      }
      @container input-footer (max-width: 520px) {
        [${ROOT_ATTR}] {
          margin-left: 10px;
          gap: 10px;
        }
        .aur-label {
          font-size: 12px;
        }
      }
      @container input-footer (max-width: 410px) {
        .aur-label {
          display: none;
        }
        [${ROOT_ATTR}] {
          margin-left: 8px;
          gap: 8px;
        }
      }
      #${TOOLTIP_ID} {
        position: fixed;
        z-index: 2147483640;
        pointer-events: none;
        padding: 8px 10px;
        border-radius: 8px;
        font-size: 12px;
        line-height: 1.5;
        min-width: 184px;
        max-width: 260px;
        box-shadow: 0 6px 20px rgba(0, 0, 0, 0.16);
        border: 1px solid var(--border, rgba(128, 128, 128, 0.22));
        background: var(--popover, var(--background, #ffffff));
        color: var(--popover-foreground, var(--foreground, #1f2328));
        opacity: 0;
        transform: translateY(3px);
        transition: opacity 120ms ease, transform 120ms ease;
        white-space: nowrap;
      }
      #${TOOLTIP_ID}.aur-visible {
        opacity: 1;
        transform: translateY(0);
      }
      .aur-tt-title {
        font-weight: 500;
        margin-bottom: 3px;
      }
      .aur-tt-row {
        display: flex;
        justify-content: space-between;
        gap: 12px;
        opacity: 0.88;
      }
      .aur-tt-note {
        margin-top: 4px;
        font-size: 11px;
        opacity: 0.7;
        white-space: normal;
      }
    `;
    document.head.appendChild(style);
  }

  /* -------------------- Ring SVG & DOM -------------------- */

  function getRingStrokeColor(remainingFraction) {
    if (remainingFraction === null || remainingFraction <= 0) return "currentColor";
    if (remainingFraction <= 0.2) return "#EA4335"; // Red when nearly depleted
    if (remainingFraction <= 0.5) return "#F59E0B"; // Warm amber when moderate
    return `url(#${GRAD_ID})`; // Gemini blue-violet gradient when healthy
  }

  function createNativeRingSvg() {
    const svg = document.createElementNS(SVG_NS, "svg");
    svg.setAttribute("aria-hidden", "true");
    svg.setAttribute("viewBox", "0 0 16 16");
    svg.setAttribute("class", "h-3.5 w-3.5 -rotate-90");

    const defs = document.createElementNS(SVG_NS, "defs");
    const grad = document.createElementNS(SVG_NS, "linearGradient");
    grad.setAttribute("id", GRAD_ID);
    grad.setAttribute("x1", "0%");
    grad.setAttribute("y1", "0%");
    grad.setAttribute("x2", "100%");
    grad.setAttribute("y2", "100%");
    const stop1 = document.createElementNS(SVG_NS, "stop");
    stop1.setAttribute("offset", "0%");
    stop1.setAttribute("stop-color", "#4285F4");
    const stop2 = document.createElementNS(SVG_NS, "stop");
    stop2.setAttribute("offset", "55%");
    stop2.setAttribute("stop-color", "#7B61FF");
    const stop3 = document.createElementNS(SVG_NS, "stop");
    stop3.setAttribute("offset", "100%");
    stop3.setAttribute("stop-color", "#C084FC");
    grad.appendChild(stop1);
    grad.appendChild(stop2);
    grad.appendChild(stop3);
    defs.appendChild(grad);
    svg.appendChild(defs);

    const track = document.createElementNS(SVG_NS, "circle");
    track.setAttribute("cx", "8");
    track.setAttribute("cy", "8");
    track.setAttribute("r", "6");
    track.setAttribute("fill", "none");
    track.setAttribute("stroke-width", "2");
    track.setAttribute("class", "stroke-current opacity-25");

    const progress = document.createElementNS(SVG_NS, "circle");
    progress.setAttribute("cx", "8");
    progress.setAttribute("cy", "8");
    progress.setAttribute("r", "6");
    progress.setAttribute("fill", "none");
    progress.setAttribute("stroke-width", "2");
    progress.setAttribute("stroke-linecap", "round");
    progress.setAttribute("stroke-dasharray", String(CIRCUMFERENCE));
    progress.setAttribute("stroke-dashoffset", String(CIRCUMFERENCE));
    progress.setAttribute("stroke", "currentColor");
    progress.setAttribute("class", "aur-progress-circle");

    svg.appendChild(track);
    svg.appendChild(progress);
    return { svg, progress };
  }

  function createIndicatorItem(key, labelText) {
    const item = document.createElement("span");
    item.className = "aur-item text-secondary-foreground";
    item.setAttribute("data-aur-key", key);
    item.setAttribute("role", "status");

    const label = document.createElement("span");
    label.className = "aur-label";
    label.textContent = labelText;

    const ringWrap = document.createElement("span");
    ringWrap.className = "aur-ring-wrap text-muted-foreground";
    const { svg, progress } = createNativeRingSvg();
    ringWrap.appendChild(svg);

    item.appendChild(label);
    item.appendChild(ringWrap);

    item.addEventListener("mouseenter", () => showTooltip(key, item));
    item.addEventListener("mouseleave", hideTooltip);
    item.addEventListener("mousedown", (e) => {
      // Do not steal focus from the chat input
      e.preventDefault();
    });
    item.addEventListener("click", () => {
      requestUsage(true);
    });

    item._aurProgress = progress;
    return item;
  }

  function getOrCreateTooltip() {
    let el = document.getElementById(TOOLTIP_ID);
    if (!el) {
      el = document.createElement("div");
      el.id = TOOLTIP_ID;
      document.body.appendChild(el);
    }
    return el;
  }

  function getCurrentBuckets() {
    const data = state.usageData;
    if (!data || !Array.isArray(data.groups) || data.groups.length === 0) {
      return { group: null, weekly: null, fiveHour: null, stale: Boolean(data?.stale) };
    }
    const group = matchGroup(data.groups, state.activeModelLabel);
    return {
      group,
      weekly: group?.weekly || null,
      fiveHour: group?.fiveHour || null,
      stale: Boolean(data.stale),
    };
  }

  function renderTooltipContent() {
    if (!state.activeTooltipKey || !state.activeTooltipAnchor) return;
    const tip = getOrCreateTooltip();
    const { weekly, fiveHour, stale } = getCurrentBuckets();
    const isWeekly = state.activeTooltipKey === "weekly";
    const bucket = isWeekly ? weekly : fiveHour;
    const title = isWeekly ? "周额度" : "五小时额度";

    const rows = [];
    rows.push(`<div class="aur-tt-title">${title}</div>`);

    if (!bucket || bucket.remainingFraction === null) {
      rows.push(`<div class="aur-tt-note">当前周期额度数据暂不可用</div>`);
    } else if (bucket.disabled) {
      rows.push(`<div class="aur-tt-note">周额度已用尽，五小时额度暂不适用</div>`);
      if (weekly?.resetTime) {
        const rt = formatResetTimeLocal(weekly.resetTime);
        const cd = formatCountdown(weekly.resetTime);
        if (rt) rows.push(`<div class="aur-tt-row"><span>周额度重置</span><span>${rt}</span></div>`);
        if (cd) rows.push(`<div class="aur-tt-row"><span>距离重置</span><span>${cd}</span></div>`);
      }
    } else {
      const remPct = Math.round(bucket.remainingFraction * 100);
      const usedPct = 100 - remPct;
      rows.push(`<div class="aur-tt-row"><span>剩余额度：</span><span>${remPct}%</span></div>`);
      rows.push(`<div class="aur-tt-row"><span>已使用：</span><span>${usedPct}%</span></div>`);
      if (bucket.resetTime) {
        const rt = formatResetTimeLocal(bucket.resetTime);
        const cd = formatCountdown(bucket.resetTime);
        if (rt) rows.push(`<div class="aur-tt-row"><span>重置时间：</span><span>${rt}</span></div>`);
        if (cd) rows.push(`<div class="aur-tt-row"><span>距离重置：</span><span>${cd}</span></div>`);
      }
    }

    if (stale) {
      rows.push(`<div class="aur-tt-note">数据可能已过期，恢复连接后自动更新</div>`);
    }

    tip.innerHTML = rows.join("");

    // Position above anchor without overflowing viewport
    const rect = state.activeTooltipAnchor.getBoundingClientRect();
    const tipRect = tip.getBoundingClientRect();
    let left = rect.left + rect.width / 2 - tipRect.width / 2;
    left = Math.max(8, Math.min(window.innerWidth - tipRect.width - 8, left));
    let top = rect.top - tipRect.height - 8;
    if (top < 8) top = rect.bottom + 8;
    tip.style.left = `${Math.round(left)}px`;
    tip.style.top = `${Math.round(top)}px`;
  }

  function showTooltip(key, anchor) {
    state.activeTooltipKey = key;
    state.activeTooltipAnchor = anchor;
    const tip = getOrCreateTooltip();
    renderTooltipContent();
    tip.classList.add("aur-visible");
  }

  function hideTooltip() {
    state.activeTooltipKey = null;
    state.activeTooltipAnchor = null;
    const tip = document.getElementById(TOOLTIP_ID);
    if (tip) tip.classList.remove("aur-visible");
  }

  /* -------------------- Footer Discovery & Mounting -------------------- */

  function findComposerFooter() {
    return document.querySelector(".agy-composer-footer");
  }

  function findModelButton(footer) {
    if (!footer) return null;
    const leftGroup = footer.firstElementChild;
    if (!leftGroup) return null;
    const buttons = Array.from(leftGroup.querySelectorAll("button"));
    return (
      buttons.find((b) => /Gemini|Claude|Orchestrator|GPT|Model/i.test(b.innerText || "")) ||
      buttons[buttons.length - 1] ||
      null
    );
  }

  function updateIndicatorsDom() {
    const roots = document.querySelectorAll(`[${ROOT_ATTR}]`);
    if (roots.length === 0) return;

    const { weekly, fiveHour } = getCurrentBuckets();

    for (const root of roots) {
      const weeklyEl = root.querySelector('[data-aur-key="weekly"]');
      const fiveEl = root.querySelector('[data-aur-key="5h"]');
      applyBucketToItem(weeklyEl, weekly);
      applyBucketToItem(fiveEl, fiveHour);
    }

    if (state.activeTooltipKey) {
      renderTooltipContent();
    }
  }

  function applyBucketToItem(item, bucket) {
    if (!item || !item._aurProgress) return;
    item.classList.remove("aur-disabled", "aur-unavailable");
    if (!bucket || bucket.remainingFraction === null) {
      item.classList.add("aur-unavailable");
      item._aurProgress.setAttribute("stroke", "currentColor");
      item._aurProgress.setAttribute("stroke-dashoffset", String(CIRCUMFERENCE));
      return;
    }
    if (bucket.disabled) {
      item.classList.add("aur-disabled");
      item._aurProgress.setAttribute("stroke", "currentColor");
      item._aurProgress.setAttribute("stroke-dashoffset", String(CIRCUMFERENCE));
      return;
    }
    const offset = computeDashOffset(bucket.remainingFraction);
    item._aurProgress.setAttribute("stroke", getRingStrokeColor(bucket.remainingFraction));
    item._aurProgress.setAttribute("stroke-dashoffset", String(offset));
  }

  function syncActiveModelAndGenerationState(footer) {
    if (!footer) return;
    const modelBtn = findModelButton(footer);
    const label = (modelBtn?.innerText || "").replace(/\s+/g, " ").trim();
    if (label && label !== state.activeModelLabel) {
      state.activeModelLabel = label;
      updateIndicatorsDom();
    }

    // Detect generation completion via stop button presence in composer footer
    const rightGroup = footer.lastElementChild;
    const hasStopBtn = Boolean(
      rightGroup &&
        Array.from(rightGroup.querySelectorAll("button")).some((b) => {
          const aria = (b.getAttribute("aria-label") || b.getAttribute("title") || "").toLowerCase();
          return aria.includes("stop") || aria.includes("停止") || aria.includes("取消");
        })
    );
    if (state.wasGenerating && !hasStopBtn) {
      clearTimeout(state.replyRefreshTimer);
      state.replyRefreshTimer = setTimeout(() => requestUsage(true), 1500);
    }
    state.wasGenerating = hasStopBtn;
  }

  function ensureMounted() {
    injectStyles();
    const footer = findComposerFooter();
    if (!footer) return;
    const leftGroup = footer.firstElementChild;
    if (!leftGroup) return;

    // Deduplicate if multiple roots ever exist
    const existing = leftGroup.querySelectorAll(`[${ROOT_ATTR}]`);
    if (existing.length > 1) {
      for (let i = 1; i < existing.length; i++) existing[i].remove();
    }
    if (existing.length === 0) {
      const root = document.createElement("div");
      root.setAttribute(ROOT_ATTR, "1");
      root.appendChild(createIndicatorItem("weekly", "周额度"));
      root.appendChild(createIndicatorItem("5h", "五小时"));
      leftGroup.appendChild(root);
    }

    syncActiveModelAndGenerationState(footer);
    updateIndicatorsDom();

    // Observe only the local footer subtree for model switch / reply completion
    if (state.footerObserver) {
      state.footerObserver.disconnect();
    }
    state.footerObserver = new MutationObserver(() => {
      syncActiveModelAndGenerationState(footer);
    });
    state.footerObserver.observe(footer, {
      subtree: true,
      childList: true,
      characterData: true,
      attributes: true,
      attributeFilter: ["aria-label", "title"],
    });
  }

  /* -------------------- Usage Bridge & Refresh Triggers -------------------- */

  function requestUsage(force = false) {
    if (typeof window.__aurRequestUsage === "function") {
      try {
        window.__aurRequestUsage(JSON.stringify({ force: Boolean(force) }));
      } catch {
        /* ignore */
      }
    }
  }

  function scheduleNextPoll() {
    clearTimeout(state.pollTimer);
    const delay = document.hidden ? cfg.backgroundPollIntervalMs : cfg.pollIntervalMs;
    state.pollTimer = setTimeout(() => {
      requestUsage(false);
      scheduleNextPoll();
    }, delay);
  }

  function checkResetTimePassed() {
    const { weekly, fiveHour } = getCurrentBuckets();
    const now = Date.now();
    for (const b of [weekly, fiveHour]) {
      if (b?.resetTime) {
        const ts = Date.parse(b.resetTime);
        if (Number.isFinite(ts) && now >= ts + 2000) {
          const key = `${b.bucketId}:${b.resetTime}`;
          if (state.lastResetCheckKey !== key) {
            state.lastResetCheckKey = key;
            requestUsage(true);
            return;
          }
        }
      }
    }
  }

  window.__aurApplyUsage = (payload) => {
    state.usageData = payload;
    ensureMounted();
    updateIndicatorsDom();
  };

  window.__aurEnsureMounted = ensureMounted;

  window.__aurUnmount = () => {
    clearTimeout(state.pollTimer);
    clearTimeout(state.replyRefreshTimer);
    clearInterval(state.countdownTimer);
    if (state.footerObserver) state.footerObserver.disconnect();
    if (state.bodyObserver) state.bodyObserver.disconnect();
    for (const fn of state.cleanupFns) {
      try { fn(); } catch { /* ignore */ }
    }
    state.cleanupFns = [];
    document.querySelectorAll(`[${ROOT_ATTR}]`).forEach((el) => el.remove());
    document.getElementById(TOOLTIP_ID)?.remove();
    document.getElementById(STYLE_ID)?.remove();
    delete window.__aurInstalled;
    delete window.__aurApplyUsage;
    delete window.__aurEnsureMounted;
    delete window.__aurUnmount;
  };

  /* -------------------- Lifecycle Listeners -------------------- */

  const onFocus = () => {
    ensureMounted();
    requestUsage(false);
    scheduleNextPoll();
  };
  const onVisibility = () => {
    if (!document.hidden) {
      ensureMounted();
      requestUsage(false);
    }
    scheduleNextPoll();
  };
  const onOnline = () => requestUsage(true);
  const onRouteChange = () => {
    setTimeout(() => {
      ensureMounted();
      requestUsage(false);
    }, 300);
  };

  window.addEventListener("focus", onFocus);
  document.addEventListener("visibilitychange", onVisibility);
  window.addEventListener("online", onOnline);
  window.addEventListener("popstate", onRouteChange);
  state.cleanupFns.push(
    () => window.removeEventListener("focus", onFocus),
    () => document.removeEventListener("visibilitychange", onVisibility),
    () => window.removeEventListener("online", onOnline),
    () => window.removeEventListener("popstate", onRouteChange)
  );

  // Lightweight re-mount watcher only when composer footer is recreated on view switch
  let remountPending = false;
  state.bodyObserver = new MutationObserver(() => {
    if (remountPending) return;
    const footer = findComposerFooter();
    if (footer && !footer.querySelector(`[${ROOT_ATTR}]`)) {
      remountPending = true;
      requestAnimationFrame(() => {
        remountPending = false;
        ensureMounted();
      });
    }
  });
  state.bodyObserver.observe(document.body, { childList: true, subtree: true });

  // Update tooltip countdown & check resetTime once every 15s
  state.countdownTimer = setInterval(() => {
    if (state.activeTooltipKey) renderTooltipContent();
    checkResetTimePassed();
  }, 15000);

  ensureMounted();
  requestUsage(false);
  scheduleNextPoll();
})();
