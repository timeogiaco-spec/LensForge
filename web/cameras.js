// LensForge - catalogue des appareils photo et de leur compatibilité
// Recensement janvier 2027 : applis officielles des fabricants (LUMIX Sync / Image App, Camera Remote API et
// Camera Remote SDK de Sony, CCAPI de Canon, Open GoPro, NX Tether, XApp, OM Image Share, Image Sync, Leica FOTOS).
"use strict";

// status :
//   ok       compatible, testé avec LensForge
//   likely   même protocole Wi-Fi que les Lumix testées (Image App / LUMIX Sync) : devrait marcher, non testé
//   check    protocole Panasonic peut-être différent sur ce modèle : à essayer
//   exp      pilotage ajouté en 4.2 d'après la documentation du protocole (autres marques), pas encore essayé sur l'appareil
//   possible protocole ouvert ou officiel connu : pas encore géré par LensForge (code à ajouter)
//   no       pilotage seulement par l'appli du fabricant (protocole fermé), ou pas de Wi-Fi
const CAM_STATUS = {
  ok: { label: "Compatible", short: "Testé", cls: "ok", text: "LensForge pilote cet appareil en Wi-Fi : direct, réglages, photo, vidéo et lecture de la carte." },
  likely: { label: "Compatible", short: "Non testé", cls: "ok2", text: "Même protocole Wi-Fi que les Lumix testées (celui des applis Image App / LUMIX Sync). Le pilotage devrait fonctionner ; « Détecter les réglages » montre ce que ton modèle accepte." },
  check: { label: "À vérifier", short: "À essayer", cls: "warn", text: "Modèle récent : Panasonic a pu changer la façon de se connecter. Essaie « Rechercher » puis « Connecter » ; si ça ne marche pas, dis-le pour qu'on l'adapte." },
  exp: { label: "Expérimental", short: "Nouveau, non testé", cls: "exp", text: "LensForge pilote cet appareil en Wi-Fi depuis la version 4.2, d'après la documentation de son protocole : connexion, photo, et selon le modèle direct, vidéo et réglages. Il n'a pas encore pu être essayé sur un vrai appareil : si quelque chose ne marche pas, dis-le pour qu'on le corrige." },
  possible: { label: "Pas encore géré", short: "À ajouter au logiciel", cls: "soon", text: "LensForge ne sait pas encore piloter cet appareil. Tu n'as rien à faire de ton côté : c'est au logiciel d'apprendre le « langage » de pilotage de cette marque, qui est connu et documenté. Ce n'est pas encore prévu à une date précise. En attendant, Photos, l'éditeur, LensFocus et les LUT .cube marchent." },
  no: { label: "Non pilotable", short: "Appli de la marque seulement", cls: "no", text: "La marque ne publie pas le langage de pilotage de cet appareil : seule son appli officielle peut le piloter. LensForge ne peut donc pas le piloter de façon fiable. Photos, l'éditeur, LensFocus et les LUT .cube marchent quand même avec ses fichiers." },
};

const CAM_BRANDS = [
  { id: "panasonic", name: "Panasonic LUMIX", color: "#e8b931", app: "LUMIX Sync ou Image App",
    about: "LensForge parle le protocole Wi-Fi des applis Image App et LUMIX Sync (cam.cgi) : c'est la marque pour laquelle il est fait. Les fichiers RAW .RW2 s'affichent dans Photos." },
  { id: "sony", name: "Sony", color: "#d9dde2", app: "Imaging Edge Mobile ou Creators' App",
    about: "Les modèles 2013-2017 utilisent la « Camera Remote API » (ouverte, parfois avec l'appli « Smart Remote Control » installée dans l'appareil) : LensForge la parle depuis la version 4.2 (direct, photo, vidéo, ouverture, vitesse et ISO). Les modèles récents se pilotent avec le « Camera Remote SDK » officiel de Sony, pas encore dans LensForge ; beaucoup marchent en webcam USB." },
  { id: "canon", name: "Canon", color: "#ef4f7a", app: "Camera Connect (et EOS Utility en Wi-Fi sur PC)",
    about: "Les Canon récents acceptent la « CCAPI », une interface Wi-Fi officielle et gratuite, à activer une fois sur l'appareil avec l'outil de Canon (inscription gratuite sur le site développeurs de Canon). LensForge la parle depuis la version 4.2 : direct, photo, vidéo, réglages et série LensFocus. Les plus anciens ne se pilotent qu'avec Camera Connect ou EOS Utility." },
  { id: "nikon", name: "Nikon", color: "#f2c200", app: "SnapBridge (et NX Tether en Wi-Fi sur PC)",
    about: "Nikon ne publie pas son protocole Wi-Fi. Sur PC, le logiciel gratuit NX Tether pilote en Wi-Fi les Z récents (pas les Z5, Z50, Z30 et Zfc, qui passent par USB)." },
  { id: "fujifilm", name: "Fujifilm", color: "#4fd16b", app: "FUJIFILM XApp",
    about: "Le pilotage à distance passe par l'appli XApp, dont le protocole n'est pas public." },
  { id: "om", name: "OM System / Olympus", color: "#3d9bff", app: "OM Image Share (OI.Share)",
    about: "Les OM System et Olympus se pilotent en Wi-Fi par le protocole HTTP d'OI.Share, bien connu : LensForge le parle depuis la version 4.2 (direct et photo). Sur PC, OM Capture pilote aussi l'OM-1 Mark II en Wi-Fi." },
  { id: "ricoh", name: "Ricoh / Pentax", color: "#ff6b3d", app: "Image Sync",
    about: "Les GR et les Pentax avec Wi-Fi ont une interface HTTP (celle d'Image Sync), utilisée par plusieurs applis indépendantes : LensForge la parle depuis la version 4.2 (direct et photo)." },
  { id: "leica", name: "Leica", color: "#e0483c", app: "Leica FOTOS",
    about: "Le pilotage passe par l'appli Leica FOTOS (protocole non public)." },
  { id: "gopro", name: "GoPro", color: "#2fd1c5", app: "GoPro Quik",
    about: "GoPro publie une API ouverte et gratuite (Open GoPro) : LensForge l'utilise depuis la version 4.2 pour la photo et la vidéo en Wi-Fi. Le direct des GoPro n'est pas en JPEG : utilise le mode webcam USB (GoPro Webcam) dans Contrôle → Source." },
  { id: "dji", name: "DJI", color: "#9ba3ad", app: "DJI Mimo", about: "Pilotage seulement par l'appli DJI Mimo." },
  { id: "insta360", name: "Insta360", color: "#f5a623", app: "Insta360", about: "Pilotage par l'appli Insta360 ; Insta360 réserve son SDK aux entreprises sur demande." },
  { id: "hasselblad", name: "Hasselblad", color: "#c0c4c9", app: "Phocus Mobile 2", about: "Pilotage par Phocus Mobile 2 (protocole non public)." },
  { id: "sigma", name: "Sigma", color: "#8d949c", app: "—", about: "Les Sigma fp et fp L n'ont pas de Wi-Fi : elles se pilotent par câble USB (logiciels Sigma)." },
  { id: "blackmagic", name: "Blackmagic Design", color: "#ff8c42", app: "Blackmagic Camera Control",
    about: "Les caméras Blackmagic se pilotent en Bluetooth ou par le réseau filaire (interfaces publiées par Blackmagic), pas par le Wi-Fi des appareils photo." },
  { id: "other", name: "Autre marque", color: "#687078", app: "—", about: "Même sans pilotage, tu peux utiliser la galerie (carte SD ou dossier), l'éditeur photo et LensFocus avec les photos de n'importe quel appareil." },
];

