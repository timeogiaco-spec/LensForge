"""Prépare l'application avant la construction (lancé par GitHub Actions dans le dossier mobile/) :
- crée les projets Android et iOS avec « flutter create » s'ils n'existent pas ;
- copie les traductions de LensForge (web/i18n) et les icônes ;
- ajoute les autorisations : Internet, réseau local, HTTP vers la caméra (pas de HTTPS sur les Lumix).
"""
import os
import plistlib
import re
import shutil
import subprocess
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
APP = os.path.dirname(HERE)
ROOT = os.path.dirname(APP)


def run(*cmd):
    print("+", " ".join(cmd), flush=True)
    subprocess.run(cmd, cwd=APP, check=True, shell=(os.name == "nt"))


def main(platforms):
    # 1. projets natifs (créés à chaque construction : rien à maintenir à la main)
    if not os.path.isdir(os.path.join(APP, platforms[0])):
        run("flutter", "create", "--org", "fr.timeogiaco", "--project-name", "lensforge_mobile",
            "--platforms", ",".join(platforms), ".")
    shutil.rmtree(os.path.join(APP, "test"), ignore_errors=True)    # test d'exemple de flutter create

    # 2. traductions (les mêmes que LensForge sur PC) et icône
    dst = os.path.join(APP, "assets", "i18n")
    os.makedirs(dst, exist_ok=True)
    for lang in ("en", "de", "it", "es", "pt"):
        shutil.copy(os.path.join(ROOT, "web", "i18n", lang + ".json"), dst)

    # 3. Android
    if "android" in platforms:
        man = os.path.join(APP, "android", "app", "src", "main", "AndroidManifest.xml")
        s = open(man, encoding="utf-8").read()
        perms = ["INTERNET", "ACCESS_NETWORK_STATE", "ACCESS_WIFI_STATE", "CHANGE_WIFI_MULTICAST_STATE"]
        add = "".join('    <uses-permission android:name="android.permission.%s"/>\n' % p for p in perms if p not in s)
        s = s.replace("<application", add + "    <application", 1) if add else s
        s = re.sub(r'android:label="[^"]*"', 'android:label="LensForge"', s, count=1)
        if "usesCleartextTraffic" not in s:
            s = s.replace("<application", '<application\n        android:usesCleartextTraffic="true"', 1)
        open(man, "w", encoding="utf-8").write(s)
        res = os.path.join(APP, "android", "app", "src", "main", "res")
        for d in os.listdir(os.path.join(HERE, "icons", "android")):
            shutil.copy(os.path.join(HERE, "icons", "android", d, "ic_launcher.png"), os.path.join(res, d, "ic_launcher.png"))

    # 4. iOS
    if "ios" in platforms:
        plist = os.path.join(APP, "ios", "Runner", "Info.plist")
        with open(plist, "rb") as f:
            info = plistlib.load(f)
        info["CFBundleDisplayName"] = "LensForge"
        info["CFBundleName"] = "LensForge"
        info["NSLocalNetworkUsageDescription"] = ("LensForge se connecte à ta caméra sur son Wi-Fi pour afficher le direct "
                                                  "et la piloter.")
        info["NSAppTransportSecurity"] = {"NSAllowsArbitraryLoads": True, "NSAllowsLocalNetworking": True}
        info["UIFileSharingEnabled"] = False
        with open(plist, "wb") as f:
            plistlib.dump(info, f)
        icons = os.path.join(APP, "ios", "Runner", "Assets.xcassets", "AppIcon.appiconset")
        for name in os.listdir(os.path.join(HERE, "icons", "ios")):
            shutil.copy(os.path.join(HERE, "icons", "ios", name), os.path.join(icons, name))
    print("Prêt.")


if __name__ == "__main__":
    main(sys.argv[1:] or ["android", "ios"])
