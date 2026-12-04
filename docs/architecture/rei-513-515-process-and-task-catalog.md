# REI-513 / REI-515 — Process registration and initial task catalog

This implementation adds the API and storage foundations only. It does not
change the Laravel system, query PJe/DataJud, preload real tenant data, or create
configuration screens.

## Process registration

- `POST /processes` validates the CNJ checksum, stores the defendant name and
  confidentiality level, and atomically records the create/reuse audit event.
- `GET /processes/:cnj` retrieves the existing record for use when another
  expedition is started. A process is unique by organization, unit, and the
  twenty normalized CNJ digits. Request fields never select the tenant.
- A repeated registration reuses the first record and does not overwrite its
  defendant name or confidentiality level. A process outside the caller's
  scope or secrecy access is returned as not found.
- Confidentiality 0 is available to authorized users in that unit. Level 1 is
  visible to lead and server profiles. Levels 2–5 fail closed and are visible
  only to the identity that registered them until an explicit per-process
  inclusion flow is delivered. Administrators do not receive broad access to
  confidential process content.
- Audit events contain the process ID and confidentiality level, not the CNJ or
  defendant name.

The API takes no external dependency for registration. Class, subjects, TPU
catalog synchronization, and legal-priority data remain outside these two
issues' registration payload; those require their own controlled catalogs.

## Initial task catalog

`POST /workspaces/:spaceId/task-catalog/initialize` is a deliberate, one-time
load for an existing active space, restricted to lead and administrator roles.
Migrations create no catalog rows. The endpoint refuses to overwrite an
existing task type or workflow, records the preset version in audit, and loads
the new default catalog:

- Type: `Tarefa`.
- Default allocation mode: `rule` (the allocation engine is a separate issue).
- Stages: `Pendente`, `Em andamento`, `Concluída`, `Cancelada`.
- Transitions follow the approved task lifecycle: start, finish from either
  open stage, and cancel from either open stage.
- `GET /workspaces/:spaceId/task-catalog` returns the active type, stages, and
  transitions using organization and unit from the validated session.

The preset is greenfield and synthetic. It is separate from any catalog in the
current Vara system. Screens for later configuration remain in REI-516.

## Default assignee (REI-515)

Each task type may name one default assignee, used by the `rule` allocation
mode. `PUT /workspaces/:spaceId/task-types/:typeId/default-assignee` with
`{ "assigneeSubject": "..." }` or `null` is restricted to the catalog
management permission (lead and administrator). The person must have an active
assignment and profile in the session unit, and every change is audited. The
catalog read returns `defaultAssigneeSubject`, which is `null` when none is
defined or the person is no longer active. The initial load defines nobody.
Allocating tasks with this value belongs to the allocation engine (REI-549).

