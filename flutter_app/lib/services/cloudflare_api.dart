import 'dart:convert';
import 'dart:typed_data';

import 'package:http/http.dart' as http;

/// Authenticated client for the Unique Market Cloudflare Worker API.
///
/// The token provider must return a Firebase ID token (not an access token
/// from another identity provider). This client is intentionally additive:
/// the existing Supabase-backed screens remain untouched until each workflow
/// has a tested Cloudflare equivalent.
class CloudflareApi {
  CloudflareApi({
    required Future<String?> Function() idTokenProvider,
    http.Client? httpClient,
    this.baseUrl = 'https://unique-market-api.uniquemarket-amc.workers.dev',
  })  : _idTokenProvider = idTokenProvider,
        _http = httpClient ?? http.Client();

  final Future<String?> Function() _idTokenProvider;
  final http.Client _http;
  final String baseUrl;

  Uri _uri(String path, [Map<String, String>? query]) {
    final normalized = path.startsWith('/') ? path : '/$path';
    return Uri.parse('$baseUrl$normalized').replace(queryParameters: query);
  }

  Future<Map<String, String>> _headers({bool json = true}) async {
    final token = await _idTokenProvider();
    if (token == null || token.trim().isEmpty) {
      throw CloudflareApiException(401, 'Please sign in again.');
    }
    return <String, String>{
      'Authorization': 'Bearer ${token.trim()}',
      if (json) 'Content-Type': 'application/json',
      'Accept': 'application/json',
    };
  }

  Future<dynamic> _request(
    String method,
    String path, {
    Map<String, String>? query,
    Object? body,
  }) async {
    final headers = await _headers();
    final uri = _uri(path, query);
    late http.Response response;
    switch (method) {
      case 'GET':
        response = await _http.get(uri, headers: headers);
        break;
      case 'POST':
        response = await _http.post(uri, headers: headers, body: jsonEncode(body ?? const {}));
        break;
      case 'PATCH':
        response = await _http.patch(uri, headers: headers, body: jsonEncode(body ?? const {}));
        break;
      default:
        throw ArgumentError('Unsupported HTTP method: $method');
    }
    dynamic decoded;
    try {
      decoded = response.body.isEmpty ? null : jsonDecode(response.body);
    } on FormatException {
      decoded = response.body;
    }
    if (response.statusCode < 200 || response.statusCode >= 300) {
      final message = decoded is Map
          ? (decoded['error'] ?? decoded['message'] ?? 'Request failed').toString()
          : 'Request failed';
      throw CloudflareApiException(response.statusCode, message);
    }
    return decoded;
  }

  Future<Map<String, dynamic>> me() async =>
      _map(await _request('GET', '/v1/auth/me'));

  Future<List<Map<String, dynamic>>> customerTickets() async =>
      _list(await _request('GET', '/v1/customer/tickets'));

  Future<Map<String, dynamic>> createComplaint(Map<String, dynamic> payload) async =>
      _map(await _request('POST', '/v1/customer/complaints', body: payload));

  Future<List<Map<String, dynamic>>> technicianJobs() async =>
      _list(await _request('GET', '/v1/technician/jobs'));

  Future<Map<String, dynamic>> updateTechnicianJob(
    String complaintId,
    String status,
  ) async =>
      _map(await _request(
        'PATCH',
        '/v1/technician/jobs/${Uri.encodeComponent(complaintId)}/status',
        body: {'status': status},
      ));

  Future<List<Map<String, dynamic>>> adminComplaints() async =>
      _list(await _request('GET', '/v1/admin/complaints'));

  Future<List<Map<String, dynamic>>> adminTechnicians() async =>
      _list(await _request('GET', '/v1/admin/technicians'));

  Future<Map<String, dynamic>> assignComplaint({
    required String complaintId,
    required String technicianId,
    String? scheduledVisitAt,
  }) async =>
      _map(await _request(
        'POST',
        '/v1/admin/complaints/${Uri.encodeComponent(complaintId)}/assign',
        body: {
          'technician_id': technicianId,
          if (scheduledVisitAt != null) 'scheduled_visit_at': scheduledVisitAt,
        },
      ));

  Future<List<Map<String, dynamic>>> notifications() async =>
      _list(await _request('GET', '/v1/notifications'));

  Future<Map<String, dynamic>> uploadFile({
    required String key,
    required Uint8List bytes,
    required String contentType,
  }) async {
    final tokenHeaders = await _headers(json: false);
    final uri = _uri('/v1/files', {'key': key});
    final response = await _http.post(
      uri,
      headers: {...tokenHeaders, 'Content-Type': contentType},
      body: bytes,
    );
    dynamic decoded;
    try {
      decoded = response.body.isEmpty ? null : jsonDecode(response.body);
    } on FormatException {
      decoded = response.body;
    }
    if (response.statusCode < 200 || response.statusCode >= 300) {
      final message = decoded is Map
          ? (decoded['error'] ?? decoded['message'] ?? 'File upload failed').toString()
          : 'File upload failed';
      throw CloudflareApiException(response.statusCode, message);
    }
    return _map(decoded);
  }

  static Map<String, dynamic> _map(dynamic value) {
    if (value is Map<String, dynamic>) {
      final data = value['data'] ?? value['user'];
      if (data is Map) return Map<String, dynamic>.from(data);
      return value;
    }
    if (value is Map) {
      final map = Map<String, dynamic>.from(value);
      final data = map['data'] ?? map['user'];
      if (data is Map) return Map<String, dynamic>.from(data);
      return map;
    }
    throw const FormatException('Expected a JSON object from the API.');
  }

  static List<Map<String, dynamic>> _list(dynamic value) {
    final rows = value is Map ? (value['data'] ?? value['items'] ?? value['results']) : value;
    if (rows is! List) throw const FormatException('Expected a JSON list from the API.');
    return rows.map((row) => Map<String, dynamic>.from(row as Map)).toList();
  }

  void close() => _http.close();
}

class CloudflareApiException implements Exception {
  const CloudflareApiException(this.statusCode, this.message);
  final int statusCode;
  final String message;

  @override
  String toString() => 'Cloudflare API ($statusCode): $message';
}