// [nom, code modèle (détection automatique), série, année, statut, note]
const CAM_MODELS = {
  panasonic: [
    ["LUMIX S5D", "DC-S5D", "Plein format S", 2024, "ok", "Basé sur la S5 : même pilotage."],
    ["LUMIX S5", "DC-S5", "Plein format S", 2020, "ok", ""],
    ["LUMIX S5 II", "DC-S5M2", "Plein format S", 2023, "likely", ""],
    ["LUMIX S5 IIX", "DC-S5M2X", "Plein format S", 2023, "likely", ""],
    ["LUMIX S1", "DC-S1", "Plein format S", 2019, "likely", ""],
    ["LUMIX S1R", "DC-S1R", "Plein format S", 2019, "likely", ""],
    ["LUMIX S1H", "DC-S1H", "Plein format S", 2019, "likely", ""],
    ["LUMIX S9", "DC-S9", "Plein format S", 2024, "check", "Prise de vue à distance avec le firmware 1.1 ou plus récent."],
    ["LUMIX S1 II", "DC-S1M2", "Plein format S", 2025, "check", "Génération LUMIX Lab : la connexion a peut-être changé."],
    ["LUMIX S1R II", "DC-S1RM2", "Plein format S", 2025, "check", "Génération LUMIX Lab : la connexion a peut-être changé."],
    ["LUMIX S1 IIE", "DC-S1M2ES", "Plein format S", 2025, "check", "Génération LUMIX Lab : la connexion a peut-être changé."],
    ["LUMIX BS1H", "DC-BS1H", "Caméras box", 2021, "likely", "Se connecte aussi par câble réseau."],
    ["LUMIX BGH1", "DC-BGH1", "Caméras box", 2020, "likely", "Se connecte aussi par câble réseau."],
    ["LUMIX GH7", "DC-GH7", "Micro 4/3 GH", 2024, "likely", ""],
    ["LUMIX GH6", "DC-GH6", "Micro 4/3 GH", 2022, "likely", "Pilotage cam.cgi confirmé par des outils indépendants."],
    ["LUMIX GH5 II", "DC-GH5M2", "Micro 4/3 GH", 2021, "likely", ""],
    ["LUMIX GH5S", "DC-GH5S", "Micro 4/3 GH", 2018, "likely", ""],
    ["LUMIX GH5", "DC-GH5", "Micro 4/3 GH", 2017, "likely", ""],
    ["LUMIX GH4", "DMC-GH4", "Micro 4/3 GH", 2014, "likely", "Fonctions à distance plus limitées."],
    ["LUMIX G9 II", "DC-G9M2", "Micro 4/3 G", 2023, "likely", ""],
    ["LUMIX G9", "DC-G9", "Micro 4/3 G", 2017, "likely", ""],
    ["LUMIX G97", "DC-G97", "Micro 4/3 G", 2024, "likely", ""],
    ["LUMIX G100D", "DC-G100D", "Micro 4/3 G", 2024, "likely", ""],
    ["LUMIX G100 / G110", "DC-G100", "Micro 4/3 G", 2020, "likely", ""],
    ["LUMIX G90 / G95", "DC-G90", "Micro 4/3 G", 2019, "likely", ""],
    ["LUMIX G80 / G85", "DMC-G80", "Micro 4/3 G", 2016, "likely", ""],
    ["LUMIX G7 / G70", "DMC-G7", "Micro 4/3 G", 2015, "likely", "Pilotage cam.cgi confirmé par des outils indépendants."],
    ["LUMIX GX9", "DC-GX9", "Micro 4/3 GX / GF", 2018, "likely", ""],
    ["LUMIX GX80 / GX85", "DMC-GX80", "Micro 4/3 GX / GF", 2016, "likely", ""],
    ["LUMIX GX8", "DMC-GX8", "Micro 4/3 GX / GF", 2015, "likely", ""],
    ["LUMIX GX7", "DMC-GX7", "Micro 4/3 GX / GF", 2013, "likely", "Fonctions à distance plus limitées."],
    ["LUMIX GF10 / GX880", "DC-GF10", "Micro 4/3 GX / GF", 2018, "likely", ""],
    ["LUMIX GF9 / GX800", "DC-GF9", "Micro 4/3 GX / GF", 2017, "likely", ""],
    ["LUMIX GM5", "DMC-GM5", "Micro 4/3 GX / GF", 2014, "likely", "Fonctions à distance plus limitées."],
    ["LUMIX LX100 II", "DC-LX100M2", "Compacts", 2018, "likely", ""],
    ["LUMIX LX100", "DMC-LX100", "Compacts", 2014, "likely", "Fonctions à distance plus limitées."],
    ["LUMIX TZ200 / ZS200", "DC-TZ200", "Compacts", 2018, "likely", ""],
    ["LUMIX TZ100 / ZS100", "DMC-TZ100", "Compacts", 2016, "likely", ""],
    ["LUMIX TZ95 / ZS80", "DC-TZ95", "Compacts", 2019, "likely", ""],
    ["LUMIX TZ90 / ZS70", "DC-TZ90", "Compacts", 2017, "likely", ""],
    ["LUMIX FZ1000 II", "DC-FZ10002", "Compacts", 2019, "likely", ""],
    ["LUMIX FZ1000", "DMC-FZ1000", "Compacts", 2014, "likely", "Fonctions à distance plus limitées."],
    ["LUMIX FZ2000 / FZ2500", "DMC-FZ2000", "Compacts", 2016, "likely", ""],
    ["LUMIX FT7 / TS7", "DC-FT7", "Compacts", 2018, "likely", "Fonctions à distance plus limitées."],
  ],
  sony: [
    ["α1 II", "ILCE-1M2", "Alpha plein format", 2024, "possible", "Camera Remote SDK (officiel)."],
    ["α1", "ILCE-1", "Alpha plein format", 2021, "possible", "Camera Remote SDK (officiel)."],
    ["α9 III", "ILCE-9M3", "Alpha plein format", 2023, "possible", "Camera Remote SDK (officiel)."],
    ["α9 II", "ILCE-9M2", "Alpha plein format", 2019, "possible", "Camera Remote SDK (officiel)."],
    ["α7R V", "ILCE-7RM5", "Alpha plein format", 2022, "possible", "Camera Remote SDK (officiel)."],
    ["α7R IV / IVA", "ILCE-7RM4", "Alpha plein format", 2019, "possible", "Camera Remote SDK (officiel)."],
    ["α7 V", "ILCE-7M5", "Alpha plein format", 2025, "possible", "Camera Remote SDK (officiel)."],
    ["α7 IV", "ILCE-7M4", "Alpha plein format", 2021, "possible", "Camera Remote SDK (officiel)."],
    ["α7S III", "ILCE-7SM3", "Alpha plein format", 2020, "possible", "Camera Remote SDK (officiel)."],
    ["α7C II", "ILCE-7CM2", "Alpha plein format", 2023, "possible", "Camera Remote SDK (officiel)."],
    ["α7CR", "ILCE-7CR", "Alpha plein format", 2023, "possible", "Camera Remote SDK (officiel)."],
    ["α7C", "ILCE-7C", "Alpha plein format", 2020, "possible", "Camera Remote SDK (officiel)."],
    ["α7 III", "ILCE-7M3", "Alpha plein format", 2018, "no", "Imaging Edge Mobile uniquement, à notre connaissance."],
    ["α7R III", "ILCE-7RM3", "Alpha plein format", 2017, "no", "Imaging Edge Mobile uniquement, à notre connaissance."],
    ["α7S II", "ILCE-7SM2", "Alpha plein format", 2015, "exp", "Camera Remote API (ancienne, ouverte)."],
    ["α7R II", "ILCE-7RM2", "Alpha plein format", 2015, "exp", "Camera Remote API (ancienne, ouverte)."],
    ["α7 II", "ILCE-7M2", "Alpha plein format", 2014, "exp", "Camera Remote API, avec l'appli « Smart Remote Control » installée dans l'appareil."],
    ["α7S", "ILCE-7S", "Alpha plein format", 2014, "exp", "Camera Remote API, avec l'appli « Smart Remote Control »."],
    ["α7R", "ILCE-7R", "Alpha plein format", 2013, "exp", "Camera Remote API, avec l'appli « Smart Remote Control »."],
    ["α7", "ILCE-7", "Alpha plein format", 2013, "exp", "Camera Remote API, avec l'appli « Smart Remote Control »."],
    ["α6700", "ILCE-6700", "Alpha APS-C", 2023, "possible", "Camera Remote SDK (officiel)."],
    ["α6600", "ILCE-6600", "Alpha APS-C", 2019, "no", "Imaging Edge Mobile uniquement, à notre connaissance."],
    ["α6400", "ILCE-6400", "Alpha APS-C", 2019, "no", "Imaging Edge Mobile uniquement, à notre connaissance."],
    ["α6100", "ILCE-6100", "Alpha APS-C", 2019, "no", "Imaging Edge Mobile uniquement, à notre connaissance."],
    ["α6500", "ILCE-6500", "Alpha APS-C", 2016, "exp", "Camera Remote API (ancienne, ouverte)."],
    ["α6300", "ILCE-6300", "Alpha APS-C", 2016, "exp", "Camera Remote API (ancienne, ouverte)."],
    ["α6000", "ILCE-6000", "Alpha APS-C", 2014, "exp", "Camera Remote API, avec l'appli « Smart Remote Control »."],
    ["α5100", "ILCE-5100", "Alpha APS-C", 2014, "exp", "Camera Remote API, avec l'appli « Smart Remote Control »."],
    ["α5000", "ILCE-5000", "Alpha APS-C", 2014, "exp", "Camera Remote API."],
    ["NEX-6 / NEX-5R / NEX-5T", "NEX-6", "Alpha APS-C", 2012, "exp", "Camera Remote API, avec l'appli « Smart Remote Control »."],
    ["FX6", "ILME-FX6", "Cinema Line", 2020, "possible", "Camera Remote SDK (officiel)."],
    ["FX3", "ILME-FX3", "Cinema Line", 2021, "possible", "Camera Remote SDK (officiel)."],
    ["FX30", "ILME-FX30", "Cinema Line", 2022, "possible", "Camera Remote SDK (officiel)."],
    ["ZV-E1", "ZV-E1", "ZV (vlog)", 2023, "possible", "Camera Remote SDK (officiel)."],
    ["ZV-E10 II", "ZV-E10M2", "ZV (vlog)", 2024, "possible", "Camera Remote SDK (officiel)."],
    ["ZV-E10", "ZV-E10", "ZV (vlog)", 2021, "possible", "Camera Remote SDK (officiel)."],
    ["ZV-1 II", "ZV-1M2", "ZV (vlog)", 2023, "possible", "Camera Remote SDK (officiel)."],
    ["ZV-1", "ZV-1", "ZV (vlog)", 2020, "possible", "Camera Remote SDK (officiel)."],
    ["ZV-1F", "ZV-1F", "ZV (vlog)", 2022, "possible", "Camera Remote SDK (officiel)."],
    ["RX100 VII", "DSC-RX100M7", "Cyber-shot", 2019, "possible", "Camera Remote SDK (officiel)."],
    ["RX100 V / VA", "DSC-RX100M5", "Cyber-shot", 2016, "exp", "Camera Remote API (ancienne, ouverte)."],
    ["RX100 IV", "DSC-RX100M4", "Cyber-shot", 2015, "exp", "Camera Remote API (ancienne, ouverte)."],
    ["RX100 III", "DSC-RX100M3", "Cyber-shot", 2014, "exp", "Camera Remote API (ancienne, ouverte)."],
    ["RX10 IV", "DSC-RX10M4", "Cyber-shot", 2017, "possible", "Camera Remote SDK (officiel)."],
    ["RX10 III", "DSC-RX10M3", "Cyber-shot", 2016, "exp", "Camera Remote API (ancienne, ouverte)."],
    ["RX10 II", "DSC-RX10M2", "Cyber-shot", 2015, "exp", "Camera Remote API (ancienne, ouverte)."],
    ["RX1R III", "DSC-RX1RM3", "Cyber-shot", 2025, "possible", "Camera Remote SDK (officiel)."],
    ["RX1R II", "DSC-RX1RM2", "Cyber-shot", 2015, "exp", "Camera Remote API (ancienne, ouverte)."],
    ["HX99", "DSC-HX99", "Cyber-shot", 2018, "possible", "Camera Remote SDK (officiel)."],
    ["HX80 / HX90", "DSC-HX90", "Cyber-shot", 2015, "exp", "Camera Remote API (ancienne, ouverte)."],
    ["Action Cam FDR-X3000 / HDR-AS300", "FDR-X3000", "Action Cam", 2016, "exp", "Camera Remote API (ancienne, ouverte)."],
  ],
  canon: [
    ["EOS R1", "EOS R1", "EOS R plein format", 2024, "exp", "CCAPI (Wi-Fi officiel, à activer)."],
    ["EOS R3", "EOS R3", "EOS R plein format", 2021, "exp", "CCAPI (Wi-Fi officiel, à activer)."],
    ["EOS R5 Mark II", "EOS R5m2", "EOS R plein format", 2024, "exp", "CCAPI (Wi-Fi officiel, à activer)."],
    ["EOS R5", "EOS R5", "EOS R plein format", 2020, "exp", "CCAPI (Wi-Fi officiel, à activer)."],
    ["EOS R5 C", "EOS R5 C", "EOS R plein format", 2022, "exp", "CCAPI (Wi-Fi officiel, à activer)."],
    ["EOS R6 Mark III", "EOS R6m3", "EOS R plein format", 2025, "exp", "Récent : prise en charge de la CCAPI à confirmer."],
    ["EOS R6 Mark II", "EOS R6m2", "EOS R plein format", 2022, "exp", "CCAPI (Wi-Fi officiel, à activer)."],
    ["EOS R6", "EOS R6", "EOS R plein format", 2020, "exp", "CCAPI (Wi-Fi officiel, à activer)."],
    ["EOS R8", "EOS R8", "EOS R plein format", 2023, "exp", "CCAPI (Wi-Fi officiel, à activer)."],
    ["EOS RP", "EOS RP", "EOS R plein format", 2019, "exp", "CCAPI (Wi-Fi officiel, à activer)."],
    ["EOS R / Ra", "EOS R", "EOS R plein format", 2018, "exp", "CCAPI (Wi-Fi officiel, à activer)."],
    ["EOS R7", "EOS R7", "EOS R APS-C", 2022, "exp", "CCAPI (Wi-Fi officiel, à activer)."],
    ["EOS R10", "EOS R10", "EOS R APS-C", 2022, "exp", "CCAPI (Wi-Fi officiel, à activer)."],
    ["EOS R50 V", "EOS R50 V", "EOS R APS-C", 2025, "exp", "Récent : prise en charge de la CCAPI à confirmer."],
    ["EOS R50", "EOS R50", "EOS R APS-C", 2023, "exp", "CCAPI (Wi-Fi officiel, à activer)."],
    ["EOS R100", "EOS R100", "EOS R APS-C", 2023, "exp", "CCAPI (Wi-Fi officiel, à activer)."],
    ["EOS M50 Mark II", "EOS M50m2", "EOS M", 2020, "exp", "CCAPI (Wi-Fi officiel, à activer)."],
    ["EOS M6 Mark II", "EOS M6 Mark II", "EOS M", 2019, "exp", "CCAPI (Wi-Fi officiel, à activer)."],
    ["EOS M200", "EOS M200", "EOS M", 2019, "exp", "CCAPI (Wi-Fi officiel, à activer)."],
    ["EOS M50", "EOS M50", "EOS M", 2018, "no", "Camera Connect uniquement."],
    ["EOS-1D X Mark III", "EOS-1D X Mark III", "Reflex EOS", 2020, "exp", "CCAPI (Wi-Fi ou réseau filaire)."],
    ["EOS 90D", "EOS 90D", "Reflex EOS", 2019, "exp", "CCAPI (Wi-Fi officiel, à activer)."],
    ["EOS 850D / Rebel T8i", "EOS 850D", "Reflex EOS", 2020, "exp", "CCAPI (Wi-Fi officiel, à activer)."],
    ["EOS 250D / Rebel SL3", "EOS 250D", "Reflex EOS", 2019, "exp", "CCAPI (Wi-Fi officiel, à activer)."],
    ["EOS 5D Mark IV", "EOS 5D Mark IV", "Reflex EOS", 2016, "no", "Camera Connect ou EOS Utility uniquement."],
    ["EOS 6D Mark II", "EOS 6D Mark II", "Reflex EOS", 2017, "no", "Camera Connect ou EOS Utility uniquement."],
    ["EOS 80D", "EOS 80D", "Reflex EOS", 2016, "no", "Camera Connect ou EOS Utility uniquement."],
    ["EOS 2000D / Rebel T7", "EOS 2000D", "Reflex EOS", 2018, "no", "Camera Connect ou EOS Utility uniquement."],
    ["PowerShot V10", "PowerShot V10", "PowerShot", 2023, "exp", "CCAPI (Wi-Fi officiel, à activer)."],
    ["PowerShot G7 X Mark III", "PowerShot G7 X Mark III", "PowerShot", 2019, "exp", "CCAPI (Wi-Fi officiel, à activer)."],
    ["PowerShot G5 X Mark II", "PowerShot G5 X Mark II", "PowerShot", 2019, "exp", "CCAPI (Wi-Fi officiel, à activer)."],
    ["PowerShot SX70 HS", "PowerShot SX70 HS", "PowerShot", 2018, "exp", "CCAPI (Wi-Fi officiel, à activer)."],
  ],
  nikon: [
    ["Z9", "Z 9", "Z plein format", 2021, "no", "Sur PC : NX Tether en Wi-Fi."],
    ["Z8", "Z 8", "Z plein format", 2023, "no", "Sur PC : NX Tether en Wi-Fi."],
    ["Z6III", "Z 6_3", "Z plein format", 2024, "no", "Sur PC : NX Tether en Wi-Fi."],
    ["Zf", "Z f", "Z plein format", 2023, "no", "Sur PC : NX Tether en Wi-Fi."],
    ["Z7II", "Z 7_2", "Z plein format", 2020, "no", "Sur PC : NX Tether en Wi-Fi."],
    ["Z6II", "Z 6_2", "Z plein format", 2020, "no", "Sur PC : NX Tether en Wi-Fi."],
    ["Z7", "Z 7", "Z plein format", 2018, "no", "Sur PC : NX Tether en Wi-Fi."],
    ["Z6", "Z 6", "Z plein format", 2018, "no", "Sur PC : NX Tether en Wi-Fi."],
    ["Z5II", "Z 5_2", "Z plein format", 2025, "no", "SnapBridge."],
    ["Z5", "Z 5", "Z plein format", 2020, "no", "SnapBridge ; NX Tether seulement par USB."],
    ["Z50II", "Z 50_2", "Z APS-C", 2024, "no", "SnapBridge."],
    ["Z50", "Z 50", "Z APS-C", 2019, "no", "SnapBridge ; NX Tether seulement par USB."],
    ["Zfc", "Z fc", "Z APS-C", 2021, "no", "SnapBridge ; NX Tether seulement par USB."],
    ["Z30", "Z 30", "Z APS-C", 2022, "no", "SnapBridge ; NX Tether seulement par USB."],
    ["D850", "D850", "Reflex", 2017, "no", "SnapBridge."],
    ["D780", "D780", "Reflex", 2020, "no", "SnapBridge."],
    ["D7500", "D7500", "Reflex", 2017, "no", "SnapBridge."],
  ],
  fujifilm: [
    ["GFX100 II", "GFX100 II", "GFX moyen format", 2023, "no", "FUJIFILM XApp."],
    ["GFX100S II", "GFX100S II", "GFX moyen format", 2024, "no", "FUJIFILM XApp."],
    ["GFX100RF", "GFX100RF", "GFX moyen format", 2025, "no", "FUJIFILM XApp."],
    ["GFX100S", "GFX100S", "GFX moyen format", 2021, "no", "FUJIFILM XApp."],
    ["GFX50S II", "GFX50S II", "GFX moyen format", 2021, "no", "FUJIFILM XApp."],
    ["X-H2S", "X-H2S", "Série X", 2022, "no", "FUJIFILM XApp."],
    ["X-H2", "X-H2", "Série X", 2022, "no", "FUJIFILM XApp."],
    ["X-T5", "X-T5", "Série X", 2022, "no", "FUJIFILM XApp."],
    ["X-T50", "X-T50", "Série X", 2024, "no", "FUJIFILM XApp."],
    ["X-T4", "X-T4", "Série X", 2020, "no", "FUJIFILM XApp."],
    ["X-T30 III", "X-T30 III", "Série X", 2025, "no", "FUJIFILM XApp."],
    ["X-T30 II", "X-T30 II", "Série X", 2021, "no", "FUJIFILM XApp."],
    ["X-S20", "X-S20", "Série X", 2023, "no", "FUJIFILM XApp."],
    ["X-S10", "X-S10", "Série X", 2020, "no", "FUJIFILM XApp."],
    ["X-Pro3", "X-Pro3", "Série X", 2019, "no", "FUJIFILM XApp."],
    ["X-E5", "X-E5", "Série X", 2025, "no", "FUJIFILM XApp."],
    ["X-E4", "X-E4", "Série X", 2021, "no", "FUJIFILM XApp."],
    ["X-M5", "X-M5", "Série X", 2024, "no", "FUJIFILM XApp."],
    ["X100VI", "X100VI", "Série X", 2024, "no", "FUJIFILM XApp."],
    ["X100V", "X100V", "Série X", 2020, "no", "FUJIFILM XApp."],
  ],
  om: [
    ["OM-1 Mark II", "OM-1MarkII", "OM System", 2024, "exp", "Protocole Wi-Fi HTTP d'OI.Share. Sur PC : OM Capture en Wi-Fi."],
    ["OM-1", "OM-1", "OM System", 2022, "exp", "Protocole Wi-Fi HTTP d'OI.Share."],
    ["OM-3", "OM-3", "OM System", 2025, "exp", "Protocole Wi-Fi HTTP d'OI.Share."],
    ["OM-5", "OM-5", "OM System", 2022, "exp", "Protocole Wi-Fi HTTP d'OI.Share."],
    ["TG-7", "TG-7", "OM System", 2023, "exp", "Protocole Wi-Fi HTTP d'OI.Share."],
    ["OM-D E-M1X", "E-M1X", "Olympus", 2019, "exp", "Protocole Wi-Fi HTTP d'OI.Share."],
    ["OM-D E-M1 Mark III", "E-M1MarkIII", "Olympus", 2020, "exp", "Protocole Wi-Fi HTTP d'OI.Share."],
    ["OM-D E-M1 Mark II", "E-M1MarkII", "Olympus", 2016, "exp", "Protocole Wi-Fi HTTP d'OI.Share."],
    ["OM-D E-M5 Mark III", "E-M5MarkIII", "Olympus", 2019, "exp", "Protocole Wi-Fi HTTP d'OI.Share."],
    ["OM-D E-M10 Mark IV", "E-M10MarkIV", "Olympus", 2020, "exp", "Protocole Wi-Fi HTTP d'OI.Share."],
    ["PEN E-P7", "E-P7", "Olympus", 2021, "exp", "Protocole Wi-Fi HTTP d'OI.Share."],
  ],
  ricoh: [
    ["RICOH GR IIIx", "GR IIIx", "Ricoh GR", 2021, "exp", "Interface Wi-Fi HTTP d'Image Sync."],
    ["RICOH GR III", "GR III", "Ricoh GR", 2019, "exp", "Interface Wi-Fi HTTP d'Image Sync."],
    ["RICOH GR II", "GR II", "Ricoh GR", 2015, "exp", "Interface Wi-Fi d'Image Sync."],
    ["PENTAX K-3 Mark III", "K-3 Mark III", "Pentax", 2021, "exp", "Interface Wi-Fi HTTP d'Image Sync."],
    ["PENTAX K-1 Mark II", "K-1 Mark II", "Pentax", 2018, "exp", "Interface Wi-Fi d'Image Sync."],
    ["PENTAX K-1", "K-1", "Pentax", 2016, "exp", "Interface Wi-Fi d'Image Sync."],
    ["PENTAX KP", "KP", "Pentax", 2017, "exp", "Interface Wi-Fi d'Image Sync."],
    ["PENTAX KF", "KF", "Pentax", 2022, "exp", "Interface Wi-Fi d'Image Sync."],
    ["PENTAX K-70", "K-70", "Pentax", 2016, "exp", "Interface Wi-Fi d'Image Sync."],
  ],
  leica: [
    ["M11 / M11-P / M11 Monochrom", "M11", "Série M", 2022, "no", "Leica FOTOS."],
    ["M11-D", "M11-D", "Série M", 2024, "no", "Leica FOTOS."],
    ["M10 (toutes versions)", "M10", "Série M", 2017, "no", "Leica FOTOS."],
    ["Q3 / Q3 43", "Q3", "Série Q", 2023, "no", "Leica FOTOS."],
    ["Q2 / Q2 Monochrom", "Q2", "Série Q", 2019, "no", "Leica FOTOS."],
    ["SL3", "SL3", "Série SL", 2024, "no", "Leica FOTOS."],
    ["SL2 / SL2-S", "SL2", "Série SL", 2019, "no", "Leica FOTOS."],
    ["D-Lux 8", "D-Lux 8", "Compacts", 2024, "no", "Leica FOTOS."],
    ["D-Lux 7", "D-Lux 7", "Compacts", 2018, "no", "Leica FOTOS."],
    ["CL / TL2", "CL", "Compacts", 2017, "no", "Leica FOTOS."],
  ],
  gopro: [
    ["HERO13 Black", "HERO13 Black", "HERO", 2024, "exp", "API ouverte Open GoPro (Wi-Fi)."],
    ["HERO12 Black", "HERO12 Black", "HERO", 2023, "exp", "API ouverte Open GoPro (Wi-Fi)."],
    ["HERO11 Black / Mini", "HERO11 Black", "HERO", 2022, "exp", "API ouverte Open GoPro (Wi-Fi)."],
    ["HERO10 Black", "HERO10 Black", "HERO", 2021, "exp", "API ouverte Open GoPro (Wi-Fi)."],
    ["HERO9 Black", "HERO9 Black", "HERO", 2020, "exp", "API ouverte Open GoPro (Wi-Fi)."],
  ],
  dji: [
    ["Osmo Pocket 3", "Osmo Pocket 3", "Osmo", 2023, "no", "DJI Mimo."],
    ["Osmo Action 5 Pro", "Osmo Action 5 Pro", "Osmo", 2024, "no", "DJI Mimo."],
    ["Osmo Action 4", "Osmo Action 4", "Osmo", 2023, "no", "DJI Mimo."],
    ["Osmo 360", "Osmo 360", "Osmo", 2025, "no", "DJI Mimo."],
  ],
  insta360: [
    ["X5", "X5", "360°", 2025, "no", "Appli Insta360."],
    ["X4", "X4", "360°", 2024, "no", "Appli Insta360."],
    ["Ace Pro 2", "Ace Pro 2", "Action", 2024, "no", "Appli Insta360."],
  ],
  hasselblad: [
    ["X2D II 100C", "X2D II", "Série X", 2025, "no", "Phocus Mobile 2."],
    ["X2D 100C", "X2D", "Série X", 2022, "no", "Phocus Mobile 2."],
    ["907X", "907X", "Série V", 2019, "no", "Phocus Mobile 2."],
  ],
  sigma: [
    ["fp L", "fp L", "fp", 2021, "no", "Pas de Wi-Fi."],
    ["fp", "fp", "fp", 2019, "no", "Pas de Wi-Fi."],
  ],
  blackmagic: [
    ["Pocket Cinema Camera 6K / 4K", "BMPCC", "Cinéma", 2018, "no", "Pilotage Bluetooth (Blackmagic Camera Control)."],
    ["Cinema Camera 6K / PYXIS", "PYXIS", "Cinéma", 2023, "no", "Réseau filaire ou Bluetooth."],
  ],
  other: [["Autre appareil", "", "Tous", 0, "no", ""]],
};

