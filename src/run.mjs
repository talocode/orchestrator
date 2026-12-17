import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";

export const VERSION = "0.1.0";

export const DEFAULT_POLICY = {
  maxCredits: 0,
  maxSolPerPayment: 0,
  lanes: ["search", "browser", "memory", "codra", "wallet"],
};

const LANE_BINS = {
  search: "searchlane",
  browser: "agent-browser",
  memory: "memorylane",
  codra: "codra",
  wallet: "talocode-wallet",
};

export function readSpend(task) {
  const sol = String(task || "").match(/(\d+(?:\.\d+)?)\s*sol\b/i);
  const credits = String(task || "").match(/(\d+)\s*credits?\b/i);
  return {
    sol: sol ? Number(sol[1]) : 0,
    credits: credits ? Number(credits[1]) : 0,
  };
}

export function policyDecision(policy, spend) {
  if (spend.sol > policy.maxSolPerPayment) {
    return {
      ok: false,
      reason: `Asked for ${spend.sol} SOL. The policy allows ${policy.maxSolPerPayment} SOL per payment.`,
    };
  }
  if (spend.credits > policy.maxCredits) {
    return {
      ok: false,
      reason: `Asked for ${spend.credits} credits. The policy allows ${policy.maxCredits}.`,
    };
  }
  return { ok: true, reason: "Within the spend policy. Nothing was signed." };
}

export function httpsUrlIn(text) {
  const match = String(text || "").match(/https:\/\/[^\s<>"')\]]+/);
  return match ? match[0].replace(/[.,;]+$/, "") : null;
}

function excerptFor(text, claim) {
  if (!claim) return null;
  const line = String(text || "").split("\n").find((row) => row.includes(claim));
  if (!line) return null;
  return line.replace(/\s+/g, " ").trim().slice(0, 180);
}

async function commandExists(bin, deps) {
  if (deps.which) return deps.which(bin);
  return new Promise((resolve) => {
    const child = spawn("command", ["-v", bin], { shell: true, stdio: "ignore" });
    child.on("close", (code) => resolve(code === 0));
    child.on("error", () => resolve(false));
  });
}

function handoff(lane, status, detail, extra = {}) {
  return { lane, status, detail, at: new Date().toISOString(), ...extra };
}

export async function runOrchestrator(input, deps = {}) {
  const task = String(input.task || "").trim();
  if (!task) throw new Error("a task is required");
  const policy = { ...DEFAULT_POLICY, ...(input.policy || {}) };
  const spend = readSpend(task);
  const decision = policyDecision(policy, spend);
  const statePath = input.statePath || join(homedir(), ".talocode", "orchestrator", "state.json");
  const previous = await readState(statePath, deps);
  const url = input.url || httpsUrlIn(task);
  const claim = input.claim || null;
  const installed = {};
  for (const [lane, bin] of Object.entries(LANE_BINS)) {
    installed[lane] = await commandExists(bin, deps);
  }

  const handoffs = [];
  if (!decision.ok) {
    handoffs.push(handoff("wallet", "refused", decision.reason, { signed: false, spentSol: 0, credits: 0 }));
    return finish({ task, policy, spend, decision, handoffs, url, claim, memory: previous.memory, statePath, deps });
  }

  handoffs.push(await searchHandoff({ task, url, claim, installed: installed.search, deps }));
  handoffs.push(browserHandoff(installed.browser, url));
  const memory = remember(previous.memory, task, handoffs[0]);
  handoffs.push(await memoryHandoff({ task, installed: installed.memory, deps }));
  handoffs.push(codraHandoff(installed.codra));
  handoffs.push(handoff("wallet", "done", decision.reason, { signed: false, spentSol: 0, credits: 0 }));

  return finish({ task, policy, spend, decision, handoffs, url, claim, memory, statePath, deps });
}

async function searchHandoff({ url, claim, installed, deps }) {
  if (!url) {
    return handoff("search", "skipped", "No public https URL in the task. SearchLane was not called.", {
      installed,
      credits: 0,
    });
  }
  try {
    const fetchUrl = deps.fetch || globalThis.fetch;
    const response = await fetchUrl(url, { headers: { "user-agent": "talocode-orchestrator/0.1.0" } });
    const text = typeof response.text === "function" ? await response.text() : "";
    const found = claim ? text.includes(claim) : null;
    const ok = Boolean(response.ok);
    return handoff("search", ok ? "done" : "failed", ok ? "Fetched the page locally. No SearchLane credit." : `The page returned HTTP ${response.status}.`, {
      installed,
      url,
      httpStatus: response.status || 0,
      found,
      excerpt: excerptFor(text, claim),
      credits: 0,
    });
  } catch (error) {
    return handoff("search", "failed", error?.message || "fetch failed", { installed, url, credits: 0 });
  }
}

function browserHandoff(installed, url) {
  if (!installed) {
    return handoff("browser", "skipped", "agent-browser is not installed. No browser was opened.", { installed: false });
  }
  return handoff("browser", "skipped", url
    ? "agent-browser is installed. This run does not open it."
    : "agent-browser is installed. There is no URL to open.", { installed: true });
}

function remember(previous, task, search) {
  const next = [...(previous || [])];
  const text = search?.excerpt ? `${task} — ${search.excerpt}` : task;
  next.push({ id: randomUUID(), text: text.slice(0, 500), at: new Date().toISOString() });
  return next.slice(-50);
}

async function memoryHandoff({ task, installed, deps }) {
  if (!installed) {
    return handoff("memory", "done", "Saved in the orchestrator state. memorylane is not installed.", { installed: false });
  }
  if (deps.spawnLane) {
    const result = await deps.spawnLane("memorylane", ["remember", task.slice(0, 300), "--tag", "orchestrator"]);
    return handoff("memory", result.ok ? "done" : "failed", result.ok
      ? "Saved in the orchestrator state and handed to memorylane."
      : `memorylane failed: ${result.error || "exit " + result.code}`, { installed: true });
  }
  return handoff("memory", "done", "Saved in the orchestrator state. memorylane was not called.", { installed: true });
}

function codraHandoff(installed) {
  if (!installed) {
    return handoff("codra", "skipped", "codra is not installed. No repository was edited.", { installed: false });
  }
  return handoff("codra", "skipped", "codra is installed. This run does not start it or edit a repository.", { installed: true });
}

async function readState(statePath, deps) {
  try {
    const raw = deps.readState ? await deps.readState(statePath) : await readFile(statePath, "utf8");
    const parsed = JSON.parse(raw);
    return { memory: Array.isArray(parsed.memory) ? parsed.memory : [] };
  } catch {
    return { memory: [] };
  }
}

async function finish({ task, policy, spend, decision, handoffs, url, claim, memory, statePath, deps }) {
  const receipt = {
    ok: decision.ok && handoffs.every((step) => step.status !== "failed" && step.status !== "refused"),
    product: "@talocode/orchestrator",
    version: VERSION,
    id: `orch_${randomUUID()}`,
    task,
    url: url || null,
    claim: claim || null,
    policy,
    spend,
    signed: false,
    credits: 0,
    summary: decision.ok
      ? "Handoffs finished under the spend policy. Nothing was signed."
      : decision.reason,
    handoffs,
    memory: memory.slice(-5),
  };
  const state = { updatedAt: new Date().toISOString(), memory, last: receipt };
  if (!deps.dryState) {
    await mkdir(join(statePath, ".."), { recursive: true });
    await writeFile(statePath, JSON.stringify(state, null, 2));
  }
  return receipt;
}
