#!/usr/bin/env bash
set -euo pipefail
out="$RUNNER_TEMP/cli"
mkdir -p "$out"
cp LICENSE "$out/"
cd home
for os in linux darwin; do
  for arch in amd64 arm64; do
    CGO_ENABLED=0 GOOS=$os GOARCH=$arch go build -trimpath -mod=readonly -buildvcs=false \
      -ldflags="-s -w -X main.version=$VERSION" -o "$out/vps-monitor" ./cmd/vps-monitor
    if [[ "$os/$arch" == linux/amd64 ]]; then
      "$out/vps-monitor" --version | grep -F "$VERSION"
      "$out/vps-monitor" mcp --help >/dev/null
    fi
    tar -C "$out" -czf "$out/vps-monitor_${os}_${arch}.tar.gz" vps-monitor LICENSE
  done
done
cd "$out"
sha256sum ./*.tar.gz >checksums.txt
