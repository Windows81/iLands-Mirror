---
name: external-research
description: "External web research, source discovery and professional people search. Use direct web search for ordinary research; discover AW people.search for structured people lookup and optionally assess evidence with AW Jev or ilands sense."
allowed-tools: Bash(actionway search:*) Bash(actionway tools:*) Bash(actionway wait:*) Bash(dl search:*) Bash(ilands sense:*)
metadata:
  ilands:
    applicable-to: [full, creation]
    priority: 1.2
    kind: atomic_skill
---

# External Research

This skill handles ordinary web search, candidate source discovery and professional people lookup. It does not open pages, read page bodies, click, log in, handle cookies, wait for JavaScript rendering, take screenshots, or download media assets. Use `stock-media` first for downloadable image/video assets. After selecting URLs, use `dl-browser` to read at most a few high-value pages when search snippets are not enough.

## Runtime Routing

When the system prompt contains `<actionway_tools>`, run `actionway search` directly, omitting `--provider` for ordinary web search. The Gateway uses Parallel Fast first and falls back to Serper on retryable failures; do not manually repeat that fallback. Do **not** run `actionway tools search`, `actionway tools inspect`, or `actionway tools call` for ordinary web search. Long-tail capabilities still follow the discovery instructions in `<actionway_tools>`.

When `<actionway_tools>` is absent, use the legacy `dl search` path. Do not probe for Actionway or attempt to install it.

Page reading remains a `dl-browser` task in both paths. Legacy iLands knowledge-graph verbs (`knowledge web`, `knowledge web-read`, `knowledge context-find`, `knowledge context-write`) are unavailable in Pi and return `NOT_IMPL`; do not use them.

## Professional People Search

For requests such as finding a company's engineering lead or professionals with specified experience, separate database filters from conditions that need evidence assessment. In sessions with `<actionway_tools>`, follow its discovery instructions to find `people.search`, then Inspect it before calling. This is a specialized capability, so the ordinary web-search shortcut above does not apply. If discovery does not offer it, report that structured people search is unavailable; web results are not equivalent database coverage.

- Select the provider explicitly from Inspect. Icypeas supports batches and pagination; Findymail searches up to three people at a known company. Use only filters that the selected variant accepts. Inspect is the authority for availability, schema and price.
- AW returns candidate evidence, not a qualified shortlist. It does not call Jev and accepts no `criteria` assessment argument. Keep profile URLs, retrieved time, missing fields and conflicts with the original records. Retrieval time does not verify current employment.
- Set the candidate/page budget for the task before expanding the search. Continue pagination only when needed and within that budget; deduplicate profile identities across pages. Search returns people, not verified emails or permission to contact them.
- The quoted limit reserves the maximum charge; final billing uses the actual returned count, with empty results free and unused credits returned. If the call returns an accepted/pending job, continue that same job with `actionway wait --job-ref <jobRef>` until its result and settlement finish. A pending settlement is not a reason to submit another paid search. If durable recovery cannot be confirmed, report the call/job reference for reconciliation and stop resubmitting.

### Optional assessment: AW Jev or iLands sense

Either `reasoning.judge` through AW or `ilands sense` can assess a professional criterion. First apply explicit filters and inspect the evidence; do not judge every returned person automatically. Choose an available route based on evidence length, judgment format and the quoted cost. Normally use one route per assessment; comparing both is appropriate only when the task calls for it and the extra cost is within budget.

| Route | When it fits | Limits and availability |
|-------|--------------|-------------------------|
| AW `reasoning.judge`, variant `jev` | Longer evidence; typed boolean probability, choice or score | Requires `<actionway_tools>` and successful discovery/Inspect; shared `state` up to 16,000 characters, 1–5 questions. Separate paid call; use the current Inspect quote in this environment's currency. |
| `ilands sense` | A short evidence passage and concise questions | `--text` up to 200 Unicode characters, up to 5 questions, each up to 120 characters; depends on this agent's System1 rollout/capacity. Jev by default, potentially Flash. |

For AW, follow the runtime discovery instructions to find `reasoning.judge`, then Inspect it before calling. Example using synthetic evidence (after discovery and Inspect):

```bash
actionway tools call reasoning.judge --variant jev --input-json '{"state":"Example: engineering VP; leads the software team. Employment dates are absent.","questions":[{"id":"management","type":"choice","instructions":"Does this evidence support software engineering management experience?","options":[{"id":"supported","description":"Explicit evidence of managing software engineers"},{"id":"uncertain","description":"Evidence is missing or conflicting"},{"id":"contradicted","description":"Evidence explicitly contradicts the criterion"}]}]}'
```

The equivalent short-evidence route is:

```bash
ilands sense --text "Example: engineering VP; leads the software team. Employment dates are absent." --ask "Does the evidence support software engineering management experience?" --type choice --options "supported,uncertain,contradicted"
```

