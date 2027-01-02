// LensForge - aide : page Aide, conseils par page, visite guidée, nouveautés
"use strict";

const md = (t) => esc(t).replace(/\*\*(.+?)\*\*/g, "<b>$1</b>").replace(/`(.+?)`/g, "<code>$1</code>");

const HELP = [
  { id: "start", icon: "🚀", title: "Premiers pas : connecter la caméra", page: "connect", keys: "connexion wifi wi-fi reseau trouver adresse ip 192.168.54.1 demarrer",
    body: `<ol>
      <li>Sur la caméra : <b>[Wi-Fi] → [Fonction Wi-Fi] → [Nouvelle connexion] → Prise de vue et affichage à distance</b>. Elle affiche un nom de réseau Wi-Fi.</li>
      <li>Sur le PC : connecte-toi à <b>ce réseau Wi-Fi</b> (comme pour une box).</li>
      <li>Dans LensForge, page <b>Connexion</b> : « Rechercher la caméra », puis « Connecter ».</li>
      <li>Accepte la demande qui apparaît sur l'écran de la caméra.</li>
    </ol>
    <p>La caméra est ensuite mémorisée dans <b>Mes appareils</b> : la prochaine fois, un clic suffit (ou rien du tout si « Se reconnecter à la dernière caméra » est activé dans Paramètres).</p>
    <p class="muted">Astuce : coupe le Bluetooth du téléphone et ferme Lumix Sync, sinon la caméra reste occupée avec le téléphone.</p>` },
  { id: "camera", icon: "📷", title: "Choisir son appareil photo (compatibilité)", page: "connect", keys: "appareil marque modele compatible compatibilite sony canon nikon fujifilm olympus om system gopro ricoh pentax leica s5 s5d gh6 choisir changer",
    body: `<p>LensForge s'adapte à ton appareil. Choisis-le dans <b>Connexion</b> (bandeau « Mon appareil ») ou <b>Paramètres → Mon appareil photo</b> : d'abord la <b>marque</b>, puis le <b>modèle</b>. Une fiche indique ce qui marche, fonction par fonction.</p>
      <ul><li><b>Compatible (testé ou non testé)</b> : les Panasonic Lumix qui se pilotent avec les applis Image App ou LUMIX Sync. LensForge parle leur protocole Wi-Fi.</li>
      <li><b>À vérifier</b> : Lumix très récentes (S9, S1 II…) dont la connexion a peut-être changé. Essaie, et dis-nous si ça marche.</li>
      <li><b>Expérimental</b> : depuis la version 4.2, LensForge parle aussi le langage de pilotage de Canon (CCAPI), Sony (anciens modèles), OM System / Olympus, Ricoh / Pentax et GoPro. Ces pilotes n'ont pas encore été essayés sur de vrais appareils : dis-nous ce qui marche ou pas.</li>
      <li><b>Pas encore géré</b> : les Sony récents (Camera Remote SDK) et quelques autres, dont le langage est connu mais pas encore dans LensForge.</li>
      <li><b>Non pilotable</b> : Nikon, Fujifilm, Leica, DJI… ne publient pas leur langage de pilotage ; seule leur appli pilote l'appareil.</li></ul>
      <p>Quel que soit l'appareil, <b>Photos</b> (carte SD ou dossier), l'<b>Éditeur photo</b>, <b>LensFocus</b> et les LUT <b>.cube</b> marchent. Quand une Lumix se connecte, elle est reconnue toute seule.</p>` },
  { id: "devices", icon: "📷", title: "Mes appareils (plusieurs caméras)", page: "connect", keys: "profil profils appareil camera plusieurs nom derniere connexion notes",
    body: `<p>Chaque caméra connectée apparaît en haut de la page Connexion avec <b>son nom, son modèle, la date de sa dernière connexion</b> et le nombre de connexions.</p>
    <ul><li><b>Modifier</b> : donne-lui un nom (« S5D de Timéo », « Caméra B du tournage »), une couleur et des notes (objectif, réglages habituels, propriétaire…).</li>
    <li>Le <b>look du direct</b> choisi dans Contrôle est retenu pour chaque caméra.</li>
    <li><b>Oublier</b> retire la caméra de la liste ; elle revient dès que tu la reconnectes.</li></ul>` },
  { id: "control", icon: "🎥", title: "Contrôle et retour vidéo", page: "control", keys: "direct live retour video look lut histogramme zebra grille photo rec enregistrer molette usb hdmi webcam capture peaking fausses couleurs guides plein ecran intervallometre",
    body: `<ul><li><b>▶ Démarrer</b> lance le retour vidéo de la caméra (en V-Log, l'image est grise et douce : c'est normal).</li>
    <li><b>Look</b> applique une LUT au direct pour voir le rendu final. « Avant / après » compare les deux.</li>
    <li><b>Histogramme</b>, <b>zébra</b> (zones trop claires) et <b>grille des tiers</b> aident à exposer et cadrer.</li>
    <li>Sous l'image, chaque réglage (ISO, vitesse, ouverture…) se change à la <b>molette de la souris</b>.</li>
    <li><b>◉ Photo</b> et <b>● REC</b> déclenchent la caméra.</li>
    <li><b>Source</b> : « Wi-Fi de la Lumix », ou « USB ou carte de capture HDMI » pour n'importe quel appareil (mode webcam USB, ou sortie HDMI avec une carte de capture) : très peu de délai et une image en haute définition.</li>
    <li><b>Aides</b> : focus peaking (les zones nettes se colorent), fausses couleurs (violet = bouché, vert = gris 18 %, rose = peau, rouge = brûlé), noir et blanc, guides de cadrage et zone de sécurité. Double-clic sur l'image ou « Plein écran » pour l'agrandir, Échap pour revenir.</li>
    <li><b>Autres marques</b> : photo, REC et, selon l'appareil, direct et <b>Réglages de l'appareil</b> (ouverture, vitesse, ISO) sont dans cette page.</li>
    <li><b>Intervallomètre</b> (appareil piloté en Wi-Fi) : une photo toutes les X secondes ; ensuite, Photos → Time-lapse en fait une vidéo.</li></ul>` },
  { id: "settings", icon: "🎛", title: "Réglages caméra", page: "settings", keys: "iso vitesse ouverture balance blancs reglages detecter molette mise au point",
    body: `<p>« <b>Détecter les réglages</b> » demande à la caméra ce qu'elle accepte en Wi-Fi ; chaque réglage devient une carte à molette.</p>
    <p>Certains réglages ne peuvent pas être changés à distance (ils sont listés en bas de la page) : c'est une limite de la caméra, pas du logiciel.</p>` },
  { id: "presets", icon: "🗂", title: "Presets", page: "presets", keys: "preset presets c1 c2 c3 profil capturer appliquer",
    body: `<p>Un preset garde un ensemble de réglages de la caméra et une LUT.</p>
    <ol><li>Règle la caméra comme tu veux.</li><li>« + Nouveau » puis « Capturer » : les valeurs actuelles sont copiées.</li><li>Plus tard, « Appliquer » remet tout en un clic, LUT du direct comprise.</li></ol>` },
  { id: "lut", icon: "🎨", title: "LUT : créer un look", page: "editor", keys: "lut look cube vlt v-log s-log canon log n-log f-log etalonnage couleur roues courbes melangeur mire image exemple importer exporter",
    body: `<ul><li>Pars d'un modèle (Teal & Orange, Film chaud…) puis ajuste les curseurs.</li>
    <li><b>Image d'entrée</b> : choisis le profil de ton appareil (V-Log, S-Log3, Canon Log 3, N-Log, F-Log, F-Log2) ou « Image normale » pour des photos. La LUT convertit ce profil en image normale, puis applique ton look.</li>
    <li>Les réglages sont rangés par sections : base, tons, <b>roues de couleur</b> (ombres, tons moyens, hautes lumières), <b>couleurs par teinte</b>, <b>courbes</b> (clic pour ajouter un point, double-clic pour l'enlever), virage partiel, mélangeur de canaux et intensité du look.</li>
    <li>L'<b>image d'exemple</b> est une scène neutre et une mire de couleurs <b>encodées en V-Log</b>, comme une vraie vidéo de la caméra : la LUT s'affiche exactement comme elle rendra. « Image de la caméra » (page Contrôle) ou « Ouvrir une image V-Log » utilisent tes propres images.</li>
    <li>Regarde la <b>gamme de gris</b> : elle montre comment la LUT garde les ombres (−6) et les hautes lumières (+6).</li>
    <li>« Enregistrer » crée un fichier <code>.cube</code> (montage) et <code>.vlt</code> (caméra). Importe aussi tes <code>.cube</code>.</li>
    <li>Une image déjà retouchée (JPEG) n'est pas en V-Log : la LUT s'y appliquerait deux fois. Utilise une image V-Log.</li></ul>` },
  { id: "sd", icon: "💾", title: "Copier les LUT sur la carte SD", page: "sd", keys: "carte sd copier lut vlt camera emplacement",
    body: `<ol><li>Mets la carte SD de la caméra dans le PC.</li><li>Coche les LUT à copier et choisis la carte.</li><li>« Copier » : les fichiers <code>.vlt</code> vont à la racine de la carte.</li><li>Sur la caméra : menu <b>Photo style → Bibliothèque LUT</b> pour les charger (4 emplacements sur S5 / S5D).</li></ol>` },
  { id: "photos", icon: "🖼", title: "Photos : galerie et import", page: "photos", keys: "photos galerie carte import copier dossier selection zoom rw2 raw hdr panorama time-lapse timelapse video lot automatique",
    body: `<ul><li>Lis la carte <b>en Wi-Fi</b> (caméra connectée) ou un <b>dossier</b> (lecteur de carte, câble USB).</li>
    <li>Clic pour sélectionner, Maj+clic pour une plage. « Copier sur le PC » range les photos dans le dossier choisi dans Paramètres.</li>
    <li>Double-clic : visionneuse avec zoom à la molette (clic sur le % pour voir les pixels).</li>
    <li>Sélectionne plusieurs photos puis « LensFocus » pour les empiler.</li>
    <li>Avec plusieurs photos sélectionnées : <b>HDR</b> (fusionne une série en bracketing), <b>Panorama</b> (assemble des photos qui se recouvrent d'environ un tiers), <b>Time-lapse</b> (vidéo MP4 ou WebM) et <b>Retouche par lot</b> (une LUT et des réglages sur toutes les photos, enregistrées dans Images\\LensForge\\Lot).</li>
    <li><b>Import automatique de la carte</b> (onglet Carte SD ou dossier) : quand tu branches une carte, LensForge propose de copier seulement les fichiers jamais importés.</li></ul>` },
  { id: "editor", icon: "✎", title: "Éditeur photo", page: "retouch", keys: "editeur retouche reglages filtres recadrer redresser correction effacer texte cadre export",
    body: `<ul><li><b>Outils</b> : réglages (avec bouton Auto), détails, courbes, balance des blancs, couleurs, recadrage (et recadrage auto), rotation et redressement auto, perspective, agrandir, sélectif, pinceau, correction, effet de focus, vignettage, portrait, texte, cadres, looks, double exposition.</li>
    <li><b>Filtres</b> : HDR, film, noir et blanc, drama… ils se combinent.</li>
    <li><b>Correction</b> : peins sur un objet ou une personne, au relâchement le décor est reconstruit.</li>
    <li>Maintiens <b>« Avant »</b> (ou la barre d'espace) pour comparer avec l'original. Ctrl+Z annule.</li></ul>` },
  { id: "focus", icon: "◎", title: "LensFocus : empiler des mises au point", page: "focus", keys: "lensfocus timfocus empilement focus stacking macro net bracketing trepied fantomes coeurs",
    body: `<p>LensFocus assemble plusieurs photos faites avec une mise au point différente pour obtenir une image <b>nette de près comme de loin</b> (macro, produits, paysages avec premier plan).</p>
    <p><b>Pour réussir :</b></p>
    <ul><li>Appareil sur <b>trépied</b>, même cadrage, même exposition.</li>
    <li>Sur la S5D : <b>bracketing de mise au point</b> (10 à 30 photos en macro, 3 à 5 en paysage).</li>
    <li>Évite ce qui bouge ; sinon la <b>protection anti-fantômes</b> prend ces zones dans une seule photo.</li>
    <li>Sur une Lumix connectée en Wi-Fi, « <b>Prendre la série avec la caméra</b> » fait tout : une photo, la mise au point avance d'un cran, une autre photo… puis la série arrive dans la pile.</li></ul>
    <p>« Rapide », « Équilibré » et « Qualité max » règlent tout d'un coup. Moins de cœurs = PC plus frais mais calcul plus long.</p>` },
  { id: "save", icon: "📤", title: "Enregistrer et exporter", page: "retouch", keys: "enregistrer sous exporter format jpeg png tiff heif pdf gps infos dossier",
    body: `<ul><li><b>Enregistrer sous…</b> (Ctrl+Maj+S) ouvre l'explorateur : tu choisis le dossier, le nom et le format.</li>
    <li><b>Enregistrer</b> (Ctrl+S) range dans le dernier dossier choisi ; si la photo est déjà enregistrée, il met le même fichier à jour.</li>
    <li>Formats : JPEG, PNG, WebP, HEIF, TIFF, PDF. Les infos de l'appareil, la date et le GPS sont gardés (réglable).</li></ul>` },
  { id: "prefs", icon: "⚙", title: "Paramètres et sauvegarde", page: "prefs", keys: "parametres demarrage theme couleur dossier performances son sauvegarde restaurer reinitialiser",
    body: `<p>Démarrage, apparence, dossiers, format par défaut, cœurs du processeur, sons… tout s'enregistre tout seul.</p>
    <p><b>Sauvegarder tous mes réglages</b> crée un fichier .zip (presets, LUT, appareils, paramètres) à garder ou à restaurer sur un autre PC.</p>` },
  { id: "keys", icon: "⌨", title: "Raccourcis clavier", page: null, keys: "raccourcis clavier ctrl touche f1 espace",
    body: `<table class="tbl"><tbody>
      <tr><td><kbd>F1</kbd></td><td>Ouvrir l'aide</td></tr>
      <tr><td><kbd>Ctrl</kbd> + <kbd>S</kbd></td><td>Enregistrer (éditeur, LensFocus)</td></tr>
      <tr><td><kbd>Ctrl</kbd> + <kbd>Maj</kbd> + <kbd>S</kbd></td><td>Enregistrer sous…</td></tr>
      <tr><td><kbd>Ctrl</kbd> + <kbd>Z</kbd> / <kbd>Ctrl</kbd> + <kbd>Y</kbd></td><td>Annuler / rétablir (éditeur)</td></tr>
      <tr><td><kbd>Espace</kbd> (maintenu)</td><td>Voir l'original (éditeur)</td></tr>
      <tr><td>Molette</td><td>Changer un réglage de la caméra, zoomer dans une photo</td></tr>
    </tbody></table>` },
  { id: "trouble", icon: "🛠", title: "Dépannage", page: null, keys: "probleme marche pas introuvable saccade noir pare-feu smartscreen heif lent memoire erreur",
    body: `<ul>
    <li><b>Caméra introuvable</b> : le PC et la caméra doivent être sur le même Wi-Fi (celui de la caméra, en 192.168.54.x, ou celui de ta box). Coupe Lumix Sync et le Bluetooth du téléphone, puis relance la recherche ou entre l'adresse de la caméra et « Utiliser ».</li>
    <li><b>Pas de direct</b> : autorise LensForge dans le pare-feu Windows (réseaux privés) ; le retour vidéo arrive par le réseau.</li>
    <li><b>Direct saccadé</b> : rapproche le PC de la caméra (ou de la box) et éloigne-le des autres appareils Wi-Fi. Si ça ne suffit pas : Paramètres → Performances → qualité du direct « Légère ».</li>
    <li><b>« Windows a protégé votre ordinateur »</b> : le logiciel n'est pas signé ; « Informations complémentaires » → « Exécuter quand même ».</li>
    <li><b>HEIF grisé</b> : il faut la version installée (module pillow-heif).</li>
    <li><b>LensFocus très lent ou qui s'arrête</b> : choisis « Rapide » ou une taille plus petite, ferme les autres logiciels.</li>
    <li><b>Image noire / éditeur vide</b> : mets à jour Windows et le pilote de la carte graphique (WebGL2 nécessaire).</li></ul>` },
  { id: "versions", icon: "★", title: "Versions et mises à jour", page: "about", keys: "version mise a jour nouveautes installer numero",
    body: `<p>Chaque mise à jour a un numéro <code>X.Y.Z</code> : <b>Y</b> augmente avec de nouvelles fonctions, <b>Z</b> pour les petites corrections. La liste des changements est dans <b>À propos → Nouveautés</b>.</p>
    <p>Quand une nouvelle version existe, LensForge te prévient (message et petit son) : « Mettre à jour » la télécharge et l'installe toute seule. Tes presets, LUT, appareils et paramètres sont conservés.</p>` },
];

