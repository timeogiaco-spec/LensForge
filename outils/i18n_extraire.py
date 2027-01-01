"""Extrait tous les textes francais affiches par LensForge (pour la traduction).

    python outils/i18n_extraire.py            -> outils/i18n_textes.json  (liste des textes a traduire)

Sources : web/index.html, les chaines des fichiers web/*.js, installateur/setup.html.
Chaque texte est une « cle » : le texte francais, espaces normalises. Les paragraphes avec mise en forme
simple (<b>, <i>, <code>, <kbd>, <br>) sont gardes entiers ; les valeurs des modeles `${...}` deviennent {0}, {1}...
"""
import json
import os
import re
import sys

import lxml.html

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
INLINE = {"b", "i", "code", "kbd", "strong", "em", "br"}
SKIP_TAGS = {"script", "style", "svg", "symbol", "textarea", "path", "use"}
ATTRS = ("title", "placeholder", "alt", "aria-label")
FR = re.compile(r"[A-Za-zÀ-ÿ]{2}")


def norm(s):
    return re.sub(r"\s+", " ", s or "").strip()


def wanted(s):
    s = norm(s)
    if not s or not FR.search(s):
        return False
    if re.fullmatch(r"[\w.\-/:]+\.(jpg|png|cube|vlt|json|exe|zip|js|css|bat|md)", s, re.I):
        return False
    if re.fullmatch(r"https?://\S+", s):
        return False
    return True


def rich_key(el):
    """Texte + balises simples sans attribut, ou None."""
    out = el.text or ""
    for c in el:
        if not isinstance(c.tag, str) or c.tag not in INLINE or c.attrib:
            return None
        if c.tag == "br":
            out += "<br>"
        else:
            inner = rich_key(c)
            if inner is None:
                return None
            out += "<%s>%s</%s>" % (c.tag, inner, c.tag)
        out += c.tail or ""
    return out


def has_id(el):
    return any(isinstance(d.tag, str) and d.get("id") for d in el.iterdescendants())


def from_dom(root, add, where):
    def visit(el):
        if not isinstance(el.tag, str) or el.tag in SKIP_TAGS or el.get("translate") == "no":
            return
        for a in ATTRS:
            v = el.get(a)
            if v and wanted(v):
                add(v, where)
        if len(el) and not has_id(el):
            k = rich_key(el)
            if k is not None and re.search(r"<(b|i|code|kbd|strong|em|br)>", k) and wanted(re.sub(r"<[^>]+>", " ", k)):
                add(k, where)
                return
        if el.text and wanted(el.text):
            add(el.text, where)
        for c in el:
            visit(c)
            if c.tail and wanted(c.tail):
                add(c.tail, where)
    visit(root)


def html_fragment(s, add, where):
    try:
        frag = lxml.html.fragment_fromstring(s, create_parent="div")
    except Exception:  # noqa
        return
    from_dom(frag, add, where)


JS_STR = re.compile(r'"((?:[^"\\\n]|\\.)*)"|\'((?:[^\'\\\n]|\\.)*)\'|`((?:[^`\\]|\\.)*)`', re.S)


def js_literals(src):
    """Chaines d'un fichier JS, sans les commentaires."""
    out, i, n = [], 0, len(src)
    while i < n:
        c = src[i]
        if src.startswith("//", i):
            j = src.find("\n", i)
            i = n if j < 0 else j
            continue
        if src.startswith("/*", i):
            j = src.find("*/", i + 2)
            i = n if j < 0 else j + 2
            continue
        if c in "\"'`":
            m = JS_STR.match(src, i)
            if not m:
                i += 1
                continue
            out.append((c, m.group(1) if c == '"' else m.group(2) if c == "'" else m.group(3), src[max(0, i - 40):i]))
            i = m.end()
            continue
        if c == "/" and re.match(r"[=(,:!&|?;{}\[\n]\s*$", src[max(0, i - 20):i][-3:] or "\n"):   # expression reguliere
            m = re.match(r"/(?:[^/\\\n\[]|\\.|\[(?:[^\]\\\n]|\\.)*\])+/[a-z]*", src[i:])
            if m:
                i += m.end()
                continue
        i += 1
    return out


