#!/usr/bin/env python3
"""Read-only structural audit for every tracked file in the repository."""
from __future__ import annotations

import json
import re
import subprocess
import sys
import xml.etree.ElementTree as ET
from html.parser import HTMLParser
from pathlib import Path
from urllib.parse import unquote, urlsplit

ROOT = Path.cwd()
FAILURES: list[str] = []
WARNINGS: list[str] = []
CHECKS = 0

def check(condition: bool, message: str) -> None:
    global CHECKS
    CHECKS += 1
    if not condition:
        FAILURES.append(message)

def warn(message: str) -> None:
    WARNINGS.append(message)

try:
    tracked = subprocess.check_output(
        ["git", "ls-files", "-z"], cwd=ROOT
    ).decode("utf-8").split("\0")
    files = sorted(Path(item) for item in tracked if item)
except Exception as exc:
    print("Could not enumerate tracked files:", exc)
    sys.exit(2)

file_set = {p.as_posix() for p in files}
check(bool(files), "No tracked files were found.")

required = [
    ".github/workflows/static.yml",
    ".github/workflows/validate.yml",
    ".github/workflows/sitemap-diagnostics.yml",
    "index.html", "admin.html", "technician.html", "north-riyadh.html",
    "app.js", "admin.js", "technician.js", "style.css",
    "robots.txt", "sitemap.xml", "workers.json",
    "images/social-preview.svg",
    "supabase/functions/report-technician/index.ts",
    "supabase/functions/delete-technician-report/index.ts",
]
for name in required:
    check(name in file_set, f"Required tracked file is missing: {name}")

# Text encoding and basic file inventory.
text_suffixes = {".html", ".js", ".css", ".txt", ".xml", ".svg", ".json", ".yml", ".yaml", ".sql", ".ts", ".md"}
for path in files:
    if path.suffix.lower() in text_suffixes or path.name == "README_AR.txt":
        try:
            path.read_text(encoding="utf-8")
            check(True, "")
        except Exception as exc:
            check(False, f"Cannot decode {path.as_posix()} as UTF-8: {exc}")

class PageParser(HTMLParser):
    def __init__(self) -> None:
        super().__init__(convert_charrefs=True)
        self.ids: set[str] = set()
        self.duplicates: set[str] = set()
        self.references: list[tuple[str, str]] = []
        self.id_references: list[str] = []
        self.meta_robots: list[str] = []
        self.meta_images: list[str] = []
        self._seen: set[str] = set()

    def handle_starttag(self, tag: str, attrs) -> None:
        values = {k.lower(): (v or "") for k, v in attrs}
        element_id = values.get("id", "")
        if element_id:
            if element_id in self._seen:
                self.duplicates.add(element_id)
            self._seen.add(element_id)
            self.ids.add(element_id)

        for key in ("href", "src", "action", "poster"):
            value = values.get(key, "").strip()
            if value:
                self.references.append((key, value))

        for key in ("for", "aria-controls", "aria-labelledby", "aria-describedby"):
            value = values.get(key, "").strip()
            if value:
                self.id_references.extend(value.split())

        if tag.lower() == "meta":
            if values.get("name", "").lower() == "robots":
                self.meta_robots.append(values.get("content", "").lower())
            if values.get("property", "").lower() == "og:image":
                self.meta_images.append(values.get("content", ""))

pages: dict[str, PageParser] = {}
for path in files:
    if path.suffix.lower() != ".html":
        continue
    parser = PageParser()
    try:
        parser.feed(path.read_text(encoding="utf-8"))
        parser.close()
        pages[path.as_posix()] = parser
        check(not parser.duplicates, f"{path}: duplicate HTML id(s): {sorted(parser.duplicates)}")
    except Exception as exc:
        check(False, f"{path}: HTML parser failed: {exc}")

