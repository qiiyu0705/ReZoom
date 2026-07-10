#!/usr/bin/env python3
"""重建 build/ReZoom.html — 将 lib/*.js 和 modules/*.js 内联为单个 HTML。"""

import os, re, datetime

BASE = os.path.dirname(os.path.abspath(__file__))
MODULES_DIR = os.path.join(BASE, 'modules')
BUILD_DIR = os.path.join(BASE, 'build')
INDEX_PATH = os.path.join(BASE, 'index.html')
VERSION = "1.0.0"

def get_load_order():
    with open(INDEX_PATH, encoding='utf-8') as f:
        html = f.read()
    libs = re.findall(r'<script src="lib/([^"]+\.js)"></script>', html)
    mods = re.findall(r'<script src="modules/([^"]+\.js)"></script>', html)
    return libs, mods  # two separate lists

def build():
    libs, mods = get_load_order()
    all_js = libs + mods
    print(f"Libs:   {libs}")
    print(f"Mods:   {mods}")

    with open(INDEX_PATH, encoding='utf-8') as f:
        html = f.read()

    # Strip external CSS and script tags
    html = re.sub(r'<link rel="stylesheet" href="css/styles\.css">', '', html)
    html = re.sub(r'<script src="lib/[^"]+\.js"></script>', '', html)
    for mod in mods:
        html = html.replace(f'<script src="modules/{mod}"></script>', '')

    # Concatenate all JS (libs first, then modules)
    parts = []
    for js_file in all_js:
        if js_file in libs:
            path = os.path.join(BASE, 'lib', js_file)
        else:
            path = os.path.join(MODULES_DIR, js_file)
        if os.path.exists(path):
            parts.append(open(path, encoding='utf-8').read())
        else:
            print(f"WARNING: {path} not found")

    js_block = '\n\n'.join(parts).replace('</script>', '<\\/script>')

    # Insert inline script before the first remaining <script> (the inline init code)
    first = html.find('<script>')
    if first < 0:
        html = html.replace('</body>', f'<script>{js_block}</script></body>')
    else:
        html = html[:first] + f'<script>{js_block}</script>\n' + html[first:]

    # Inject version + build date as an HTML comment right after the doctype
    # (kept after <!DOCTYPE html> so it never triggers quirks mode)
    build_date = datetime.date.today().strftime('%Y%m%d')
    ver_comment = f"<!-- ReZoom v{VERSION} (Build {build_date}) -->"
    html = html.replace("<!DOCTYPE html>", f"<!DOCTYPE html>\n{ver_comment}\n", 1)

    os.makedirs(BUILD_DIR, exist_ok=True)
    out = os.path.join(BUILD_DIR, 'ReZoom.html')
    with open(out, 'w', encoding='utf-8') as f:
        f.write(html)

    lines = len(html.splitlines())
    size_kb = len(html.encode('utf-8')) / 1024
    print(f"✅ 已重建: {out} ({lines} 行, {size_kb:.0f} KB)")

if __name__ == '__main__':
    build()
