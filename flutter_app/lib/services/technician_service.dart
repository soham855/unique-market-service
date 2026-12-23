import 'dart:typed_data';

import 'package:firebase_auth/firebase_auth.dart';
import 'package:geolocator/geolocator.dart';

import 'cloudflare_api_provider.dart';

/// Technician operations use Cloudflare API; GPS verification remains on-device.
class TechnicianService {
  TechnicianService([Object? legacyClient]);

  final _api = CloudflareApiProvider.instance;

  Future<Map<String, dynamic>?> profile() async {
    try { return await _api.me(); } catch (_) { return null; }
  }

  Future<Map<String, dynamic>?> technician() async {
    try { return await _api.technicianProfile(); } catch (_) { return null; }
  }

  Future<List<Map<String, dynamic>>> jobs() => _api.technicianJobs();

  Future<Position> currentPosition() async {
    if (!await Geolocator.isLocationServiceEnabled()) {
      throw Exception('Turn on Location/GPS first.');
    }
    var permission = await Geolocator.checkPermission();
    if (permission == LocationPermission.denied) {
      permission = await Geolocator.requestPermission();
    }
    if (permission == LocationPermission.denied ||
        permission == LocationPermission.deniedForever) {
      throw Exception('Location permission is required.');
    }
    return Geolocator.getCurrentPosition(
      locationSettings: const LocationSettings(accuracy: LocationAccuracy.high),
    );
  }

  Future<double?> verifyCustomerLocation(Map<String, dynamic> job,
      {double maxMeters = 150}) async {
    final lat = double.tryParse(job['latitude']?.toString() ?? '');
    final lon = double.tryParse(job['longitude']?.toString() ?? '');
    if (lat == null || lon == null) {
      throw Exception('Customer GPS location is not available for this job.');
    }
    final pos = await currentPosition();
    final distance =
        Geolocator.distanceBetween(pos.latitude, pos.longitude, lat, lon);
    if (distance > maxMeters) {
      throw Exception('You are ${distance.toStringAsFixed(0)} m away. Reach within ${maxMeters.toStringAsFixed(0)} m.');
    }
    return distance;
  }

  Future<void> updateStatus(String complaintId, String status) async {
    await _api.updateTechnicianJob(complaintId, status);
  }

  Future<void> acceptJob(String complaintId) =>
      updateStatus(complaintId, 'Assigned');

  Future<Map<String, dynamic>> startVisit(String complaintId,
      {String? diagnosis}) async {
    await _api.startTechnicianVisit(complaintId, diagnosis: diagnosis);
    final report = await _api.technicianReport(complaintId);
    if (report == null) throw Exception('Service report could not be loaded.');
    return report;
  }

  Future<List<Map<String, dynamic>>> payments() => _api.technicianPayments();

  Future<void> requestCashPaymentOtp(String paymentId) =>
      _api.requestTechnicianCashPaymentOtp(paymentId);

  Future<Map<String, dynamic>> recordPayment(
    String complaintId, {
    required double amount,
    required String mode,
    String? referenceNo,
    String? notes,
  }) =>
      _api.submitTechnicianPayment(
        complaintId,
        amount: amount,
        mode: mode,
        referenceNo: referenceNo,
        notes: notes,
      );

  Future<List<Map<String, dynamic>>> completedJobs() =>
      _api.technicianCompletedJobs();

  Future<List<Map<String, dynamic>>> completedReports() =>
      _api.technicianReports();

  Future<Map<String, dynamic>?> activeReport(String complaintId) =>
      _api.technicianReport(complaintId);

  Future<String> uploadServiceFile(String complaintId, String kind,
      Uint8List bytes, {String extension = 'jpg'}) async {
    final uid = FirebaseAuth.instance.currentUser?.uid;
    if (uid == null) throw Exception('Technician session expired.');
    final safeExtension = extension.toLowerCase() == 'png' ? 'png' : 'jpg';
    final path = '$uid/$complaintId/${kind}_${DateTime.now().millisecondsSinceEpoch}.$safeExtension';
    await _api.uploadFile(
      key: path,
      bytes: bytes,
      contentType: safeExtension == 'png' ? 'image/png' : 'image/jpeg',
    );
    return path;
  }

  Future<void> saveBeforePhoto(String reportId, String path) =>
      _api.updateTechnicianReport(reportId, {'before_photo_url': path});

  Future<void> saveAfterPhoto(String reportId, String path) =>
      _api.updateTechnicianReport(reportId, {'after_photo_url': path});

  Future<void> verifyCustomerOtp(String reportId, String otp) =>
      _api.verifyTechnicianCustomerOtp(reportId, otp);

  Future<void> saveSignature(String reportId, String path) =>
      _api.updateTechnicianReport(reportId, {'customer_signature': path});

  Future<void> completeVisit(String complaintId,
      {String? workDone,
      String? partsUsed,
      double labourAmount = 0,
      double otherAmount = 0}) =>
      _api.completeTechnicianVisit(
        complaintId,
        workDone: workDone,
        partsUsed: partsUsed,
        labourAmount: labourAmount,
        otherAmount: otherAmount,
      );
}