# Resolve local HTML, script, stylesheet, image and form references.
for page_name, parser in pages.items():
    for referenced_id in parser.id_references:
        if referenced_id not in parser.ids:
            warn(f"{page_name}: ARIA/label reference points to missing id: {referenced_id}")
    page_path = Path(page_name)
    for kind, raw in parser.references:
        value = raw.strip()
        if not value or value == "#" or value.startswith(("data:", "javascript:")):
            continue
        parsed = urlsplit(value)
        if parsed.scheme or parsed.netloc:
            continue
        raw_path = unquote(parsed.path)
        if raw_path.startswith("/"):
            target = ROOT / raw_path.lstrip("/")
        elif raw_path:
            target = (ROOT / page_path.parent / raw_path).resolve()
        else:
            target = (ROOT / page_path).resolve()

        if target.is_dir() or raw_path.endswith("/"):
            target = target / "index.html"

        check(target.exists(), f"{page_name}: broken local {kind} reference: {value}")

        if parsed.fragment and parsed.fragment not in ("", "top") and target.suffix.lower() == ".html" and target.exists():
            target_name = target.relative_to(ROOT).as_posix()
            target_parser = pages.get(target_name)
            if target_parser:
                check(parsed.fragment in target_parser.ids,
                      f"{page_name}: fragment #{parsed.fragment} not found in {target_name}")

# Verify literal DOM id lookups against their owning page.
dynamic_ids = {"retryLoadBtn", "clearEmptyFiltersBtn"}
script_pages = {
    "app.js": "index.html",
    "admin.js": "admin.html",
    "technician.js": "technician.html",
}
for script_name, page_name in script_pages.items():
    if script_name not in file_set or page_name not in pages:
        continue
    source = Path(script_name).read_text(encoding="utf-8")
    selectors = set(re.findall(r'\$\(\s*["\']([^"\']+)["\']\s*\)', source))
    selectors.update(re.findall(r'getElementById\(\s*["\']([^"\']+)["\']\s*\)', source))
    missing = sorted(selectors - pages[page_name].ids - dynamic_ids)
    check(not missing, f"{script_name}: DOM id(s) not found in {page_name}: {missing}")

# Parse every JSON, XML and SVG file.
for path in files:
    suffix = path.suffix.lower()
    if suffix == ".json":
        try:
            json.loads(path.read_text(encoding="utf-8"))
            check(True, "")
        except Exception as exc:
            check(False, f"{path}: invalid JSON: {exc}")
    elif suffix in {".xml", ".svg"}:
        try:
            ET.parse(path)
            check(True, "")
        except Exception as exc:
            check(False, f"{path}: invalid XML: {exc}")

# Check CSS block balance while ignoring comments and quoted strings.
css_paths = [p for p in files if p.suffix.lower() == ".css"]
for path in css_paths:
    source = path.read_text(encoding="utf-8")
    cleaned = re.sub(r"/\*.*?\*/", "", source, flags=re.S)
    cleaned = re.sub(r'"(?:\\.|[^"\\])*"|\'(?:\\.|[^\'\\])*\'', '""', cleaned)
    check(cleaned.count("{") == cleaned.count("}"),
          f"{path}: unbalanced CSS braces.")
    check(cleaned.count("(") == cleaned.count(")"),
          f"{path}: unbalanced CSS parentheses.")

# Validate sitemap structure and robots sitemap directive.
sitemap_path = ROOT / "sitemap.xml"
robots_path = ROOT / "robots.txt"
if sitemap_path.exists() and robots_path.exists():
    try:
        tree = ET.parse(sitemap_path)
        root = tree.getroot()
        ns = "{http://www.sitemaps.org/schemas/sitemap/0.9}"
        check(root.tag == ns + "urlset", "sitemap.xml has an unexpected root or namespace.")
        locs = [node.text.strip() for node in root.findall(f".//{ns}loc") if node.text and node.text.strip()]
        check(bool(locs), "sitemap.xml contains no loc URLs.")
        check(len(locs) == len(set(locs)), "sitemap.xml contains duplicate loc URLs.")
        robots_text = robots_path.read_text(encoding="utf-8")
        sitemap_lines = [
            line.split(":", 1)[1].strip()
            for line in robots_text.splitlines()
            if line.lower().startswith("sitemap:") and ":" in line
        ]
        expected = "https://najmaldeen-alt.github.io/funiyoon-directory-/sitemap.xml"
        check(expected in sitemap_lines, "robots.txt does not point to the expected sitemap.")
        for url in locs:
            check(url.startswith("https://najmaldeen-alt.github.io/funiyoon-directory-/"),
                  f"sitemap URL is outside the expected HTTPS site: {url}")
    except Exception as exc:
        check(False, f"Sitemap/robots validation failed: {exc}")

