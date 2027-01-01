#!/usr/bin/env bash
set -euo pipefail
image=$1 arch=$2
test "$(docker image inspect "$image" --format '{{.Architecture}}')" = "$arch"
test "$(docker image inspect "$image" --format '{{index .Config.Labels "org.opencontainers.image.revision"}}')" = "$GITHUB_SHA"
# Exercise degraded collection without mounting a host Docker socket.
id=$(docker run -d --platform "linux/$arch" -p 127.0.0.1::6789 -v /data "$image")
trap 'docker rm -fv "$id" >/dev/null' EXIT

for pass in start restart; do
  if [[ "$pass" == restart ]]; then docker restart "$id" >/dev/null; fi
  url="http://$(docker port "$id" 6789/tcp | head -1)"
  curl -fsS --retry 15 --retry-delay 2 --retry-all-errors --max-time 5 "$url/api/v1/healthz" \
    | jq -e '.status == "ok"'
  curl -fsS "$url/api/v1/version" | jq -e --arg version "$VERSION" '.version == $version'
  curl -fsS "$url/" | grep -iq '<html'
  docker exec "$id" test -s /usr/share/doc/vps-monitor/design-system.LICENSE
done
