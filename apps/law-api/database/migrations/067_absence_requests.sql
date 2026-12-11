-- Solicitação de afastamento: qualquer pessoa da unidade pede o próprio afastamento; a chefia (absences.manage) aprova ou recusa.
-- Só a aprovação cria a linha em law_staff_absences, que é o que prazos e distribuição leem. O motivo e a observação ficam cifrados.
CREATE TABLE IF NOT EXISTS law_staff_absence_requests (
  organization_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  unit_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  request_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  subject_issuer VARCHAR(255) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  subject VARCHAR(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
  starts_on DATE NOT NULL,
  ends_on DATE NOT NULL,
  kind ENUM('vacation', 'medical_leave', 'license', 'training', 'travel', 'other') NOT NULL,
  reason_sealed VARBINARY(1024) NULL,
  note_sealed VARBINARY(2048) NULL,
  status ENUM('pending', 'approved', 'rejected', 'cancelled') NOT NULL DEFAULT 'pending',
  absence_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NULL,
  decided_by VARCHAR(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NULL,
  decided_at TIMESTAMP(3) NULL,
  created_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (organization_id, unit_id, request_id),
  KEY law_staff_absence_requests_status (organization_id, unit_id, status, starts_on),
  KEY law_staff_absence_requests_person (organization_id, unit_id, subject_issuer, subject, created_at),
  CONSTRAINT law_staff_absence_requests_period_ck CHECK (ends_on >= starts_on)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
