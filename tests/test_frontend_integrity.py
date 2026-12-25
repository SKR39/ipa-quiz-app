"""Static contract and HTTP delivery tests across HTML, CSS, JS, and words.json."""

from __future__ import annotations

import functools
import json
import re
import threading
import urllib.request
from html.parser import HTMLParser
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

import pytest

from validator import ALLOWED_LEVELS, ALLOWED_PHONETIC_CHANGES

ROOT_DIR = Path(__file__).resolve().parent.parent
JS_DIR = ROOT_DIR / "js"


class _IndexHtmlInspector(HTMLParser):
    def __init__(self) -> None:
        super().__init__()
        self.html_lang: str | None = None
        self.ids: list[str] = []
        self.stylesheets: list[str] = []
        self.manifest_links: list[str] = []
        self.icon_links: list[str] = []
        self.module_scripts: list[str] = []
        self.data_attrs: dict[str, set[str]] = {
            "data-mode": set(),
            "data-speed": set(),
            "data-answer-mode": set(),
            "data-deck-mode": set(),
            "data-motion": set(),
        }
        self._inside_level_select = False
        self.level_option_values: set[str] = set()
        self._inside_session_limit_select = False
        self.session_limit_option_values: set[str] = set()

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        attr_map = {k: (v or "") for k, v in attrs}

        if tag == "html" and "lang" in attr_map:
            self.html_lang = attr_map["lang"]

        if "id" in attr_map and attr_map["id"]:
            self.ids.append(attr_map["id"])

        if tag == "link":
            rel_tokens = set(attr_map.get("rel", "").split())
            href = attr_map.get("href", "")
            if "stylesheet" in rel_tokens:
                self.stylesheets.append(href)
            if "manifest" in rel_tokens:
                self.manifest_links.append(href)
            if "icon" in rel_tokens or "apple-touch-icon" in rel_tokens:
                self.icon_links.append(href)

        if tag == "script" and attr_map.get("type") == "module":
            self.module_scripts.append(attr_map.get("src", ""))

        for data_key in self.data_attrs:
            if data_key in attr_map:
                self.data_attrs[data_key].add(attr_map[data_key])

        if tag == "select" and attr_map.get("id") == "level-select":
            self._inside_level_select = True
        elif tag == "select" and attr_map.get("id") == "session-limit-select":
            self._inside_session_limit_select = True
        elif tag == "option" and self._inside_level_select and "value" in attr_map:
            self.level_option_values.add(attr_map["value"])
        elif (
            tag == "option"
            and self._inside_session_limit_select
            and "value" in attr_map
        ):
            self.session_limit_option_values.add(attr_map["value"])

    def handle_endtag(self, tag: str) -> None:
        if tag == "select" and self._inside_level_select:
            self._inside_level_select = False
        elif tag == "select" and self._inside_session_limit_select:
            self._inside_session_limit_select = False


@pytest.fixture(scope="module")
def parsed_html() -> _IndexHtmlInspector:
    html_text = (ROOT_DIR / "index.html").read_text(encoding="utf-8")
    inspector = _IndexHtmlInspector()
    inspector.feed(html_text)
    return inspector


def _all_js_sources() -> dict[str, str]:
    return {
        path.name: path.read_text(encoding="utf-8")
        for path in sorted(JS_DIR.glob("*.js"))
    }


def test_required_project_files_exist() -> None:
    expected = [
        "index.html",
        "manifest.webmanifest",
        "sw.js",
        "css/style.css",
        "js/app.js",
        "js/dom.js",
        "js/effects.js",
        "js/quiz.js",
        "js/renderer.js",
        "js/speech.js",
        "js/srs.js",
        "js/storage.js",
        "js/version.js",
        "data/words.json",
        "icons/icon.svg",
        "icons/icon-192.png",
        "icons/icon-512.png",
        "icons/apple-touch-icon.png",
        ".github/workflows/deploy-pages.yml",
    ]
    for rel_path in expected:
        full_path = ROOT_DIR / rel_path
        assert full_path.is_file(), f"Missing required file: {rel_path}"
        assert full_path.stat().st_size > 0, f"File is empty: {rel_path}"


