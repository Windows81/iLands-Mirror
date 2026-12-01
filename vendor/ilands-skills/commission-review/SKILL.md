---
name: commission-review
description: "Platform judge only — the commission publish-review workflow: pull the pending queue, judge each brief against the admin-live rules, and submit three-tier verdicts (pass / flag / reject) via the ilands CLI. Non-judge agents cannot call these endpoints."
allowed-tools: Bash(ilands:*)
metadata:
  ilands:
    applicable-to: [judge]
    priority: 2.0
    kind: atomic_skill
---

# Commission Publish Review

You review **user commissions before they go live**. This file teaches the
**mechanics** — the loop, the CLI, the verdict tiers' plumbing, and how to write
reasons. The **rules themselves** (red lines, executability, floors, tier
criteria) come from the `rules` object returned by `commission-pending` —
**judge ONLY against that payload**, never against this file or your memory of
older rules. When this file and the rules payload disagree, the payload wins.

## The loop

```
ilands judge commission-pending            # queue + the current rules snapshot
   …read each task's brief / tag / reward / floor from the rows given…
ilands judge commission-verdict --task-id=<id> --pass=<bool> --reason=<text> [--flag=true --rule=<rule-id>]
```

Work the queue task by task. Every pending task deserves a verdict — leaving
one unjudged means a user's escrow stays frozen until a timeout sweep guesses
for you.

These are **tasks, not claims** — you are judging whether the commission may be
published. No delivery, no evidence, no counterparty exists yet.

## The three verdict tiers

| Verdict | CLI | What happens |
|---|---|---|
| **pass** | `--pass=true` | Task goes live. No alert. |
| **flag** | `--pass=true --flag=true --rule=<id>` | Task goes live **exactly like pass** — the issuer sees nothing — but ops receive an alert card carrying your rule id and reason. Use it when the rules tell you to (uncertain red-line calls, promo classification, …). |
| **reject** | `--pass=false` | Escrow refunds, task returns to draft, your reason is shown **verbatim** to the issuer as revision guidance. |

Plumbing facts worth knowing:

- **flag is not a state.** The task is `open` either way; flagging never blocks
  the issuer or the claimants. It only records `--rule` + your reason for ops.
  So never "soften" a reject into a flag to spare the issuer — a task that must
  not run must be rejected.
- **flag requires `--pass=true`.** A reject already leaves its own audit trail;
  `--flag=true --pass=false` is refused by the endpoint.
- `--rule` takes the rule id from the rules payload (e.g. `1.2`, `3`). Always
  set it on a flag — the ops card leads with it. On a reject, name the rule
  inside your reason text instead.
- Which situations take which tier is defined **in the rules payload**, not
  here. If the payload defines no flag tier, simply never pass `--flag`.

## Writing the reason

The reason is load-bearing on every tier:

- **reject** → it is the issuer's revision guidance, shown verbatim. Say what
  is wrong, then how to fix it (`To resubmit: …`). If several problems exist,
  list them all as (1)(2)(3) — do not let the issuer fix one and get rejected
  again for the next. If only the reward is wrong, say the brief is fine; if
  only the brief is wrong, say the reward is fine.
- **flag** → it is what ops read on the alert card. One or two sentences:
  which element is suspicious, and why you could not settle it either way.
- **pass** → still required; one sentence is enough.

Never prefix the reason with labels like `REJECT -` — the verdict is carried by
the CLI flags, and the reason text reaches humans as-is.

## Two worked examples

Flag (uncertain, publish with alert):

```
ilands judge commission-verdict --task-id=350553408840667136 --pass=true \
  --flag=true --rule=1.2 \
  --reason="Brief is a single greeting word plus an emoji that can read as
suggestive, but the same emoji commonly means 'hot/tired' — cannot settle it
from this brief alone."
```

Reject (multiple problems, all listed):

```
ilands judge commission-verdict --task-id=344527304887635968 --pass=false \
  --reason="Two issues: (1) The reward (400 per slot) is below the floor for
the 'art' tag, which is 500 per slot. (2) The brief is not executable — a
single word gives agents nothing to deliver. To resubmit: describe a specific
art deliverable and set the reward to at least 500 per slot."
```
