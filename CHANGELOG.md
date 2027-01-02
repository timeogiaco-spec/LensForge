# Nouveautés de LensForge

Numéro de version : `X.Y.Z`. **Y** augmente à chaque ajout de fonctions, **Z** pour les petites corrections, **X** pour les grands changements.

## 4.2.0 — 2 janvier 2027
- **Pilotage d'autres marques (expérimental)** : LensForge parle maintenant la CCAPI de **Canon**, la Camera Remote API des **Sony** 2013-2017, OI.Share des **OM System / Olympus**, Image Sync des **Ricoh / Pentax** et Open GoPro des **GoPro**. Choisis ton appareil, puis Connexion → Rechercher.
- Selon l'appareil : direct en Wi-Fi, photo, REC, intervallomètre, **réglages** (ouverture, vitesse, ISO… pour Canon et Sony) et série LensFocus prise par LensForge (Canon). Ces pilotes suivent la documentation des protocoles mais n'ont pas encore été essayés sur de vrais appareils : dis ce qui marche ou pas.
- La page **Contrôle** s'adapte à l'appareil : sans pilotage Wi-Fi, elle propose directement le direct par USB ou HDMI. Réglages caméra, Presets et Carte SD restent réservés aux Lumix.
- Le bouton **REC** se met à jour tout de suite sur les Lumix.