// Direct par USB (mode webcam) et HDMI — recensement janvier 2027 (manuels et pages d'assistance des fabricants)
// Modèles reconnus comme une webcam sans logiciel (UVC/UAC) : le direct marche dans LensForge avec un simple câble USB.
const CAM_UVC = new Set(["DC-S5M2X", "DC-S1M2", "DC-S1RM2", "DC-S1M2ES", "DC-GH7",
  "ILCE-7M4", "ILCE-7SM3", "ILCE-7RM5", "ILCE-7M5", "ILCE-7CR", "ILCE-7CM2", "ILCE-1", "ILCE-1M2", "ILCE-9M3", "ILCE-6700",
  "ILME-FX3", "ILME-FX30", "ZV-E1", "ZV-E10", "ZV-E10M2", "ZV-1", "ZV-1M2", "ZV-1F",
  "EOS R5m2", "EOS R6m3", "EOS R8", "EOS R50 V", "Z 6_3", "Z f", "Z 5_2", "Z 50_2",
  "X-H2S", "X-H2", "X-T5", "X-T50", "X-S20", "X100VI", "GFX100 II",
  "OM-3", "Osmo Pocket 3", "Osmo Action 5 Pro", "Osmo Action 4"]);
// Logiciel webcam gratuit de la marque (le PC voit alors l'appareil comme une webcam) et modèles pris en charge
const CAM_WEBCAM_APP = {
  panasonic: { app: "LUMIX Webcam Software", codes: ["DC-BS1H", "DC-S1", "DC-S1R", "DC-S1H", "DC-S5", "DC-S5M2", "DC-S9", "DC-BGH1", "DC-GH5", "DC-GH5S", "DC-GH5M2", "DC-G9", "DC-G9M2", "DC-G97", "DC-G100", "DC-GH6"] },
  sony: { app: "Imaging Edge Webcam", from: 2014 },
  canon: { app: "EOS Webcam Utility", from: 2016 },
  nikon: { app: "Nikon Webcam Utility", from: 2014 },
  fujifilm: { app: "FUJIFILM X Webcam", from: 2016 },
  om: { app: "OM Webcam", from: 2016 },
  gopro: { app: "GoPro Webcam", from: 2020 },
};
// sans sortie HDMI : pas de carte de capture possible
// pilotes des autres marques (mêmes capacités que dans autres_marques.py)
const CAM_DRIVER_CAPS = {
  canon: { live: true, photo: true, video: true, settings: true, focus: true, host: "", hint: "Adresse IP affichée par l'appareil (écran CCAPI)" },
  sony: { live: true, photo: true, video: true, settings: true, focus: false, host: "192.168.122.1:8080" },
  om: { live: true, photo: true, video: false, settings: false, focus: false, host: "192.168.0.10" },
  ricoh: { live: true, photo: true, video: false, settings: false, focus: false, host: "192.168.0.1" },
  gopro: { live: false, photo: true, video: true, settings: false, focus: false, host: "10.5.5.9:8080" },
};
const CAM_NO_HDMI = new Set(["dji", "insta360"]);
const CAM_NO_HDMI_MODELS = new Set(["GR IIIx", "GR III", "GR II"]);

