"""Build or refresh a project-map HTML page.

  python build.py new    data.json out.html   # template + data -> a new page
  python build.py update data.json out.html   # swap only the data block of an existing page

Only the standard library is used. The data file is checked first, so a typo
in a status or a missing field is reported here instead of showing a blank page.
"""
import json
import pathlib
import re
import sys

HERE = pathlib.Path(__file__).parent
STATUSES = {"done", "doing", "todo", "paused"}
BLOCK = re.compile(r'(<script type="application/json" id="pm-data">)(.*?)(</script>)', re.S)


def check(d):
    problems = []
    for k in ("title", "updated", "about", "groups"):
        if not d.get(k):
            problems.append(f"missing '{k}'")
    ids = set()
    for g in d.get("groups", []):
        for k in ("id", "name", "icon", "hue", "plain", "items"):
            if k not in g:
                problems.append(f"group {g.get('id', '?')}: missing '{k}'")
        if g.get("id") in ids:
            problems.append(f"duplicate group id {g.get('id')}")
        ids.add(g.get("id"))
        for it in g.get("items", []):
            where = f"{g.get('id')}/{it.get('name', '?')}"
            if it.get("status") not in STATUSES:
                problems.append(f"{where}: status must be one of {sorted(STATUSES)}")
            p = it.get("progress")
            if not isinstance(p, int) or not 0 <= p <= 100:
                problems.append(f"{where}: progress must be an integer 0-100")
            if it.get("status") == "done" and p != 100:
                problems.append(f"{where}: done but progress is not 100")
            if not it.get("plain"):
                problems.append(f"{where}: missing plain explanation")
    return problems


def main():
    if len(sys.argv) != 4 or sys.argv[1] not in ("new", "update"):
        sys.exit(__doc__)
    mode, data_path, out_path = sys.argv[1], pathlib.Path(sys.argv[2]), pathlib.Path(sys.argv[3])
    data = json.loads(data_path.read_text(encoding="utf-8"))
    problems = check(data)
    if problems:
        sys.exit("data problems:\n- " + "\n- ".join(problems))
    # '</' would end the script block early; keep the JSON readable otherwise
    blob = json.dumps(data, ensure_ascii=False, indent=1).replace("</", "<\\/")
    if mode == "new":
        html = (HERE / "template.html").read_text(encoding="utf-8").replace("/*DATA*/null", blob, 1)
    else:
        html = out_path.read_text(encoding="utf-8")
        if not BLOCK.search(html):
            sys.exit("no data block found in " + str(out_path))
        html = BLOCK.sub(lambda m: m.group(1) + blob + m.group(3), html, count=1)
    out_path.parent.mkdir(parents=True, exist_ok=True)
    out_path.write_text(html, encoding="utf-8")
    print("wrote", out_path)


main()
