import 'package:firebase_auth/firebase_auth.dart';

import 'cloudflare_api_provider.dart';
import 'cloudflare_auth_service.dart';

class AuthUser {
  const AuthUser(this.id);
  final String id;
}

class AuthResult {
  const AuthResult(this.user);
  final AuthUser? user;
}

/// Phone OTP authentication is handled by Firebase; roles are resolved by the
/// Cloudflare Worker against the migrated profiles table.
class AuthService {
  AuthService([Object? legacyClient]);

  final _auth = CloudflareAuthService();
  final _api = CloudflareApiProvider.instance;

  bool isEmail(String identifier) => identifier.trim().contains('@');

  String normalizePhone(String value) {
    var phone = value.trim().replaceAll(RegExp(r'[\\s()-]'), '');
    if (phone.startsWith('0')) phone = '+91${phone.substring(1)}';
    if (!phone.startsWith('+')) phone = '+91$phone';
    return phone;
  }

  Future<void> sendOtp(String identifier) async {
    if (isEmail(identifier)) {
      throw UnsupportedError('Please sign in with your registered mobile number.');
    }
    await _auth.sendOtp(normalizePhone(identifier));
  }

  Future<AuthResult> verifyOtp({
    required String identifier,
    required String token,
    String expectedRole = 'customer',
  }) async {
    if (isEmail(identifier)) {
      throw UnsupportedError('Please sign in with your registered mobile number.');
    }
    await _auth.verifyOtp(smsCode: token, expectedRole: expectedRole);
    final user = FirebaseAuth.instance.currentUser;
    return AuthResult(user == null ? null : AuthUser(user.uid));
  }

  Future<void> signOut() => FirebaseAuth.instance.signOut();

  Future<String?> resolveRole(String userId) async {
    try {
      final profile = await _api.me();
      return profile['role']?.toString().toLowerCase();
    } catch (_) {
      return null;
    }
  }
}
