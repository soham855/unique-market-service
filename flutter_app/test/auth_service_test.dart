import 'package:flutter_test/flutter_test.dart';
import 'package:supabase_flutter/supabase_flutter.dart';
import 'package:instant_services/services/auth_service.dart';

void main() {
  late AuthService auth;

  setUp(() {
    auth = AuthService(
      SupabaseClient(
        'https://example.supabase.co',
        'test-publishable-key',
      ),
    );
  });

  group('AuthService phone normalization', () {
    test('adds the India country code to a 10-digit mobile number', () {
      expect(auth.normalizePhone('9876543210'), '+919876543210');
    });

    test('normalizes a leading zero mobile number', () {
      expect(auth.normalizePhone('09876543210'), '+919876543210');
    });

    test('preserves an existing country code and removes formatting', () {
      expect(auth.normalizePhone('+91 98765-43210'), '+919876543210');
    });
  });

  test('identifies email login identifiers', () {
    expect(auth.isEmail('support@example.com'), isTrue);
    expect(auth.isEmail('9876543210'), isFalse);
  });
}
