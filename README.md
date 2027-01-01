<p align="center"><img src="assets/icon.png" width="96" alt=""></p>

<h1 align="center">Lumix Studio</h1>

<p align="center">
  <b>Le logiciel Windows pour piloter ta Panasonic Lumix, retoucher tes photos et empiler tes mises au point.</b><br>
  Pensé pour la Lumix S5 / S5D · gratuit · non officiel
</p>

<p align="center">
  <img src="https://img.shields.io/badge/version-3.7.0-e8b931" alt="version 3.7.0">
  <img src="https://img.shields.io/badge/Windows-10%20%7C%2011-3d9bff" alt="Windows 10 et 11">
  <img src="https://img.shields.io/badge/langue-fran%C3%A7ais-4fd16b" alt="français">
</p>

![Lumix Studio : contrôle de la caméra avec le retour vidéo et une LUT](docs/controle.png)

## Installer en 3 étapes

1. Ouvre **[Releases](../../releases/latest)** et télécharge **`LumixStudio_Setup.exe`** (dans « Assets », en bas de la version).
2. Double-clique dessus. Si Windows affiche « Windows a protégé votre ordinateur » : **Informations complémentaires** → **Exécuter quand même** (le logiciel n'est pas signé, c'est normal).
3. Clique sur **Installer**, puis **Ouvrir Lumix Studio**. Une visite guidée te montre où se trouve chaque chose.

Pas besoin d'être administrateur. Pour mettre à jour, lance simplement le nouveau `LumixStudio_Setup.exe` : tes presets, LUT, appareils et paramètres sont conservés. Désinstallation : *Paramètres Windows → Applications → Lumix Studio*.
Sans installation : télécharge `LumixStudio_portable.zip`, décompresse-le et lance `LumixStudio.exe`.

## Aperçu

| | |
|:---:|:---:|
| ![Mes appareils](docs/connexion.png) | ![Éditeur de LUT](docs/lut.png) |
| **Connexion et Mes appareils** : chaque caméra mémorisée, avec sa dernière connexion | **LUT** : crée tes looks sur une image V-Log neutre |
| ![Éditeur photo](docs/editeur.png) | ![TimFocus](docs/timfocus.png) |
| **Éditeur photo** : outils, filtres, correction, export | **TimFocus** : une photo nette de près comme de loin |
| ![Photos](docs/photos.png) | ![Paramètres](docs/parametres.png) |
| **Photos** : la carte SD en Wi-Fi ou dans un lecteur | **Paramètres** : démarrage, apparence, fichiers, performances |

## Fonctions

### 📷 Caméra
- **Mes appareils** : chaque caméra connectée est mémorisée avec son nom, son modèle, sa date de dernière connexion, tes notes et son look du direct. Reconnexion en un clic, ou automatique au lancement.
- **Contrôle** : retour vidéo en direct avec LUT, avant / après, histogramme, zébra et grille des tiers ; boutons Photo et REC.
- **Réglages caméra** : ISO, vitesse, ouverture, balance des blancs, mise au point… à la molette de la souris.
- **Presets** : garde tes réglages préférés (avec leur LUT) et rappelle-les en un clic.

