// Traductions : l'application est écrite en français ; assets/i18n/<langue>.json associe chaque texte
// français à sa traduction (mêmes fichiers que LensForge sur PC, copiés au moment de la construction).
import 'dart:convert';
import 'dart:ui' as ui;

import 'package:flutter/services.dart';

class I18n {
  static const langs = ['fr', 'en', 'de', 'it', 'es', 'pt'];
  static const names = {'fr': 'Français', 'en': 'English', 'de': 'Deutsch', 'it': 'Italiano', 'es': 'Español', 'pt': 'Português'};
  static String lang = 'fr';
  static Map<String, String> _dict = {};

  static String systemLang() {
    final l = ui.PlatformDispatcher.instance.locale.languageCode;
    return langs.contains(l) ? l : 'en';
  }

  static Future<void> load(String? wanted) async {
    lang = (wanted != null && langs.contains(wanted)) ? wanted : systemLang();
    _dict = {};
    if (lang == 'fr') return;
    try {
      final text = await rootBundle.loadString('assets/i18n/$lang.json');
      _dict = (jsonDecode(text) as Map<String, dynamic>).map((k, v) => MapEntry(k, v.toString()));
    } catch (_) {
      _dict = {};
    }
  }
}

/// Texte traduit ; {0}, {1}… sont remplacés par les valeurs.
String t(String fr, [List<Object?> vals = const []]) {
  var s = I18n._dict[fr] ?? I18n._dict[fr.replaceAll(RegExp(r'\s+'), ' ').trim()] ?? fr;
  for (var i = 0; i < vals.length; i++) {
    s = s.replaceAll('{$i}', '${vals[i] ?? ''}');
  }
  return s;
}