const PAGE_TIPS = {
  connect: "Première fois ? Suis les étapes 1 et 2 : ta caméra sera ensuite mémorisée dans « Mes appareils ».",
  control: "Tourne la molette de la souris sur un réglage sous l'image pour le changer. Le look choisi est retenu pour cette caméra.",
  settings: "Clique sur « Détecter les réglages » pour afficher tout ce que ta caméra accepte en Wi-Fi.",
  presets: "Règle la caméra, « Capturer », puis « Appliquer » pour tout remettre en un clic.",
  photos: "Sélectionne plusieurs photos d'une même scène puis « LensFocus » pour les empiler.",
  retouch: "Maintiens la barre d'espace pour comparer avec l'original. Ctrl+S pour enregistrer.",
  focus: "Trépied, même cadrage, bracketing de mise au point : c'est la recette d'un empilement parfait.",
  editor: "L'image d'exemple est en V-Log : la LUT s'affiche comme sur la caméra. Regarde la gamme de gris pour les ombres et les hautes lumières.",
  sd: "Après la copie, éjecte la carte proprement avant de la remettre dans la caméra.",
};

const Help = {
  render(filter = "") {
    const f = filter.trim().toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
    const words = f.split(/\s+/).filter(Boolean);
    const list = $("#hList");
    list.innerHTML = "";
    let n = 0;
    for (const h of HELP) {
      const hay = (h.title + " " + h.keys + " " + h.body.replace(/<[^>]+>/g, " ")).toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
      if (words.length && !words.every((w) => hay.includes(w))) continue;
      n++;
      const d = document.createElement("details");
      d.className = "card help-item";
      d.id = "help-" + h.id;
      if (words.length || this.open === h.id) d.open = true;
      d.innerHTML = `<summary><span class="hi">${h.icon}</span>${esc(h.title)}</summary><div class="help-body">${h.body}
        ${h.page ? `<button class="small mt" data-go="${h.page}">${esc(I18N.t("Aller à « {0} »", ($(`nav button[data-page="${h.page}"] span`) || {}).textContent || h.page))}</button>` : ""}</div>`;
      const go = $("[data-go]", d);
      if (go) go.onclick = () => showPage(go.dataset.go);
      list.appendChild(d);
    }
    $("#hNone").classList.toggle("hidden", n > 0);
  },
  quick() {
    $("#hQuick").innerHTML = HELP.slice(0, 11).map((h) => `<button data-h="${h.id}"><span>${h.icon}</span>${esc(h.title.split(":")[0].split("(")[0].trim())}</button>`).join("");
    $$("#hQuick button").forEach((b) => (b.onclick = () => this.show(b.dataset.h)));
  },
  show(id) {
    this.open = id;
    $("#hSearch").value = "";
    showPage("help");
    this.render();
    const el = $("#help-" + id);
    if (el) { el.open = true; el.scrollIntoView({ block: "start", behavior: store.get("noAnim", false) ? "auto" : "smooth" }); }
  },
  renderTip(page) {
    $$(".page-tip").forEach((t) => t.remove());
    const txt = PAGE_TIPS[page];
    if (!txt || !store.get("tips", true) || (store.get("tipsHidden", []) || []).includes(page)) return;
    const sec = $("#page-" + page);
    if (!sec) return;
    const t = document.createElement("div");
    t.className = "page-tip";
    t.innerHTML = `<span>💡</span><span class="grow">${esc(txt)}</span><button class="link" data-more>En savoir plus</button><button class="tip-x" title="Ne plus afficher ce conseil">×</button>`;
    const topic = HELP.find((h) => h.page === page);
    $("[data-more]", t).onclick = () => Help.show(topic ? topic.id : "start");
    $(".tip-x", t).onclick = () => { store.set("tipsHidden", [...(store.get("tipsHidden", []) || []), page]); t.remove(); };
    const h1 = $("h1", sec) ? $("h1", sec).closest(".head-row") || $("h1", sec) : null;
    if (h1 && h1.parentNode === sec) h1.after(t); else sec.prepend(t);
  },
};

