import 'package:flutter_test/flutter_test.dart';
import 'package:digital_kiosk_manager/src/pairing_ticket.dart';

void main() {
  test('parses a six-digit PIN entered manually', () {
    final ticket = PairingTicket.parse('123456');

    expect(ticket?.pin, '123456');
    expect(ticket?.pairingSessionId, isNull);
  });

  test('parses the current eight-digit Player PIN', () {
    final ticket = PairingTicket.parse('12345678');

    expect(ticket?.pin, '12345678');
    expect(ticket?.ticketId, isNull);
  });

  test('parses the player deep-link payload', () {
    final ticket = PairingTicket.parse(
      'digital-kiosk://pair?ticketId=ticket-1&deviceId=screen-1&pin=12345678&source=mobile',
    );

    expect(ticket?.ticketId, 'ticket-1');
    expect(ticket?.deviceId, 'screen-1');
    expect(ticket?.pin, '12345678');
  });

  test('continues to parse legacy pairing-session app links', () {
    final ticket = PairingTicket.parse(
      'digital-kiosk://pair?pairingSessionId=pair-1&deviceId=screen-1&pin=12345678',
    );

    expect(ticket?.pairingSessionId, 'pair-1');
  });

  test('rejects unrelated or malformed QR content', () {
    expect(PairingTicket.parse('https://example.org'), isNull);
    expect(PairingTicket.parse('https://example.org/?pin=123456'), isNull);
    expect(PairingTicket.parse('12A456'), isNull);
  });
}
