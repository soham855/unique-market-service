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
      case 'DELETE':
        response = await _http.delete(uri, headers: headers, body: jsonEncode(body ?? const {}));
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

  Future<Map<String, dynamic>> customerProfile() async =>
      _map(await _request('GET', '/v1/customer/profile'));

  Future<Map<String, dynamic>> technicianProfile() async =>
      _map(await _request('GET', '/v1/technician/profile'));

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

  Future<List<Map<String, dynamic>>> adminComplaints({String? status}) async =>
      _list(await _request('GET', '/v1/admin/complaints', query: status == null || status == 'All' ? null : {'status': status}));

  Future<List<Map<String, dynamic>>> adminTechnicians() async =>
      _list(await _request('GET', '/v1/admin/technicians'));

  Future<Map<String, dynamic>> assignComplaint({
    required String complaintId,
    required String technicianId,
    String? scheduledVisitAt,
    String? note,
  }) async =>
      _map(await _request(
        'POST',
        '/v1/admin/complaints/${Uri.encodeComponent(complaintId)}/assign',
        body: {
          'technician_id': technicianId,
          if (scheduledVisitAt != null) 'scheduled_visit_at': scheduledVisitAt,
          if (note != null) 'note': note,
        },
      ));

  Future<List<Map<String, dynamic>>> notifications() async =>
      _list(await _request('GET', '/v1/notifications'));

  Future<Uint8List> downloadFile(String key) async {
    final headers = await _headers(json: false);
    final response = await _http.get(_uri('/v1/files', {'key': key}), headers: headers);
    if (response.statusCode < 200 || response.statusCode >= 300) {
      var message = 'File download failed';
      try {
        final decoded = jsonDecode(response.body);
        if (decoded is Map) message = (decoded['error'] ?? decoded['message'] ?? message).toString();
      } catch (_) {}
      throw CloudflareApiException(response.statusCode, message);
    }
    return Uint8List.fromList(response.bodyBytes);
  }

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


  Future<Map<String, dynamic>?> customerComplaint(String id) async {
    final result = _map(await _request('GET', '/v1/customer/complaints/${Uri.encodeComponent(id)}'));
    return result;
  }

  Future<Map<String, dynamic>?> customerVisit(String id) async {
    final result = _map(await _request('GET', '/v1/customer/complaints/${Uri.encodeComponent(id)}/visit'));
    if (result.containsKey('id')) return result;
    return result['data'] is Map ? Map<String, dynamic>.from(result['data']) : null;
  }

  Future<List<Map<String, dynamic>>> customerPayments(String id) async =>
      _list(await _request('GET', '/v1/customer/complaints/${Uri.encodeComponent(id)}/payments'));

  Future<void> verifyCustomerCashPaymentOtp(String paymentId, String otp) async {
    await _request('POST',
      '/v1/customer/payments/${Uri.encodeComponent(paymentId)}/verify-otp',
      body: {'otp': otp});
  }

  Future<Map<String, dynamic>> recordCustomerPayment(String id, {
    required double amount, required String mode, String? referenceNo,
  }) async => _map(await _request('POST',
      '/v1/customer/complaints/${Uri.encodeComponent(id)}/payments',
      body: {'amount': amount, 'mode': mode, if (referenceNo != null) 'reference_no': referenceNo}));

  Future<Map<String, dynamic>?> customerServiceReport(String id) async {
    final result = _map(await _request('GET', '/v1/customer/complaints/${Uri.encodeComponent(id)}/report'));
    if (result.containsKey('id')) return result;
    return result['data'] is Map ? Map<String, dynamic>.from(result['data']) : null;
  }

  Future<Map<String, dynamic>?> customerReview(String id) async {
    final result = _map(await _request('GET', '/v1/customer/complaints/${Uri.encodeComponent(id)}/review'));
    if (result.containsKey('id')) return result;
    return result['data'] is Map ? Map<String, dynamic>.from(result['data']) : null;
  }

  Future<Map<String, dynamic>> saveCustomerReview(String id, int rating, {String? feedback}) async =>
      _map(await _request('POST', '/v1/customer/complaints/${Uri.encodeComponent(id)}/review',
          body: {'rating': rating, if (feedback != null) 'feedback': feedback}));

  Future<List<Map<String, dynamic>>> customerAmc() async =>
      _list(await _request('GET', '/v1/customer/amc'));

  Future<List<Map<String, dynamic>>> customerAmcRenewals() async =>
      _list(await _request('GET', '/v1/customer/amc/renewals'));

  Future<void> requestAmcRenewal(String id, {String? notes}) async {
    await _request('POST', '/v1/customer/amc/${Uri.encodeComponent(id)}/renew',
        body: {if (notes != null) 'notes': notes});
  }

  Future<List<Map<String, dynamic>>> technicianPayments() async =>
      _list(await _request('GET', '/v1/technician/payments'));

  Future<void> requestTechnicianCashPaymentOtp(String paymentId) async {
    await _request('POST',
      '/v1/technician/payments/${Uri.encodeComponent(paymentId)}/request-otp',
      body: const {});
  }

  Future<Map<String, dynamic>> submitTechnicianPayment(String complaintId, {
    required double amount,
    required String mode,
    String? referenceNo,
    String? notes,
  }) async => _map(await _request(
        'POST',
        '/v1/technician/jobs/${Uri.encodeComponent(complaintId)}/payments',
        body: {
          'amount': amount,
          'mode': mode,
          if (referenceNo != null) 'reference_no': referenceNo,
          if (notes != null) 'notes': notes,
        },
      ));

  Future<List<Map<String, dynamic>>> technicianCompletedJobs() async =>
      _list(await _request('GET', '/v1/technician/completed-jobs'));

  Future<List<Map<String, dynamic>>> technicianReports() async =>
      _list(await _request('GET', '/v1/technician/reports'));

  Future<Map<String, dynamic>?> technicianReport(String complaintId) async {
    final result = _map(await _request('GET',
        '/v1/technician/jobs/${Uri.encodeComponent(complaintId)}/report'));
    if (result.containsKey('id')) return result;
    return result['data'] is Map ? Map<String, dynamic>.from(result['data']) : null;
  }

  Future<Map<String, dynamic>> startTechnicianVisit(String complaintId, {String? diagnosis}) async =>
      _map(await _request('POST', '/v1/technician/jobs/${Uri.encodeComponent(complaintId)}/report',
          body: {if (diagnosis != null) 'diagnosis': diagnosis}));

  Future<void> updateTechnicianReport(String reportId, Map<String, dynamic> fields) async {
    await _request('PATCH', '/v1/technician/reports/${Uri.encodeComponent(reportId)}', body: fields);
  }

  Future<void> verifyTechnicianCustomerOtp(String reportId, String otp) async {
    await _request('POST', '/v1/technician/reports/${Uri.encodeComponent(reportId)}/verify-otp', body: {'otp': otp});
  }

  Future<void> completeTechnicianVisit(String complaintId, {
    String? workDone, String? partsUsed, double labourAmount = 0, double otherAmount = 0,
  }) async {
    await _request('POST', '/v1/technician/jobs/${Uri.encodeComponent(complaintId)}/complete',
        body: {'work_done': workDone, 'parts_used': partsUsed,
          'labour_amount': labourAmount, 'other_amount': otherAmount});
  }

  Future<List<Map<String, dynamic>>> adminLegacyFiles() async =>
      _list(await _request('GET', '/v1/admin/legacy-files'));

  Future<Map<String, dynamic>> adminSummary() async =>
      _map(await _request('GET', '/v1/admin/summary'));

  Future<List<Map<String, dynamic>>> adminCustomers() async =>
      _list(await _request('GET', '/v1/admin/customers'));

  Future<List<Map<String, dynamic>>> adminPayments({String? status}) async =>
      _list(await _request('GET', '/v1/admin/payments', query: status == null ? null : {'status': status}));

  Future<void> adminUpdatePayment(String id, String status) async {
    await _request('PATCH', '/v1/admin/payments/${Uri.encodeComponent(id)}', body: {'status': status});
  }

  Future<List<Map<String, dynamic>>> adminReport(String type) async =>
      _list(await _request('GET', '/v1/admin/reports/${Uri.encodeComponent(type)}'));

  Future<List<Map<String, dynamic>>> adminAmcRenewals() async =>
      _list(await _request('GET', '/v1/admin/amc-renewals'));

  Future<void> adminUpdateAmcRenewal(String id, String status) async {
    await _request('PATCH', '/v1/admin/amc-renewals/${Uri.encodeComponent(id)}', body: {'status': status});
  }

  Future<void> registerDeviceToken(String token, String platform) async {
    await _request('POST', '/v1/device-tokens', body: {'token': token, 'platform': platform});
  }

  Future<void> removeDeviceToken(String token) async {
    await _request('DELETE', '/v1/device-tokens', body: {'token': token});
  }

  Future<void> markAllNotificationsRead() async {
    await _request('PATCH', '/v1/notifications/read-all', body: const {});
  }

  Future<void> markNotificationRead(String id) async {
    await _request('PATCH', '/v1/notifications/${Uri.encodeComponent(id)}/read', body: const {});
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