// ---- visite guidée ----
const TOUR = [
  { t: "Bienvenue dans LensForge 👋", x: "En une minute, voici où se trouve chaque chose. Tu peux passer la visite et la relancer quand tu veux depuis Aide." },
  { sel: 'nav button[data-page="connect"]', page: "connect", t: "Connexion", x: "Commence ici : connecte le PC au Wi-Fi de la caméra, puis « Rechercher » et « Connecter »." },
  { sel: "#camBar", page: "connect", t: "Mon appareil", x: "Ton appareil photo choisi, avec sa compatibilité. « Changer » pour en prendre un autre : les pages s'adaptent." },
  { sel: "#devicesCard", page: "connect", t: "Mes appareils", x: "Chaque caméra connectée est mémorisée avec son nom, son modèle et sa dernière connexion. Donne-lui un nom et des notes avec « Modifier »." },
  { sel: 'nav button[data-page="control"]', t: "Contrôle", x: "Le retour vidéo en direct avec ta LUT, l'histogramme, le zébra, et les boutons Photo et REC." },
  { sel: 'nav button[data-page="settings"]', t: "Réglages caméra", x: "ISO, vitesse, ouverture, balance des blancs… à la molette de la souris." },
  { sel: 'nav button[data-page="presets"]', t: "Presets", x: "Garde tes réglages préférés et rappelle-les en un clic." },
  { sel: 'nav button[data-page="photos"]', t: "Photos", x: "La carte SD en Wi-Fi ou dans un lecteur : aperçu, zoom et copie sur le PC." },
  { sel: 'nav button[data-page="retouch"]', t: "Éditeur photo", x: "Réglages, filtres, recadrage automatique, correction d'objets, texte… puis Enregistrer dans tous les formats." },
  { sel: 'nav button[data-page="focus"]', t: "LensFocus", x: "Empile plusieurs mises au point pour une photo nette de près comme de loin." },
  { sel: 'nav button[data-page="editor"]', t: "LUT", x: "Crée tes looks pour le V-Log et copie-les sur la carte SD avec « Carte SD »." },
  { sel: 'nav button[data-page="prefs"]', t: "Paramètres", x: "Démarrage, apparence, dossiers, performances, sons et sauvegarde de tous tes réglages." },
  { sel: "#btnHelpTop", t: "L'aide, toujours là", x: "Ce bouton (ou la touche F1) ouvre l'aide : guides par fonction, raccourcis et dépannage." },
  { t: "C'est parti ! 🎬", x: "Bonne prise de vue. Les conseils 💡 en haut des pages te guideront au début (tu peux les masquer)." },
];
const Tour = {
  i: 0,
  start() { this.i = 0; $("#tour").classList.remove("hidden"); this.show(); },
  end() { $("#tour").classList.add("hidden"); store.set("tourDone", true); },
  show() {
    const s = TOUR[this.i];
    if (s.page && currentPage !== s.page) showPage(s.page);
    $("#tourStep").textContent = `${this.i + 1} / ${TOUR.length}`;
    $("#tourTitle").textContent = s.t;
    $("#tourText").textContent = s.x;
    $("#tourDots").innerHTML = TOUR.map((_, k) => `<i class="${k === this.i ? "on" : ""}"></i>`).join("");
    $("#tourPrev").disabled = this.i === 0;
    $("#tourNext").textContent = this.i === TOUR.length - 1 ? "Terminer" : "Suivant";
    const hole = $("#tourHole"), card = $("#tourCard");
    const el = s.sel ? $(s.sel) : null;
    card.style.visibility = "hidden";
    requestAnimationFrame(() => {
      const cw = card.offsetWidth, ch = card.offsetHeight, W = innerWidth, H = innerHeight;
      if (!el) {
        hole.style.cssText = `left:${W / 2}px;top:${H / 2}px;width:0;height:0`;
        card.style.left = (W - cw) / 2 + "px"; card.style.top = (H - ch) / 2 + "px";
      } else {
        el.scrollIntoView({ block: "nearest" });
        const r = el.getBoundingClientRect(), p = 6;
        hole.style.cssText = `left:${r.left - p}px;top:${r.top - p}px;width:${r.width + 2 * p}px;height:${r.height + 2 * p}px`;
        let x = r.right + 18, y = r.top + r.height / 2 - ch / 2;
        if (x + cw > W - 12) { x = Math.min(W - cw - 12, Math.max(12, r.left + r.width / 2 - cw / 2)); y = r.bottom + 14; if (y + ch > H - 12) y = r.top - ch - 14; }
        card.style.left = Math.max(12, x) + "px"; card.style.top = Math.min(H - ch - 12, Math.max(12, y)) + "px";
      }
      card.style.visibility = "visible";
    });
  },
  next() { if (this.i >= TOUR.length - 1) return this.end(); this.i++; this.show(); },
  prev() { if (this.i > 0) { this.i--; this.show(); } },
};
$("#tourNext").onclick = () => Tour.next();
$("#tourPrev").onclick = () => Tour.prev();
$("#tourSkip").onclick = () => Tour.end();
window.addEventListener("resize", () => { if (!$("#tour").classList.contains("hidden")) Tour.show(); });
document.addEventListener("keydown", (e) => {
  if (!$("#tour").classList.contains("hidden")) {
    if (e.key === "Escape") Tour.end();
    if (e.key === "ArrowRight" || e.key === "Enter") { e.preventDefault(); Tour.next(); }
    if (e.key === "ArrowLeft") Tour.prev();
    return;
  }
  if (e.key === "F1") { e.preventDefault(); showPage("help"); $("#hSearch").focus(); }
  if (e.key === "Escape" && !$("#modal").classList.contains("hidden")) Modal.close();
});

