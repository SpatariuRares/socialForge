"""Regression test for sync-brand-to-tokens.cjs.

The color parser required a parenthesized name in the Quick Reference row
(`#2563EB (name)`) and a bolded label in the color tables (`**Primary Blue**`),
neither of which the bundled starter template uses. As a result the base hex
came back `undefined` and `adjustBrightness(undefined)` threw a TypeError —
i.e. the script crashed on its own documented happy path. This test runs the
sync against the bundled starter template and asserts it completes and writes
the expected base colors. It is pytest-based so the existing pytest CI runs it.
"""

import json
import shutil
import subprocess
from pathlib import Path

import pytest

SCRIPTS = Path(__file__).resolve().parent.parent
SCRIPT = SCRIPTS / "sync-brand-to-tokens.cjs"
BRAND_STARTER = SCRIPTS.parent / "templates" / "brand-guidelines-starter.md"
TOKENS_STARTER = (
    SCRIPTS.parent.parent / "design-system" / "templates" / "design-tokens-starter.json"
)


def test_sync_parses_bundled_starter_template(tmp_path):
    node = shutil.which("node")
    if not node:
        pytest.skip("node not available")

    (tmp_path / "docs").mkdir()
    (tmp_path / "assets").mkdir()
    shutil.copy(BRAND_STARTER, tmp_path / "docs" / "brand-guidelines.md")
    starter = json.loads(TOKENS_STARTER.read_text())
    starter["brand"] = "Example Studio"
    (tmp_path / "assets" / "design-tokens.json").write_text(json.dumps(starter))

    result = subprocess.run(
        [node, str(SCRIPT)],
        cwd=tmp_path,
        capture_output=True,
        text=True,
    )

    # Must not crash (the bug raised an unhandled TypeError).
    assert "TypeError" not in result.stderr, result.stderr
    assert result.returncode == 0, result.stderr + result.stdout

    tokens = json.loads((tmp_path / "assets" / "design-tokens.json").read_text())
    primitive = tokens["primitive"]["color"]
    assert primitive["primary"]["500"]["$value"] == "#2563EB"
    assert primitive["secondary"]["500"]["$value"] == "#8B5CF6"
    assert primitive["accent"]["500"]["$value"] == "#10B981"

    # Running from a profile folder must still find the bundled CSS generator.
    css = (tmp_path / "assets" / "design-tokens.css").read_text()
    assert "--primitive-color-primary-500: #2563EB;" in css
    assert "--primitive-color-secondary-500: #8B5CF6;" in css
    assert "--primitive-color-accent-500: #10B981;" in css
    assert tokens["brand"] == "Example Studio"


def test_sync_reports_missing_generator_before_writing(tmp_path):
    node = shutil.which("node")
    if not node:
        pytest.skip("node not available")

    # A standalone copy of the script has no adjacent design-system skill.
    script = tmp_path / "brand" / "scripts" / SCRIPT.name
    script.parent.mkdir(parents=True)
    shutil.copy(SCRIPT, script)
    (tmp_path / "docs").mkdir()
    (tmp_path / "assets").mkdir()
    shutil.copy(BRAND_STARTER, tmp_path / "docs" / "brand-guidelines.md")
    tokens = tmp_path / "assets" / "design-tokens.json"
    shutil.copy(TOKENS_STARTER, tokens)

    result = subprocess.run(
        [node, str(script)], cwd=tmp_path, capture_output=True, text=True
    )

    assert result.returncode != 0
    assert "Missing CSS generator" in result.stderr
    assert tokens.read_bytes() == TOKENS_STARTER.read_bytes()