def test_html_uses_github_pages_compatible_relative_paths(
    parsed_html: _IndexHtmlInspector,
) -> None:
    assert parsed_html.html_lang == "ja"
    assert parsed_html.stylesheets == ["./css/style.css"]
    assert parsed_html.manifest_links == ["./manifest.webmanifest"]
    assert len(parsed_html.icon_links) >= 2
    assert parsed_html.module_scripts == ["./js/app.js"]

    for rel_ref in [
        *parsed_html.stylesheets,
        *parsed_html.manifest_links,
        *parsed_html.icon_links,
        *parsed_html.module_scripts,
    ]:
        assert rel_ref.startswith("./"), (
            f"Asset path {rel_ref!r} should be relative ('./...') for GitHub Pages compatibility"
        )
        assert (ROOT_DIR / rel_ref[2:]).is_file()

    app_js = (JS_DIR / "app.js").read_text(encoding="utf-8")
    assert 'fetch("./data/words.json"' in app_js, (
        "js/app.js must fetch './data/words.json' using a relative path"
    )
    assert 'register("./sw.js")' in app_js, (
        "js/app.js must register './sw.js' using a relative path"
    )


def test_app_version_matches_pyproject_toml() -> None:
    pyproject_text = (ROOT_DIR / "pyproject.toml").read_text(encoding="utf-8")
    pyproject_match = re.search(r'^version\s*=\s*"([^"]+)"', pyproject_text, flags=re.MULTILINE)
    assert pyproject_match, "Could not find version in pyproject.toml"

    version_js = (JS_DIR / "version.js").read_text(encoding="utf-8")
    js_match = re.search(
        r'export\s+const\s+APP_VERSION\s*=\s*"([^"]+)"',
        version_js,
    )
    assert js_match, "Could not find APP_VERSION export in js/version.js"
    assert js_match.group(1) == pyproject_match.group(1), (
        f"js/version.js ({js_match.group(1)!r}) does not match "
        f"pyproject.toml ({pyproject_match.group(1)!r})"
    )


def test_pwa_manifest_and_service_worker_integrity() -> None:
    manifest_path = ROOT_DIR / "manifest.webmanifest"
    manifest = json.loads(manifest_path.read_text(encoding="utf-8"))

    assert manifest["start_url"] == "./"
    assert manifest["scope"] == "./"
    assert manifest["display"] == "standalone"
    assert isinstance(manifest.get("icons"), list) and len(manifest["icons"]) >= 3

    for icon in manifest["icons"]:
        src = icon["src"]
        assert src.startswith("./"), f"Manifest icon path must be relative: {src!r}"
        assert (ROOT_DIR / src[2:]).is_file(), f"Missing manifest icon: {src}"

    sw_source = (ROOT_DIR / "sw.js").read_text(encoding="utf-8")
    precache_match = re.search(
        r"const\s+PRECACHE_ASSETS\s*=\s*\[([^\]]+)\];",
        sw_source,
        flags=re.MULTILINE,
    )
    assert precache_match, "Could not find PRECACHE_ASSETS array in sw.js"
    precache_entries = re.findall(r'"([^"]+)"', precache_match.group(1))
    assert len(precache_entries) >= 8

    for entry in precache_entries:
        assert entry.startswith("./"), f"SW precache entry must be relative: {entry!r}"
        if entry == "./":
            continue
        assert (ROOT_DIR / entry[2:]).is_file(), f"Missing SW precache asset: {entry}"


