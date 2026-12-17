#!/usr/bin/env node
import { readFile, writeFile } from "node:fs/promises";
import { runOrchestrator } from "../src/run.mjs";

const [cmd, ...rest] = process.argv.slice(2);
const flags = {};
const positionals = [];
for (const arg of rest) {
  if (!arg.startsWith("--")) {
    positionals.push(arg);
    continue;
  }
  const eq = arg.indexOf("=");
  const key = eq === -1 ? arg.slice(2) : arg.slice(2, eq);
  flags[key] = eq === -1 ? "true" : arg.slice(eq + 1);
}

if (cmd !== "run") {
  process.stderr.write('Usage: talocode-orchestrator run "<task>" [--url=] [--claim=] [--policy=policy.json] [--out=orchestrator-receipt.json]\n');
  process.exit(cmd ? 2 : 2);
}

const task = positionals.join(" ").trim();
if (!task) {
  process.stderr.write('Usage: talocode-orchestrator run "<task>"\n');
  process.exit(2);
}

let policy;
if (flags.policy) {
  policy = JSON.parse(await readFile(flags.policy, "utf8"));
}

const receipt = await runOrchestrator({
  task,
  url: flags.url,
  claim: flags.claim,
  policy,
});
const out = flags.out || "orchestrator-receipt.json";
receipt.receipt = out;
await writeFile(out, JSON.stringify(receipt, null, 2) + "\n");
process.stdout.write(JSON.stringify(receipt, null, 2) + "\n");
process.exit(receipt.ok ? 0 : 1);
