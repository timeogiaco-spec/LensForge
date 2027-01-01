// Lumix Studio - catalogue des valeurs possibles pour chaque reglage.
// Les codes viennent du protocole Wi-Fi des Lumix ; si la camera refuse une
// valeur, la molette passe automatiquement a la suivante.
"use strict";

const Catalog = (() => {
  const SHUTTER = ['30"', '25"', '20"', '15"', '13"', '10"', '8"', '6"', '5"', '4"', '3.2"', '2.5"', '2"', '1.6"', '1.3"',
    '1"', '0.8"', '0.6"', '0.5"', '0.4"', '0.3"', "1/4", "1/5", "1/6", "1/8", "1/10", "1/13", "1/15", "1/20", "1/25",
    "1/30", "1/40", "1/50", "1/60", "1/80", "1/100", "1/125", "1/160", "1/200", "1/250", "1/320", "1/400", "1/500",
    "1/640", "1/800", "1/1000", "1/1250", "1/1600", "1/2000", "1/2500", "1/3200", "1/4000", "1/5000", "1/6400", "1/8000"];
  const SHUTTER_K0 = -15; // 30" = Tv -5 = -15 tiers de stop
  const APERTURE = ["1.0", "1.1", "1.2", "1.4", "1.6", "1.8", "2.0", "2.2", "2.5", "2.8", "3.2", "3.5", "4.0", "4.5",
    "5.0", "5.6", "6.3", "7.1", "8.0", "9.0", "10", "11", "13", "14", "16", "18", "20", "22"];

  // valeur "n/256" en tiers de stop (APEX x 256)
  const thirdsFromCode = (code) => { const m = /^(-?\d+)\/256$/.exec(code || ""); return m ? Math.round(+m[1] * 3 / 256) : null; };
  const codeVariants = (k) => { const n = Math.round(k * 256 / 3); return [`${n}/256`, `${n + 1}/256`, `${n - 1}/256`]; };

  const list = (pairs) => pairs.map(([v, label, short]) => ({ v, label: label ?? v, s: short }));
  const ONOFF = list([["on", "On"], ["off", "Off"]]);

  const DEFS = {
    iso: { label: "ISO", short: "ISO", options: list([["auto", "Auto"], ...["50", "64", "80", "100", "125", "160", "200", "250", "320", "400",
      "500", "640", "800", "1000", "1250", "1600", "2000", "2500", "3200", "4000", "5000", "6400", "8000", "10000", "12800",
      "16000", "20000", "25600", "32000", "40000", "51200"].map((x) => [x])]) },
    shtrspeed: { label: "Vitesse d'obturation", short: "Vitesse",
      options: SHUTTER.map((label, i) => ({ v: codeVariants(i + SHUTTER_K0)[0], label, variants: codeVariants(i + SHUTTER_K0) })),
      format: (code) => { const k = thirdsFromCode(code); const i = k === null ? -1 : k - SHUTTER_K0; return SHUTTER[i] || code; },
      match: (code) => { const k = thirdsFromCode(code); return k === null ? -1 : k - SHUTTER_K0; } },
    focal: { label: "Ouverture", short: "Ouverture",
      options: APERTURE.map((a, k) => ({ v: codeVariants(k)[0], label: "f/" + a, variants: codeVariants(k) })),
      format: (code) => { const k = thirdsFromCode(code); return k !== null && APERTURE[k] ? "f/" + APERTURE[k] : code; },
      match: (code) => thirdsFromCode(code) ?? -1 },
    whitebalance: { label: "Balance des blancs", short: "Bal. blancs", options: list([["auto", "Auto"], ["daylight", "Lumière du jour", "Jour"],
      ["cloudy", "Nuageux"], ["shade", "Ombre"], ["halogen", "Incandescent", "Incand."], ["incandescent", "Incandescent", "Incand."], ["flash", "Flash"],
      ["white_set1", "Personnalisée 1", "Perso 1"], ["white_set2", "Personnalisée 2", "Perso 2"], ["white_set3", "Personnalisée 3", "Perso 3"],
      ["white_set4", "Personnalisée 4", "Perso 4"], ["color_temp", "Température (K)", "Kelvin"]]) },
    exposure: { label: "Correction d'exposition", short: "Expo ±", options: list(Array.from({ length: 31 }, (_, i) => {
      const v = i - 15; return [String(v), v === 0 ? "0" : (v > 0 ? "+" : "−") + Math.abs(v) + "/3"]; })),
      note: "Valeur en tiers de stop si ta caméra suit le format habituel" },
    photostyle: { label: "Style photo", short: "Style", options: list([["standard", "Standard"], ["vivid", "Éclatant"], ["natural", "Naturel"],
      ["flat", "Plat"], ["landscape", "Paysage"], ["portrait", "Portrait"], ["monochrome", "Monochrome"], ["l_monochrome", "L.Monochrome"],
      ["l_monochrome_d", "L.Monochrome D"], ["cinelike_d2", "Cinelike D2"], ["cinelike_v2", "Cinelike V2"], ["like709", "Like709"],
      ["vlog", "V-Log"], ["hlg", "HLG"]].map(([v, l]) => [v, l, l.replace("Cinelike ", "Cine ")])) },
    focusmode: { label: "Mise au point", short: "Mise au point", options: list([["afs", "AFS (vue par vue)", "AFS"], ["aff", "AFF (flexible)", "AFF"],
      ["afc", "AFC (continu)", "AFC"], ["mf", "MF (manuel)", "MF"]]) },
    afmode: { label: "Mode AF", short: "Mode AF", options: list([["face", "Visage/œil"], ["tracking", "Suivi"], ["225area", "225 zones"],
      ["zone", "Zone"], ["zone_h", "Zone horizontale"], ["zone_v", "Zone verticale"], ["1area_plus", "1 zone +"], ["1area", "1 zone"],
      ["pinpoint", "Précis"]]) },
    quality: { label: "Qualité photo", short: "Qualité", options: list([["raw_fine", "RAW + Fine"], ["raw_std", "RAW + Standard"],
      ["raw", "RAW"], ["fine", "Fine"], ["standard", "Standard"]]) },
    drive_mode: { label: "Mode d'entraînement", short: "Rafale", options: list([["single", "Vue par vue"], ["burst", "Rafale"],
      ["6k_photo", "Photo 6K"], ["4k_photo", "Photo 4K"], ["self_timer", "Retardateur"]]) },
    peaking: { label: "Peaking", short: "Peaking", options: ONOFF },
    zebra: { label: "Zébra", short: "Zébra", options: list([["off", "Off"], ["zebra1", "Zébra 1"], ["zebra2", "Zébra 2"], ["zebra1_2", "Zébra 1+2"]]) },
    stabilizer: { label: "Stabilisation", short: "Stab.", options: ONOFF },
    silent_mode: { label: "Mode silencieux", short: "Silencieux", options: ONOFF },
    mf_assist: { label: "Assistance MF", short: "Assist. MF", options: ONOFF },
    liveviewsize: { label: "Qualité du direct", short: "Direct", options: list([["qvga", "Basse (QVGA)"], ["vga", "Normale (VGA)"], ["hd", "Haute (HD)"]]) },
  };

  function def(type) {
    return DEFS[type] || { label: type, short: type, options: [] };
  }

  // Liste d'options garantie de contenir la valeur actuelle
  function options(type, current) {
    const d = def(type);
    const opts = d.options.slice();
    if (current != null && current !== "" && indexOf(type, current) === -1) opts.unshift({ v: current, label: format(type, current) });
    return opts;
  }

  function indexOf(type, value, opts) {
    const d = def(type);
    opts = opts || d.options;
    let i = opts.findIndex((o) => o.v === value);
    if (i === -1 && d.match) {
      const k = d.match(value);
      if (k >= 0 && opts === d.options) i = k < opts.length ? k : -1;
      else if (k >= 0) i = opts.findIndex((o) => o.label === format(type, value));
    }
    return i;
  }

  function format(type, value) {
    const d = def(type);
    if (value == null) return "—";
    if (d.format) return d.format(value);
    const o = d.options.find((x) => x.v === value);
    return o ? o.label : String(value);
  }

  return { def, options, indexOf, format, DEFS };
})();
