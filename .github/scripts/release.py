"""Calculate a release tag from the checked-out merge and its existing tags."""
import json
import os
import re
import subprocess
import sys
from pathlib import Path

SEMVER = re.compile(r"v(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)")


def eligible(pr, repo, sha):
    return (pr["merged"] and pr["merge_commit_sha"] == sha
            and pr["base"]["ref"] == "main" and pr["head"]["ref"] == "dev"
            and (pr["head"].get("repo") or {}).get("full_name") == repo)


def version(tag):
    return tuple(map(int, SEMVER.fullmatch(tag).groups()))


def next_tag(tags, labels):
    bumps = set(labels) & {"release:major", "release:minor", "release:patch"}
    if len(bumps) > 1:
        raise ValueError("Conflicting version labels")
    major, minor, patch = max((version(t) for t in tags if SEMVER.fullmatch(t)),
                              default=(0, 0, 0))
    # The first release with the new storage layout must be a major upgrade.
    if major < 3:
        return "v3.0.0"
    if "release:major" in bumps:
        return f"v{major+1}.0.0"
    if "release:patch" in bumps:
        return f"v{major}.{minor}.{patch+1}"
    return f"v{major}.{minor+1}.0"


def plan(tags, at_merge, labels):
    candidate = next_tag(tags, labels)
    existing = [tag for tag in at_merge if SEMVER.fullmatch(tag)]
    if not existing:
        return candidate, True
    latest = max((tag for tag in tags if SEMVER.fullmatch(tag)), key=version)
    if existing != [latest]:
        raise ValueError("Refusing to republish an older or ambiguous tag")
    return latest, False


def release_notes(repo, tag, number, changes):
    # Only include links to merged project PRs, never arbitrary commit messages.
    matches = re.findall(rf"https://github.com/{re.escape(repo)}/pull/(\d+)", changes)
    numbers = sorted({number, *map(int, matches)})
    lines = [f"## VPS Monitor {tag}", ""]
    if tag == "v3.0.0":
        lines += ["This is a fresh release. Redeploy the images with fresh storage.", ""]
    lines += ["### Merged changes", ""]
    lines += [f"- [#{n}](https://github.com/{repo}/pull/{n})" for n in numbers]
    return "\n".join(lines) + "\n"


def run(*args):
    return subprocess.check_output(args, text=True).strip()


def planned_tag():
    event = json.loads(Path(os.environ["GITHUB_EVENT_PATH"]).read_text())
    pr = event.get("pull_request", {})
    sha = os.environ["GITHUB_SHA"]
    if event.get("action") != "closed" or not eligible(pr, os.environ["GITHUB_REPOSITORY"], sha):
        return None
    return plan(run("git", "tag", "-l", "v*").splitlines(),
                run("git", "tag", "--points-at", sha).splitlines(),
                [item["name"] for item in pr["labels"]])[0]


def prepare_mobile(root, tag, build):
    if not SEMVER.fullmatch(tag) or not 1 <= build <= 2100000000:
        raise ValueError("Invalid release version or build number")
    package = root / "mobile/package.json"
    project = root / "mobile/ios/App/App.xcodeproj/project.pbxproj"
    data = json.loads(package.read_text())
    data["version"] = tag[1:]
    ios = project.read_text()
    for field, value in (("MARKETING_VERSION", tag[1:]), ("CURRENT_PROJECT_VERSION", build)):
        ios, count = re.subn(rf"{field} = [^;]+;", f"{field} = {value};", ios)
        if count == 0:
            raise ValueError(f"Missing iOS field {field}")
    package.write_text(json.dumps(data, indent=2) + "\n")
    project.write_text(ios)


def main():
    repo, sha = os.environ["GITHUB_REPOSITORY"], os.environ["GITHUB_SHA"]
    pr = json.loads(Path(os.environ["GITHUB_EVENT_PATH"]).read_text())["pull_request"]
    if not eligible(pr, repo, sha) or run("git", "rev-parse", "HEAD") != sha:
        raise SystemExit("Release requires a merged dev pull request at the tested commit")
    number = pr["number"]
    current = json.loads(run("gh", "pr", "view", str(number), "--repo", repo,
                             "--json", "reviewDecision,latestReviews,mergeCommit"))
    approved = current["reviewDecision"] == "APPROVED"
    if not current["reviewDecision"]:
        approved = any(review["state"] == "APPROVED" and
                       review["authorAssociation"] in {"OWNER", "MEMBER", "COLLABORATOR"}
                       for review in current["latestReviews"])
    if not approved or current["mergeCommit"]["oid"] != sha:
        raise SystemExit("The merged pull request needs approval")
    head = run("gh", "api", f"repos/{repo}/git/ref/heads/main", "--jq", ".object.sha")
    if head != sha:
        raise SystemExit("The release has been superseded by a newer merge")
    tags = run("git", "tag", "-l", "v*").splitlines()
    existing = run("git", "tag", "--points-at", sha).splitlines()
    tag, create = plan(tags, existing, [item["name"] for item in pr["labels"]])
    if tag != os.environ.get("VERIFIED_TAG"):
        raise SystemExit("Release version changed after native verification")
    notes = run("gh", "api", f"repos/{repo}/releases/generate-notes",
                "-f", f"tag_name={tag}", "-f", f"target_commitish={sha}", "--jq", ".body")
    Path(os.environ["RUNNER_TEMP"], "CHANGELOG.md").write_text(
        release_notes(repo, tag, number, notes))
    if create:
        run("gh", "api", f"repos/{repo}/git/refs", "-f", f"ref=refs/tags/{tag}", "-f", f"sha={sha}")
    with open(os.environ["GITHUB_OUTPUT"], "a") as out:
        print(f"tag={tag}", file=out)
        print(f"version={tag[1:]}", file=out)


if __name__ == "__main__":
    if sys.argv[1:] == ["--plan"]:
        with open(os.environ["GITHUB_OUTPUT"], "a") as out:
            print(f"tag={planned_tag() or ''}", file=out)
    elif sys.argv[1:] == ["--mobile"]:
        prepare_mobile(Path.cwd(), os.environ["VERIFIED_TAG"], int(os.environ["MOBILE_BUILD_NUMBER"]))
    elif len(sys.argv) == 1:
        main()
    else:
        raise SystemExit("Unknown release option")
