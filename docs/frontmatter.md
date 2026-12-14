# Frontmatter

Frontmatter controls note identity, filtering, and retrieval metadata.

## Recommended fields

```yaml
---
title: Launch Plan
type: project
status: active
visibility: private
sensitivity: none
tags: [launch, ai-agent]
date: 2026-05-17
---
```

## Visibility

- `public`: safe to include in public exports if sensitivity is also safe.
- `private`: personal/local-only note.
- `team`: useful for collaborators but excluded from public exports.

## Sensitivity

- `none`: normal note.
- `personal`: personal information.
- `credential`: credentials, tokens, or access material. Avoid storing these.
- `financial`: financial or payment information.
- `medical`: medical or health information.

## Public export rule

`--mode public` includes only notes that are effectively public and non-sensitive.

## Retrieval guidance

Use stable titles and one clear topic per note. Prefer concise headings because heading paths become chunk metadata.

## Corrections and aliases

```yaml
---
title: Service deployment
type: decision
status: accepted
visibility: public
sensitivity: none
tags: [release]
keywords: [rollout, launch]
supersedes: [decisions-early-release-plan]
updated: 2026-06-24
---
```

Use `doc_id` values from the compiled manifest (e.g. `decisions-early-release-plan`), not wiki links. Mark the older note `superseded_by: decisions-service-deployment` too if it must remain retired even after the replacement disappears. Both the old and new public note remain browsable until removed from the source. See [recall rules](recall.md#retire-a-decision).

Only ordinary YAML mappings are supported. Use lists of strings for tags, keywords, supersedes and redact. Date-only values and ISO timestamps are supported; supply both `created_at` and `updated` if artifact reproducibility across file copies matters. Missing visibility defaults to private. Missing sensitivity retains the legacy non-sensitive default; unrecognized privacy classifications fail parsing so they cannot be emitted as valid metadata.