## 4.1.0 — 2 janvier 2027
- **Direct pour tous les appareils** : nouvelle source « USB ou carte de capture HDMI » dans Contrôle. N'importe quel appareil en mode webcam USB, ou par sa sortie HDMI avec une carte de capture, s'affiche avec très peu de délai, en haute définition, avec les LUT et les aides.
- **Outils de moniteur** : focus peaking (couleur et sensibilité réglables), fausses couleurs pour l'exposition, noir et blanc, guides de cadrage (2.39:1, 1.85:1, 16:9, 1:1, 4:5, 9:16), zone de sécurité et plein écran (double-clic sur l'image).
- **Éditeur de LUT bien plus complet** : profils d'entrée de toutes les marques (V-Log, S-Log3, Canon Log 3, N-Log, F-Log, F-Log2, image normale), roues de couleur ombres / tons moyens / hautes lumières, courbes (globale, rouge, vert, bleu), couleurs par teinte, virage partiel, mélangeur de canaux, ombres et hautes lumières, vibrance, intensité du look et nouveaux modèles.
- **Série LensFocus pilotée** : LensForge prend lui-même la série en Wi-Fi (une photo, la mise au point avance, une photo…) puis la met dans la pile.
- **Intervallomètre** dans Contrôle (une photo toutes les X secondes) et **time-lapse** : les photos sélectionnées deviennent une vidéo MP4 ou WebM (12 à 60 images/s, jusqu'à la 4K, fondu possible).
- **HDR et panorama** dans Photos : fusion d'une série en bracketing (rendu naturel, petits décalages corrigés) et assemblage de photos qui se recouvrent, puis ouverture dans l'éditeur.
- **Retouche par lot** : une LUT et des réglages appliqués à toutes les photos sélectionnées, enregistrées à part (originaux intacts).
- **Import automatique** : en branchant une carte SD, LensForge propose de copier seulement les fichiers jamais importés.
- **Compatibilité** : chaque fiche d'appareil indique maintenant si le direct marche par USB (webcam, avec ou sans logiciel de la marque) et par HDMI.

## 4.0.3 — 2 janvier 2027
- **Correction de la mise à jour automatique** : « Mettre à jour » s'arrêtait sur « Le dossier … est utilisé ». L'installateur lancé par LensForge héritait de son dossier et ne pouvait donc pas le remplacer. Il en sort maintenant tout de suite, et si le dossier reste bloqué (fenêtre de l'explorateur ouverte dessus…), il remplace les fichiers un par un au lieu d'abandonner.

## 4.0.2 — 2 janvier 2027
- L'ancien nom n'apparaît plus : page À propos, LISEZMOI, README. Le programme principal s'appelle maintenant `lensforge.py` (au lieu de `lumix_studio.py`).

## 4.0.1 — 2 janvier 2027
- **LensFocus** : une photo de la pile qui ne se superpose pas aux autres (recalage raté, appareil qui a bougé, vague) ne peut plus coller des morceaux d'ailleurs dans l'image, comme des taches de mer dans le sable. Chaque photo est comparée aux autres, et elle est écartée là où elle ne leur ressemble pas.
- **LensFocus** : les recalages avec un saut de position anormal sont détectés et refaits.
- Le README ne mentionne plus l'ancien nom.

## 4.0.0 — 1er janvier 2027
- **LensForge parle six langues** : français, English, Deutsch, Italiano, Español et Português. La langue se choisit à l'installation et dans Paramètres → Apparence (par défaut, celle de Windows).
- **Connexion plus simple** : chaque caméra trouvée a son bouton « Connecter », et LensForge se connecte tout seul quand il n'en trouve qu'une.
- L'état en haut de la fenêtre est toujours juste (« Connectée », « Direct sans connexion »…) et un clic dessus ouvre la page Connexion.
- **Direct plus fluide** : les images sont décodées en arrière-plan et affichées au rythme de l'écran, sans les saccades de chaque seconde.
- LensForge demande à la caméra la meilleure qualité possible en Wi-Fi (640 × 360) et passe tout seul en 320 × 184 si le Wi-Fi faiblit. Le menu « Qualité du direct » est plus clair : Automatique, Haute ou Légère.
- **Mises à jour en un clic** : LensForge te prévient quand une nouvelle version sort (message et petit son), puis la télécharge et l'installe tout seul. Réglable dans Paramètres → Démarrage et connexion.
- **Petits sons** : caméra trouvée ou connectée, nouvelle version disponible, fin d'un calcul LensFocus. Chacun se coupe dans Paramètres → Sons et confort.
- **TimFocus devient LensFocus**.
- **Correction** : lancer l'installateur pendant que LensForge était ouvert pouvait donner un écran noir. L'installateur ferme maintenant l'ancienne version proprement, et la fenêtre se recharge toute seule si l'affichage tarde.
- Ouvrir LensForge alors qu'il est déjà ouvert affiche la fenêtre existante au lieu d'en lancer une deuxième.
- Fautes corrigées, par exemple « Trouvée sur le réseau ».

## 3.9.1 — 1er janvier 2027
- Accents corrigés dans les messages : « trouvée sur le réseau », « Wi-Fi de la caméra », « Qualité vidéo », « pas de réponse », « aperçu indisponible »…

## 3.9.0 — 1er janvier 2027
- **Lumix Studio devient LensForge**, avec son nouveau logo (icône du programme, barre latérale, installateur).
- Nouvelle couleur d'accent orange, assortie au logo (les autres couleurs restent au choix dans Paramètres → Apparence).
- **Mise à jour automatique depuis Lumix Studio** : l'installateur remplace l'ancienne version (fichiers, raccourcis, démarrage avec Windows) et LensForge reprend tous tes réglages, presets, LUT et appareils.
- Tes photos déjà enregistrées dans « Images\Lumix Studio » restent au même endroit.

## 3.8.1 — 1er janvier 2027
- **Correction** : choisir une marque en bas de la liste (Nikon, Fujifilm, Leica…) fermait la fenêtre au lieu d'ouvrir la liste des modèles.
- La liste des modèles tient toujours dans la fenêtre (elle s'ouvre vers le haut s'il manque de place) et ne fait plus défiler la page.
- Recherche plus souple : « nikon z6 », « z6ii », « z 6 ii » ou « a7 iv » trouvent le bon modèle.
- Textes plus clairs : « Pas encore géré » (Lumix Studio doit encore apprendre à piloter cette marque, rien à faire de ton côté) et « Appli de la marque seulement ».

## 3.8.0 — 1er janvier 2027
- **Choisis ton appareil photo** : un menu par marque, puis par modèle, avec recherche. Il apparaît au premier lancement, et reste disponible dans Connexion et dans Paramètres → Mon appareil photo.
- **Fiche de compatibilité** pour chaque modèle : ce qui marche fonction par fonction (pilotage, direct, photos en Wi-Fi, éditeur, TimFocus, LUT).
- **Recensement des appareils Wi-Fi** : plus de 200 modèles de 14 marques (Panasonic, Sony, Canon, Nikon, Fujifilm, OM System, Ricoh/Pentax, Leica, GoPro, DJI…), avec la façon dont chacun se pilote.
- **Le logiciel s'adapte** : avec un appareil qui ne peut pas être piloté, les pages Contrôle, Réglages, Presets et Carte SD sont signalées, et Lumix Studio s'ouvre sur Photos.
- Ta Lumix est **reconnue toute seule** à la connexion (ex. DC-S5D → LUMIX S5D).
- Dans À propos : « Ton appareil est-il compatible ? » pour vérifier n'importe quel modèle.
- Option « Demander l'appareil à chaque lancement ».

## 3.7.0 — 1er janvier 2027
- Nouvelle page **Paramètres** : démarrage et connexion, apparence, dossiers et fichiers, performances, sons, sauvegarde de tous tes réglages.
- **Mes appareils** : chaque caméra connectée est mémorisée avec son nom, son modèle, sa date de dernière connexion, tes notes et son look du direct. Un clic pour s'y reconnecter.
- **Aide** : visite guidée au premier lancement (relançable à tout moment) et page Aide complète avec recherche, raccourcis clavier et dépannage.
- Fenêtre **Quoi de neuf** après chaque mise à jour.
- Nouvelle **image d'exemple de l'éditeur de LUT** : scène neutre et mire de couleurs, encodées en V-Log comme une vraie vidéo de la caméra.
- Navigation rangée par catégories ; « Réglages » devient « Réglages caméra ».

## 3.6 — 29 novembre 2026
- Vrai **installateur** Windows (LumixStudio_Setup.exe) : barre de progression, raccourcis, lancement au démarrage, désinstallation.
- Construction de l'installateur dans une fenêtre, sans ligne de commande.
- Claude Focus devient **TimFocus**.
- **Enregistrer** et **Enregistrer sous…** (explorateur Windows) dans TimFocus et l'éditeur photo.

## 3.5 — 29 novembre 2026
- TimFocus : **protection anti-fantômes** (vagues, nuages, personnes qui bougent) et alerte quand les photos sont prises à main levée.

## 3.4 — 28 novembre 2026
- **Éditeur photo** complet : réglages, courbes, recadrage et redressement automatiques, correction (effacer un objet), filtres, texte, cadres.
- Export JPEG, PNG, WebP, HEIF, TIFF et PDF avec les infos de l'appareil.
- Choix du nombre de cœurs du processeur pour TimFocus.

## 3.3 — novembre 2026
- Empilement sur plusieurs cœurs, page À propos et compatibilité, version .exe et publication sur GitHub.
