# JSON Schemas

Downstream consumers can pin to these schemas and validate the artifacts they receive from `agent-memory build`.

| File | Schema |
|---|---|
| `chunks.jsonl` (one JSON object per line) | [`chunk.schema.json`](chunk.schema.json) |
| `manifest.json` | [`manifest.schema.json`](manifest.schema.json) |
| `recall` / `recall_memory` | [`recall.schema.json`](recall.schema.json) |
| `verify` / `verify_memory` | [`verification.schema.json`](verification.schema.json) |

Use these local files from the matching version. Rebuild older sites before using the snapshot reader.

## Validating

Node + `ajv`:

```js
import fs from 'node:fs';
import Ajv from 'ajv/dist/2020.js';
import addFormats from 'ajv-formats';
const chunkSchema = JSON.parse(fs.readFileSync('docs/schemas/chunk.schema.json', 'utf8'));

const ajv = new Ajv({ allErrors: true });
addFormats(ajv);
const validate = ajv.compile(chunkSchema);

for (const line of fs.readFileSync('site/chunks.jsonl', 'utf8').split('\n')) {
  if (!line.trim()) continue;
  const chunk = JSON.parse(line);
  if (!validate(chunk)) console.error(chunk.chunk_id, validate.errors);
}
```

Python + `jsonschema`:

```py
import json
from jsonschema import Draft202012Validator

schema = json.load(open('docs/schemas/chunk.schema.json'))
v = Draft202012Validator(schema)

for line in open('site/chunks.jsonl'):
    if not line.strip(): continue
    chunk = json.loads(line)
    for err in v.iter_errors(chunk):
        print(chunk['chunk_id'], err.message)
```
