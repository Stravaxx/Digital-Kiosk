import 'package:digital_kiosk_manager/src/mobile_accounts.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:shared_preferences/shared_preferences.dart';

import 'support/memory_credential_vault.dart';

void main() {
  setUp(() => SharedPreferences.setMockInitialValues({}));

  test('keeps server and account credentials isolated per profile', () async {
    final vault = MemoryCredentialVault();
    final accounts = MobileAccountsManager(vault: vault);
    await accounts.restore();

    final first = accounts.activeProfile!;
    await first.session.setServerUrl('https://first.example.com');
    vault.values['mobile.access-token'] = 'first-account-token';

    final second = await accounts.addProfile();
    await second.session.setServerUrl('https://second.example.com');
    vault.values['mobile.profile.${second.id}.access-token'] =
        'second-account-token';

    final storedIds = (await SharedPreferences.getInstance())
        .getStringList('mobile.account-profiles');
    expect(storedIds, [first.id, second.id]);
    accounts.dispose();

    final restored = MobileAccountsManager(vault: vault);
    await restored.restore();

    expect(restored.profiles, hasLength(2));
    expect(restored.profiles[0].session.serverUrl,
        'https://first.example.com:4173');
    expect(restored.profiles[0].session.accessToken, 'first-account-token');
    expect(
      restored.profiles[1].session.serverUrl,
      'https://second.example.com:4173',
    );
    expect(restored.profiles[1].session.accessToken, 'second-account-token');
    expect(restored.activeProfile?.id, second.id);
    restored.dispose();
  });
}
