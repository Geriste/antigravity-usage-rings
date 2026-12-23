/**
 * Zero-dependency Node 24 CDP Sidecar Injector for Antigravity Dual Quota Rings.
 *
 * - Queries real Weekly & 5-Hour quota from local Language Server (`RetrieveUserQuotaSummary`)
 * - Connects strictly to localhost CDP (default 127.0.0.1:9229)
 * - Injects `client-bundle.js` into Antigravity Hub main windows only
 * - Registers `Page.addScriptToEvaluateOnNewDocument` so reloads auto-recover
 * - Cleanly unmounts injected DOM/styles/listeners from all targets on SIGTERM/SIGINT
 */

import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseQuotaSummary } from "./quota-core.mjs";

const __dirname = dirname(fileURLToPath(import.meta.url));
const PLUGIN_ROOT = join(__dirname, "..", "..");
const CONFIG_PATH = join(PLUGIN_ROOT, "config.json");
const STATUS_PATH = join(PLUGIN_ROOT, "runtime-status.json");
const BUNDLE_PATH = join(__dirname, "client-bundle.js");

function loadConfig() {
  const defaults = {
    cdpHost: "127.0.0.1",
    cdpPort: 9229,
    pollIntervalMs: 60000,
    backgroundPollIntervalMs: 180000,
    targetPollIntervalMs: 2500,
  };
  try {
    if (existsSync(CONFIG_PATH)) {
      const parsed = JSON.parse(readFileSync(CONFIG_PATH, "utf8"));
      return {
        cdpHost: "127.0.0.1",
        cdpPort: Number(parsed.cdpPort) > 0 && Number(parsed.cdpPort) <= 65535 ? Number(parsed.cdpPort) : defaults.cdpPort,
        pollIntervalMs: Number(parsed.pollIntervalMs) >= 15000 ? Number(parsed.pollIntervalMs) : defaults.pollIntervalMs,
        backgroundPollIntervalMs:
          Number(parsed.backgroundPollIntervalMs) >= 30000 ? Number(parsed.backgroundPollIntervalMs) : defaults.backgroundPollIntervalMs,
        targetPollIntervalMs:
          Number(parsed.targetPollIntervalMs) >= 1000 ? Number(parsed.targetPollIntervalMs) : defaults.targetPollIntervalMs,
      };
    }
  } catch {
    /* fallback to defaults */
  }
  return defaults;
}

function writeStatus(status) {
  try {
    writeFileSync(STATUS_PATH, JSON.stringify({ ...status, updatedAt: new Date().toISOString() }, null, 2) + "\n", "utf8");
  } catch {
    /* non-fatal */
  }
}

export function isAntigravityHubTarget(target) {
  if (!target || target.type !== "page") return false;
  const url = String(target.url || "");
  if (!url) return false;
  if (url.startsWith("devtools://") || url.startsWith("chrome-extension://") || url.startsWith("about:") || url.startsWith("data:")) {
    return false;
  }
  return /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?(\/|$)/i.test(url) || /^antigravity:/i.test(url);
}

/**
 * Quota fetcher with in-flight deduplication, 2s coalesce window, and stale-cache fallback.
 */
class QuotaFetcher {
  constructor() {
    this.lastGood = null;
    this.lastFetchMs = 0;
    this.inFlight = null;
  }

  async fetch(force = false) {
    const now = Date.now();
    if (!force && this.lastGood && now - this.lastFetchMs < 2000) {
      return this.lastGood;
    }
    if (this.inFlight) {
      return this.inFlight;
    }

    this.inFlight = this._doFetch().finally(() => {
      this.inFlight = null;
    });
    return this.inFlight;
  }

  async _doFetch() {
    const addr = process.env.ANTIGRAVITY_LS_ADDRESS;
    const csrf = process.env.ANTIGRAVITY_CSRF_TOKEN || "";
    if (!addr) {
      return this._fallback("ANTIGRAVITY_LS_ADDRESS unavailable");
    }

    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 8000);
      const res = await fetch(`http://${addr}/exa.language_server_pb.LanguageServerService/RetrieveUserQuotaSummary`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(csrf ? { "x-codeium-csrf-token": csrf } : {}),
        },
        body: "{}",
        signal: controller.signal,
      });
      clearTimeout(timer);

      if (!res.ok) {
        return this._fallback(`HTTP ${res.status}`);
      }
      const raw = await res.json();
      const parsed = parseQuotaSummary(raw, Date.now(), false);
      this.lastGood = parsed;
      this.lastFetchMs = Date.now();
      return parsed;
    } catch (err) {
      return this._fallback(err instanceof Error ? err.message : String(err));
    }
  }

  _fallback(errorMessage) {
    if (this.lastGood) {
      return {
        ...this.lastGood,
        stale: true,
        error: errorMessage,
      };
    }
    return {
      groups: [],
      fetchedAt: Date.now(),
      stale: true,
      error: errorMessage,
    };
  }
}

class CdpSession {
  constructor(wsUrl, targetId, onQuotaRequest) {
    this.wsUrl = wsUrl;
    this.targetId = targetId;
    this.onQuotaRequest = onQuotaRequest;
    this.ws = null;
    this.nextId = 1;
    this.pending = new Map();
    this.scriptIdentifier = null;
    this.closed = false;
  }

