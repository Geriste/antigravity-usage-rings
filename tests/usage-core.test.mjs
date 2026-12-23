import assert from "node:assert/strict";
import test from "node:test";
import {
  RING_CIRCUMFERENCE,
  computeDashOffset,
  extractGroupModels,
  formatCountdown,
  formatResetTimeLocal,
  matchUsageGroup,
  normalizeModelLabel,
  parseUsageSummary,
} from "../sidecars/usage_injector/usage-core.mjs";

const SAMPLE_RESPONSE = {
  response: {
    groups: [
      {
        displayName: "Gemini Models",
        description:
          "Models within this group: Gemini Neon, Gemini Carbon, Gemini Helium, Gemini Hydrogen, Orchestrator (Neon), Orchestrator (Carbon)",
        buckets: [
          {
            bucketId: "gemini-weekly",
            displayName: "Weekly Limit Remaining",
            window: "weekly",
            remainingFraction: 0.5440974,
            resetTime: "2026-12-28T05:28:00Z",
          },
          {
            bucketId: "gemini-5h",
            displayName: "Five Hour Limit Remaining",
            window: "5h",
            remainingFraction: 0.50216806,
            resetTime: "2026-12-23T13:55:10Z",
          },
        ],
      },
      {
        displayName: "Claude and GPT models",
        description: "Models within this group: Claude Opus 5.5, Claude Sonnet 5.5",
        buckets: [
          {
            bucketId: "3p-weekly",
            displayName: "Weekly Limit Remaining",
            window: "weekly",
            remainingFraction: 0,
            resetTime: "2026-12-28T05:25:45Z",
          },
          {
            bucketId: "3p-5h",
            displayName: "Five Hour Limit Remaining",
            window: "5h",
            remainingFraction: 0.074245594,
            disabled: true,
            resetTime: "2026-12-23T16:35:43Z",
          },
        ],
      },
    ],
  },
};

test("computeDashOffset maps remainingFraction accurately", () => {
  assert.equal(computeDashOffset(1), 0);
  assert.ok(Math.abs(computeDashOffset(0.75) - RING_CIRCUMFERENCE * 0.25) < 1e-9);
  assert.ok(Math.abs(computeDashOffset(0.5) - RING_CIRCUMFERENCE * 0.5) < 1e-9);
  assert.ok(Math.abs(computeDashOffset(0.25) - RING_CIRCUMFERENCE * 0.75) < 1e-9);
  assert.equal(computeDashOffset(0), RING_CIRCUMFERENCE);
  assert.equal(computeDashOffset(null), RING_CIRCUMFERENCE);
});

test("normalizeModelLabel strips Chinese and English effort suffixes", () => {
  assert.equal(normalizeModelLabel("Gemini Neon 低"), "Gemini Neon");
  assert.equal(normalizeModelLabel("Gemini Carbon (High)"), "Gemini Carbon");
  assert.equal(normalizeModelLabel("Claude Opus 5.5 XHigh"), "Claude Opus 5.5");
  assert.equal(normalizeModelLabel("Orchestrator (Neon)"), "Orchestrator (Neon)");
});

test("parseUsageSummary & matchUsageGroup dynamically map pools", () => {
  const parsed = parseUsageSummary(SAMPLE_RESPONSE, 1000, false);
  assert.equal(parsed.groups.length, 2);
  assert.equal(parsed.stale, false);

  const geminiPool = matchUsageGroup(parsed.groups, "Gemini Neon 低");
  assert.equal(geminiPool.displayName, "Gemini Models");
  assert.equal(geminiPool.weekly.window, "weekly");
  assert.equal(geminiPool.fiveHour.window, "5h");
  assert.equal(geminiPool.fiveHour.disabled, false);

  const claudePool = matchUsageGroup(parsed.groups, "Claude Opus 5.5 高");
  assert.equal(claudePool.displayName, "Claude and GPT models");
  assert.equal(claudePool.weekly.remainingFraction, 0);
  assert.equal(claudePool.fiveHour.disabled, true);
});

test("extractGroupModels parses description list", () => {
  const list = extractGroupModels("Models within this group: Claude Opus 5.5, Claude Sonnet 5.5");
  assert.deepEqual(list, ["Claude Opus 5.5", "Claude Sonnet 5.5"]);
});

test("formatCountdown & formatResetTimeLocal format durations cleanly", () => {
  const now = Date.parse("2026-12-23T12:00:00Z");
  assert.equal(formatCountdown("2026-12-23T13:51:00Z", now), "1小时51分钟");
  assert.equal(formatCountdown("2026-12-28T05:00:00Z", now), "4天17小时");
  assert.equal(formatCountdown("2026-12-23T11:59:00Z", now), "即将重置");
  const localText = formatResetTimeLocal("2026-12-23T13:55:10Z", now);
  assert.ok(typeof localText === "string" && localText.length > 0);
});
