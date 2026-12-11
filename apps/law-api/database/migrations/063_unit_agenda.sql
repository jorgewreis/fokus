CREATE TABLE IF NOT EXISTS law_unit_calendar_events (
  organization_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  unit_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  event_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  kind ENUM('national_holiday', 'state_holiday', 'municipal_holiday', 'optional_point', 'recess', 'no_office_day') NOT NULL,
  starts_on DATE NOT NULL,
  ends_on DATE NOT NULL,
  description VARCHAR(160) CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci NOT NULL,
  coverage ENUM('full', 'half') NOT NULL DEFAULT 'full',
  created_by VARCHAR(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
  created_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (organization_id, unit_id, event_id),
  KEY law_unit_calendar_events_period (organization_id, unit_id, starts_on, ends_on),
  CONSTRAINT law_unit_calendar_events_period_ck CHECK (ends_on >= starts_on)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

CREATE TABLE IF NOT EXISTS law_staff_absences (
  organization_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  unit_id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  absence_id CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  subject_issuer VARCHAR(255) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  subject VARCHAR(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
  starts_on DATE NOT NULL,
  ends_on DATE NOT NULL,
  kind ENUM('vacation', 'medical_leave', 'license', 'training', 'travel', 'other') NOT NULL,
  reason_sealed VARBINARY(1024) NULL,
  note_sealed VARBINARY(2048) NULL,
  created_by VARCHAR(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
  created_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  updated_at TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (organization_id, unit_id, absence_id),
  KEY law_staff_absences_period (organization_id, unit_id, starts_on, ends_on),
  KEY law_staff_absences_person (organization_id, unit_id, subject_issuer, subject, starts_on),
  CONSTRAINT law_staff_absences_period_ck CHECK (ends_on >= starts_on)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci
