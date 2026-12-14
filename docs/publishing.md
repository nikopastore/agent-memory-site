# Publishing Safely

Agent Memory Site can generate public-friendly output, but memory vaults are often sensitive. Treat publishing as a release process.

## Recommended workflow

```bash
agent-memory validate --source ./memory
agent-memory build --source ./memory --out ./site --mode public --strict-redact
agent-memory publish-check --source ./memory --out ./site
```

Then review:

- `site/**/*.html`
- `site/search-index.json`
- `site/manifest.json`
- `site/chunks.jsonl`

## Secret scanning

Run an external scanner against source and output before publication:

```bash
gitleaks detect --source ./memory
gitleaks detect --source ./site
```

or:

```bash
trufflehog filesystem ./memory
trufflehog filesystem ./site
```

## Launch checklist

- [ ] Source notes have correct `visibility` and `sensitivity`.
- [ ] `agent-memory validate` has no unexpected warnings.
- [ ] Generated HTML/JSON/JSONL reviewed manually.
- [ ] External secret scanner run.
- [ ] Public demo does not include private people, credentials, or personal history.
- [ ] Repo has LICENSE, SECURITY, CONTRIBUTING, CI, and examples.

## What the gate checks

The check requires the source and the complete local **public** output from this version. It verifies the compiler's local inventory, public source projection, chunks digest, text patterns and visibility. Source changes, extra or missing files, private/redacted modes, invalid metadata and incomplete output can block it. A failure is a reason to inspect and rebuild, never to bypass the gate. Run this check before uploading, not against an already deployed site that may lack dotfiles. Generated files may still contain sensitive language not caught by patterns. Keep the human review step.
