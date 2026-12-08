const supportedLocaleTags = <String>{'fr-FR', 'en-US'};

bool isValidLocalePreference(String value) =>
    value == 'system' || supportedLocaleTags.contains(value);

String normalizeLocaleTag(String? value) {
  if (value == null || value.isEmpty) return 'fr-FR';
  final normalized = value.replaceAll('_', '-');
  final parts = normalized.split('-');
  if (!RegExp(r'^[A-Za-z]{2,3}$').hasMatch(parts.first) ||
      parts.skip(1).any(
            (part) =>
                part.isEmpty ||
                part.length > 8 ||
                !RegExp(r'^[A-Za-z0-9]+$').hasMatch(part),
          )) {
    return 'fr-FR';
  }
  final language = parts.first.toLowerCase();
  if (language == 'fr') return 'fr-FR';
  if (language == 'en') return 'en-US';
  return 'fr-FR';
}

String resolveLocalePreference({
  required String? savedPreference,
  required String systemLocale,
}) {
  if (savedPreference != null &&
      supportedLocaleTags.contains(savedPreference)) {
    return savedPreference;
  }
  return normalizeLocaleTag(systemLocale);
}
