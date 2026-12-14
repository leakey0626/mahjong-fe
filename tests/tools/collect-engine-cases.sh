#!/usr/bin/env bash
set -euo pipefail

root="$(cd -- "$(dirname -- "$0")/../.." && pwd)"
backend="$(cd -- "${1:-"$root/../mahjong"}" && pwd)"
scratch="$(mktemp -d)"
cleanup() {
  for file in overlay.json cases.json special-cases.json; do
    if [[ -f "$scratch/$file" ]]; then unlink "$scratch/$file"; fi
  done
  rmdir -- "$scratch"
}
trap cleanup EXIT

# Add the fixture collectors to the backend test packages without changing that checkout.
node --input-type=module - "$backend" "$root" "$scratch/overlay.json" <<'NODE'
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'

const [backend, frontend, output] = process.argv.slice(2)
writeFileSync(output, JSON.stringify({
  Replace: {
    [join(backend, 'src/service/bot/arena/web_portrait_fixture_collector_test.go')]:
      join(frontend, 'tests/tools/portrait_cases_test.go'),
    [join(backend, 'src/service/hand/frontend_ordered_replay_test.go')]:
      join(frontend, 'tests/tools/ordered-wall/replay_test.go'),
  },
}))
NODE

(
  cd -- "$backend"
  # Go vet would try to read the virtual test file directly on some Go versions.
  PORTRAIT_ENGINE_CASES="$scratch/cases.json" go test -vet=off \
    -overlay="$scratch/overlay.json" ./src/service/bot/arena \
    -run '^TestCollectPortraitEngineCases$' -count=1 -v
  MAHJONG_ORDERED_REPLAY_OUTPUT="$scratch/special-cases.json" go test -vet=off \
    -overlay="$scratch/overlay.json" ./src/service/hand \
    -run '^TestExportFrontendOrderedWall$' -count=1 -v
)

mkdir -p -- "$root/tests/data"
mv -- "$scratch/cases.json" "$root/tests/data/engine-portrait-cases.json"
mv -- "$scratch/special-cases.json" "$root/tests/data/engine-portrait-special-cases.json"
