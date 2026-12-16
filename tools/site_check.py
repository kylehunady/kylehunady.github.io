"""Catch drift when a page is added: run before pushing.

    python -I tools/site_check.py

For every page in tools/crumbs.py PAGES (the list of real subpages) it checks that the page
  1. is listed in sitemap.xml,
  2. is linked from index.html (latte.html is exempt: it is reached from the footer cup),
  3. loads assets/css/site.css with the same ?v= as every other page and index.html,
  4. is named in the README file map.
Pages marked noindex (sinrg.html, a redirect) skip 1, 2 and 4. Exits 1 and lists each failure.
Stdlib only. PAGES is read with ast rather than imported, because tools/copy.py shadows the stdlib copy.
"""
import sys
from pathlib import Path

sys.path[:] = [p for p in sys.path if Path(p or ".").resolve() != Path(__file__).resolve().parent]
import ast  # noqa: E402
import re  # noqa: E402

ROOT = Path(__file__).resolve().parents[1]
LINK_EXEMPT = {"latte.html"}


def pages():
    tree = ast.parse((ROOT / "tools" / "crumbs.py").read_text(encoding="utf-8"))
    for node in tree.body:
        if isinstance(node, ast.Assign) and any(getattr(t, "id", "") == "PAGES" for t in node.targets):
            return [k.value for k in node.value.keys]
    raise SystemExit("tools/crumbs.py: no PAGES dict")


def css_version(html):
    m = re.search(r'href="(?:\.\./)*assets/css/site\.css\?v=([^"]+)"', html)
    return m.group(1) if m else None


def main():
    sitemap = (ROOT / "sitemap.xml").read_text(encoding="utf-8")
    index = (ROOT / "index.html").read_text(encoding="utf-8")
    readme = (ROOT / "README.md").read_text(encoding="utf-8")
    home_links = set(re.findall(r'href="([^"#?]+\.html)', index))
    errors, versions = [], {"index.html": css_version(index)}
    for page in pages():
        path = ROOT / page
        if not path.exists():
            errors.append(f"{page}: in crumbs PAGES but the file does not exist")
            continue
        html = path.read_text(encoding="utf-8")
        noindex = re.search(r'<meta name="robots" content="[^"]*noindex', html) is not None
        v = css_version(html)
        if v is not None:
            versions[page] = v
        if noindex:
            continue
        if f"kylehunady.github.io/{page}</loc>" not in sitemap:
            errors.append(f"{page}: missing from sitemap.xml")
        if page not in home_links and page not in LINK_EXEMPT:
            errors.append(f"{page}: not linked from index.html")
        if not re.search(rf"^{re.escape(page)}\b", readme, re.M):
            errors.append(f"{page}: not in the README file map")
    common = max(set(versions.values()), key=list(versions.values()).count)
    for page, v in versions.items():
        if v != common:
            errors.append(f"{page}: site.css?v={v}, the others use ?v={common}")
    for e in errors:
        print("FAIL", e)
    print(f"site_check: {len(pages())} pages, site.css?v={common}, {len(errors)} problem(s)")
    return 1 if errors else 0


if __name__ == "__main__":
    sys.exit(main())
