class PairingTicket {
  const PairingTicket({
    required this.pin,
    this.ticketId,
    this.pairingSessionId,
    this.deviceId,
  });

  final String pin;
  final String? ticketId;
  final String? pairingSessionId;
  final String? deviceId;

  static PairingTicket? parse(String value) {
    final raw = value.trim();
    if (RegExp(r'^\d{6}$|^\d{8}$').hasMatch(raw)) {
      return PairingTicket(pin: raw);
    }

    final uri = Uri.tryParse(raw);
    if (uri == null) return null;

    final isAppLink = uri.scheme == 'digital-kiosk' && uri.host == 'pair';
    final ticketId = uri.queryParameters['ticketId'];
    final pairingSessionId = uri.queryParameters['pairingSessionId'];
    final isBrowserFallback = (uri.scheme == 'https' || uri.scheme == 'http') &&
        uri.path.endsWith('/screens') &&
        (ticketId?.isNotEmpty == true || pairingSessionId?.isNotEmpty == true);
    if (!isAppLink && !isBrowserFallback) return null;

    final pin = uri.queryParameters['pin'] ?? '';
    final deviceId = uri.queryParameters['deviceId'];
    if (!RegExp(r'^\d{8}$').hasMatch(pin) &&
        (ticketId?.isNotEmpty ?? false) == false &&
        (pairingSessionId?.isNotEmpty ?? false) == false) {
      return null;
    }

    return PairingTicket(
      pin: pin,
      ticketId: ticketId,
      pairingSessionId: pairingSessionId,
      deviceId: deviceId,
    );
  }
}
