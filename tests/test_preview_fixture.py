from __future__ import annotations

import json
import re
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
FIXTURE = ROOT / "app" / "src" / "lib" / "preview-data.ts"
DEMO = "the-midnight-relay"


def load_fixture() -> tuple[str, dict[str, str]]:
    source = FIXTURE.read_text(encoding="utf-8")
    root_match = re.search(r'export const PREVIEW_ROOT = "([^"]+)";', source)
    assert root_match is not None
    marker = "export const PREVIEW_FILES: Record<string, string> = "
    files_section = source.split(marker, 1)[1].split("export const PREVIEW_MEDIA", 1)[0]
    payload = files_section.rsplit(";", 1)[0]
    return root_match.group(1), json.loads(payload)


def load_preview_media_keys() -> set[str]:
    source = FIXTURE.read_text(encoding="utf-8")
    media_section = source.split("export const PREVIEW_MEDIA", 1)[1]
    return set(re.findall(r'^  "([^"]+)":', media_section, re.MULTILINE))


class PreviewFixtureTests(unittest.TestCase):
    def test_fixture_uses_the_versioned_demo_and_its_config(self) -> None:
        root, files = load_fixture()
        self.assertEqual(root, DEMO)
        config = json.loads(files[f"{DEMO}/novelroot.json"])
        self.assertEqual(config["name"], "The Midnight Relay")
        self.assertTrue(config["sample"])
        self.assertIn(f"{DEMO}/bible/biblia.md", files)
        self.assertIn(f"{DEMO}/script/e1_1.md", files)
        self.assertIn(f"{DEMO}/structure/e1_1.md", files)

    def test_fixture_contains_only_demo_content(self) -> None:
        root, files = load_fixture()
        self.assertTrue(files)
        self.assertTrue(all(path.startswith(f"{root}/") for path in files))
        self.assertFalse(any("/_archivo/" in path for path in files))

    def test_fixture_exposes_every_demo_image(self) -> None:
        root, files = load_fixture()
        index = json.loads(files[f"{root}/media/index.json"])
        media_keys = load_preview_media_keys()
        image_suffixes = {".png", ".jpg", ".jpeg", ".webp", ".gif", ".avif"}
        expected = {
            f"{root}/{asset[field]}"
            for asset in index["assets"]
            for field in ("file", "thumb")
            if isinstance(asset.get(field), str)
            and Path(asset[field]).suffix.lower() in image_suffixes
        }
        self.assertTrue(expected)
        self.assertEqual(media_keys, expected)


if __name__ == "__main__":
    unittest.main()
