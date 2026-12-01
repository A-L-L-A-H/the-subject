#!/usr/bin/env python3
import re

# Rename t3code: prefix to thesubject: in plugin names
files = [
    "z:/RZ/repository/ecosystem/A-L-L-A-H/the-subject/apps/web/vite.config.ts",
    "z:/RZ/repository/ecosystem/A-L-L-A-H/the-subject/apps/server/vite.config.ts"
]

for filepath in files:
    with open(filepath, "r", encoding="utf-8") as f:
        content = f.read()
    content = content.replace("t3code:", "thesubject:")
    with open(filepath, "w", encoding="utf-8") as f:
        f.write(content)
    print(f"Updated {filepath}")

print("Done")
