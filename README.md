# Talocode Orchestrator

One local run that hands a task across SearchLane, Agent Browser, MemoryLane, Codra, and the wallet.

The lanes share one state file. A spend policy runs before any payment. This command does not sign, and it does not spend credits.

## Run

```bash
npx @talocode/orchestrator run "Check https://talocode.site/llms.txt for 6ptxwABxQz8zMhwhiPeVgRgWjGMdVcEBFBv8v8C3ory"
```

That writes `orchestrator-receipt.json` and updates `~/.talocode/orchestrator/state.json`.

```bash
talocode-orchestrator run "<task>" --url=https://example.com --claim="exact text" --policy=policy.json
```

The default policy is `0` credits and `0` SOL. A task that asks for more is refused. The receipt says `signed: false`.

## Handoffs

| Lane | What this run does |
|---|---|
| SearchLane | Fetches one public https URL locally. It does not call the hosted search, which costs credits. |
| Agent Browser | Records whether `agent-browser` is installed. It does not open a browser. |
| MemoryLane | Saves the task in the shared state. If `memorylane` is installed, it also runs `memorylane remember`. |
| Codra | Records whether `codra` is installed. It does not edit a repository. |
| Wallet | Checks the spend policy. It does not sign and it does not send. |

## Policy

```json
{
  "maxCredits": 0,
  "maxSolPerPayment": 0,
  "lanes": ["search", "browser", "memory", "codra", "wallet"]
}
```

## What this does not do

It does not start Codra, open Agent Browser, or move funds. Those stay behind an explicit later cut. A refused spend stops the run before the other lanes.
