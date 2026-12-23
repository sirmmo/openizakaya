#!/usr/bin/env python3
"""Renders one of docs/*.md into a page of the site, with no dependencies.

    python3 tools/md.py docs/FORMAT.md site/page.html format > _site/format.html

The third argument is the page's key in the template's navigation (data-nav="format").
Handles what the docs use: headings (with GitHub's anchors, so the docs' own links work on the
site too), paragraphs, `*`/`-` and numbered lists (continued by indented lines), fenced code,
tables, `code`, **bold**, *italics* and [links](url). The other docs, linked or named in the text
(`docs/FORMAT.md`, `FORMAT.md`), become links to their pages.
Based on OpenInn's tools/md.py.
"""
import html
import re
import sys

PAGES = {"FORMAT.md": "format.html", "ENGINE.md": "engine.html", "WRITING.md": "writing.html"}
REPO = "https://github.com/sirmmo/openizakaya/blob/main/"
DOC_NAME = re.compile(r"\b(?:docs/)?(FORMAT|ENGINE|WRITING)\.md\b")
LINK = re.compile(r"\[([^\]]+)\]\(([^)\s]+)\)")


def inline(text):
    out, pos = [], 0
    for m in re.finditer(r"`([^`]+)`", text):
        out.append(spans(text[pos:m.start()]))
        out.append("<code>" + html.escape(html.unescape(m.group(1)), quote=False) + "</code>")
        pos = m.end()
    out.append(spans(text[pos:]))
    return "".join(out)


def emphasis(text):
    text = re.sub(r"\*\*(.+?)\*\*", r"<b>\1</b>", text)
    return re.sub(r"(?<![\w*])\*(?!\s)(.+?)(?<!\s)\*(?![\w*])", r"<i>\1</i>", text)


def plain_part(text):
    text = html.escape(html.unescape(text), quote=False)
    text = DOC_NAME.sub(lambda m: '<a href="%s">%s</a>' % (PAGES[m.group(1) + ".md"], m.group(0)), text)
    return emphasis(text)


def spans(text):
    out, pos = [], 0
    for m in LINK.finditer(text):
        out.append(plain_part(text[pos:m.start()]))
        url = m.group(2)
        page = url.split("#")[0].split("/")[-1]
        if page in PAGES:
            url = PAGES[page] + url[len(url.split("#")[0]):]
        elif not re.match(r"[a-z]+:|#", url):
            url = REPO + url  # a path in the repository
        label = emphasis(html.escape(html.unescape(m.group(1)), quote=False))
        out.append('<a href="%s">%s</a>' % (html.escape(url), label))
        pos = m.end()
    out.append(plain_part(text[pos:]))
    return "".join(out)


def slug(text):
    """GitHub's heading anchors: lower case, punctuation dropped, spaces to hyphens."""
    text = html.unescape(text)
    text = re.sub(r"[`*]", "", text)
    text = LINK.sub(r"\1", text).lower()
    text = re.sub(r"[^\w\- ]", "", text)
    return text.replace(" ", "-")


BLOCK_START = re.compile(r"(```|#|\||[*-] |\d+\. )")


def render(md):
    lines = md.splitlines()
    out, toc, title, seen = [], [], "", {}
    i = 0
    while i < len(lines):
        line = lines[i]
        if not line.strip():
            i += 1
        elif line.startswith("```"):
            lang = line[3:].strip()
            j = i + 1
            while j < len(lines) and not lines[j].startswith("```"):
                j += 1
            code = html.escape("\n".join(lines[i + 1:j]), quote=False)
            cls = ' class="lang-%s"' % lang if lang else ""
            out.append("<pre%s><code>%s</code></pre>" % (cls, code))
            i = j + 1
        elif line.startswith("#"):
            level = len(line) - len(line.lstrip("#"))
            text = line[level:].strip()
            if level == 1:
                title = html.unescape(re.sub(r"[`*]", "", text))
                out.append("<h1>%s</h1>" % inline(text))
            else:
                sid = slug(text)
                if sid in seen:
                    seen[sid] += 1
                    sid = "%s-%d" % (sid, seen[sid])
                else:
                    seen[sid] = 0
                if level == 2:
                    toc.append((sid, text))
                out.append('<h%d id="%s">%s <a class="hash" href="#%s" aria-label="Link to this section">#</a></h%d>'
                           % (level, sid, inline(text), sid, level))
            i += 1
        elif line.startswith("|"):
            rows = []
            while i < len(lines) and lines[i].startswith("|"):
                cells = [c.strip() for c in re.split(r"(?<!\\)\|", lines[i].strip().strip("|"))]
                cells = [c.replace("\\|", "|") for c in cells]
                if not all(re.fullmatch(r":?-+:?", c) for c in cells):
                    rows.append(cells)
                i += 1
            head = "".join("<th>%s</th>" % inline(c) for c in rows[0])
            body = "".join(
                "<tr>%s</tr>" % "".join("<td>%s</td>" % inline(c) for c in r) for r in rows[1:]
            )
            out.append('<div class="table"><table><thead><tr>%s</tr></thead><tbody>%s</tbody></table></div>' % (head, body))
        elif re.match(r"([*-]|\d+\.) ", line):
            ordered = bool(re.match(r"\d+\. ", line))
            item = re.compile(r"\d+\. " if ordered else r"[*-] ")
            items = []
            while i < len(lines) and (item.match(lines[i]) or (lines[i].startswith("  ") and items)):
                m = item.match(lines[i])
                if m:
                    items.append(lines[i][m.end():].strip())
                else:
                    items[-1] += " " + lines[i].strip()
                i += 1
            tag = "ol" if ordered else "ul"
            out.append("<%s>%s</%s>" % (tag, "".join("<li>%s</li>" % inline(t) for t in items), tag))
        else:
            para = []
            while i < len(lines) and lines[i].strip() and not BLOCK_START.match(lines[i]):
                para.append(lines[i].strip())
                i += 1
            out.append("<p>%s</p>" % inline(" ".join(para)))
    return title, toc, "\n".join(out)


def main():
    src, template, nav = sys.argv[1:4]
    with open(src, encoding="utf-8") as f:
        title, toc, body = render(f.read())
    with open(template, encoding="utf-8") as f:
        page = f.read()
    toc_html = "".join('<li><a href="#%s">%s</a></li>' % (sid, inline(t)) for sid, t in toc)
    page = page.replace("{{title}}", html.escape(title)).replace("{{toc}}", toc_html)
    page = page.replace("{{source}}", html.escape(REPO + src)).replace("{{path}}", html.escape(src))
    page = page.replace('data-nav="%s"' % nav, 'data-nav="%s" class="on"' % nav)
    sys.stdout.write(page.replace("{{body}}", body))


if __name__ == "__main__":
    main()
