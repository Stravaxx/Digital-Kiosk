import 'package:digital_kiosk_manager/src/mobile_localization.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';

void main() {
  test('every companion message has French and English text', () {
    expect(companionCatalogIsComplete, isTrue);
  });

  testWidgets('selects the English catalog and interpolates values as text',
      (tester) async {
    const untrustedValue = '<script>not executable</script>';
    await tester.pumpWidget(
      MaterialApp(
        locale: const Locale('en', 'US'),
        home: Builder(
          builder: (context) => Text(
            companionText(
              context,
              CompanionMessage.ticketDetected,
              parameters: {'device': untrustedValue, 'pin': 'PIN 1234'},
            ),
          ),
        ),
      ),
    );

    expect(
      find.text(
        'Ticket detected · $untrustedValue · PIN 1234',
        findRichText: true,
      ),
      findsOneWidget,
    );
  });

  testWidgets('localizes stable mobile error codes and parameters',
      (tester) async {
    late String networkError;
    late String requestError;
    await tester.pumpWidget(
      MaterialApp(
        locale: const Locale('en', 'US'),
        home: Builder(
          builder: (context) {
            networkError = companionErrorText(
              context,
              MobileErrorCode.networkUnavailable,
            );
            requestError = companionErrorText(
              context,
              MobileErrorCode.requestFailed,
              statusCode: 429,
            );
            return const SizedBox();
          },
        ),
      ),
    );

    expect(networkError, 'Server unavailable');
    expect(requestError, 'The request failed (429).');
  });
}
