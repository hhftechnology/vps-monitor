import unittest
import json
import tempfile
from pathlib import Path

from release import eligible, next_tag, plan, prepare_mobile, release_notes


class ReleaseTests(unittest.TestCase):
    def test_native_version(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            project = root / "mobile/ios/App/App.xcodeproj/project.pbxproj"
            project.parent.mkdir(parents=True)
            project.write_text("CURRENT_PROJECT_VERSION = 30000;\nMARKETING_VERSION = 3.0.0;\n" * 2)
            package = root / "mobile/package.json"
            package.write_text('{"version": "3.0.0"}')
            prepare_mobile(root, "v3.2.1", 30007)
            self.assertEqual(json.loads(package.read_text())["version"], "3.2.1")
            self.assertEqual(project.read_text().count("CURRENT_PROJECT_VERSION = 30007;"), 2)
            self.assertEqual(project.read_text().count("MARKETING_VERSION = 3.2.1;"), 2)
            with self.assertRaises(ValueError):
                prepare_mobile(root, "dev", 30007)

    def setUp(self):
        self.pr = {
            "merged": True, "merge_commit_sha": "a" * 40,
            "base": {"ref": "main"},
            "head": {"ref": "dev", "repo": {"full_name": "owner/repo"}},
        }

    def test_only_matching_merged_pull_requests(self):
        self.assertTrue(eligible(self.pr, "owner/repo", "a" * 40))
        for changes in ({"merged": False}, {"merge_commit_sha": "b" * 40},
                        {"base": {"ref": "dev"}}, {"head": {"ref": "feature"}},
                        {"head": {"ref": "dev", "repo": {"full_name": "fork/repo"}}}):
            with self.subTest(changes=changes):
                self.assertFalse(eligible(self.pr | changes, "owner/repo", "a" * 40))

    def test_numbering(self):
        self.assertEqual(next_tag([], []), "v3.0.0")
        self.assertEqual(next_tag(["v2.3.2"], ["release:patch"]), "v3.0.0")
        tags = ["v3.9.2", "v3.10.2", "v9.0.0-beta", "v010.0.0", "old"]
        self.assertEqual(next_tag(tags, []), "v3.11.0")
        self.assertEqual(next_tag(tags, ["release:major"]), "v4.0.0")
        self.assertEqual(next_tag(tags, ["bug", "release:patch"]), "v3.10.3")
        with self.assertRaises(ValueError):
            next_tag(tags, ["release:minor", "release:patch"])

    def test_retry_reuses_the_same_tag(self):
        self.assertEqual(plan(["v3.0.0"], [], []), ("v3.1.0", True))
        self.assertEqual(plan(["v3.0.0", "v3.1.0"], ["v3.1.0"], []), ("v3.1.0", False))
        with self.assertRaises(ValueError):
            plan(["v3.0.0", "v3.1.0"], ["v3.0.0"], [])

    def test_changelog_uses_only_project_changes(self):
        text = release_notes("owner/repo", "v3.0.0", 51,
                             "Updates by @person in https://github.com/owner/repo/pull/49\n"
                             "https://github.com/fork/repo/pull/1\n")
        self.assertIn("#49", text)
        self.assertIn("#51", text)
        self.assertNotIn("@person", text)
        self.assertNotIn("fork", text)
        self.assertIn("Redeploy", text)
        self.assertNotIn("Redeploy", release_notes("owner/repo", "v3.1.0", 52, ""))


if __name__ == "__main__":
    unittest.main()
