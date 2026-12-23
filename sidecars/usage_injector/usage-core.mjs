/**
 * Pure usage parsing, model-pool matching, ring math, and time formatting helpers.
 * Shared between Sidecar tests and mirrored in client-bundle.js.
 */

export const RING_RADIUS = 6;
export const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS; // 37.69911184307752

/**
 * Clamp remaining fraction to [0, 1] or return null if invalid.
 */
export function normalizeRemainingFraction(value) {
  if (typeof value !== "number" || !Number.isFinite(value)) return null;
  if (value <= 0) return 0;
  if (value >= 1) return 1;
  return value;
}

/**
 * Compute SVG stroke-dashoffset for a remaining fraction (1 = full ring, 0 = track only).
 */
export function computeDashOffset(remainingFraction, circumference = RING_CIRCUMFERENCE) {
  const frac = normalizeRemainingFraction(remainingFraction);
  if (frac === null || frac <= 0) return circumference;
  return circumference * (1 - frac);
}

/**
 * Normalize a model label from the UI button by stripping trailing effort suffixes
 * like "低", "中", "高", "极高", "(Low)", "(Medium)", "(High)", "(XHigh)".
 */
export function normalizeModelLabel(rawLabel) {
  let s = String(rawLabel || "").replace(/\s+/g, " ").trim();
  if (!s) return "";
  // Strip parenthesized effort suffixes
  s = s.replace(/\s*\((?:low|medium|high|xhigh|minimal|max|低|中|高|极高)\)\s*$/i, "");
  // Strip trailing standalone effort tokens
  s = s.replace(/\s+(?:low|medium|high|xhigh|低|中|高|极高)$/i, "");
  return s.trim();
}

/**
 * Extract model names listed in a group's description, e.g.
 * "Models within this group: Gemini Neon, Gemini Carbon, Orchestrator (Neon)"
 */
export function extractGroupModels(description) {
  const text = String(description || "");
  const colonIdx = text.indexOf(":");
  const listPart = colonIdx >= 0 ? text.slice(colonIdx + 1) : text;
  return listPart
    .split(/[,，]/)
    .map((part) => part.trim())
    .filter(Boolean);
}

/**
 * Parse RetrieveUserQuotaSummary response into normalized pool groups.
 */
export function parseUsageSummary(rawResponse, fetchedAt = Date.now(), stale = false) {
  const response = rawResponse && rawResponse.response ? rawResponse.response : rawResponse;
  const rawGroups = Array.isArray(response?.groups) ? response.groups : [];
  const groups = rawGroups.map((g) => {
    const buckets = Array.isArray(g?.buckets) ? g.buckets : [];
    const pickBucket = (targetWindow) => {
      const b = buckets.find((item) => String(item?.window || "").trim().toLowerCase() === targetWindow);
      if (!b) return null;
      const remaining = normalizeRemainingFraction(b.remainingFraction);
      return {
        bucketId: String(b.bucketId || ""),
        displayName: String(b.displayName || ""),
        description: String(b.description || ""),
        window: targetWindow,
        remainingFraction: remaining,
        disabled: Boolean(b.disabled),
        resetTime: typeof b.resetTime === "string" && b.resetTime.trim() ? b.resetTime.trim() : null,
      };
    };
    return {
      displayName: String(g?.displayName || ""),
      description: String(g?.description || ""),
      models: extractGroupModels(g?.description || ""),
      weekly: pickBucket("weekly"),
      fiveHour: pickBucket("5h"),
    };
  });
  return {
    groups,
    fetchedAt,
    stale: Boolean(stale),
  };
}

/**
 * Match the currently selected model label to its usage pool group dynamically.
 */
export function matchUsageGroup(groups, rawModelLabel) {
  if (!Array.isArray(groups) || groups.length === 0) return null;
  if (groups.length === 1) return groups[0];

  const normalized = normalizeModelLabel(rawModelLabel).toLowerCase();
  if (!normalized) return groups[0];

  // 1. Exact or prefix match against models parsed from group.description
  for (const g of groups) {
    for (const m of g.models || []) {
      const ml = m.toLowerCase();
      if (ml === normalized || normalized.includes(ml) || ml.includes(normalized)) {
        return g;
      }
    }
  }

  // 2. Fallback: match against group displayName tokens (e.g. "Gemini", "Claude", "GPT")
  const tokens = normalized.split(/[\s\-_()]+/).filter((t) => t.length >= 2);
  for (const g of groups) {
    const hay = `${g.displayName} ${g.description}`.toLowerCase();
    if (tokens.some((tok) => hay.includes(tok))) {
      return g;
    }
  }

  return groups[0];
}

/**
 * Format an ISO UTC reset timestamp in local timezone (e.g., "今天 21:55" or "12月28日 13:28").
 */
export function formatResetTimeLocal(isoString, nowMs = Date.now()) {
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

/**
 * Format countdown duration from nowMs until isoString (e.g., "4天17小时", "1小时51分钟", "不足1分钟").
 */
export function formatCountdown(isoString, nowMs = Date.now()) {
  if (!isoString) return null;
  const targetMs = Date.parse(isoString);
  if (!Number.isFinite(targetMs)) return null;

  const diffMs = targetMs - nowMs;
  if (diffMs <= 0) return "即将重置";

  const totalMinutes = Math.floor(diffMs / 60000);
  if (totalMinutes < 1) return "不足1分钟";

  const days = Math.floor(totalMinutes / (60 * 24));
  const hours = Math.floor((totalMinutes % (60 * 24)) / 60);
  const minutes = totalMinutes % 60;

  if (days > 0) {
    return hours > 0 ? `${days}天${hours}小时` : `${days}天`;
  }
  if (hours > 0) {
    return minutes > 0 ? `${hours}小时${minutes}分钟` : `${hours}小时`;
  }
  return `${minutes}分钟`;
}
