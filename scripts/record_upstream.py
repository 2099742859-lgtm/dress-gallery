#!/usr/bin/env python3
"""记录本次同步到的上游提交，写入 data/upstream.json。"""
import datetime
import json
import sys

path = sys.argv[2] if len(sys.argv) > 2 else "data/upstream.json"
json.dump(
    {
        "sha": sys.argv[1],
        "checked_at": datetime.datetime.utcnow().isoformat(timespec="seconds") + "Z",
    },
    open(path, "w", encoding="utf-8"),
    ensure_ascii=False,
    indent=2,
)
print("recorded", sys.argv[1], "->", path)