const Cameras = {
  brand(id) { return CAM_BRANDS.find((b) => b.id === id) || CAM_BRANDS[CAM_BRANDS.length - 1]; },
  models(brandId) {
    return (CAM_MODELS[brandId] || []).map(([name, code, series, year, status, note]) => ({ brand: brandId, name, code, series, year, status, note }));
  },
  find(brandId, name) { return this.models(brandId).find((m) => m.name === name) || null; },
  // « DC-S5D » (description de la caméra) -> modèle du catalogue
  detect(code) {
    if (!code) return null;
    const norm = (s) => String(s).toUpperCase().replace(/[^A-Z0-9]/g, "");
    const c = norm(code);
    let best = null;
    for (const b of CAM_BRANDS) for (const m of this.models(b.id)) {
      if (!m.code) continue;
      const k = norm(m.code);
      if (c === k) return m;
      if (!best && c.startsWith(k) && c.length - k.length <= 1) best = m;
    }
    return best;
  },
  current() {
    const c = store.get("camera", null);
    return c ? this.find(c.brand, c.name) || (c.brand === "other" ? this.models("other")[0] : null) : null;
  },
  controllable(m) { return !!m && (m.status === "ok" || m.status === "likely" || m.status === "check" || m.status === "exp"); },
  // ce que le pilote d'une autre marque sait faire (autres_marques.py)
  caps(m) {
    if (!m) return null;
    if (m.brand === "panasonic") return { live: true, photo: true, video: true, settings: true, focus: true, lumix: true };
    return m.status === "exp" ? CAM_DRIVER_CAPS[m.brand] || null : null;
  },
  features(m) {
    const pana = m && m.brand === "panasonic", ctl = this.controllable(m), st = m ? m.status : "no";
    const pilot = ctl ? (st === "check" || st === "exp" ? "warn" : "yes") : st === "possible" ? "soon" : "no";
    if (st === "exp") {
      const c = this.caps(m) || {};
      return [
        ["Pilotage Wi-Fi (Connexion, Contrôle)", "exp"],
        ["Photo à distance et intervallomètre", c.photo ? "exp" : "no"],
        ["Direct vidéo en Wi-Fi", c.live ? "exp" : "no"],
        ["Vidéo à distance (REC)", c.video ? "exp" : "no"],
        ["Réglages (ouverture, vitesse, ISO)", c.settings ? "exp" : "no"],
        ["Série LensFocus prise par LensForge", c.focus ? "exp" : "no"],
        ["Lire la carte en Wi-Fi (Photos)", "no"],
        ["Carte SD ou dossier (Photos)", "yes"],
        ["Éditeur photo", "yes"],
        ["LensFocus (empilement)", "yes"],
        ["LUT .cube pour le montage", "yes"],
        ...this.usbLive(m).rows,
      ];
    }
    return [
      ["Pilotage Wi-Fi (Connexion, Contrôle)", pilot],
      ["Direct vidéo et réglages à la molette", pilot],
      ["Presets de réglages", pilot],
      ["Lire la carte en Wi-Fi (Photos)", pana ? pilot : st === "possible" ? "soon" : "no"],
      ["Carte SD ou dossier (Photos)", "yes"],
      ["Éditeur photo", "yes"],
      ["LensFocus (empilement)", "yes"],
      ["LUT .vlt dans la caméra", pana ? (m.year >= 2019 ? "yes" : "warn") : "no"],
      ["LUT .cube pour le montage", "yes"],
      ...this.usbLive(m).rows,
    ];
  },
  // retour vidéo par câble : mode webcam USB (natif ou avec le logiciel de la marque) et HDMI avec une carte de capture
  usbLive(m) {
    if (!m || m.brand === "other") return { rows: [["Direct par USB ou HDMI (Contrôle → Source)", "warn"]], uvc: false, app: "", hdmi: true };
    const code = m.code || "", uvc = CAM_UVC.has(code), w = CAM_WEBCAM_APP[m.brand];
    const app = !uvc && w && (w.codes ? w.codes.includes(code) : m.year >= (w.from || 0)) ? w.app : "";
    const hdmi = !CAM_NO_HDMI.has(m.brand) && !CAM_NO_HDMI_MODELS.has(code);
    return { uvc, app, hdmi, rows: [
      [uvc ? "Direct par USB (webcam, sans logiciel)" : app ? "Direct par USB avec « " + app + " »" : "Direct par USB (webcam)", uvc ? "yes" : app ? "app" : "no"],
      ["Direct par HDMI avec une carte de capture", hdmi ? "yes" : "no"],
    ] };
  },
};
window.Cameras = Cameras;
