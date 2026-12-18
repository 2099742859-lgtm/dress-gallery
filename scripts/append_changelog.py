#!/usr/bin/env python3
"""向上游同步公告（data/changelog.js）插入一条记录。

由 GitHub Actions 在「检测到上游有新提交并合并完成」之后调用。
文件是 JS 而不是 JSON，页面用 <script> 直接加载，file:// 打开也不会跨域。
"""
import argparse
import datetime
import json
import os
import re

PREFIX = "window.DRESS_CHANGELOG="
MAX_ITEMS = 40


def load(path):
    if not os.path.exists(path):
        return []
    text = open(path, encoding="utf-8").read()
    start = text.index("=")
    body = text[start + 1:].strip().rstrip(";").strip()
    try:
        data = json.loads(body)
    except json.JSONDecodeError:
        return []
    return data if isinstance(data, list) else []


def save(path, items):
    body = json.dumps(items[:MAX_ITEMS], ensure_ascii=False, indent=None, separators=(",", ":"))
    # 每条一行，方便 diff 阅读
    pretty = ",\n  ".join(json.dumps(i, ensure_ascii=False) for i in items[:MAX_ITEMS])
    with open(path, "w", encoding="utf-8") as fh:
        fh.write(PREFIX + "[\n  " + pretty + "\n];\n")
    # 前端优先 fetch 的 JSON 版，与 .js 内容保持一致
    if path.endswith(".js"):
        with open(path[:-3] + ".json", "w", encoding="utf-8") as fh:
            fh.write(body)
    return len(body)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--file", default="data/changelog.js")
    ap.add_argument("--date", default="")
    ap.add_argument("--commits", type=int, default=0)
    ap.add_argument("--total", type=int, default=0)
    ap.add_argument("--added", type=int, default=0)
    ap.add_argument("--compare", default="")
    ap.add_argument("--run", default="")
    ap.add_argument("--note", default="")
    args = ap.parse_args()

    date = args.date or datetime.datetime.utcnow().strftime("%Y-%m-%d")
    date = date[:10]

    items = load(args.file)
    # 同一天重复同步就更新同一条，避免刷屏
    same_day = [i for i in items if str(i.get("d"))[:10] == date and not i.get("first")]
    if same_day:
        entry = same_day[0]
        entry["commits"] = int(entry.get("commits") or 0) + args.commits
        entry["added"] = int(entry.get("added") or 0) + args.added
        entry["total"] = args.total or entry.get("total")
        entry["compare"] = args.compare or entry.get("compare")
        entry["run"] = args.run or entry.get("run")
    else:
        entry = {
            "d": date,
            "commits": args.commits,
            "added": args.added,
            "total": args.total,
            "compare": args.compare,
            "run": args.run,
        }
        if args.note:
            entry["note"] = args.note
        items.insert(0, entry)

    save(args.file, items)
    print("changelog entry:", json.dumps(entry, ensure_ascii=False))


if __name__ == "__main__":
    main()