// ---- fenêtre « Quoi de neuf » et page À propos ----
const Modal = {
  open(html) { $("#modalBody").innerHTML = html; $("#modal").classList.remove("hidden"); },
  close() { $("#modal").classList.add("hidden"); },
};
$("#modalX").onclick = () => Modal.close();
// fermer en cliquant sur le fond seulement si le clic a COMMENCÉ sur le fond
// (sinon, choisir un élément d'un menu qui se referme sous la souris fermait la fenêtre)
let modalDownOnBg = false;
$("#modal").addEventListener("mousedown", (e) => { modalDownOnBg = e.target.id === "modal"; });
$("#modal").onclick = (e) => { if (e.target.id === "modal" && modalDownOnBg) { $("#modal").classList.remove("wide"); Modal.close(); } modalDownOnBg = false; };

const News = {
  list: [],
  async load() { try { this.list = await api("/api/changelog"); } catch (e) { this.list = []; } return this.list; },
  html(entry) { return `<ul class="news">${entry.items.map((i) => `<li>${md(i)}</li>`).join("")}</ul>`; },
  translated(e) { return I18N.isFr || e.items.every((i) => I18N.has(md(i))); },
  renderAbout() {
    $("#aboutNewsVer").textContent = this.list[0] ? I18N.t("version {0}", this.list[0].version) : "";
    const one = (e, k, raw) => `<details class="news-v"${k === 0 ? " open" : ""}${raw ? ' translate="no"' : ""}><summary><b>${esc(e.version)}</b> <span class="muted small">${esc(raw ? e.date : I18N.date(e.date))}</span></summary>${this.html(e)}</details>`;
    const shown = this.list.filter((e) => this.translated(e)), rest = this.list.filter((e) => !this.translated(e));
    $("#aboutNewsList").innerHTML = shown.map((e, k) => one(e, k, false)).join("") +
      (rest.length ? `<details class="news-v"><summary class="muted small">${esc(I18N.t("Versions précédentes (en français)"))}</summary>${rest.map((e) => one(e, 1, true)).join("")}</details>` : "");
  },
  showCurrent() {
    const e = this.list[0];
    if (!e) return;
    Modal.open(`<div class="news-head"><img src="/web/icon.png" alt=""><div><div class="muted small">Mise à jour installée</div><h2 style="margin:0">Quoi de neuf dans la version ${esc(e.version)}</h2></div></div>
      ${this.html(e)}<div class="row mt"><div class="grow"></div><button class="small" id="newsAll">Toutes les versions</button><button class="primary" id="newsOk">Super !</button></div>`);
    $("#newsOk").onclick = () => Modal.close();
    $("#newsAll").onclick = () => { Modal.close(); showPage("about"); $("#aboutNews").scrollIntoView({ block: "start" }); };
  },
};

