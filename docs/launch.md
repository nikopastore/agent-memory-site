# Release candidate playbook

**Draft only.** Coordinate the version, timing and links with the maintainer before publishing.

## Show the correction, not a list of features

1. Start with three short Markdown notes: an old rollout decision, its public successor and an internal-only candidate.
2. Show `npm run demo:recall`. The public result is Montréal, with a citation. The previous plan is absent from current recall; the internal candidate never entered the public bundle.
3. After the correction, the old receipt reports `superseded`. The new citation says Lisbon.
4. End with the exact checkout commands from the README. Include the [benchmark and misses](evaluation.md), not a leaderboard claim.

## Draft announcement

> **Show HN: Agent Memory Site checks whether an agent’s citations are still current**
>
> I wanted to know when a coding agent was reusing a decision we'd already replaced. This local CLI compiles Markdown into a browsable site and a read-only MCP server. Ask for evidence under a byte limit, save the receipt, then verify it after the next build. No embeddings or model keys are required. Retrieval is lexical, so paraphrases can miss. I'd love examples of decisions your agents keep getting wrong.

## Before release

- [ ] Review the change set, generated files, privacy boundaries and migration notes.
- [ ] Recheck Windows, macOS and Linux CI and run the package from a fresh install.
- [ ] Test a real integration in the intended hosts using only the synthetic vault. Record version IDs, citation accuracy, abstentions and model-visible bytes separately.
- [ ] Confirm the final release version and lockfile, check the companion Action and verify the exact npm tarball. The local candidate is `0.4.0-rc.1`; do not tag it as a stable release or reuse 0.3.1.
- [ ] Review the live demo and package links against the version being announced. Keep public staging separate from internal vaults.
- [ ] Record a short demo from the reproducible command, using only synthetic content. Never include personal paths, client credentials or private memory.
- [ ] Track onboarding and retention through voluntary issue reports and examples. No runtime telemetry or automated outreach is necessary.

## Useful next contributions

- Submit a minimal, synthetic failure case with an expected citation and a prohibited stale answer.
- Add a host adapter that passes the same [agent contract](agents.md) without loosening the audience boundary.
- Compare a semantic retriever and the lexical baseline on the same frozen, independently labeled corpus. Report extra runtime, data flow and maintenance costs along with recall.
