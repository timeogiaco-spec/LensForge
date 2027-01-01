# Lumix Studio

Logiciel Windows, libre et **non officiel**, pour piloter une **Panasonic Lumix** (pensé pour la S5 / S5D), gérer ses photos et faire de l'empilement de mise au point.

![Contrôle de la caméra](docs/controle.png)

## Fonctions

- **Mes appareils** : chaque caméra connectée est mémorisée (nom, modèle, dernière connexion, notes, look du direct) ; reconnexion en un clic ou automatique.
- **Contrôle** : retour vidéo en direct avec LUT, histogramme, zébra, grille ; ISO, vitesse, ouverture, balance des blancs, mise au point… à la molette de la souris ; boutons REC et Photo.
- **Presets** : autant de presets que tu veux, chacun lié à une LUT, appliqués en un clic.
- **LUT** : éditeur de looks pour le V-Log, import de fichiers `.cube`, conversion au format caméra `.vlt` et copie sur la carte SD.
- **Photos** : galerie de la carte SD (en Wi-Fi ou par USB / lecteur de carte), sélection multiple, visionneuse zoomable, copie sur le PC.
- **Éditeur photo** (inspiré de Snapseed) :
  - *Outils* : réglages (luminosité, contraste, saturation, ambiance, hautes lumières, ombres, chaleur… + bouton Auto), détails (structure, netteté, bruit), courbes, balance des blancs (auto / pipette), couleurs par teinte, recadrage (Libre, Original, Carré, DIN, 3:2, 4:3, 5:4, 16:9 + **recadrage auto** sur le sujet), rotation et **redressement automatique**, perspective, agrandir (remplissage intelligent), sélectif, pinceau, **correction** (efface un objet ou une personne), effet de focus, vignettage, portrait, texte (plusieurs polices), cadres, looks et LUT `.cube`, double exposition.
  - *Filtres* combinables : film, flou lumineux, halo, aberration chromatique, flou directionnel, Rétrolux, vintage, noir et blanc, **rendu HDR**, drama, noir, grunge.
  - *Export* : JPEG, PNG, WebP, HEIF, TIFF, PDF ; copie dans le presse-papiers ; garde l'appareil, l'objectif, les réglages, la date et la position GPS (ou les retire), et indique « Lumix Studio » comme logiciel.
  - Tout se calcule sur le PC (carte graphique), sans Internet ni IA en ligne.

![Éditeur photo](docs/editeur.png)

- **TimFocus** : empilement de mise au point (focus stacking) avec alignement automatique (échelle, rotation, décalage), trois méthodes de fusion, choix du nombre de cœurs du processeur et **protection anti-fantômes** : ce qui bouge entre les photos (vagues, nuages, personnes, ou décalage d'une prise à main levée) est pris dans une seule photo au lieu d'un patchwork.

![TimFocus](docs/timfocus.png)

- **Paramètres** : démarrage (lancement avec Windows, page d'ouverture, reconnexion automatique), apparence (thèmes, couleur, taille du texte, barre compacte), dossiers et formats par défaut, performances, sons et notifications, sauvegarde / restauration de tous les réglages.
- **Aide** : visite guidée au premier lancement, guide complet avec recherche (F1), conseils sur chaque page, fenêtre « Quoi de neuf » après chaque mise à jour.

## Compatibilité

| Fonction | Panasonic Lumix | Autres marques |
|---|---|---|
| Connexion, Contrôle, Réglages, Presets, direct | Oui (Wi-Fi) | Non |
| Photos — carte en Wi-Fi | Oui | Non |
| Photos — carte SD / dossier | Oui (JPEG, RAW .RW2, vidéos) | Oui (JPEG, vidéos) |
| Éditeur photo, TimFocus | Oui | Oui (JPEG, PNG, WebP…) |
| LUT `.vlt` et copie sur la carte | Oui | Non |

Chaque marque utilise son propre protocole de pilotage : Lumix Studio parle celui de Panasonic. Les autres Lumix récentes avec Wi-Fi devraient fonctionner en grande partie ; le bouton « Détecter les réglages » montre ce que le modèle accepte.

## Télécharger

Va dans **[Releases](../../releases)** et télécharge **`LumixStudio_Setup.exe`** : un vrai installateur (barre de progression, raccourcis Bureau et menu Démarrer, lancement au démarrage du PC en option, désinstallation depuis *Paramètres → Applications*). Aucun droit administrateur n'est nécessaire.

Sans installation : `LumixStudio_portable.zip`, à décompresser, puis double-clic sur `LumixStudio.exe`.

- Windows 10 ou 11 (la fenêtre utilise Microsoft Edge WebView2, déjà présent sur ces systèmes).
- Au premier lancement, Windows peut afficher « Windows a protégé votre ordinateur » (logiciel non signé) : *Informations complémentaires* → *Exécuter quand même*.
- Le pare-feu peut demander l'autorisation : accepte pour les réseaux privés (nécessaire pour le retour vidéo).
- Pour essayer sans caméra : lance `LumixStudio.exe --demo` (caméra simulée avec une série de photos d'exemple).

## Connecter la caméra

1. Sur le téléphone : coupe le Bluetooth et ferme Lumix Sync.
2. Sur la caméra : *Wi-Fi* → *Fonction Wi-Fi* → *Nouvelle connexion* → **Prise de vue et affichage à distance**.
3. Sur le PC : connecte-toi au réseau Wi-Fi affiché par la caméra.
4. Dans Lumix Studio : *Connexion* → **Rechercher la caméra** → **Connecter**.

## Depuis le code source

Python 3.8 ou plus récent, aucune bibliothèque obligatoire (`pip install pillow pillow-heif` ajoute l'export HEIF) :

```
python lumix_studio.py            # dans le navigateur
python lumix_studio.py --demo     # avec la caméra simulée
python lumix_studio.py --window   # dans sa propre fenêtre (pip install pywebview)
```

Sous Windows, `Lancer.bat` et `Lancer_demo.bat` font la même chose en double-clic.

## Construire l'installateur

- **Automatiquement sur GitHub** : crée un tag de version (`v3.7.0`…) ; le workflow `.github/workflows/build-windows.yml` construit `LumixStudio_Setup.exe` et `LumixStudio_portable.zip` et les ajoute à la release.
- **Sur ton PC** : double-clique sur `Construire.pyw` (ou `build_exe.bat`). Une fenêtre s'ouvre avec une barre de progression et le temps restant, sans fenêtre de commandes ; à la fin, le bouton « Installer maintenant » lance l'installateur. Python 3.12 conseillé (les outils sont installés dans le dossier `build`, ton Python n'est pas modifié).

Les données de l'exe (presets, LUT, réglages) sont dans `%APPDATA%\Lumix Studio`. Les photos copiées, retouchées ou empilées vont dans `Images\Lumix Studio`.

## Versions

Chaque mise à jour porte un numéro `X.Y.Z` (**Y** : nouvelles fonctions, **Z** : corrections) et est décrite dans [CHANGELOG.md](CHANGELOG.md). Pour publier une version : changer `VERSION` dans `lumix_studio.py`, ajouter ses nouveautés dans `CHANGELOG.md`, puis créer le tag `vX.Y.Z` ; GitHub construit l'installateur tout seul.

## Avertissement

Projet personnel, non affilié à Panasonic. LUMIX est une marque de Panasonic. Le pilotage Wi-Fi repose sur des commandes non documentées publiquement : utilisation à tes risques.
