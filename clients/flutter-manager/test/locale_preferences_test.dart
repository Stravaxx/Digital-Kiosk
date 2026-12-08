import 'package:flutter_test/flutter_test.dart';
import 'package:digital_kiosk_manager/src/locale_preferences.dart';

void main() {
  group('locale preferences', () {
    test('keeps an explicit supported choice above system detection', () {
      expect(
        resolveLocalePreference(
          savedPreference: 'fr-FR',
          systemLocale: 'fr-FR',
        ),
        'fr-FR',
      );
      expect(
        resolveLocalePreference(
          savedPreference: 'en-US',
          systemLocale: 'fr-FR',
        ),
        'en-US',
      );
    });

    test('detects the supported system language and normalizes variants', () {
      expect(
        resolveLocalePreference(
          savedPreference: null,
          systemLocale: 'en-CA',
        ),
        'en-US',
      );
      expect(normalizeLocaleTag('fr_CA'), 'fr-FR');
      expect(normalizeLocaleTag('en-GB'), 'en-US');
    });

    test('uses a stable French fallback for unsupported or invalid locales',
        () {
      expect(normalizeLocaleTag('../../secret'), 'fr-FR');
      expect(normalizeLocaleTag('ar'), 'fr-FR');
      expect(normalizeLocaleTag('en-US.json'), 'fr-FR');
      expect(
        resolveLocalePreference(
          savedPreference: 'not-a-locale',
          systemLocale: 'de-DE',
        ),
        'fr-FR',
      );
    });

    test('only accepts the automatic choice and registered locales', () {
      expect(isValidLocalePreference('system'), isTrue);
      expect(isValidLocalePreference('fr-FR'), isTrue);
      expect(isValidLocalePreference('en-US'), isTrue);
      expect(isValidLocalePreference('../../secret'), isFalse);
      expect(isValidLocalePreference('en-US.json'), isFalse);
    });
  });
}
