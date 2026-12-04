# REI-546 — Legal priorities and process lookup data

## Registration

`POST /processes` accepts, besides the REI-513 fields, the optional
`className`, `subjects` (ordered, up to 20) and `legalPriorities`. Class and
subjects are free text until the TPU/SGT catalogs are delivered.

The five legal priority codes are `child_or_adolescent`,
`person_with_disability`, `elderly`, `detained_defendant` and
`domestic_violence`. They belong to the process record: task and expedition
payloads do not carry or edit them. A repeated registration still reuses the
first record without overwriting it; editing an existing process is not part of
this issue.

## Weights

`law_legal_priority_weights` holds one weight per organization, unit and
priority code. Migrations load no values, because the weights are defined by the
unit leadership. A priority without a configured weight is read as `0`.
Configuration, the ceiling and the ordering score belong to REI-550.

## Reading

`POST /processes` and `GET /processes/:cnj` return `className` (or `null`),
`subjects`, `defendantName` and `legalPriorities` as `{ code, weight }` in a
fixed order. The existing permission and confidentiality rules apply. Audit
events do not record priorities, class, subjects, CNJ or defendant name.
