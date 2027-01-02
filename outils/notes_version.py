"""Texte de la release GitHub d'une version, tire de CHANGELOG.md.

    python outils/notes_version.py 4.1.0
"""
import os
import re
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def notes(version):
    with open(os.path.join(ROOT, "CHANGELOG.md"), "r", encoding="utf-8") as f:
        text = f.read()
    items, on = [], False
    for line in text.splitlines():
        m = re.match(r"##\s+\[?([0-9][^\]\s]*)\]?", line)
        if m:
            on = m.group(1) == version
            continue
        if on and re.match(r"\s*[-*]\s+", line):
            items.append(line.strip())
    out = ["## Nouveautés"] + (items or ["- Améliorations et corrections."])
    out += ["", "## Installer",
            "Dans LensForge, clique sur « Mettre à jour », ou télécharge **LensForge_Setup.exe** ci-dessous et lance-le. "
            "Tes réglages sont conservés.", "Sans installation : **LensForge_portable.zip**."]
    return "\n".join(out) + "\n"


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    print(notes(sys.argv[1]), end="")
