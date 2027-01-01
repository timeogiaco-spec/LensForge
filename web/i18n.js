// LensForge - langues de l'interface (français, English, Deutsch, Italiano, Español, Português)
//
// Le logiciel est écrit en français. /web/lang.js (fourni par le serveur) donne la langue choisie et son
// dictionnaire « texte français → traduction ». Ce fichier traduit la page au chargement, puis tout ce qui
// s'affiche ensuite (messages, listes, fenêtres) grâce à un MutationObserver.
// - texte simple : « Connexion » → « Connection » ;
// - texte avec mise en forme (<b>, <i>, <code>, <kbd>, <br>) : le paragraphe entier est traduit d'un coup ;
// - texte avec des valeurs : « {0} appareils » → « {0} devices » (les valeurs sont gardées telles quelles).
// Ce qui est saisi par l'utilisateur (noms d'appareils, notes, fichiers) est marqué translate="no".
"use strict";

const LANGS = [
  { id: "fr", name: "Français", locale: "fr-FR" },
  { id: "en", name: "English", locale: "en-GB" },
  { id: "de", name: "Deutsch", locale: "de-DE" },
  { id: "it", name: "Italiano", locale: "it-IT" },
  { id: "es", name: "Español", locale: "es-ES" },
  { id: "pt", name: "Português", locale: "pt-PT" },
];

