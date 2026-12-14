# Checkable memory

**A receipt is a selection of whole compiled passages from one site snapshot.** This is local data retrieval, not generation. Source notes remain authoritative.

## Query

```sh
agent-memory recall "atlas rollout region" --site ./site --tag atlas --type decision --limit 3 --max-bytes 2048
```

The CLI writes one compact JSON object to stdout, without an extra newline. `recall_memory` uses `max_bytes`, accepts optional `fallbacks` and takes no filesystem paths. The server chooses the site. Read the [versioned output schema](schemas/recall.schema.json).

- `query`: required, nonblank, up to 512 JavaScript string units. Optional `tag` and `type`: single, exact, case-insensitive filters, each up to 128 units.
- `limit`: 1–20, default 5. `max_bytes`: 256–65,536, default 4,096. A byte is not a token. The cap includes JSON syntax, escaping, titles, provenance and body. On MCP it covers **one** compact pack only, not transport framing or the duplicate text representation.
- `status: ok`: see `evidence` in rank order. Each result includes `chunk_id`, `content_hash`, `canonical_url`, `title`, `text` and, when present, `updated`. This is normalized compiled text, not a byte-for-byte quote from the Markdown file.
- `no_match`: no eligible passage met the lexical threshold. This is not proof the information does not exist.
- `budget_too_small`: there are matches but no single complete passage fits. Increase the budget or split the source sections.
- Invalid inputs or unreadable/inconsistent snapshots fail with a nonzero CLI exit or an MCP error. They are not empty results.

A posting list indexes each non-stopword by section, body, title, tag and keyword. The query uses Unicode letters and numbers with case and accent folding, strips a small English stopword list, and requires more than half of its distinct remaining terms. We rank first by term coverage, then by inverse-frequency-weighted field evidence, then by chunk ID. Repeated words within one field count once. Identical text is returned once. If a passage exceeds the remaining budget, the next complete match can still fit.

## Alternate wording in one call

```sh
agent-memory recall "refund timeframe" --fallback "refund period" --fallback "refund window" --site ./site
```

Equivalent MCP arguments: `{"query":"refund timeframe","fallbacks":["refund period","refund window"]}`. The **caller** supplies zero to three alternatives, each subject to the same 512-unit limit. Keep names, dates, negations and constraints intact. The server neither creates synonyms nor sends queries to a model.

Try each phrasing in order on the same snapshot with the same filters and byte budget. Stop at the first lexical match, even if its evidence is too large. Never merge results, override a direct match or retry a budget failure. A successful fallback adds a one-based `matched_fallback` position to the receipt; `2` means the second alternative. It is also reported for an oversized matching alternative. Direct matches and `no_match` omit the field. The receipt does not record query strings. A rewrite can change intent, so inspect the citation.

## Retire a decision

Suppose `decisions/old-region.md` appears as `decisions-old-region` in `manifest.json`. In a new note write:

```yaml
---
title: Atlas rollout region
type: decision
visibility: public
tags: [atlas]
keywords: [geography, launch]
supersedes: [decisions-old-region]
---
```

Alternatively, put `superseded_by: decisions-new-region` on the old note. Marking both sides keeps the old note retired if the successor later disappears. Use exact manifest IDs, not titles or Markdown paths. `status: archived`, `superseded`, `deprecated` and `retracted` also retire a note. Explicit successor declarations retire a note even if the successor is not visible. Cycles retire all members; revise malformed links in the source. If a former ID now maps ambiguously to colliding filenames, all matching predecessors are withheld. Multiple unrelated or competing successors may still be returned. The tool does **not** infer contradictions from prose, use dates as proof of truth, or choose between unmarked alternatives.

Retirement is not deletion. Visible history stays in the site, JSONL, full-text files, and the unrestricted `get_note` tool. To remove a fact from the live site, remove the source and successfully rebuild. A running MCP server checks file identity and metadata before calls, verifies the JSONL digest on reload, and refuses broken snapshots or changed build modes rather than serving cached content. Do not mutate generated artifacts in place. Rebuilds are not atomic; retry after a rebuild completes. A failed preflight can leave the previous on-disk build intact.

## Verify before reuse

```sh
agent-memory recall "atlas rollout region" --site ./site --save receipt.json
# Later: edit source and successfully rebuild the site.
agent-memory verify receipt.json --site ./site
```

`--save` is CLI-only. It writes a successful receipt to a **new** UTF-8 JSON file outside the compiled site, without printing passages. It refuses to overwrite files and exits nonzero without writing for `no_match` or `budget_too_small`. Pick a private directory outside version control. Creation requests owner-only permissions on POSIX; check Windows ACLs separately. Omit `--save` for the ordinary JSON stdout contract.

`verify` accepts a nonempty successful receipt from the same build mode. It reports `checks` in supplied order: `current`, `changed`, `superseded` or `missing`. Exit 0 requires every supplied citation to be current. A change elsewhere can leave `valid: true` with `same_snapshot: false`. Require both fields when reproducing an exact snapshot. Verification checks the supplied passages, not the choice or completeness of the list, a model's conclusion or whether the publisher is trustworthy. Digests are not signatures.

With `mcp --evidence-only` or the full server, pass the receipt object as `verify_memory`'s sole `receipt` argument. It returns the [same report](schemas/verification.schema.json) with no excerpts. Stale evidence returns `valid: false`, not a tool error. Invalid receipts, audience mismatches and broken snapshots return errors. A receipt contains original text; send it back only to a trusted host and site authorized for that audience. The tool never accepts a path.

IDs derive from source paths and headings. Renames, repeated headings, reordered duplicate sections or filename collisions can change them. The 12-character content hash tracks compiled passage text. The full `chunks_sha256` tracks the serialized file, including timestamps, not binary equality across checkouts with different file times. Keep saved receipts as private as their sources.