### 🖼 Photos
- **Galerie** de la carte SD, en Wi-Fi ou par lecteur de carte / USB : sélection multiple, visionneuse avec zoom, copie sur le PC.
- **Éditeur photo** (dans l'esprit de Snapseed) : réglages avec bouton Auto, courbes, balance des blancs, couleurs par teinte, **recadrage et redressement automatiques**, perspective, agrandir, sélectif, pinceau, **correction** (efface un objet ou une personne), effet de focus, vignettage, portrait, texte, cadres, looks et LUT `.cube`, double exposition, et des filtres combinables (HDR, film, noir et blanc, drama, vintage…).
- **TimFocus** : empilement de mise au point avec alignement automatique, trois méthodes de fusion, **protection anti-fantômes** (vagues, nuages, personnes qui bougent) et choix du nombre de cœurs du processeur.
- **Enregistrer / Enregistrer sous…** en JPEG, PNG, WebP, HEIF, TIFF ou PDF, en gardant l'appareil, les réglages, la date et le GPS (ou en les retirant).

### 🎨 Outils
- **LUT** : éditeur de looks pour le V-Log (image d'exemple neutre encodée en V-Log : scène, mire de couleurs et gamme de gris), import `.cube`, export `.cube` et `.vlt`.
- **Carte SD** : copie des LUT sur la carte, prêtes à charger dans la caméra.

### ⚙ Logiciel
- **Paramètres** : lancement avec Windows, page d'ouverture, reconnexion automatique, thèmes clair / sombre / OLED, couleur d'accent, taille du texte, barre compacte, dossier des photos, formats par défaut, performances, sons et notifications, **sauvegarde et restauration** de tous tes réglages.
- **Aide** : visite guidée, guide complet avec recherche (touche F1), conseils sur chaque page, raccourcis clavier et dépannage.
- **Nouveautés** affichées après chaque mise à jour.

Tout se calcule sur ton PC (processeur et carte graphique), sans Internet ni IA en ligne.

## Connecter la caméra

1. Sur le téléphone : coupe le Bluetooth et ferme Lumix Sync.
2. Sur la caméra : *Wi-Fi* → *Fonction Wi-Fi* → *Nouvelle connexion* → **Prise de vue et affichage à distance**.
3. Sur le PC : connecte-toi au réseau Wi-Fi affiché par la caméra.
4. Dans Lumix Studio : *Connexion* → **Rechercher la caméra** → **Connecter**, et accepte la demande sur la caméra.

La caméra apparaît ensuite dans **Mes appareils**. Si Windows le demande, autorise Lumix Studio dans le pare-feu pour les réseaux privés (nécessaire au retour vidéo).

## Compatibilité

| Fonction | Panasonic Lumix | Autres marques |
|---|---|---|
| Connexion, Contrôle, Réglages caméra, Presets, direct | ✅ Wi-Fi | ❌ |
| Photos — carte en Wi-Fi | ✅ | ❌ |
| Photos — carte SD ou dossier | ✅ JPEG, RAW .RW2, vidéos | ✅ JPEG, vidéos |
| Éditeur photo, TimFocus | ✅ | ✅ JPEG, PNG, WebP… |
| LUT `.vlt` et copie sur la carte | ✅ | ❌ |

Chaque marque a son propre protocole de pilotage : Lumix Studio parle celui de Panasonic. Les autres Lumix récentes avec Wi-Fi devraient fonctionner en grande partie ; « Détecter les réglages » montre ce que ton modèle accepte.

## Versions

Chaque mise à jour porte un numéro `X.Y.Z` : **Y** augmente avec de nouvelles fonctions, **Z** pour les corrections. Le détail est dans **[CHANGELOG.md](CHANGELOG.md)** et dans les [Releases](../../releases).

## Pour les développeurs

<details>
<summary>Lancer depuis le code source, construire l'installateur, publier une version</summary>

**Depuis le code source** (Python 3.8 ou plus récent, aucune bibliothèque obligatoire) :

```
python lumix_studio.py            # dans le navigateur
python lumix_studio.py --demo     # avec une caméra simulée
python lumix_studio.py --window   # dans sa propre fenêtre (pip install pywebview)
```

`pip install pillow pillow-heif` ajoute l'export HEIF. Sous Windows, `Lancer.bat` et `Lancer_demo.bat` font la même chose en double-clic.

**Construire l'installateur sur ton PC** : double-clique sur `Construire.pyw` (Python 3.12 conseillé). Une fenêtre affiche la progression et le temps restant ; à la fin, « Installer maintenant ». Les outils vont dans le dossier `build`, ton Python n'est pas modifié.

**Publier une version** : change `VERSION` dans `lumix_studio.py`, ajoute les nouveautés dans `CHANGELOG.md`, puis crée la release `vX.Y.Z` sur GitHub. Le workflow `.github/workflows/build-windows.yml` construit `LumixStudio_Setup.exe` et `LumixStudio_portable.zip` et les joint à la release.

**Données** : presets, LUT, appareils et paramètres dans `%APPDATA%\Lumix Studio` ; photos dans `Images\Lumix Studio` (modifiable dans Paramètres). L'image d'exemple des LUT se régénère avec `python outils/mire_vlog.py`.
</details>

## Avertissement

Projet personnel, non affilié à Panasonic. LUMIX est une marque de Panasonic. Le pilotage Wi-Fi repose sur des commandes non documentées publiquement : utilisation à tes risques.
