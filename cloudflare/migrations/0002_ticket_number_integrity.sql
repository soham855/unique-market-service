-- D1 parity migration: preserve ticket numbers and enforce uniqueness/immutability.
-- The existing global counter is retained; it is not reset at financial-year rollover.
CREATE UNIQUE INDEX IF NOT EXISTS complaints_ticket_no_unique
  ON complaints(ticket_no)
  WHERE ticket_no IS NOT NULL;

CREATE TRIGGER IF NOT EXISTS complaints_ticket_no_immutable
BEFORE UPDATE OF ticket_no ON complaints
FOR EACH ROW
WHEN OLD.ticket_no IS NOT NEW.ticket_no
BEGIN
  SELECT RAISE(ABORT, 'Complaint ticket number cannot be changed');
END;
