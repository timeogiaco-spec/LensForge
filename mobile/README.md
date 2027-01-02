# LensForge Mobile

Le direct de ta **Panasonic Lumix** sur le téléphone (**iPhone** et **Android**), avec les looks et les aides de LensForge.

- Direct en Wi-Fi (640 × 360, le maximum des Lumix en Wi-Fi), environ 0,2 s de délai
- Looks (LUT) de LensForge et comparaison avant / après
- Zébra, focus peaking, fausses couleurs, noir et blanc, grille, guides de cadrage, plein écran
- Photo et REC à distance, batterie et carte
- Réglages : ISO, vitesse, ouverture, balance des blancs, exposition, style photo, mise au point
- Six langues

## Installer

Télécharge la dernière version dans les [Releases](https://github.com/timeogiaco-spec/LensForge/releases) (celles nommées « LensForge Mobile »).

- **Android** : `LensForge-Mobile.apk`, à ouvrir sur le téléphone.
- **iPhone** : `LensForge-Mobile-iOS.ipa`, non signée par Apple : installe-la depuis ton PC avec [Sideloadly](https://sideloadly.io) ou [AltStore](https://altstore.io) et ton identifiant Apple. Avec un compte gratuit, il faut la réinstaller tous les 7 jours.

## Utiliser

1. Caméra : **[Wi-Fi] → [Fonction Wi-Fi] → [Nouvelle connexion] → Prise de vue et affichage à distance**.
2. Téléphone : connecte-toi au Wi-Fi affiché par la caméra. Coupe le Bluetooth et ferme Lumix Sync.
3. LensForge Mobile : **Connexion → Rechercher la caméra**, accepte la demande sur la caméra.

Sur iPhone, accepte la demande d'accès au **réseau local** (sinon le direct ne peut pas arriver).

## Par câble ?

Les iPhone ne lisent ni les cartes de capture HDMI ni les appareils en mode webcam (Apple ne le permet que sur iPad USB-C). Sur iPhone, le direct passe donc par le Wi-Fi de la caméra. Sur PC, LensForge lit l'USB et le HDMI.

## Pour les développeurs

Application [Flutter](https://flutter.dev) : `lib/` (interface, protocole Lumix dans `lumix.dart`), `shaders/live.frag` (LUT et aides sur la carte graphique). Les projets Android et iOS sont créés à chaque construction par `tool/prepare.py` (qui copie aussi les traductions `web/i18n` de LensForge).

```bash
cd mobile
python3 tool/prepare.py android ios
flutter run
```

GitHub Actions (`.github/workflows/mobile.yml`) construit l'APK et l'IPA, et publie la release `mobile-vX.Y.Z` quand la version de `pubspec.yaml` change.
