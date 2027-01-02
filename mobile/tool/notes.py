"""Texte de la release GitHub de l'application mobile, tiré de mobile/CHANGELOG.md.

    python mobile/tool/notes.py 1.0.0
"""
import os
import re
import sys

APP = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def notes(version):
    with open(os.path.join(APP, "CHANGELOG.md"), "r", encoding="utf-8") as f:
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
            "**Android** : télécharge **LensForge-Mobile.apk** sur le téléphone et ouvre-le (autorise l'installation "
            "depuis le navigateur ou l'appli Fichiers si Android le demande).",
            "",
            "**iPhone** : **LensForge-Mobile-iOS.ipa** n'est pas signée par Apple. Installe-la depuis ton PC avec "
            "[Sideloadly](https://sideloadly.io) ou [AltStore](https://altstore.io) et ton identifiant Apple (gratuit ; "
            "il faut alors la réinstaller tous les 7 jours). Sur l'iPhone : Réglages → Général → VPN et gestion de "
            "l'appareil → faire confiance à ton identifiant, puis active le mode développeur si iOS le demande.",
            "",
            "Puis : caméra en « Prise de vue et affichage à distance », téléphone sur le Wi-Fi de la caméra, "
            "et « Rechercher la caméra » dans l'appli."]
    return "\n".join(out) + "\n"


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    print(notes(sys.argv[1]), end="")