  connect() {
    return new Promise((resolve, reject) => {
      const ws = new WebSocket(this.wsUrl);
      this.ws = ws;
      const timer = setTimeout(() => {
        try { ws.close(); } catch { /* ignore */ }
        reject(new Error("CDP WebSocket connect timeout"));
      }, 5000);

      ws.addEventListener("open", () => {
        clearTimeout(timer);
        resolve();
      });

      ws.addEventListener("error", (err) => {
        clearTimeout(timer);
        reject(err instanceof Error ? err : new Error("CDP WebSocket error"));
      });

      ws.addEventListener("message", (event) => {
        try {
          const msg = JSON.parse(String(event.data));
          if (msg.method === "Runtime.bindingCalled" && msg.params?.name === "__aqrRequestQuota") {
            let force = false;
            try {
              const p = JSON.parse(String(msg.params.payload || "{}"));
              force = Boolean(p.force);
            } catch { /* ignore */ }
            this.onQuotaRequest(this, force);
            return;
          }
          if (msg.id && this.pending.has(msg.id)) {
            const { resolve: res, reject: rej, timeout } = this.pending.get(msg.id);
            clearTimeout(timeout);
            this.pending.delete(msg.id);
            if (msg.error) rej(new Error(msg.error.message || "CDP error"));
            else res(msg.result);
          }
        } catch {
          /* ignore malformed */
        }
      });

      ws.addEventListener("close", () => {
        this.closed = true;
        for (const [, entry] of this.pending) {
          clearTimeout(entry.timeout);
          entry.reject(new Error("CDP session closed"));
        }
        this.pending.clear();
      });
    });
  }

  send(method, params = {}) {
    if (this.closed || !this.ws || this.ws.readyState !== WebSocket.OPEN) {
      return Promise.reject(new Error("CDP session not open"));
    }
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      const timeout = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`CDP timeout: ${method}`));
      }, 6000);
      this.pending.set(id, { resolve, reject, timeout });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }

  async pushQuota(payload) {
    if (this.closed) return;
    try {
      const serialized = JSON.stringify(payload);
      await this.send("Runtime.evaluate", {
        expression: `window.__aqrApplyQuota && window.__aqrApplyQuota(${serialized});`,
        silent: true,
      });
    } catch {
      /* ignore transient */
    }
  }

  async closeAndUnmount() {
    if (!this.closed) {
      try {
        if (this.scriptIdentifier) {
          await this.send("Page.removeScriptToEvaluateOnNewDocument", { identifier: this.scriptIdentifier });
        }
        await this.send("Runtime.evaluate", {
          expression: `window.__aqrUnmount && window.__aqrUnmount();`,
          silent: true,
        });
      } catch {
        /* ignore */
      }
      try { this.ws?.close(); } catch { /* ignore */ }
      this.closed = true;
    }
  }
}

async function main() {
  const config = loadConfig();
  const fetcher = new QuotaFetcher();
  const sessions = new Map();
  let shuttingDown = false;

  const bundleSource = readFileSync(BUNDLE_PATH, "utf8");
  const configSnippet = `window.__aqrConfig = ${JSON.stringify({
    pollIntervalMs: config.pollIntervalMs,
    backgroundPollIntervalMs: config.backgroundPollIntervalMs,
  })};`;

  async function handleQuotaRequest(session, force) {
    const data = await fetcher.fetch(force);
    await session.pushQuota(data);
  }

  async function attachTarget(target) {
    if (sessions.has(target.id) || !target.webSocketDebuggerUrl) return;
    const session = new CdpSession(target.webSocketDebuggerUrl, target.id, handleQuotaRequest);
    sessions.set(target.id, session);
    try {
      await session.connect();
      await session.send("Page.enable");
      await session.send("Runtime.enable");
      await session.send("Runtime.addBinding", { name: "__aqrRequestQuota" });

      const fullScript = `${configSnippet}\n${bundleSource}`;
      const added = await session.send("Page.addScriptToEvaluateOnNewDocument", { source: fullScript });
      session.scriptIdentifier = added?.identifier || null;

      await session.send("Runtime.evaluate", {
        expression: fullScript,
        silent: false,
      });

      const initial = await fetcher.fetch(false);
      await session.pushQuota(initial);
    } catch {
      sessions.delete(target.id);
      try { session.ws?.close(); } catch { /* ignore */ }
    }
  }

  async function pollTargets() {
    if (shuttingDown) return;
    for (const [id, sess] of sessions) {
      if (sess.closed) sessions.delete(id);
    }

    try {
      const res = await fetch(`http://${config.cdpHost}:${config.cdpPort}/json`);
      if (!res.ok) throw new Error(`CDP HTTP ${res.status}`);
      const targets = await res.json();
      const hubTargets = Array.isArray(targets) ? targets.filter(isAntigravityHubTarget) : [];
      for (const t of hubTargets) {
        if (!sessions.has(t.id)) {
          await attachTarget(t);
        }
      }
      writeStatus({
        state: "running",
        cdpEndpoint: `http://${config.cdpHost}:${config.cdpPort}`,
        attachedTargets: sessions.size,
        lastQuotaAt: fetcher.lastFetchMs ? new Date(fetcher.lastFetchMs).toISOString() : null,
      });
    } catch (err) {
      writeStatus({
        state: "waiting_cdp",
        cdpEndpoint: `http://${config.cdpHost}:${config.cdpPort}`,
        attachedTargets: sessions.size,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }

  const timer = setInterval(pollTargets, config.targetPollIntervalMs);
  await pollTargets();

  async function shutdown() {
    if (shuttingDown) return;
    shuttingDown = true;
    clearInterval(timer);
    writeStatus({ state: "stopped", attachedTargets: 0 });
    await Promise.allSettled(Array.from(sessions.values()).map((s) => s.closeAndUnmount()));
    process.exit(0);
  }

  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}

main().catch((err) => {
  writeStatus({ state: "error", error: err instanceof Error ? err.message : String(err) });
  process.exit(1);
});
