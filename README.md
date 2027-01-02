<p align="center"><img src="assets/icon.png" width="120" alt="Logo LensForge"></p>

<h1 align="center">LensForge</h1>

<p align="center">
  <b>Le logiciel Windows pour trier, retoucher et empiler tes photos, quel que soit ton appareil, et piloter ton appareil en Wi-Fi (Lumix, et en expérimental Canon, Sony, OM System, Ricoh / Pentax, GoPro).</b><br>
  Plus de 200 appareils photo recensés · gratuit · non officiel<br>
</p>

<p align="center">
  <img src="https://img.shields.io/badge/version-4.2.0-ff7a0a" alt="version 4.2.0">
  <img src="https://img.shields.io/badge/Windows-10%20%7C%2011-3d9bff" alt="Windows 10 et 11">
  <img src="https://img.shields.io/badge/langues-FR%20%C2%B7%20EN%20%C2%B7%20DE%20%C2%B7%20IT%20%C2%B7%20ES%20%C2%B7%20PT-4fd16b" alt="français, anglais, allemand, italien, espagnol, portugais">
</p>

![LensForge : contrôle de la caméra avec le retour vidéo et une LUT](docs/controle.png)

## Installer en 3 étapes

1. Ouvre **[Releases](../../releases/latest)** et télécharge **`LensForge_Setup.exe`** (dans « Assets », en bas de la version).
2. Double-clique dessus. Si Windows affiche « Windows a protégé votre ordinateur » : **Informations complémentaires** → **Exécuter quand même** (le logiciel n'est pas signé, c'est normal).
3. Clique sur **Installer**, puis **Ouvrir LensForge**. Une visite guidée te montre où se trouve chaque chose.

Pas besoin d'être administrateur. La langue (français, English, Deutsch, Italiano, Español, Português) se choisit dans l'installateur.

**Mises à jour** : LensForge te prévient tout seul quand une nouvelle version sort ; « Mettre à jour » la télécharge et l'installe en un clic. Tu peux aussi lancer le nouveau `LensForge_Setup.exe` à la main. Tes presets, LUT, appareils et paramètres sont conservés. Désinstallation : *Paramètres Windows → Applications → LensForge*.
Sans installation : télécharge `LensForge_portable.zip`, décompresse-le et lance `LensForge.exe`.

## Aperçu

| | |
|:---:|:---:|
| ![Mes appareils](docs/connexion.png) | ![Éditeur de LUT](docs/lut.png) |
| **Connexion et Mes appareils** : chaque caméra mémorisée, avec sa dernière connexion | **LUT** : crée tes looks sur une image V-Log neutre |
| ![Éditeur photo](docs/editeur.png) | ![LensFocus](docs/lensfocus.png) |
| **Éditeur photo** : outils, filtres, correction, export | **LensFocus** : une photo nette de près comme de loin |
| ![Photos](docs/photos.png) | ![Paramètres](docs/parametres.png) |
| **Photos** : la carte SD en Wi-Fi ou dans un lecteur | **Paramètres** : démarrage, apparence, fichiers, performances |
| ![Choix de la marque](docs/appareil-marques.png) | ![Fiche de compatibilité](docs/appareil.png) |
| **Mon appareil photo** : la marque, puis le modèle | **Compatibilité** : ce qui marche, fonction par fonction |

## Fonctions

