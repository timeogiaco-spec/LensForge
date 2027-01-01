"""Assemble les traductions et ecrit web/i18n/<langue>.json.

outils/i18n/liste_ref.json : liste de reference des textes francais (l'indice sert de numero).
outils/i18n/pNN.json       : {"numero": [en, de, it, es, pt]}
outils/i18n/extra.json     : {"texte francais": [en, de, it, es, pt]} (textes ajoutes apres coup)
Verifie aussi que chaque traduction garde les memes {0} et les memes balises que le francais.
"""
import glob
import json
import os
import re
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
D = os.path.join(ROOT, "outils", "i18n")
LANGS = ["en", "de", "it", "es", "pt"]


def norm(s):
    return re.sub(r"\s+", " ", s).strip()


def main():
    ref = json.load(open(os.path.join(D, "liste_ref.json"), encoding="utf-8"))
    table, errors = {}, []
    for p in sorted(glob.glob(os.path.join(D, "p*.json"))):
        for k, v in json.load(open(p, encoding="utf-8")).items():
            table[norm(ref[int(k)])] = v
    ex = os.path.join(D, "extra.json")
    if os.path.exists(ex):
        for k, v in json.load(open(ex, encoding="utf-8")).items():
            table[norm(k)] = v
    for fr, v in table.items():
        if len(v) != len(LANGS):
            errors.append("nombre de langues : %s" % fr[:60])
            continue
        ph = sorted(re.findall(r"\{\d\}", fr))
        tags = sorted(re.findall(r"</?(?:b|i|code|kbd|strong|em)>|<br>", fr))
        for lang, tr in zip(LANGS, v):
            if sorted(re.findall(r"\{\d\}", tr)) != ph:
                errors.append("%s {n} : %s" % (lang, fr[:60]))
            if sorted(re.findall(r"</?(?:b|i|code|kbd|strong|em)>|<br>", tr)) != tags:
                errors.append("%s balises : %s" % (lang, fr[:60]))
            if '"' in tr and '"' not in fr:
                errors.append("%s guillemet droit : %s" % (lang, tr[:60]))
    os.makedirs(os.path.join(ROOT, "web", "i18n"), exist_ok=True)
    for i, lang in enumerate(LANGS):
        out = {fr: v[i] for fr, v in table.items() if len(v) == len(LANGS)}
        with open(os.path.join(ROOT, "web", "i18n", lang + ".json"), "w", encoding="utf-8") as f:
            json.dump(out, f, ensure_ascii=False, separators=(",", ":"))
    done = set(table)
    todo = [i for i, s in enumerate(ref) if norm(s) not in done]
    print("%d traductions, %d erreurs, %d textes de la liste sans traduction" % (len(table), len(errors), len(todo)))
    for e in errors[:40]:
        print("  !", e)
    if "--todo" in sys.argv:
        for i in todo[:400]:
            print(i, ref[i])


if __name__ == "__main__":
    main()
