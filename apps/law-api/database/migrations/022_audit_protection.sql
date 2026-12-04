-- The audit trail is append-only: the database refuses to change or remove a recorded event.
-- Creating triggers with binary logging on needs log_bin_trust_function_creators or a privileged account.
CREATE TRIGGER law_audit_events_no_update BEFORE UPDATE ON law_audit_events
FOR EACH ROW SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'law_audit_events is append-only';

CREATE TRIGGER law_audit_events_no_delete BEFORE DELETE ON law_audit_events
FOR EACH ROW SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'law_audit_events is append-only';