### 📷 Caméra
- **Connexion** : « Rechercher la caméra », puis un bouton **Connecter** par caméra trouvée (connexion automatique s'il n'y en a qu'une), avec un petit son.
- **Mes appareils** : chaque caméra connectée est mémorisée avec son nom, son modèle, sa date de dernière connexion, tes notes et son look du direct. Reconnexion en un clic, ou automatique au lancement.
- **Contrôle** : retour vidéo en direct fluide en 640 × 360 (le maximum des Lumix en Wi-Fi), avec passage automatique en 320 × 184 si le Wi-Fi faiblit, LUT, avant / après, histogramme, zébra et grille des tiers ; boutons Photo et REC.
- **Direct par USB ou HDMI, pour tous les appareils** : un appareil en mode webcam USB, ou sa sortie HDMI avec une carte de capture, s'affiche en haute définition avec très peu de délai, avec les LUT et les aides.
- **Outils de moniteur** : focus peaking, fausses couleurs, noir et blanc, guides de cadrage (2.39:1, 1.85:1, 16:9, 1:1, 4:5, 9:16), zone de sécurité et plein écran.
- **Intervallomètre** : une photo toutes les X secondes, pour les time-lapses.
- **Autres marques (expérimental)** : Canon, Sony (2013-2017), OM System / Olympus, Ricoh / Pentax et GoPro se pilotent aussi en Wi-Fi : photo, et selon l'appareil direct, vidéo et réglages.
- **Réglages caméra** : ISO, vitesse, ouverture, balance des blancs, mise au point… à la molette de la souris.
- **Presets** : garde tes réglages préférés (avec leur LUT) et rappelle-les en un clic.

### 🖼 Photos
- **Galerie** de la carte SD, en Wi-Fi ou par lecteur de carte / USB : sélection multiple, visionneuse avec zoom, copie sur le PC.
- **Éditeur photo** (dans l'esprit de Snapseed) : réglages avec bouton Auto, courbes, balance des blancs, couleurs par teinte, **recadrage et redressement automatiques**, perspective, agrandir, sélectif, pinceau, **correction** (efface un objet ou une personne), effet de focus, vignettage, portrait, texte, cadres, looks et LUT `.cube`, double exposition, et des filtres combinables (HDR, film, noir et blanc, drama, vintage…).
- **LensFocus** : empilement de mise au point avec alignement automatique, trois méthodes de fusion, **protection anti-fantômes** (vagues, nuages, personnes qui bougent) et choix du nombre de cœurs du processeur. La série peut être **prise par LensForge** sur une Lumix en Wi-Fi.
- **HDR** (fusion d'une série en bracketing), **panorama** (assemblage de photos qui se recouvrent), **time-lapse** (vidéo MP4 ou WebM à partir des photos) et **retouche par lot** (une LUT et des réglages sur toutes les photos sélectionnées).
- **Import automatique** : en branchant une carte SD, LensForge propose de copier seulement les fichiers jamais importés.
- **Enregistrer / Enregistrer sous…** en JPEG, PNG, WebP, HEIF, TIFF ou PDF, en gardant l'appareil, les réglages, la date et le GPS (ou en les retirant).

### 🎨 Outils
- **LUT** : éditeur de looks complet (profils d'entrée V-Log, S-Log3, Canon Log 3, N-Log, F-Log, F-Log2 ou image normale ; roues de couleur, courbes, couleurs par teinte, virage partiel, mélangeur de canaux, intensité), import `.cube`, export `.cube` et `.vlt`.
- **Carte SD** : copie des LUT sur la carte, prêtes à charger dans la caméra.

### ⚙ Logiciel
- **Mon appareil photo** : choisis ta marque puis ton modèle (plus de 200 appareils Wi-Fi recensés) ; une fiche montre ce qui marche fonction par fonction, et le logiciel s'adapte. Une Lumix connectée est reconnue toute seule.
- **Six langues** : français, English, Deutsch, Italiano, Español, Português (au choix dans l'installateur et dans Paramètres → Apparence).
- **Mises à jour en un clic**, avec un message et un petit son quand une nouvelle version sort.
- **Paramètres** : lancement avec Windows, page d'ouverture, reconnexion automatique, thèmes clair / sombre / OLED, couleur d'accent, taille du texte, barre compacte, dossier des photos, formats par défaut, performances, sons (caméra trouvée, nouvelle version, fin de calcul) et notifications, **sauvegarde et restauration** de tous tes réglages.
- **Aide** : visite guidée, guide complet avec recherche (touche F1), conseils sur chaque page, raccourcis clavier et dépannage.
- **Nouveautés** affichées après chaque mise à jour.

Tout se calcule sur ton PC (processeur et carte graphique), sans IA en ligne. Internet ne sert qu'à vérifier s'il existe une nouvelle version (désactivable dans Paramètres).

## Sur téléphone : LensForge Mobile

Le direct de ta Lumix sur **iPhone** et **Android**, en Wi-Fi, avec les looks, le zébra, le peaking, les fausses couleurs, la photo, le REC et les réglages. Télécharge-la dans les [Releases « LensForge Mobile »](../../releases?q=mobile) : `LensForge-Mobile.apk` pour Android, `LensForge-Mobile-iOS.ipa` pour iPhone (à installer avec Sideloadly ou AltStore). Détails dans [mobile/README.md](mobile/README.md).

## Connecter la caméra

1. Sur le téléphone : coupe le Bluetooth et ferme Lumix Sync.
2. Sur la caméra : *Wi-Fi* → *Fonction Wi-Fi* → *Nouvelle connexion* → **Prise de vue et affichage à distance**.
3. Sur le PC : connecte-toi au réseau Wi-Fi affiché par la caméra.
4. Dans LensForge : *Connexion* → **Rechercher la caméra** → **Connecter**, et accepte la demande sur la caméra.

La caméra apparaît ensuite dans **Mes appareils**. Si Windows le demande, autorise LensForge dans le pare-feu pour les réseaux privés (nécessaire au retour vidéo).

## Compatibilité

Choisis ton appareil dans LensForge (**Connexion → Mon appareil**, ou **Paramètres → Mon appareil photo**) : une fiche indique ce qui marche avec ton modèle.

| Marque | Pilotage par LensForge | Comment l'appareil se pilote |
|---|---|---|
| **Panasonic Lumix** (S5, S5D, S5 II, S1, GH5, GH6, GH7, G9, G9 II, GX, LX100, TZ…) | ✅ Oui (S5D et S5 testées) | Protocole Wi-Fi des applis Image App et LUMIX Sync |
| Lumix les plus récentes (S9, S1 II, S1R II) | ⚠️ À vérifier | La connexion a peut-être changé |
| **Canon** (EOS R, M, reflex récents, PowerShot) | 🧪 Expérimental : direct, photo, vidéo, réglages, série LensFocus | CCAPI officielle, à activer une fois sur l'appareil |
| **Sony** 2013-2017 (α7 / α7 II / α7S II / α7R II, α6000 à α6500, RX100 III à V…) | 🧪 Expérimental : direct, photo, vidéo, réglages | Camera Remote API |
| **Sony** récents (α7 IV, α7S III, α1, FX, ZV…) | ⏳ Pas encore géré (direct par USB possible) | Camera Remote SDK officiel |
| **OM System / Olympus** | 🧪 Expérimental : direct, photo | OI.Share |
| **Ricoh / Pentax** (GR, K-1, K-3 III, KP, KF, K-70) | 🧪 Expérimental : direct, photo | Image Sync |
| **GoPro** (HERO9 à HERO13) | 🧪 Expérimental : photo, vidéo (direct par USB) | Open GoPro |
| **Nikon, Fujifilm, Leica, Hasselblad, DJI, Insta360** | ❌ Non | Seulement par l'appli du fabricant |

Quel que soit l'appareil, ces fonctions marchent :

| Fonction | Panasonic Lumix | Autres marques |
|---|---|---|
| Connexion, Contrôle (direct, photo, vidéo) | ✅ Wi-Fi | voir ci-dessus |
| Réglages caméra (molettes), Presets, Carte SD | ✅ | ❌ (Canon et Sony : réglages dans Contrôle) |
| Direct par USB (mode webcam) ou HDMI (carte de capture) | ✅ | ✅ selon le modèle (voir la fiche) |
| Photos — carte en Wi-Fi | ✅ | ❌ |
| Photos — carte SD ou dossier | ✅ JPEG, RAW .RW2, vidéos | ✅ JPEG, vidéos |
| Éditeur photo, LensFocus, HDR, panorama, time-lapse, lot, LUT `.cube` | ✅ | ✅ JPEG, PNG, WebP… |
| LUT `.vlt` dans la caméra | ✅ | ❌ |

Chaque marque a son propre protocole de pilotage. « Expérimental » veut dire que LensForge le parle depuis la version 4.2, d'après sa documentation, mais qu'il n'a pas encore été essayé sur un vrai appareil : si tu en as un, dis ce qui marche. « Pas encore géré » veut dire que le langage est connu mais pas encore dans LensForge (rien à faire de ton côté).

## Versions

Chaque mise à jour porte un numéro `X.Y.Z` : **Y** augmente avec de nouvelles fonctions, **Z** pour les corrections. Le détail est dans **[CHANGELOG.md](CHANGELOG.md)** et dans les [Releases](../../releases).

## Pour les développeurs

<details>
<summary>Lancer depuis le code source, construire l'installateur, publier une version</summary>

**Depuis le code source** (Python 3.8 ou plus récent, aucune bibliothèque obligatoire) :

```
python lensforge.py            # dans le navigateur
python lensforge.py --demo     # avec une caméra simulée
python lensforge.py --window   # dans sa propre fenêtre (pip install pywebview)
```

`pip install pillow pillow-heif` ajoute l'export HEIF. Sous Windows, `Lancer.bat` et `Lancer_demo.bat` font la même chose en double-clic.

**Construire l'installateur sur ton PC** : double-clique sur `Construire.pyw` (Python 3.12 conseillé). Une fenêtre affiche la progression et le temps restant ; à la fin, « Installer maintenant ». Les outils vont dans le dossier `build`, ton Python n'est pas modifié.

**Publier une version** : change `VERSION` dans `lensforge.py`, ajoute les nouveautés dans `CHANGELOG.md`, puis envoie sur `main`. Le workflow `.github/workflows/build-windows.yml` voit la nouvelle version, construit `LensForge_Setup.exe` et `LensForge_portable.zip` et crée la release `vX.Y.Z` tout seul.

**Autres marques** : les pilotes Canon, Sony, OM System, Ricoh / Pentax et GoPro sont dans `autres_marques.py` ; `fake_autres.py` simule ces appareils (mode démo : choisis la marque dans Paramètres → Mon appareil photo).

**Données** : presets, LUT, appareils et paramètres dans `%APPDATA%\LensForge` ; photos dans `Images\LensForge` (modifiable dans Paramètres). L'image d'exemple des LUT se régénère avec `python outils/mire_vlog.py`.

**Traductions** : le logiciel est écrit en français ; `web/i18n/<langue>.json` associe chaque texte français à sa traduction. Ces fichiers sont générés par `python outils/i18n_fusion.py` à partir de `outils/i18n/` (liste de référence `liste_ref.json`, lots `pNN.json`, ajouts `extra.json`). Pour vérifier une langue : ouvre l'interface avec `?i18ncheck` et regarde `I18N.missing` dans la console.
</details>

## Avertissement

Projet personnel, non affilié à Panasonic. LUMIX est une marque de Panasonic. Le pilotage Wi-Fi repose sur des commandes non documentées publiquement : utilisation à tes risques.
