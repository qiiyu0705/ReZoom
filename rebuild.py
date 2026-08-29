#!/usr/bin/env python3
"""重建 build/ReZoom.html — 将 lib/*.js 和 modules/*.js 内联为单个 HTML。"""

import os, re

BASE = os.path.dirname(os.path.abspath(__file__))
MODULES_DIR = os.path.join(BASE, 'modules')
BUILD_DIR = os.path.join(BASE, 'build')
INDEX_PATH = os.path.join(BASE, 'index.html')

# v1.1：无义标签（nonsense tag）功能默认不构建进成品（见 modules/nonsense-tag.js 顶部说明）。
# 该功能尚存缺陷，作者决定先封版 v1.1 写论文，待论文发表后再于 v1.2 恢复（置为 True）。
# 置 True 后，rebuild 会自动把 modules/nonsense-tag.js 追加到模块末尾（放在 viewer.js 之后，
# 保证 ProteinViewer 已定义、原型方法可挂载）；主模块中所有无义调用点由 window.REZOOM_HAS_NONSENSE 守卫。
INCLUDE_NONSENSE = False  # v1.1 封版：无义标签默认不构建；v1.2 恢复 = 置 True

def get_load_order():
    with open(INDEX_PATH, encoding='utf-8') as f:
        html = f.read()
    libs = re.findall(r'<script src="lib/([^"]+\.js)"></script>', html)
    mods = re.findall(r'<script src="modules/([^"]+\.js)"></script>', html)
    return libs, mods  # two separate lists

def build():
    libs, mods = get_load_order()
    # v1.1：无义标签默认不构建；INCLUDE_NONSENSE=True 时自动追加（index.html 不列此文件）
    if INCLUDE_NONSENSE:
        if os.path.exists(os.path.join(MODULES_DIR, 'nonsense-tag.js')):
            mods.append('nonsense-tag.js')
        else:
            print("⚠️  INCLUDE_NONSENSE=True 但 modules/nonsense-tag.js 不存在，已跳过")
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

    os.makedirs(BUILD_DIR, exist_ok=True)
    out = os.path.join(BUILD_DIR, 'ReZoom.html')
    with open(out, 'w', encoding='utf-8') as f:
        f.write(html)

    lines = len(html.splitlines())
    size_kb = len(html.encode('utf-8')) / 1024
    print(f"✅ 已重建: {out} ({lines} 行, {size_kb:.0f} KB)")

if __name__ == '__main__':
    build()
