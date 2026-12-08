import 'dart:convert';

import 'package:digital_kiosk_manager/src/companion_app.dart';
import 'package:digital_kiosk_manager/src/mobile_session.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:shared_preferences/shared_preferences.dart';

import 'support/memory_credential_vault.dart';

void main() {
  testWidgets('screen editor is a page and saves its changes', (tester) async {
    SharedPreferences.setMockInitialValues({
      'server_url': 'https://kiosk.example.com',
    });
    final requests = <http.Request>[];
    final session = MobileSession(
      vault: MemoryCredentialVault()
        ..values['mobile.access-token'] = 'manager-token',
      client: MockClient((request) async {
        requests.add(request);
        if (request.url.path == '/api/rooms') {
          return http.Response('{"records":[]}', 200);
        }
        if (request.url.path == '/api/layouts') {
          return http.Response('{"records":[]}', 200);
        }
        return http.Response('{"record":{"id":"screen-id"}}', 200);
      }),
    );
    await session.restore();

    await tester.pumpWidget(MaterialApp(
      home: ScreenEditorPage(
        session: session,
        screen: const {
          'id': 'screen-id',
          'name': 'Lobby Player',
          'data': <String, dynamic>{},
        },
      ),
    ));
    await tester.pumpAndSettle();

    expect(find.byType(Scaffold), findsOneWidget);
    expect(find.text('Lobby Player'), findsWidgets);
    await tester.enterText(
      find.byKey(const ValueKey('screen-name')),
      'Hall principal',
    );
    await tester.tap(find.byType(FilledButton).last);
    await tester.pumpAndSettle();

    expect(requests.map((request) => request.url.path), [
      '/api/rooms',
      '/api/layouts',
      '/api/screens/screen-id',
    ]);
    expect(requests.last.method, 'PUT');
    expect(jsonDecode(requests.last.body), {
      'name': 'Hall principal',
      'roomId': null,
      'layoutId': null,
    });
    session.dispose();
  });
}
