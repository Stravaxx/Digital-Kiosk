import 'package:digital_kiosk_manager/src/companion_app.dart';
import 'package:digital_kiosk_manager/src/mobile_session.dart';
import 'package:flutter/foundation.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:flutter/material.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:shared_preferences/shared_preferences.dart';

import 'support/memory_credential_vault.dart';

Future<void> _withTargetPlatform(
  TargetPlatform platform,
  Future<void> Function() body,
) async {
  debugDefaultTargetPlatformOverride = platform;
  try {
    await body();
  } finally {
    debugDefaultTargetPlatformOverride = null;
  }
}

void main() {
  setUp(() {
    TestWidgetsFlutterBinding.ensureInitialized()
      ..platformDispatcher.localeTestValue = const Locale('fr', 'FR')
      ..platformDispatcher.localesTestValue = const [Locale('fr', 'FR')];
    SharedPreferences.setMockInitialValues({});
    pendingPairingIntent.value = null;
  });

  tearDown(() {
    TestWidgetsFlutterBinding.ensureInitialized()
      ..platformDispatcher.clearLocaleTestValue()
      ..platformDispatcher.clearLocalesTestValue();
  });

  testWidgets('shows the HTTP and HTTPS guidance on the welcome screen',
      (tester) async {
    await tester.pumpWidget(
      DigitalKioskManagerApp(
        session: MobileSession(vault: MemoryCredentialVault()),
      ),
    );
    await tester.pumpAndSettle();

    expect(find.text('Bienvenue'), findsOneWidget);
    expect(find.text('Ajouter votre serveur'), findsOneWidget);
    expect(
      find.text(
        'HTTPS et le port 4173 sont utilisés par défaut. HTTP est accepté uniquement sur un réseau privé avec une authentification signée; les données échangées ne sont toutefois pas chiffrées.',
      ),
      findsOneWidget,
    );
    expect(tester.takeException(), isNull);
  });

  testWidgets('rejects public HTTP on Android without an HTTP consent dialog',
      (tester) async {
    await _withTargetPlatform(TargetPlatform.android, () async {
      var requestCount = 0;
      await tester.pumpWidget(
        DigitalKioskManagerApp(
          session: MobileSession(
            vault: MemoryCredentialVault(),
            client: MockClient((_) async {
              requestCount++;
              return http.Response('{"ok":true}', 200);
            }),
          ),
        ),
      );
      await tester.pumpAndSettle();
      await tester.enterText(
        find.byType(TextField),
        'http://public.example.com',
      );
      await tester.tap(find.text('Continuer'));
      await tester.pumpAndSettle();

      expect(
        find.text(
          'HTTP n’est autorisé que pour les hôtes du réseau privé.',
        ),
        findsOneWidget,
      );
      expect(find.text('Connexion à l’instance'), findsNothing);
      expect(requestCount, 0);
      expect(tester.takeException(), isNull);
    });
  });

  testWidgets('blocks public HTTP on desktop without sending a request',
      (tester) async {
    await _withTargetPlatform(TargetPlatform.linux, () async {
      var requestCount = 0;
      await tester.pumpWidget(
        DigitalKioskManagerApp(
          session: MobileSession(
            vault: MemoryCredentialVault(),
            client: MockClient((_) async {
              requestCount++;
              return http.Response('{"ok":true}', 200);
            }),
          ),
        ),
      );
      await tester.pumpAndSettle();
      await tester.enterText(
        find.byType(TextField),
        'http://public.example.com',
      );
      await tester.tap(find.text('Continuer'));
      await tester.pumpAndSettle();

      expect(
        find.text('HTTP n’est autorisé que pour les hôtes du réseau privé.'),
        findsOneWidget,
      );
      expect(requestCount, 0);
      expect(tester.takeException(), isNull);
    });
  });

  testWidgets('removes a legacy plaintext password at startup', (tester) async {
    SharedPreferences.setMockInitialValues({
      'password': 'legacy-plain-text',
    });
    await tester.pumpWidget(
      DigitalKioskManagerApp(
        session: MobileSession(vault: MemoryCredentialVault()),
      ),
    );
    await tester.pumpAndSettle();

    final preferences = await SharedPreferences.getInstance();
    expect(preferences.getString('password'), isNull);
    expect(tester.takeException(), isNull);
  });
}
