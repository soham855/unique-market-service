-- Replace the legacy guard with the amount-bound, customer-verified challenge.
-- Keep the same table name used by production D1 and the Worker.
DROP TRIGGER IF EXISTS payments_require_cash_otp;

CREATE TRIGGER payments_require_cash_otp
BEFORE UPDATE OF status ON payments
FOR EACH ROW
WHEN NEW.mode = 'Cash'
 AND NEW.source = 'technician'
 AND lower(NEW.status) IN ('confirmed', 'approved', 'paid', 'completed')
 AND lower(OLD.status) NOT IN ('confirmed', 'approved', 'paid', 'completed', 'rejected')
 AND NOT EXISTS (
   SELECT 1
   FROM cash_payment_otp_challenges c
   WHERE c.payment_id = NEW.id
     AND c.used_at IS NOT NULL
     AND c.used_at <= c.expires_at
     AND c.verified_by IS NOT NULL
     AND c.verified_at IS NOT NULL
     AND c.amount = NEW.amount
 )
BEGIN
  SELECT RAISE(ABORT, 'Customer OTP verification is required before confirming technician cash payments');
END;