const I18N = (function () {
  const lang = (window.I18N_LANG && LANGS.some((l) => l.id === window.I18N_LANG)) ? window.I18N_LANG : "fr";
  const dict = lang === "fr" ? null : (window.I18N_DICT || {});
  const locale = (LANGS.find((l) => l.id === lang) || LANGS[0]).locale;
  const norm = (s) => String(s).replace(/\s+/g, " ").trim();
  const INLINE = new Set(["B", "I", "CODE", "KBD", "STRONG", "EM", "BR"]);
  const ATTRS = ["title", "placeholder", "alt", "aria-label"];
  const done = new WeakSet();          // nœuds de texte déjà traduits
  const mine = new WeakMap();          // texte que la traduction vient d'écrire (pour ne pas la retraduire)
  const missing = new Set();           // textes français sans traduction (mode vérification)
  const debug = /[?&]i18ncheck/.test(location.search);

  // modèles avec valeurs : « Version {0} installée »
  const patterns = [];
  if (dict) {
    for (const k of Object.keys(dict)) {
      if (!/\{\d\}/.test(k) || /<(b|i|code|kbd|strong|em|br)>/.test(k)) continue;
      if (k.replace(/\{\d\}/g, "").trim().length < 6) continue;   // trop court (« le {0} ») : seulement via t()
      const parts = k.split(/(\{\d\})/);
      const idx = [];
      const rx = parts.map((p) => {
        const m = /^\{(\d)\}$/.exec(p);
        if (m) { idx.push(+m[1]); return "(.*?)"; }
        return p.replace(/[.*+?^$()|[\]\\]/g, "\\$&").replace(/ +/g, "\\s+");
      }).join("");
      patterns.push({ rx: new RegExp("^" + rx + "$", "s"), idx, tr: dict[k], len: k.length });
    }
    patterns.sort((a, b) => b.len - a.len);
  }

  const outputs = new Set(dict ? Object.values(dict).map(norm) : []);   // textes déjà traduits
  function lookup(text) {
    const k = norm(text);
    if (!k || !dict) return null;
    if (Object.prototype.hasOwnProperty.call(dict, k)) return dict[k];
    if (outputs.has(k)) return null;
    if (!/[A-Za-zÀ-ÿ]/.test(k)) return null;
    for (const p of patterns) {
      const m = p.rx.exec(k);
      if (!m) continue;
      const vals = [];
      p.idx.forEach((n, i) => { const v = m[i + 1]; vals[n] = (dict[norm(v)] !== undefined ? dict[norm(v)] : v); });
      return p.tr.replace(/\{(\d)\}/g, (_, n) => (vals[+n] !== undefined ? vals[+n] : ""));
    }
    return null;
  }

  function t(fr, ...vals) {
    let s = lookup(fr);
    if (s === null) { s = String(fr); if (dict && debug) note(s); }
    return vals.length ? s.replace(/\{(\d)\}/g, (_, n) => (vals[+n] !== undefined ? vals[+n] : "")) : s;
  }

  function note(s) {
    const k = norm(s);
    if (k.length > 1 && /[a-zà-ÿ]{3}/i.test(k) && !missing.has(k)) missing.add(k);
  }

  // clé d'un paragraphe avec mise en forme simple : « Clique sur <b>Connecter</b>. »
  function richKey(el) {
    let out = "";
    for (const n of el.childNodes) {
      if (n.nodeType === 3) out += n.data;
      else if (n.nodeType === 1) {
        if (!INLINE.has(n.tagName) || n.attributes.length) return null;
        const tag = n.tagName.toLowerCase();
        if (tag === "br") { out += "<br>"; continue; }
        const inner = richKey(n);
        if (inner === null) return null;
        out += "<" + tag + ">" + inner + "</" + tag + ">";
      } else return null;
    }
    return out;
  }
  // traduction avec balises → nœuds (jamais de HTML interprété : le texte reste du texte)
  function setRich(el, tr) {
    const frag = document.createDocumentFragment();
    const stack = [frag];
    for (const tok of tr.split(/(<\/?(?:b|i|code|kbd|strong|em)>|<br>)/)) {
      if (!tok) continue;
      const m = /^<(\/?)(b|i|code|kbd|strong|em|br)>$/.exec(tok);
      if (!m) { stack[stack.length - 1].appendChild(document.createTextNode(tok)); continue; }
      if (m[2] === "br") { stack[stack.length - 1].appendChild(document.createElement("br")); continue; }
      if (m[1]) { if (stack.length > 1) stack.pop(); continue; }
      const e = document.createElement(m[2]);
      stack[stack.length - 1].appendChild(e);
      stack.push(e);
    }
    el.replaceChildren(frag);
    el.querySelectorAll("*").forEach((x) => x.childNodes.forEach((c) => c.nodeType === 3 && done.add(c)));
    el.childNodes.forEach((c) => c.nodeType === 3 && done.add(c));
  }

  function skip(el) {
    return !el || el.closest('[translate="no"], script, style, svg, textarea, code.notr');
  }

  function textNode(n) {
    if (done.has(n)) return;
    const v = n.data;
    if (!/[A-Za-zÀ-ÿ]/.test(v)) return;
    const tr = lookup(v);
    done.add(n);
    if (tr === null) { if (debug) note(v); return; }
    const lead = v.match(/^\s*/)[0], trail = v.match(/\s*$/)[0];
    n.data = lead + tr + trail;
    mine.set(n, n.data);
  }

  function attrs(el) {
    for (const a of ATTRS) {
      const v = el.getAttribute(a);
      if (!v || el["_i18n_" + a] === v) continue;
      const tr = lookup(v);
      if (tr !== null) { el.setAttribute(a, tr); el["_i18n_" + a] = tr; }
      else { el["_i18n_" + a] = v; if (debug && /[A-Za-zÀ-ÿ]{3}/.test(v)) note(v); }
    }
  }

  function walk(root) {
    if (!dict || !root) return;
    if (root.nodeType === 3) { if (!skip(root.parentElement)) textNode(root); return; }
    if (root.nodeType !== 1 && root.nodeType !== 11) return;
    if (root.nodeType === 1 && skip(root)) return;
    const stack = [root];
    while (stack.length) {
      const el = stack.pop();
      if (el.nodeType === 1) {
        if (el.getAttribute("translate") === "no" || /^(SCRIPT|STYLE|SVG|TEXTAREA)$/i.test(el.tagName)) continue;
        attrs(el);
        if (el.children.length && !el.querySelector("[id]")) {   // paragraphe mis en forme : traduit d'un bloc
          const k = richKey(el);
          if (k !== null && /<(b|i|code|kbd|strong|em|br)>/.test(k)) {
            const tr = dict[norm(k)];
            if (tr !== undefined) { setRich(el, tr); continue; }
          }
        }
      }
      for (let c = el.lastChild; c; c = c.previousSibling) {
        if (c.nodeType === 3) textNode(c);
        else if (c.nodeType === 1) stack.push(c);
      }
    }
  }

  function start() {
    if (!dict) return;
    document.documentElement.lang = lang;
    document.title = t(document.title);
    walk(document.body);
    new MutationObserver((muts) => {
      for (const m of muts) {
        if (m.type === "childList") m.addedNodes.forEach((n) => { if (n.nodeType === 3 ? !skip(n.parentElement) : true) walk(n); });
        else if (m.type === "characterData") {
          if (mine.get(m.target) === m.target.data) continue;
          done.delete(m.target);
          if (!skip(m.target.parentElement)) textNode(m.target);
        }
        else if (m.type === "attributes" && !skip(m.target)) attrs(m.target);
      }
    }).observe(document.body, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ATTRS });
  }

  // ce texte (ou ce bout de HTML simple) a-t-il une traduction ?
  function has(html) {
    if (!dict) return true;
    const d = document.createElement("div");
    d.innerHTML = html;
    const k = richKey(d);
    return k !== null && (Object.prototype.hasOwnProperty.call(dict, norm(k)) || lookup(k) !== null);
  }
  // « 1er janvier 2027 » -> date dans la langue choisie
  const MOIS = ["janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août", "septembre", "octobre", "novembre", "décembre"];
  function date(fr) {
    if (!dict) return fr;
    const m = /^(\d{1,2})(?:er)?\s+([a-zéû]+)\s+(\d{4})$/i.exec(String(fr).trim());
    if (!m || MOIS.indexOf(m[2].toLowerCase()) < 0) return fr;
    const d = new Date(+m[3], MOIS.indexOf(m[2].toLowerCase()), +m[1]);
    try { return d.toLocaleDateString(locale, { day: "numeric", month: "long", year: "numeric" }); } catch (e) { return fr; }
  }

  return { lang, locale, langs: LANGS, t, start, walk, missing, has, date, isFr: lang === "fr" };
})();
window.I18N = I18N;
window.t = I18N.t;
I18N.start();
