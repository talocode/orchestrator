import assert from "node:assert/strict";
import test from "node:test";
import { policyDecision, readSpend, runOrchestrator, DEFAULT_POLICY } from "../src/run.mjs";

test("a spend above the policy is refused and nothing is signed", async () => {
  const receipt = await runOrchestrator({
    task: "Buy 1 SOL of TCODE",
    policy: DEFAULT_POLICY,
  }, {
    dryState: true,
    which: () => false,
  });
  assert.equal(receipt.ok, false);
  assert.equal(receipt.signed, false);
  assert.equal(receipt.handoffs.length, 1);
  assert.equal(receipt.handoffs[0].lane, "wallet");
  assert.equal(receipt.handoffs[0].status, "refused");
  assert.match(receipt.summary, /1 SOL/);
});

test("a public page is fetched locally and the wallet does not sign", async () => {
  const receipt = await runOrchestrator({
    task: "Check the mint",
    url: "https://talocode.site/llms.txt",
    claim: "6ptxwABxQz8zMhwhiPeVgRgWjGMdVcEBFBv8v8C3ory",
    policy: DEFAULT_POLICY,
  }, {
    dryState: true,
    which: (bin) => bin === "memorylane",
    fetch: async () => ({
      ok: true,
      status: 200,
      text: async () => "Official Solana mint: 6ptxwABxQz8zMhwhiPeVgRgWjGMdVcEBFBv8v8C3ory\n",
    }),
    spawnLane: async () => ({ ok: true, code: 0 }),
  });
  assert.equal(receipt.ok, true);
  assert.equal(receipt.signed, false);
  assert.equal(receipt.credits, 0);
  assert.deepEqual(receipt.handoffs.map((step) => step.lane), ["search", "browser", "memory", "codra", "wallet"]);
  assert.equal(receipt.handoffs[0].status, "done");
  assert.equal(receipt.handoffs[0].found, true);
  assert.equal(receipt.handoffs[0].credits, 0);
  assert.equal(receipt.handoffs[2].status, "done");
  assert.equal(receipt.handoffs[4].signed, false);
  assert.equal(readSpend("use 5 credits").credits, 5);
  assert.equal(policyDecision(DEFAULT_POLICY, { sol: 0, credits: 5 }).ok, false);
});
