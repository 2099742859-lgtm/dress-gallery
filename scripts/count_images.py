#!/usr/bin/env python3
"""打印 data/images.js 里的照片数量（供 Actions 比对同步前后）。"""
import json
import sys

path = sys.argv[1] if len(sys.argv) > 1 else "data/images.js"
text = open(path, encoding="utf-8").read()
data = json.loads(text[text.index("=") + 1:].strip().rstrip(";"))
print(len(data.get("images", [])))