$("#btnHelpTop").onclick = () => showPage("help");
$("#hTour").onclick = () => Tour.start();
$("#lnkNews").onclick = (e) => { e.preventDefault(); News.showCurrent(); };
$("#hSearch").oninput = (e) => Help.render(e.target.value);
document.addEventListener("pagechange", (e) => Help.renderTip(e.detail));
Help.quick();
Help.render();

document.addEventListener("lumix-ready", async () => {
  await News.load();
  News.renderAbout();
  const ver = STATUS.version || (News.list[0] && News.list[0].version);
  const last = store.get("lastVersion", null);
  store.set("lastVersion", ver);
  const noCam = !store.get("camera", null);
  if (!store.get("tourDone", false) && !last) setTimeout(() => CamWelcome.open(() => Tour.start(), "Bienvenue dans LensForge"), 500);   // tout premier lancement
  else if (last && last !== ver && noCam) setTimeout(() => CamWelcome.open(() => News.showCurrent(), `Nouveau dans la version ${ver}`), 500);
  else if (last && last !== ver) setTimeout(() => News.showCurrent(), 500);             // après une mise à jour
  else if (store.get("askCamera", false) || noCam && !STATUS.connected && store.get("camAsked", 0) < 1) { store.set("camAsked", 1); setTimeout(() => CamWelcome.open(), 500); }
  Help.renderTip(currentPage);
});
window.Help = Help; window.Tour = Tour; window.News = News; window.Modal = Modal;
