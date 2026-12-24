-- Quem já executa não aguarda confirmação (Jorge, 24/12/2026): tarefa iniciada, ou de quem já iniciou ou concluiu outra da mesma expedição.
-- contrato: só desliga o aviso "a confirmar" de quem já trabalha na expedição, não apaga registro, e a versão anterior lê e grava como antes.
UPDATE law_work_items AS task
JOIN law_workflow_states AS state ON state.organization_id = task.organization_id AND state.unit_id = task.unit_id AND state.space_id = task.space_id
  AND state.workflow_id = task.workflow_id AND state.state_id = task.state_id
LEFT JOIN (SELECT DISTINCT child.organization_id, child.unit_id, child.space_id, child.parent_item_id, child.assignee_issuer, child.assignee_subject
  FROM law_work_items AS child
  JOIN law_workflow_states AS done ON done.organization_id = child.organization_id AND done.unit_id = child.unit_id AND done.space_id = child.space_id
    AND done.workflow_id = child.workflow_id AND done.state_id = child.state_id AND done.category IN ('active', 'completed') AND done.code <> 'awaiting_signature'
  WHERE child.parent_item_id IS NOT NULL AND child.assignee_subject IS NOT NULL) AS executed
  ON executed.organization_id = task.organization_id AND executed.unit_id = task.unit_id AND executed.space_id = task.space_id
  AND executed.parent_item_id = task.parent_item_id AND executed.assignee_issuer = task.assignee_issuer AND executed.assignee_subject = task.assignee_subject
SET task.assignment_pending = FALSE
WHERE task.assignment_pending = TRUE AND ((state.category IN ('active', 'completed') AND state.code <> 'awaiting_signature') OR executed.assignee_subject IS NOT NULL);