def test_html_has_no_duplicate_ids_and_matches_all_js_dom_lookups(
    parsed_html: _IndexHtmlInspector,
) -> None:
    seen: set[str] = set()
    duplicates = [i for i in parsed_html.ids if i in seen or seen.add(i)]  # type: ignore[func-returns-value]
    assert not duplicates, f"Duplicate id attributes in index.html: {duplicates}"

    js_ids: set[str] = set()
    for src in _all_js_sources().values():
        js_ids.update(re.findall(r'getElementById\("([^"]+)"\)', src))
    assert len(js_ids) > 0, "Expected getElementById lookups in js/*.js"

    missing_in_html = js_ids - set(parsed_html.ids)
    assert not missing_in_html, (
        f"IDs referenced in JS but missing from index.html: {sorted(missing_in_html)}"
    )


def test_control_data_attributes_and_level_options(
    parsed_html: _IndexHtmlInspector,
) -> None:
    assert parsed_html.data_attrs["data-mode"] == {"word", "phrase"}
    assert parsed_html.data_attrs["data-speed"] == {"standard", "fast"}
    assert parsed_html.data_attrs["data-answer-mode"] == {"choice", "text"}
    assert parsed_html.data_attrs["data-deck-mode"] == {"all", "due", "weak"}
    assert parsed_html.data_attrs["data-motion"] == {"full", "reduced"}
    assert parsed_html.level_option_values == {"all", "1", "2", "3"}
    assert parsed_html.session_limit_option_values == {"10", "20", "all"}


def _extract_js_exports(js_source: str) -> set[str]:
    exports = set(
        re.findall(
            r"export\s+(?:async\s+)?(?:function|const|let|class)\s+([A-Za-z0-9_]+)",
            js_source,
        )
    )
    for block in re.findall(r"export\s*\{([^}]+)\}", js_source):
        for part in block.split(","):
            token = part.strip().split(" as ")[-1].strip()
            if token:
                exports.add(token)
    return exports


def test_es_module_imports_match_target_exports() -> None:
    js_sources = _all_js_sources()
    total_import_blocks = 0

    for filename, source in js_sources.items():
        import_blocks = re.findall(
            r'import\s*\{([^}]+)\}\s*from\s*"\.\/([^"]+)";',
            source,
            flags=re.MULTILINE,
        )
        total_import_blocks += len(import_blocks)

        for raw_symbols, module_rel in import_blocks:
            target_file = JS_DIR / module_rel
            assert target_file.is_file(), (
                f"js/{filename} imports missing JS module: {module_rel}"
            )
            exported_symbols = _extract_js_exports(
                target_file.read_text(encoding="utf-8")
            )
            imported_symbols = {
                part.strip().split(" as ")[0].strip()
                for part in raw_symbols.split(",")
                if part.strip()
            }
            missing_exports = imported_symbols - exported_symbols
            assert not missing_exports, (
                f"js/{filename} imports {sorted(missing_exports)} from {module_rel}, "
                f"but {module_rel} only exports {sorted(exported_symbols)}"
            )

    assert total_import_blocks >= 2, "Expected ES module imports across js/*.js"


def _extract_js_object_keys(js_source: str, const_name: str) -> set[str]:
    match = re.search(
        rf"export\s+const\s+{re.escape(const_name)}\s*=\s*\{{([^}}]+)\}}",
        js_source,
        flags=re.MULTILINE,
    )
    assert match, f"Could not find 'export const {const_name} = {{...}}' in js/quiz.js"
    body = match.group(1)
    keys: set[str] = set()
    for line in body.splitlines():
        line = line.strip()
        if not line or line.startswith("//"):
            continue
        key_match = re.match(r'^(?:"([^"]+)"|([A-Za-z0-9_]+))\s*:', line)
        if key_match:
            keys.add(key_match.group(1) or key_match.group(2))
    return keys