# The local guide is intentionally noindex and must stay out of the sitemap.
guide = pages.get("north-riyadh.html")
if guide:
    guide_robots = " ".join(guide.meta_robots)
    check("noindex" in guide_robots, "north-riyadh.html should remain noindex.")
    if sitemap_path.exists():
        check("north-riyadh.html" not in sitemap_path.read_text(encoding="utf-8"),
              "north-riyadh.html is noindex but appears in sitemap.xml.")

# Verify the social preview referenced by the homepage exists in this repository.
home = pages.get("index.html")
if home:
    for image_url in home.meta_images:
        parsed = urlsplit(image_url)
        if parsed.netloc == "najmaldeen-alt.github.io":
            marker = "/funiyoon-directory-/"
            if marker in parsed.path:
                local = parsed.path.split(marker, 1)[1]
                check((ROOT / unquote(local)).is_file(),
                      f"Homepage og:image does not exist in repository: {local}")

migration_files = [p for p in files if p.as_posix().startswith("supabase/migrations/") and p.suffix == ".sql"]
known_remote_migrations = [
    "20261206084108_technician_accounts_and_profiles.sql",
    "20261206084123_technician_profile_owner_access.sql",
    "20261206084212_tighten_technician_profile_photo_ownership.sql",
    "20261206084355_restrict_application_table_privileges.sql",
    "20261206084425_grant_public_profile_visibility_flag.sql",
    "20261206085349_technician_notifications_and_admin_cleanup.sql",
    "20261206085633_consolidate_profile_and_application_read_policies.sql",
    "20261206085716_limit_notification_updates_to_read_flag.sql",
    "20261206090015_technician_reports_and_rate_limit.sql",
    "20261206090125_index_technician_report_profile_reference.sql",
    "20261207094238_restore_scoped_technician_profile_and_notification_updates.sql",
    "20261207151913_website_access_and_submission_hardening.sql",
]
missing_remote_files = [name for name in known_remote_migrations if name not in file_set]
if missing_remote_files:
    warn(
        f"{len(missing_remote_files)} original migration file(s) recorded in the live "
        f"database are absent from Git: {', '.join(missing_remote_files)}. "
        "Do not fabricate replacements; recover the exact SQL or create a reviewed "
        "baseline snapshot from the live schema."
    )

print(f"Tracked files inspected: {len(files)}")
print(f"HTML pages parsed: {len(pages)}")
print(f"SQL migration files found: {len(migration_files)}")
print(f"Structural checks executed: {CHECKS}")
for item in WARNINGS:
    print("WARNING:", item)
for item in FAILURES:
    print("FAIL:", item)
summary = Path(__import__("os").environ.get("GITHUB_STEP_SUMMARY", "/dev/null"))
if summary != Path("/dev/null"):
    with summary.open("a", encoding="utf-8") as stream:
        stream.write("# Comprehensive repository audit\n\n")
        stream.write(f"- Tracked files inspected: **{len(files)}**\n")
        stream.write(f"- HTML pages parsed: **{len(pages)}**\n")
        stream.write(f"- SQL migration files found: **{len(migration_files)}**\n")
        stream.write(f"- Structural checks executed: **{CHECKS}**\n")
        stream.write(f"- Failures: **{len(FAILURES)}**\n")
        stream.write(f"- Warnings: **{len(WARNINGS)}**\n\n")
        for item in WARNINGS:
            stream.write(f"- WARNING: {item}\n")
        for item in FAILURES:
            stream.write(f"- FAIL: {item}\n")
sys.exit(1 if FAILURES else 0)
