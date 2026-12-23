import 'package:firebase_auth/firebase_auth.dart';

import 'cloudflare_api.dart';

/// Shared authenticated Cloudflare API instance for the three mobile apps.
class CloudflareApiProvider {
  CloudflareApiProvider._();

  static final CloudflareApi instance = CloudflareApi(
    idTokenProvider: () async =>
        FirebaseAuth.instance.currentUser?.getIdToken(),
  );
}