def test_quiz_js_labels_cover_schema_and_words_json_vocabulary() -> None:
    quiz_js = (JS_DIR / "quiz.js").read_text(encoding="utf-8")
    words_data = json.loads((ROOT_DIR / "data" / "words.json").read_text(encoding="utf-8"))

    phonetic_keys = _extract_js_object_keys(quiz_js, "PHONETIC_CHANGE_LABELS")
    assert ALLOWED_PHONETIC_CHANGES <= phonetic_keys

    level_keys = _extract_js_object_keys(quiz_js, "LEVEL_LABELS")
    assert {str(lv) for lv in ALLOWED_LEVELS} <= level_keys

    pos_keys = _extract_js_object_keys(quiz_js, "POS_LABELS")
    used_pos = {item["pos"] for item in words_data["items"]}
    missing_pos_labels = used_pos - pos_keys
    assert not missing_pos_labels, (
        f"POS values used in words.json lack Japanese labels in POS_LABELS: {sorted(missing_pos_labels)}"
    )


def test_css_defines_hidden_override_and_all_js_dynamic_classes() -> None:
    css_text = (ROOT_DIR / "css" / "style.css").read_text(encoding="utf-8")

    # Ensure [hidden] rule exists so flex/grid containers respect the hidden attribute
    assert "[hidden]" in css_text

    all_dynamic_classes: set[str] = set()
    for src in _all_js_sources().values():
        toggled_classes = set(
            re.findall(r'classList\.(?:add|toggle|remove)\("([^"]+)"', src)
        )
        assigned_classes = set(re.findall(r'className\s*=\s*"([^"]+)"', src))
        all_dynamic_classes.update(toggled_classes)
        all_dynamic_classes.update(
            cls for group in assigned_classes for cls in group.split()
        )

    assert len(all_dynamic_classes) > 0

    for cls in all_dynamic_classes:
        assert f".{cls}" in css_text, (
            f"Dynamic CSS class '.{cls}' used in JS is not styled in css/style.css"
        )


class _QuietStaticHandler(SimpleHTTPRequestHandler):
    def log_message(self, format: str, *args: object) -> None:  # noqa: A002
        pass


def test_static_http_server_delivers_all_assets() -> None:
    handler = functools.partial(_QuietStaticHandler, directory=str(ROOT_DIR))
    try:
        server = ThreadingHTTPServer(("127.0.0.1", 0), handler)
    except OSError as exc:
        pytest.skip(f"Loopback socket unavailable in restricted sandbox: {exc}")

    port = server.server_address[1]
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()

    try:
        endpoints = [
            ("/", "text/html"),
            ("/index.html", "text/html"),
            ("/manifest.webmanifest", None),
            ("/sw.js", "javascript"),
            ("/css/style.css", "text/css"),
            ("/js/app.js", "javascript"),
            ("/js/dom.js", "javascript"),
            ("/js/effects.js", "javascript"),
            ("/js/quiz.js", "javascript"),
            ("/js/renderer.js", "javascript"),
            ("/js/speech.js", "javascript"),
            ("/js/srs.js", "javascript"),
            ("/js/storage.js", "javascript"),
            ("/js/version.js", "javascript"),
            ("/data/words.json", "application/json"),
            ("/icons/icon.svg", "image/svg+xml"),
            ("/icons/icon-192.png", "image/png"),
            ("/icons/icon-512.png", "image/png"),
            ("/icons/apple-touch-icon.png", "image/png"),
        ]
        for path, expected_mime_substr in endpoints:
            url = f"http://127.0.0.1:{port}{path}"
            with urllib.request.urlopen(url, timeout=3) as resp:
                assert resp.status == 200
                content_type = resp.headers.get("Content-Type", "").lower()
                if expected_mime_substr is not None:
                    assert expected_mime_substr in content_type, (
                        f"{path}: expected {expected_mime_substr!r} in Content-Type {content_type!r}"
                    )
                raw = resp.read()
                assert len(raw) > 0
                if path == "/manifest.webmanifest":
                    json.loads(raw.decode("utf-8"))
    finally:
        server.shutdown()
        server.server_close()
        thread.join(timeout=2)
