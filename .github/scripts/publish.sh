#!/usr/bin/env bash
# Only promote the exact local images exercised by smoke.sh.
set -euo pipefail
repos=(hhftechnology/vps-monitor ghcr.io/hhftechnology/vps-monitor)
branch=dev
channel=dev
immutable="sha-$GITHUB_SHA"
if [[ -n "$TAG" ]]; then
  [[ "$TAG" =~ ^v[0-9]+\.[0-9]+\.[0-9]+$ ]]
  branch=main
  immutable=${TAG#v}
  channel=latest
  test "$(gh api "repos/$GITHUB_REPOSITORY/git/ref/tags/$TAG" --jq '.object.sha')" = "$GITHUB_SHA"
fi

check_head() {
  test "$(gh api "repos/$GITHUB_REPOSITORY/git/ref/heads/$branch" --jq '.object.sha')" = "$GITHUB_SHA"
}

check_head
for repo in "${repos[@]}"; do
  ref="$repo:$immutable"
  if manifest=$(docker buildx imagetools inspect "$ref" --raw 2>&1); then
    # An earlier attempt may already have published one registry.
    jq -e --arg sha "$GITHUB_SHA" '.annotations["org.opencontainers.image.revision"] == $sha' <<<"$manifest"
  elif grep -Eq 'not found|manifest unknown' <<<"$manifest"; then
    parts=()
    for arch in amd64 arm64; do
      part="$repo:build-$GITHUB_RUN_ID-$GITHUB_RUN_ATTEMPT-$arch"
      docker tag "vps-monitor:check-$arch" "$part"
      docker push "$part"
      parts+=("$part")
    done
    docker buildx imagetools create -t "$ref" \
      --annotation "index:org.opencontainers.image.revision=$GITHUB_SHA" "${parts[@]}"
  else
    echo "$manifest" >&2
    exit 1
  fi
  docker buildx imagetools inspect "$ref" --raw | jq -e --arg sha "$GITHUB_SHA" '
    .annotations["org.opencontainers.image.revision"] == $sha and
    ([.manifests[].platform | .os + "/" + .architecture] | sort) == ["linux/amd64","linux/arm64"]'
done

check_head
if [[ -n "$TAG" ]]; then
  if ! gh release view "$TAG" >/dev/null 2>&1; then
    gh release create "$TAG" --verify-tag --title "VPS Monitor $TAG" \
      --notes-file "$RUNNER_TEMP/CHANGELOG.md" "$RUNNER_TEMP/CHANGELOG.md" \
      "$RUNNER_TEMP/cli/"*.tar.gz "$RUNNER_TEMP/cli/checksums.txt"
  fi
  gh release view "$TAG" --json isDraft,assets | jq -e '
    .isDraft == false and (.assets | length) >= 6'
fi

for repo in "${repos[@]}"; do
  check_head
  docker buildx imagetools create --tag "$repo:$channel" "$repo:$immutable"
done