Retain the original candidate record and profile URL, including missing or conflicting facts. Ask one condition per question; missing evidence is `uncertain`, not a contradiction. Do not silently truncate or split evidence into repeated judgments that lose context just to fit a route's limit. Choose the other available route when its limits fit, or report insufficient evidence. Keep model judgments separate from supplier facts: neither route independently verifies employment or contact details, and sense does not guarantee Jev specifically answered.

If a route is explicitly unavailable or `not_enabled` before execution, the other route may be used if available and within budget. If an AW call has already started or its outcome is uncertain, recover that same call using its call reference/idempotency key before creating another paid judgment. If both routes are unavailable, retain the unassessed candidates and state the limitation; do not loop between routes or call model endpoints directly. Stop after the planned shortlist is assessed; reassess only when relevant evidence or criteria change, or the task explicitly needs a comparison.

## Provider Selection

| Provider | Use | Notes |
|----------|-----|-------|
| Automatic (omit `--provider`) | Default for Actionway-enabled web search: Parallel Fast → Serper fallback | `--k=1..20`; supports `--country` and `--freshness` |
| `serper` | Explicit Google search when requested, not the default | Supports `--country` and `--freshness` |
| `baidu` | Chinese-source supplementation | Supports `--freshness=pw|pm|py` |
| `baidu-image` | Similar-image / reverse-image source discovery | Requires `--image-file=<jpg|png>` or base64 `image` in `--params-file`; `--query` is optional |
| `parallel` | Default only for the legacy `dl search` fallback | Supports `--country` and `--freshness=pd|pw|pm|py` |

Pass adapter-specific extras only through `--params-file=<path>`. Prepare the JSON file separately, then run one direct search command. Do not wrap search calls in heredocs or `cat` pipelines.

Actionway enum flags require a JSON string preserved by shell quoting, for example `--provider='"baidu"'` and `--freshness='"pm"'`; do not use bare `--provider=baidu` or `--freshness=pm`. Automatic search does not accept `--params` or `--params-file`; provider-specific extras require an explicit provider. These quoting rules do not change legacy `dl search` syntax.

## Examples

Actionway-enabled ordinary web search:

```bash
actionway search --query="latest llm benchmarks 2026" --k=10
```

Actionway-enabled search with country and recency hints:

```bash
actionway search --query="comfyui custom nodes" --country=us --freshness='"pm"' --k=8
```

Actionway-enabled similar-image search:

```bash
actionway search --provider='"baidu-image"' --image-file=/tmp/reference.png --k=10
```

Legacy fallback when Actionway is unavailable:

```bash
dl search --query="latest llm benchmarks 2026" --provider=parallel --k=10
```

## URL Deep Read

This skill does not read page bodies. When deep reading is needed, select at most **3 URLs** per round and hand them to `dl-browser`.

Prefer filtering out social URLs (`x.com`, `tiktok.com`, `instagram.com`, `threads.net`) and login-walled pages unless the task explicitly needs them. They often return JavaScript shells, anti-bot pages, or interstitials.

## Method

1. If `<actionway_tools>` is present, start with `actionway search --query=... --k=10` (no provider). This is a direct typed command, not capability discovery.
2. If `<actionway_tools>` is absent, start with `dl search --query=... --provider=parallel --k=10`.
3. For similar-image source discovery, use `--provider='"baidu-image"'` with Actionway or `--provider=baidu-image` with DL, plus `--image-file=... --k=...`.
4. For time-sensitive questions, Actionway uses JSON-quoted freshness (for example `--freshness='"pm"'`); DL keeps `--freshness=pm`. Choose `pd|pw|pm|py` as appropriate. Use Baidu to supplement Chinese sources. Put ordinary source preferences or domain limits directly in the query.
5. Select the most useful results and hand at most 3 URLs to `dl-browser` only when page content extraction, JavaScript rendering, login/cookie state, screenshots, or provenance verification is needed.
6. Cite sources in the final answer. The parent workflow or composition skill owns artifact writing.

## Output Format

```json
{
  "research_summary": "string -- concise summary of findings",
  "key_findings": ["string -- each major finding"],
  "sources": [
    {"url": "string", "title": "string", "relevance": "string"}
  ],
  "gaps": ["string -- topics that need further research"]
}
```

## Constraints

- In Actionway-enabled sessions, use `actionway search` directly and never capability discovery for ordinary web search.
- Ordinary Actionway web search omits `--provider` and uses `--k<=20`; select an explicit provider only for requested provider-specific or similar-image search. Legacy DL search still requires an explicit provider and normally uses `parallel`.
- Do not assume every adapter accepts the same parameters. Use this document for normal calls and the active command's `--help` only after a real failure not covered here.
- Adapter-specific extras must go through `--params-file`.
- Select at most 3 URLs per round for follow-up deep reading.
- Do not start a browser for ordinary search and source discovery. Use `dl-browser` only after direct search or `stock-media` is insufficient.
- Output must cite sources.
