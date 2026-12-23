-- D1 parity guard: a technician-originated cash payment cannot be confirmed
-- unless its OTP challenge has a successful, in-window verification timestamp.
CREATE TRIGGER IF NOT EXISTS payments_require_cash_otp
BEFORE UPDATE OF status ON payments
FOR EACH ROW
WHEN NEW.mode = 'Cash'
 AND NEW.source = 'technician'
 AND lower(NEW.status) IN ('confirmed', 'approved', 'paid', 'completed')
 AND lower(OLD.status) <> 'confirmed'
 AND NOT EXISTS (
   SELECT 1
   FROM cash_payment_otp_challenges c
   WHERE c.payment_id = NEW.id
     AND c.used_at IS NOT NULL
     AND c.used_at <= c.expires_at
 )
BEGIN
  SELECT RAISE(ABORT, 'Customer OTP verification is required before confirming technician cash payments');
END;
