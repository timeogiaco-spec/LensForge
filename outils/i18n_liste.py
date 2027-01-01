"""Liste finale des textes a traduire (outils/i18n_textes.json filtre + textes envoyes par le serveur)."""
import json
import os
import re

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PRODUCT = {'mark', 'black', 'mini', 'pro', 'monochrom', 'cinema', 'camera', 'pocket', 'action', 'lux', 'remote', 'sync', 'app',
           'connect', 'utility', 'tether', 'share', 'image', 'mobile', 'edge', 'creators', 'fotos', 'quik', 'mimo', 'phocus',
           'control', 'design', 'sdk', 'api', 'fp', 'fc', 'lab', 'box', 'cam', 'line'}
JUNK = re.compile(r'^#version|^#|^[\])}:;,]|\$\{|^seg |^btn |^inset |^left:|^translate\(|^image/|^application/|^/api|^\(prefers|'
                  r'^bold |^\{0\}\{1\}|^TITLE|^LUT_3D|^DOMAIN_M|^\{1\}\.vlt|^mode$|^type$|^value2?$|^__TITLE__$|^Segoe|^Arial|'
                  r'^Times|^Trebuchet|^Courier|^Comic|^Lucida|^Palatino|^swatch|^LensForge \{0\}$')
DROP = {'LensForge', 'LensFocus', 'LUT', 'V-Log', 'FPS', 'ISO', 'REC', '● REC', 'JPEG', 'PNG', 'WebP', 'HEIF', 'TIFF', 'PDF', 'Wi-Fi',
        'USB', 'OK', 'MONLOOK', 'Lumix Studio', '→ LensForge', 'RAW', 'RAW+JPG', 'Ctrl+S', 'Ctrl+Maj+S', 'LensFocus_{nom}_{n}img',
        'Teal & Orange', 'Cinelike D2', 'Cinelike V2', 'L.Monochrome', 'L.Monochrome D', 'RAW + Fine', 'RAW + Standard', 'DIN (A4)',
        'Panasonic Lumix', 'Look', 'Presets', 'Photos', 'Direct', 'Images\\LensForge', '{0} × {1} px', '{0} / {1} Mo', '({0} Mo)',
        '{0} images/s', 'Mo/s', 'ko/s'}
SERVER = [
    # installateur (setup_lensforge.py)
    "Fermeture de LensForge…", "Copie des fichiers…", "Création du désinstallateur…", "Mise en place…", "Création des raccourcis…",
    "Inscription dans Windows…", "Retrait de l'ancienne version Lumix Studio…", "Installation terminée", "Suppression des raccourcis…",
    "Suppression des fichiers…", "Suppression de tes réglages…", "Retrait de la liste des applications…", "Désinstallation terminée",
    "LensForge est ouvert et n'a pas pu être fermé. Ferme-le puis clique sur « Réessayer ».",
    "LensForge est ouvert. Ferme-le puis clique sur « Réessayer ».",
    "Pas assez de place sur le disque (il faut environ {0} Mo).",
    "Le dossier {0} est utilisé (LensForge ou une fenêtre de l'explorateur y est ouvert ?).",
    # serveur (lensforge.py, media.py)
    "Port UDP {0} indisponible : {1}", "Dossier introuvable : {0}", "LUT invalide ou sans fichier .vlt : {0}",
    "ce fichier n'est pas une sauvegarde LensForge", "La caméra ne partage pas sa carte en Wi-Fi (service DLNA introuvable).",
    "Lecture de la carte impossible : {0}", "HEIF indisponible sur ce PC (module pillow-heif absent).", "conversion impossible : {0}",
    "écriture impossible : {0}", "image incomplète", "Nom : 1 à 8 lettres/chiffres, sans accent", "Contenu de LUT invalide",
    "Adresse invalide", "Enregistrer sous", "Choisis la carte SD ou le dossier de photos", "Sauvegarde LensForge",
    "Qualité vidéo", "Qualité d'enregistrement", "Format vidéo", "Cadence variable", "Mode silencieux", "Qualité du direct",
    "C3-1 - Super ralenti 180 i/s", "C3-2 - Vidéo rapide", "Direct impossible : {0}", "Import impossible : {0}",
    "Impossible : {0}", "Erreur : {0}", "Enregistré : {0}", "Dossier : {0}", "LUT invalide : {0}", "LUT : {0}",
    "Correction impossible : {0}", "Agrandissement impossible : {0}", "Copie impossible : {0}", "Partage impossible : {0}",
    "Mise à jour impossible : {0}", "Le téléchargement a échoué : {0}", "Image illisible : {0}", "Refusés : {0}.",
    "Non réglables en Wi-Fi sur ta caméra : {0}", "Enregistré : {0} (« Enregistrer » met ce fichier à jour)",
    "« Enregistrer » range la photo dans : {0}", "{0} erreur(s) : {1}", "Prise le", "Réglages", "Objectif", "Appareil",
    "Fichier", "Dimensions", "Logiciel",
]


def build():
    d = json.load(open(os.path.join(ROOT, "outils", "i18n_textes.json"), encoding="utf-8"))
    keep = []
    for x in d:
        s, src = x["fr"], x["src"]
        if JUNK.search(s) or s in DROP:
            continue
        if src == ["web/cameras.js"] and " ou " not in s and s != "Caméras box":
            words = re.findall(r"[A-Za-zÀ-ÿ']+", s)
            if not [w for w in words if w.lower() not in PRODUCT and re.fullmatch(r"[a-zàâäéèêëîïôöùûüç']{3,}", w)]:
                continue
        keep.append(s)
    for s in SERVER:
        if s not in keep:
            keep.append(s)
    return keep


if __name__ == "__main__":
    k = build()
    json.dump(k, open(os.path.join(ROOT, "outils", "i18n_liste.json"), "w", encoding="utf-8"), ensure_ascii=False, indent=0)
    print(len(k), "textes")
