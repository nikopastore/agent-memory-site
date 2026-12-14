# What the local benchmark measures

Run `npm run evaluate` in a checkout after `npm ci --ignore-scripts`. For individual labels, rankings and pack sizes, run `node benchmarks/recall.mjs --details` after compilation. No API, database or real vault is involved.

The [fixture](../benchmarks/recall.mjs) builds a public site from 20 hand-written synthetic notes and 1,000 generated distractors. Two notes are private. The result has 1,018 visible notes and 1,019 chunks. There are 19 answerable questions and 7 cases that should return nothing. The fixture includes corrections, a private successor, aliases, similar terms, mixed scripts, exact filters and paraphrases. Labels are hard-coded separately from engine output.

| Metric | 0.3.1 scorer replay | Direct recall | With supplied rewrites |
|---|---:|---:|---:|
| Correct first citation | 15 / 19 | 17 / 19 | 19 / 19 |
| Correct citation in first three | 16 / 19 | 17 / 19 | 19 / 19 |
| Correct abstentions | 3 / 7 | 7 / 7 | 7 / 7 |
| Stale passages returned across queries | 7 | 0 | 0 |
| Median response bytes | 98 | 342 | 343 |
| 95th percentile response bytes | 325 | 352 | 363 |

The baseline is the [0.3.1 keyword scorer](https://github.com/nikopastore/agent-memory-site/blob/0c55ee28292fcbb1056959b2ef5ad109dd53e023/src/mcp/server.ts) replayed on the **same newly compiled visible chunks**, including history, not a separate old binary or a competitor. Both return at most three passages. Recall has a 768-byte cap; baseline Markdown is not byte-capped. The structured receipts cost more bytes on these short examples. A stale passage is a returned citation to one of five independently labeled retired documents; repeated appearances count separately.

**Direct recall still misses** `refund timeframe` and `train reservations`. The source uses *refund window* and *rail travel*. Neither the notes nor the direct queries were changed. In the assisted column, the caller supplies alternatives to the two known misses and to all seven negatives. The first hit for those two is `refund window` and `rail booking`, respectively. This measures the mechanics of agent-supplied [fallbacks](recall.md#alternate-wording-in-one-call), **not** the ability to generate good alternatives. The server uses no embeddings, model or built-in list of special cases. A misleading direct hit will prevent fallback, and a poor rewrite can yield incorrect evidence.

### A separate rewrite stress test

The [second fixture](../benchmarks/alternatives.json) was written independently of the ranking code. It has 12 synthetic notes (one private) and 15 questions. Eleven positive cases deliberately use different vocabulary, one positive is a direct-match control with an irrelevant fallback, and three negatives test missing evidence, audience and filters. Direct recall gets **1/12** first citations; supplied alternatives get **12/12**. Both abstain **3/3** times. These alternatives were authored with the notes, and some reproduce titles verbatim. This is a deliberately difficult direct-query fixture and a favorable assisted case, not an estimate of typical user accuracy.

### Timing example, not a promise

One Linux x64 run on Node 24.24.0 took about 298 ms to compile and 13 ms to load/index. Five fresh CLI calls had a median of 122 ms. For the 26 queries repeated ten times after one warm pass, the old scorer took 0.37 / 0.73 ms (p50/p95) and direct recall took 0.010 / 0.050 ms. Warm numbers include answer serialization and recall file metadata checks but exclude MCP transport, model latency and startup. A separate 200-call loop checks the same single-citation receipt against the cached index. Machine load and corpus shape matter. Change the number of distractors with `MEMORY_DISTRACTORS` (0–10,000).

Only correctness, privacy, budget and stale-result checks are gates. Synthetic labels are not a held-out benchmark, a model accuracy measurement, a full [LongMemEval](https://github.com/xiaowu0162/LongMemEval) run or a comparison against other products. Before changing the ranking, add realistic unseen and ambiguous cases rather than tuning against these examples.