def t_call_literals(src):
    """Chaines litterales dans les appels t(...) / I18N.t(...) (premier argument, ternaires compris)."""
    out = []
    for m in re.finditer(r"(?:\bI18N\.t|(?<![\w.$])t)\(", src):
        i, depth, j = m.end(), 1, m.end()
        while j < len(src) and depth:
            c = src[j]
            if c in "\"'`":
                mm = JS_STR.match(src, j)
                if mm:
                    j = mm.end()
                    continue
            if c == "(":
                depth += 1
            elif c == ")":
                depth -= 1
            elif c == "," and depth == 1:
                break
            j += 1
        arg = src[i:j]
        for mm in JS_STR.finditer(arg):
            lit = mm.group(1) if mm.group(1) is not None else mm.group(2) if mm.group(2) is not None else mm.group(3)
            if lit and wanted(lit) and "${" not in lit:
                out.append(lit)
    return out


def template_to_key(body):
    """`Version ${v} installée` -> 'Version {0} installée' (accolades imbriquees gerees)."""
    out, k, i = "", 0, 0
    while i < len(body):
        if body.startswith("${", i):
            depth, j = 1, i + 2
            while j < len(body) and depth:
                if body[j] == "{":
                    depth += 1
                elif body[j] == "}":
                    depth -= 1
                j += 1
            out += "{%d}" % k
            k += 1
            i = j
        else:
            out += body[i]
            i += 1
    return out


def unescape_js(s):
    return (s.replace("\\n", "\n").replace("\\'", "'").replace('\\"', '"').replace("\\`", "`")
             .replace("\\\\", "\\"))


CODE_LIKE = re.compile(r"^[\w\-]+$|^[#.\[]|=>|^\s*(function|return|const|let)\b|^\w+\(|[{};]\s*$")


def main():
    keys, where_map = {}, {}

    def add(s, where):
        k = norm(s)
        if not k:
            return
        keys.setdefault(k, len(keys))
        where_map.setdefault(k, set()).add(where)

    # page principale et installateur
    for f in ("web/index.html", "installateur/setup.html"):
        doc = lxml.html.fromstring(open(os.path.join(ROOT, f), encoding="utf-8").read())
        title = doc.find(".//title")
        if title is not None and title.text:
            add(title.text, f)
        body = doc.find("body")
        from_dom(body, add, f)
        for sc in body.iter("script"):           # script integre (installateur)
            if sc.text:
                for q, s, before in js_literals(sc.text):
                    js_one(q, s, before, add, f)
    # scripts
    for fn in sorted(os.listdir(os.path.join(ROOT, "web"))):
        if not fn.endswith(".js") or fn in ("i18n.js", "lang.js") or fn.endswith("-worker.js"):
            continue
        src = open(os.path.join(ROOT, "web", fn), encoding="utf-8").read()
        for q, s, before in js_literals(src):
            js_one(q, s, before, add, "web/" + fn)
        for lit in t_call_literals(src):          # textes passes a t() / I18N.t(), meme dans un `${...}`
            add(unescape_js(lit), "web/" + fn)
    items = sorted(keys, key=lambda k: keys[k])
    out = [{"fr": k, "src": sorted(where_map[k])} for k in items]
    dest = os.path.join(ROOT, "outils", "i18n_textes.json")
    with open(dest, "w", encoding="utf-8") as f:
        json.dump(out, f, ensure_ascii=False, indent=0)
    print("%d textes -> %s" % (len(out), dest))


SKIP_CONTEXT = re.compile(r"(keys|id|page|icon|sel|cls|type|value|key|kind|tag|mode|data-\w+|querySelector(All)?|\$\$?|"
                          r"getElementById|addEventListener|classList\.\w+|setAttribute|getAttribute|store\.(get|set)|"
                          r"api|fetch|new Worker|createElement|dataset\.\w+|localStorage\.\w+|import)\s*[:(=,]\s*\(?\s*$")


def js_one(q, s, before, add, where):
    if q == "`":
        s = template_to_key(s)
    s = unescape_js(s)
    if not wanted(s) or "\n" in s.strip("\n") and "<" not in s and "•" not in s and "." not in s:
        pass
    if not wanted(s):
        return
    if SKIP_CONTEXT.search(before):
        return
    st = s.strip()
    if CODE_LIKE.search(st) and " " not in st:
        return
    if re.fullmatch(r"[a-z0-9_\-]+( [a-z0-9_\-]+)*", st) and not re.search(r"[àâäéèêëîïôöùûüç]", st):
        # tout en minuscules sans accent : classes CSS, mots-cles de recherche... sauf vraies phrases
        if len(st.split()) < 3:
            return
    if st.startswith(("M", "m")) and re.fullmatch(r"[MmLlHhVvCcSsQqTtAaZz0-9 .,\-]+", st):
        return   # chemin SVG
    if "<" in s and re.search(r"<[a-z]", s):
        html_fragment(s, add, where)
        return
    if len(st) < 2:
        return
    add(s, where)


if __name__ == "__main__":
    sys.exit(main())
