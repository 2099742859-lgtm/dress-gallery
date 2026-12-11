#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""扫描 Dress 仓库，生成前端使用的图片清单（data/images.js）。

用法:
    python3 scripts/build_manifest.py --repo ../Dress --out data/images.js
"""
import argparse
import json
import os
from collections import Counter

from PIL import Image

EXTS = {".jpg", ".jpeg", ".png", ".webp", ".gif"}


def scan(repo):
    items = []
    skipped = []

    for dirpath, dirnames, filenames in os.walk(repo):
        dirnames[:] = [d for d in dirnames if d not in (".git", ".github")]
        for name in filenames:
            if os.path.splitext(name)[1].lower() not in EXTS:
                continue
            full = os.path.join(dirpath, name)
            rel = os.path.relpath(full, repo).replace(os.sep, "/")
            parts = rel.split("/")
            if len(parts) >= 3:
                author = parts[1]
            elif len(parts) == 2:
                author = os.path.splitext(parts[1])[0]
            else:
                author = "archive"

            try:
                size = os.path.getsize(full)
                color = (233, 226, 214)
                with Image.open(full) as im:
                    w, h = im.size
                    try:
                        orientation = im.getexif().get(0x0112, 1)
                    except Exception:
                        orientation = 1
                    if orientation in (5, 6, 7, 8):
                        w, h = h, w
                    try:
                        im.draft("RGB", (32, 32))
                        color = im.convert("RGB").resize((1, 1), Image.BOX).getpixel((0, 0))
                    except Exception:
                        pass
            except Exception as exc:
                skipped.append([rel, str(exc)])
                continue

            if w < 40 or h < 40:
                skipped.append([rel, "too small"])
                continue

            color_hex = "%02x%02x%02x" % color
            items.append([rel, int(w), int(h), int(size), color_hex])

    items.sort(key=lambda x: x[0])
    return items, skipped


def main():
    here = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
    parser = argparse.ArgumentParser()
    parser.add_argument("--repo", default=os.path.join(here, "..", "Dress"))
    parser.add_argument("--out", default=os.path.join(here, "data", "images.js"))
    args = parser.parse_args()

    repo = os.path.abspath(args.repo)
    items, skipped = scan(repo)

    authors = Counter(
        item[0].split("/")[1] if item[0].count("/") >= 1 else "archive" for item in items
    )
    letters = Counter(item[0].split("/")[0] for item in items)

    meta = {
        "repo": "Cute-Dress/Dress",
        "branch": "master",
        "count": len(items),
        "authors": len(authors),
        "letters": dict(sorted(letters.items())),
        "skippedCount": len(skipped),
    }

    payload = {"meta": meta, "images": items}
    with open(args.out, "w", encoding="utf-8") as fh:
        fh.write("window.DRESS_DATA=")
        json.dump(payload, fh, ensure_ascii=False, separators=(",", ":"))
        fh.write(";")

    # 同时落一份纯 JSON：前端优先 fetch 它（可缓存 / 可 gzip / 不必当脚本解析），
    # .js 版本保留给旧用法和 file:// 双击打开的场合，两份内容始终一致。
    if args.out.endswith(".js"):
        json_out = args.out[:-3] + ".json"
        with open(json_out, "w", encoding="utf-8") as fh:
            json.dump(payload, fh, ensure_ascii=False, separators=(",", ":"))
        print("written:", os.path.abspath(json_out), round(os.path.getsize(json_out) / 1024, 1), "KB")

    print("images:", len(items), "authors:", len(authors), "skipped:", len(skipped))
    print("written:", os.path.abspath(args.out), round(os.path.getsize(args.out) / 1024, 1), "KB")


if __name__ == "__main__":
    main()
