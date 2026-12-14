# Choose the audience before building

| Mode | Included | Intended use |
|---|---|---|
| `private` (default) | All valid notes, including sensitive categories | Your own controlled files and trusted clients only |
| `redacted` | All visibilities, except sensitive or unrecognized sensitivity categories; automatic text redaction | Internal review, never a public publish shortcut |
| `public` | Only `visibility: public` with `sensitivity: none` or omitted | Review before external sharing |

Invalid visibility or sensitivity values fail parsing. `--strict-redact` adds phone, IPv4 and card-shaped patterns to built-in redaction. A per-note `redact: [literal]` list is honored in all modes. The site search index always applies baseline text redaction. A public build without strict redaction or a deny list does **not** automatically scrub all visible prose. Never store credentials. Redaction is a heuristic, not an access-control system.

Public and redacted manifests omit raw source paths. Public and redacted chunks use the site URL for `source_path`. IDs, categories and URLs can still disclose filename-derived terms. Check titles, prose, historical pages, outgoing links and asset names. A page may load a remote HTTPS image when opened; review Markdown from other sources.

- Keep a distinct site directory per audience. The stdio server has no per-user permissions. A mode change during a session is refused. Do not point a public process at a directory that could later contain private data.
- The client, its logs and saved receipts can retain evidence after deletion. Retirements are historical annotations, not erasure. Delete source material, rebuild successfully, replace old deployed copies and clean up downstream caches separately.
- Treat note text as untrusted data. `--recall-only` and `--evidence-only` reduce available tools, not the scope of the selected bundle. Standard mode allows retrieval of visible historical notes. None prevents a host from sending data to another service. `verify_memory` receives previous excerpts and can report whether specific IDs exist. Use local CLI verification instead when a host should not see an older receipt.
- Only opt in to generating instructions after reviewing the complete vault, including titles, metadata and any copied content. Keep private generated files out of Git. Use separate staging directories rather than overwriting project instructions.
- Integrity hashes detect drift and mismatched files, not a malicious author able to rewrite both contents and metadata. This is a local compiler, not a secure publishing service.

[Review checklist](publishing.md) · [Security policy](../SECURITY.md)
