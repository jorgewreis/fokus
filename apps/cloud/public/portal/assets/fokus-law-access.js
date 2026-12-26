(() => {
  const node = (tag, className = '', text = '') => {
    const item = document.createElement(tag);
    if (className) item.className = className;
    if (tag === 'select') { item.classList.add('fs-form-select'); item.dataset.fs = 'select'; }
    if (text) item.textContent = text;
    return item;
  };
  const request = (path, options) => window.FokusApi.request(path, options);
  const profileLabel = (role, context, fallback = '') => {
    const labels = context?.subscription?.segment === 'advocacia'
      ? { unit_admin: 'Administrador do escritório', chief_clerk: 'Gestor do escritório', operator: 'Operador', viewer: 'Consulta' }
      : { unit_admin: 'Administrador da unidade', chief_clerk: 'Gestor da unidade', operator: 'Operador', viewer: 'Consulta' };
    return labels[role] || fallback || role;
  };
  const visibleRoleName = (role, context) => role.is_system ? profileLabel(role.code, context) : role.name;
  const statusLabel = (status) => ({ ativo: 'Ativo', pendente: 'Convite pendente', suspenso: 'Suspenso', removido: 'Removido' })[status] || status;


  // Lista de convites: o CSV (nome;cpf;e-mail;perfil) só preenche a lista; a simulação e o envio são feitos pela própria lista.
  function parseInviteCsv(text, roleByLabel, defaultRoleId) {
    const lines = text.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
    if (lines.length && !/\d{3}\D*\d{3}\D*\d{3}\D*\d{2}/.test(lines[0])) lines.shift();
    return lines.map((line) => {
      const separator = line.includes(';') ? ';' : (line.includes('\t') ? '\t' : ',');
      const [name = '', cpf = '', email = '', roleText = ''] = line.split(separator).map((cell) => cell.trim().replace(/^"|"$/g, ''));
      return { name, cpf: cpf.replace(/\D/g, ''), email, roleText, roleId: roleText ? roleByLabel.get(roleText.toLocaleLowerCase('pt-BR')) : defaultRoleId };
    });
  }


  async function render(context, region, success = '') {
    document.title = 'Usuários, perfis e permissões | Fokus Law';
    region.replaceChildren();
    const heading = node('header', 'law-users-heading');
    heading.append(node('p', 'law-page-eyebrow', 'ACESSO POR SETOR'), node('h2', '', 'Usuários, perfis e permissões'), node('p', 'law-page-lede', 'Defina em quais setores ou equipes cada pessoa atua e quais ações pode executar.'));
    const feedback = node('p', 'law-users-feedback', success); feedback.setAttribute('role', 'status'); feedback.setAttribute('aria-live', 'polite'); if (success) feedback.dataset.state = 'success';
    region.append(heading, feedback);
    const units = (context.units || []).filter((unit) => unit.status === 'ativo');
    const unitId = context.active_unit_id;
    if (!units.length) {
      const empty = node('section', 'law-profile-card law-users-empty'); empty.append(node('h3', '', 'Nenhum setor disponível'), node('p', '', 'Cadastre um setor ou solicite que o administrador da empresa atribua seu acesso antes de convidar pessoas.')); region.append(empty); return;
    }
    if (!unitId) { region.append(node('p', 'law-profile-loading', 'Selecione um setor no menu lateral para administrar usuários e perfis.')); return; }

    let roles = [];
    try { roles = (await request(`/law/access/roles?law_unit_id=${encodeURIComponent(unitId)}`)).roles || []; }
    catch (error) { feedback.dataset.state = 'error'; feedback.textContent = error.message || 'Não foi possível carregar os perfis deste setor.'; return; }
    const roleById = new Map(roles.map((role) => [role.id, role]));
    const assignable = roles.filter((role) => role.assignable);
    const canManageUsers = context.permissions.manage_company_users;
    const canManageRoles = context.permissions.manage_law_roles;
    const layout = node('div', 'law-users-layout');

    if (canManageUsers) {
      const invite = node('section', 'law-profile-card law-users-invite');
      invite.append(node('h3', '', 'Convidar pessoas'), node('p', '', 'Preencha os dados, escolha o setor e o perfil e adicione à lista. Repita para quantas pessoas quiser e envie todos os convites de uma vez.'));
      const form = node('form', 'law-profile-form law-users-form'); form.noValidate = true;
      [['name', 'Nome completo', 'text'], ['cpf', 'CPF', 'text'], ['email', 'E-mail', 'email']].forEach(([name, labelText, type]) => {
        const label = node('label', 'law-profile-field law-users-field'); label.htmlFor = `invite-${name}`; label.append(node('span', '', labelText));
        const input = node('input', 'fs-form-control'); input.id = `invite-${name}`; input.name = name; input.type = type; input.required = true;
        if (name === 'cpf') { input.inputMode = 'numeric'; input.maxLength = 14; input.placeholder = '000.000.000-00'; window.FokusDocuments?.bind(input, 'cpf'); }
        if (name === 'email') input.autocomplete = 'email'; label.append(input); form.append(label);
      });
      const assignmentSet = node('fieldset', 'law-access-assignments'); assignmentSet.append(node('legend', '', 'Setores e perfis'));
      const selections = new Map();
      units.forEach((unit) => {
        const row = node('div', 'law-access-assignment'); const label = node('label');
        const checkbox = node('input'); checkbox.type = 'checkbox'; checkbox.value = unit.id; label.append(checkbox, node('span', '', unit.name));
        const select = node('select', 'fs-form-select'); select.setAttribute('aria-label', `Perfil para ${unit.name}`); select.disabled = true;
        row.append(label, select); assignmentSet.append(row); selections.set(unit.id, { checkbox, select });
        checkbox.addEventListener('change', async () => {
          select.replaceChildren(); select.disabled = !checkbox.checked; if (!checkbox.checked) return;
          try {
            const result = unit.id === unitId ? { roles } : await request(`/law/access/roles?law_unit_id=${encodeURIComponent(unit.id)}`);
            const options = (result.roles || []).filter((role) => role.assignable);
            options.forEach((role) => select.append(new Option(visibleRoleName(role, context), role.id)));
            if (!options.length) select.append(new Option('Nenhum perfil atribuível', ''));
          } catch (error) { select.append(new Option(error.message || 'Falha ao carregar perfis', '')); }
        });
      });
      form.append(assignmentSet);
      const queue = []; let simulated = false;
      const feedback = node('p', 'law-users-feedback law-users-batch-feedback'); feedback.setAttribute('role', 'status'); feedback.setAttribute('aria-live', 'polite');
      const fail = (message) => { feedback.dataset.state = 'error'; feedback.textContent = message; };
      const info = (message, state = '') => { feedback.dataset.state = state; feedback.textContent = message; };
      const listBox = node('div', 'law-users-queue');
      const addButton = node('button', 'fs-btn fs-btn-outline-primary', 'Adicionar à lista'); addButton.type = 'submit';
      const importButton = node('button', 'fs-btn fs-btn-link', 'Importar CSV'); importButton.type = 'button';
      const importInput = node('input'); importInput.type = 'file'; importInput.accept = '.csv,text/csv,text/plain'; importInput.hidden = true;
      const formActions = node('div', 'law-users-queue-actions'); formActions.append(addButton, importButton, importInput);
      form.append(formActions); invite.append(form);
      const queueHeading = node('div', 'law-users-queue-heading'); const queueTitle = node('h4', '', 'Lista de convites'); queueHeading.append(queueTitle);
      const sendButton = node('button', 'fs-btn fs-btn-primary', 'Simular e revisar'); sendButton.type = 'button'; sendButton.disabled = true;
      const footer = node('div', 'law-users-queue-footer'); footer.append(feedback, sendButton);
      invite.append(queueHeading, listBox, footer); layout.append(invite);

      const roleName = (roleId, unitIdValue) => { const found = (unitRoles.get(unitIdValue) || []).find((role) => role.id === roleId); return found ? visibleRoleName(found, context) : 'Perfil'; };
      const unitRoles = new Map([[unitId, roles]]);
      const unitName = (id) => units.find((unit) => unit.id === id)?.name || 'Setor';
      const payloadRows = () => queue.map((item) => ({ name: item.name, cpf: item.cpf, email: item.email, law_assignments: item.assignments.map(({ unit_id, role_id }) => ({ unit_id, role_id })) }));
      const reset = () => { simulated = false; queue.forEach((item) => { delete item.status; delete item.message; }); };
      const paint = () => {
        queueTitle.textContent = queue.length ? `Lista de convites (${queue.length})` : 'Lista de convites';
        listBox.replaceChildren();
        if (!queue.length) listBox.append(node('p', 'law-users-queue-empty', 'Nenhum convite na lista ainda.'));
        queue.forEach((item, index) => {
          const row = node('article', 'law-users-queue-row'); if (item.status === 'erro') row.dataset.state = 'error';
          const identity = node('div', 'law-users-queue-identity'); identity.append(node('strong', '', item.name), node('span', '', `${item.email} · CPF •••.${item.cpf.slice(-4)}`));
          const places = node('span', 'law-users-queue-places', item.assignments.map((assignment) => `${unitName(assignment.unit_id)}: ${roleName(assignment.role_id, assignment.unit_id)}`).join(' · '));
          const state = node('span', 'law-users-queue-status', item.status === 'erro' ? `Erro: ${item.message || 'linha inválida'}` : (item.status === 'ok' ? 'Válido' : ''));
          const remove = node('button', 'fs-btn fs-btn-outline-primary law-users-remove-button', 'Remover'); remove.type = 'button'; remove.setAttribute('aria-label', `Remover ${item.name} da lista`);
          remove.addEventListener('click', () => { queue.splice(index, 1); reset(); info(''); paint(); });
          row.append(identity, places, state, remove); listBox.append(row);
        });
        sendButton.disabled = !queue.length;
        sendButton.textContent = simulated ? `Enviar ${queue.length} ${queue.length === 1 ? 'convite' : 'convites'}` : 'Simular e revisar';
      };
      paint();

      const addToQueue = (entry) => {
        if (queue.some((item) => item.cpf === entry.cpf)) { fail('Este CPF já está na lista.'); return false; }
        if (queue.length >= 200) { fail('A lista aceita até 200 pessoas por envio.'); return false; }
        queue.push(entry); reset(); info(''); paint(); return true;
      };

      form.addEventListener('submit', async (event) => {
        event.preventDefault(); if (!form.reportValidity()) return;
        const cpfField = form.elements.namedItem('cpf'); const cpf = cpfField.value.replace(/\D/g, '');
        const normalizedCpf = window.FokusDocuments?.normalize(cpf, 'cpf') || cpf;
        if (!(window.FokusDocuments?.cpf(normalizedCpf) ?? window.FokusLawUserCpfValid?.(normalizedCpf))) { fail('Informe um CPF válido com 11 dígitos.'); cpfField.focus(); return; }
        const chosen = [...selections].filter(([, item]) => item.checkbox.checked);
        if (!chosen.length || chosen.some(([, item]) => !item.select.value)) { fail('Selecione ao menos um setor e um perfil válido para cada setor.'); return; }
        const assignments = chosen.map(([selectedUnit, item]) => { const options = [...item.select.options]; unitRoles.set(selectedUnit, unitRoles.get(selectedUnit) || options.map((option) => ({ id: option.value, name: option.text, is_system: false }))); return { unit_id: selectedUnit, role_id: item.select.value }; });
        const name = form.elements.namedItem('name').value.trim(); const email = form.elements.namedItem('email').value.trim();
        if (addToQueue({ name, cpf: normalizedCpf, email, assignments })) { form.elements.namedItem('name').value = ''; cpfField.value = ''; form.elements.namedItem('email').value = ''; form.elements.namedItem('name').focus(); }
      });

      importButton.addEventListener('click', () => importInput.click());
      importInput.addEventListener('change', async () => {
        const file = importInput.files[0]; if (!file) return; const text = await file.text(); importInput.value = '';
        const roleByLabel = new Map(); assignable.forEach((role) => { roleByLabel.set(visibleRoleName(role, context).toLocaleLowerCase('pt-BR'), role.id); roleByLabel.set(String(role.code || '').toLocaleLowerCase('pt-BR'), role.id); });
        let added = 0; const problems = [];
        parseInviteCsv(text, roleByLabel, assignable[0]?.id).forEach((row, index) => {
          if (!row.roleId) { problems.push(`linha ${index + 1}: perfil "${row.roleText}" não existe neste setor`); return; }
          if (!(window.FokusDocuments?.cpf(row.cpf) ?? window.FokusLawUserCpfValid?.(row.cpf))) { problems.push(`linha ${index + 1}: CPF inválido`); return; }
          if (queue.some((item) => item.cpf === row.cpf)) { problems.push(`linha ${index + 1}: CPF repetido`); return; }
          queue.push({ name: row.name, cpf: row.cpf, email: row.email, assignments: [{ unit_id: unitId, role_id: row.roleId }] }); added += 1;
        });
        reset(); paint();
        if (problems.length) fail(`${added} adicionadas. Ignoradas: ${problems.slice(0, 3).join('; ')}${problems.length > 3 ? `; e mais ${problems.length - 3}` : ''}.`);
        else info(`${added} ${added === 1 ? 'pessoa adicionada' : 'pessoas adicionadas'} à lista. O arquivo vale para o setor atual.`, 'success');
      });

      sendButton.addEventListener('click', async () => {
        if (!queue.length) return;
        sendButton.disabled = true; sendButton.setAttribute('aria-busy', 'true');
        try {
          const response = await request('/portal/users/batch', { method: 'POST', body: { dry_run: !simulated, rows: payloadRows() } });
          response.rows.forEach((row) => { const item = queue[row.index]; if (!item) return; item.status = row.status === 'erro' ? 'erro' : 'ok'; item.message = row.message; });
          if (!simulated) {
            if (response.rows.some((row) => row.status === 'erro')) { simulated = false; paint(); fail('Há linhas com erro. Remova ou corrija e simule de novo; nada foi gravado.'); }
            else { simulated = true; paint(); info(`Simulação concluída: ${queue.length} ${queue.length === 1 ? 'convite válido' : 'convites válidos'}. Nada foi gravado ainda; confira e envie.`, 'success'); }
          } else {
            const { erros, convidados } = response.summary;
            if (erros) { for (let index = queue.length - 1; index >= 0; index -= 1) if (queue[index].status !== 'erro') queue.splice(index, 1); simulated = false; paint(); fail(`${convidados} convites enviados e ${erros} com erro (lote ${response.batch_id}). Os com erro continuam na lista.`); }
            else await render(context, region, `Lote ${response.batch_id}: ${convidados} ${convidados === 1 ? 'convite enviado' : 'convites enviados'}. Os acessos serão ativados quando cada pessoa aceitar.`);
          }
        } catch (error) { fail(error.message || 'Não foi possível concluir o envio.'); simulated = false; paint(); }
        finally { sendButton.removeAttribute('aria-busy'); sendButton.disabled = !queue.length; }
      });
    }

    const roleCard = node('section', 'law-profile-card law-users-profiles');
    roleCard.append(node('h3', '', `Perfis de ${context.active_unit?.name || 'setor'}`), node('p', '', 'Os perfis padrão são protegidos. Perfis personalizados usam apenas permissões dos módulos contratados e disponíveis para seu acesso.'));
    const roleList = node('div', 'law-custom-role-list');
    roles.forEach((role) => {
      const item = node('article', 'law-custom-role'); const copy = node('div');
      copy.append(node('strong', '', visibleRoleName(role, context)), node('small', '', role.is_system ? 'Perfil padrão' : `${role.permissions.length} permissões disponíveis`)); item.append(copy);
      if (canManageRoles && !role.is_system) { const edit = node('button', 'fs-btn fs-btn-outline-primary', 'Editar'); edit.type = 'button'; edit.addEventListener('click', () => roleEditor(role)); item.append(edit); }
      roleList.append(item);
    });
    roleCard.append(roleList);
    if (canManageRoles) { const create = node('button', 'fs-btn fs-btn-outline-primary', 'Criar perfil personalizado'); create.type = 'button'; create.addEventListener('click', () => roleEditor()); roleCard.append(create); }
    layout.append(roleCard); region.append(layout);

    async function roleEditor(role = null) {
      let catalog;
      try { catalog = (await request(`/law/access/permissions?law_unit_id=${encodeURIComponent(unitId)}`)).permissions || []; }
      catch (error) { feedback.dataset.state = 'error'; feedback.textContent = error.message || 'Não foi possível carregar as permissões.'; return; }
      region.querySelector('.law-role-editor')?.remove();
      const form = node('form', 'law-role-editor law-profile-card'); form.append(node('h3', '', role ? `Editar ${role.name}` : 'Novo perfil personalizado'));
      const nameLabel = node('label', 'law-profile-field'); nameLabel.append(node('span', '', 'Nome do perfil'));
      const name = node('input', 'fs-form-control'); name.value = role?.name || ''; name.maxLength = 100; name.required = true; nameLabel.append(name); form.append(nameLabel);
      const fieldset = node('fieldset', 'law-role-permissions'); fieldset.append(node('legend', '', 'Permissões do sistema e dos módulos contratados'));
      const selected = new Set(role?.permissions || []);
      catalog.filter((permission) => permission.granted_to_actor).forEach((permission) => { const label = node('label'); const input = node('input'); input.type = 'checkbox'; input.value = permission.code; input.checked = selected.has(permission.code); label.append(input, node('span', '', permission.description)); fieldset.append(label); });
      form.append(fieldset); const error = node('p', 'law-users-feedback'); error.setAttribute('role', 'alert'); form.append(error);
      const save = node('button', 'fs-btn fs-btn-primary', 'Salvar perfil'); save.type = 'submit'; const cancel = node('button', 'fs-btn fs-btn-outline-primary', 'Cancelar'); cancel.type = 'button'; cancel.addEventListener('click', () => form.remove()); form.append(save, cancel); region.append(form); name.focus();
      form.addEventListener('submit', async (event) => {
        event.preventDefault(); if (!form.reportValidity()) return;
        const permission_codes = [...fieldset.querySelectorAll('input:checked')].map((input) => input.value);
        if (!permission_codes.length) { error.textContent = 'Selecione ao menos uma permissão.'; return; }
        save.disabled = true;
          try { await request(role ? `/law/access/roles/${encodeURIComponent(role.id)}` : '/law/access/roles', { method: role ? 'PATCH' : 'POST', body: { law_unit_id: unitId, name: name.value, permission_codes, ...(role ? { version: role.version } : {}) } }); await render(context, region, 'Perfil salvo.'); }
        catch (failure) { error.textContent = failure.message || 'Não foi possível salvar o perfil.'; save.disabled = false; }
      });
    }

    const listCard = node('section', 'law-profile-card law-users-list-card');
    const listHeader = node('div', 'law-profile-card-heading law-users-list-heading'); listHeader.append(node('h3', '', 'Pessoas com acesso ao setor'));
    if (context.permissions.transfer_admin) { const transfer = node('a', 'fs-btn fs-btn-outline-primary law-users-transfer', 'Transferir administração'); transfer.href = '/portal/transferir-administracao'; listHeader.append(transfer); }
    const listStatus = node('p', 'law-profile-loading', 'Carregando usuários…'); listStatus.setAttribute('role', 'status'); listStatus.setAttribute('aria-live', 'polite');
    const userList = node('div', 'law-users-list'); userList.setAttribute('aria-busy', 'true'); listCard.append(listHeader, listStatus, userList); region.append(listCard);
    async function updateAccess(user, law, changes, button) {
      button.disabled = true; feedback.textContent = 'Salvando alteração…'; feedback.dataset.state = '';
      try { await request(`/portal/users/${encodeURIComponent(user.id)}/law-access`, { method: 'PUT', body: { law_unit_id: unitId, ...(law ? { version: law.version } : {}), ...changes } }); await render(context, region, law ? 'Acesso atualizado.' : 'Acesso concedido.'); }
      catch (error) { feedback.dataset.state = 'error'; feedback.textContent = error.message || 'Não foi possível atualizar o acesso.'; button.disabled = false; }
    }
    try {
      const users = await request('/portal/users'); userList.replaceChildren();
      if (!users.length) listStatus.textContent = 'Nenhuma pessoa possui vínculo com este setor.';
      else {
        listStatus.hidden = true;
        users.forEach((user) => {
          const law = (user.law_memberships || []).find((item) => item.unit_id === unitId);
          const card = node('article', 'law-users-row'); const details = node('div', 'law-users-row-details');
          const identity = node('div', 'law-users-identity'); identity.append(node('h4', '', user.name || 'Usuário'), node('p', '', user.email || 'E-mail não informado'));
          const metadata = node('dl', 'law-users-metadata');
          const currentProfile = law ? profileLabel(law.role_code, context, law.role_name) : (user.role === 'admin' ? 'Admin global' : 'Sem atribuição');
          [[ 'Perfil neste setor', currentProfile ], [ 'Situação', statusLabel(law?.status || user.status) ]].forEach(([labelText, value]) => { const field = node('div', 'law-users-meta-item'); field.append(node('dt', '', labelText), node('dd', '', value)); metadata.append(field); });
          details.append(identity, metadata); card.append(details);
          // O administrador da empresa também pode ter perfil no setor: é esse perfil que segue ao Fokus Law.
          if (canManageUsers && !law) {
            const actions = node('div', 'law-users-row-actions'); const select = node('select', 'fs-form-select'); select.setAttribute('aria-label', `Perfil de ${user.name} neste setor`);
            assignable.forEach((role) => select.append(new Option(visibleRoleName(role, context), role.id)));
            const grant = node('button', 'fs-btn fs-btn-outline-primary', 'Conceder acesso'); grant.type = 'button'; grant.disabled = !select.value;
            grant.addEventListener('click', () => updateAccess(user, null, { law_access_role_id: select.value }, grant)); actions.append(select, grant); card.append(actions);
          } else if (canManageUsers && law) {
            const actions = node('div', 'law-users-row-actions'); const select = node('select', 'fs-form-select'); select.setAttribute('aria-label', `Perfil de ${user.name}`);
            assignable.forEach((role) => select.append(new Option(visibleRoleName(role, context), role.id, false, role.id === law.role_id)));
            const save = node('button', 'fs-btn fs-btn-outline-primary', 'Salvar perfil'); save.type = 'button'; save.disabled = !select.value || select.value === law.role_id;
            select.addEventListener('change', () => { save.disabled = select.value === law.role_id; }); save.addEventListener('click', () => updateAccess(user, law, { law_access_role_id: select.value }, save)); actions.append(select, save);
            const state = node('button', 'fs-btn fs-btn-outline-primary', law.status === 'removido' ? 'Restaurar acesso' : law.status === 'suspenso' ? 'Reativar acesso' : 'Suspender acesso'); state.type = 'button';
            state.addEventListener('click', async () => {
              if (law.status === 'removido') { state.disabled = true; try { await request(`/portal/users/${encodeURIComponent(user.id)}/law-access/restore`, { method: 'POST', body: { law_unit_id: unitId, version: law.version } }); await render(context, region, 'Acesso restaurado.'); } catch (error) { feedback.dataset.state = 'error'; feedback.textContent = error.message; state.disabled = false; } }
              else updateAccess(user, law, { status: law.status === 'suspenso' ? 'ativo' : 'suspenso' }, state);
            }); actions.append(state);
            const remove = node('button', 'fs-btn fs-btn-outline-primary', 'Remover do setor'); remove.type = 'button'; remove.addEventListener('click', () => { if (window.confirm(`Remover ${user.name} do setor ${context.active_unit?.name || ''}?`)) updateAccess(user, law, { status: 'removido' }, remove); }); actions.append(remove); card.append(actions);
            if (user.status === 'pendente' && context.permissions.transfer_admin) {
              const cancelInvite = node('button', 'fs-btn fs-btn-outline-primary law-users-remove-button', 'Cancelar convite'); cancelInvite.type = 'button';
              cancelInvite.addEventListener('click', async () => {
                if (!window.confirm(`Cancelar o convite pendente para ${user.name}? A pessoa não poderá aceitá-lo.`)) return;
                cancelInvite.disabled = true;
                try { await request(`/portal/users/${encodeURIComponent(user.id)}`, { method: 'PATCH', body: { status: 'removido', version: user.version } }); await render(context, region, 'Convite cancelado. A pessoa não poderá aceitar nem acessar a empresa.'); }
                catch (error) { feedback.dataset.state = 'error'; feedback.textContent = error.message || 'Não foi possível cancelar o convite.'; cancelInvite.disabled = false; }
              }); actions.append(cancelInvite);
            }
          }
          userList.append(card);
        });
      }
      userList.setAttribute('aria-busy', 'false');
    } catch (error) { listStatus.dataset.state = 'error'; listStatus.textContent = error.message || 'Não foi possível carregar os usuários.'; userList.setAttribute('aria-busy', 'false'); }
  }
  async function renderTransfer(context, region) {
    document.title = 'Transferir administração | Fokus Law'; region.replaceChildren();
    const heading = node('header', 'law-users-heading'); heading.append(node('p', 'law-page-eyebrow', 'ADMINISTRAÇÃO DA EMPRESA'), node('h2', '', 'Transferir administração'), node('p', 'law-page-lede', 'A nova pessoa se tornará o único admin da empresa após aceitar o convite por e-mail.')); region.append(heading);
    if (!context.permissions.transfer_admin) { region.append(node('p', 'law-users-feedback', 'Somente o admin da empresa pode iniciar uma transferência.')); return; }
    const grid = node('div', 'law-transfer-grid'); const card = node('section', 'law-profile-card law-transfer-card');
    card.append(node('h3', '', 'Escolher novo admin'), node('p', '', 'O sucessor precisa ter vínculo ativo e e-mail confirmado. A transferência só é concluída após o aceite.'));
    const form = node('form', 'law-profile-form');
    const personLabel = node('label', 'law-profile-field'); personLabel.append(node('span', '', 'Novo admin'));
    const person = node('select', 'fs-form-select'); person.required = true; person.append(new Option('Carregando pessoas…', '')); personLabel.append(person); form.append(personLabel);
    const passwordLabel = node('label', 'law-profile-field'); passwordLabel.append(node('span', '', 'Sua senha atual'));
    const password = node('input', 'fs-form-control'); password.type = 'password'; password.autocomplete = 'current-password'; password.required = true; passwordLabel.append(password); form.append(passwordLabel);
    const keepLabel = node('label', 'law-transfer-keep'); const keep = node('input'); keep.type = 'checkbox'; keep.value = '1'; keepLabel.append(keep, node('span', '', 'Manter meu acesso como operador nos setores ativos após a transferência.')); form.append(keepLabel);
    const feedback = node('p', 'law-users-feedback'); feedback.setAttribute('role', 'status'); feedback.setAttribute('aria-live', 'polite'); form.append(feedback);
    const submit = node('button', 'fs-btn fs-btn-primary', 'Enviar pedido de aceite'); submit.type = 'submit'; form.append(submit); card.append(form); grid.append(card);
    const historyCard = node('section', 'law-profile-card law-transfer-history'); historyCard.append(node('h3', '', 'Histórico de administração'));
    const history = node('div', 'law-users-list'); history.setAttribute('aria-busy', 'true'); history.append(node('p', 'law-profile-loading', 'Carregando histórico…')); historyCard.append(history); grid.append(historyCard); region.append(grid);
    try {
      const [users, events] = await Promise.all([request('/portal/users'), request('/portal/audit-history?scope=admin-transfer')]);
      person.replaceChildren(new Option('Selecione uma pessoa', ''));
      users.filter((user) => user.role !== 'admin' && user.status === 'ativo' && user.email_verified_at).forEach((user) => person.append(new Option(`${user.name} — ${user.email}`, user.id)));
      if (person.options.length === 1) person.options[0].textContent = 'Nenhum membro elegível para receber a administração';
      history.replaceChildren(); history.setAttribute('aria-busy', 'false');
      if (!events.length) history.append(node('p', 'law-profile-loading', 'Nenhuma transferência registrada.'));
      const operationNames = { admin_transfer_requested: 'Transferência iniciada', admin_transfer_accepted: 'Transferência concluída', admin_transfer_declined: 'Transferência recusada' };
      const membersById = new Map(users.map((user) => [String(user.id), user]));
      const readDetails = (raw) => { try { return typeof raw === 'string' ? JSON.parse(raw) : (raw || {}); } catch { return {}; } };
      events.forEach((entry) => {
        const member = membersById.get(String(entry.entity_id)); const name = member?.name || 'pessoa selecionada';
        const details = readDetails(entry.after_masked); let description;
        if (entry.operation === 'admin_transfer_requested') {
          const access = details.keep_previous_access ? 'Seu acesso será mantido como operador nos setores ativos.' : 'Seu acesso será removido após a conclusão.';
          description = `Pedido enviado para ${name}. Aguardando aceite. ${access}`;
        } else if (entry.operation === 'admin_transfer_accepted') {
          const retained = Boolean(details.previous_access_kept);
          description = `A administração foi transferida para ${name}. ${retained ? 'O acesso anterior foi mantido como operador nos setores ativos.' : 'O acesso anterior foi removido.'}`;
        } else {
          description = `${name} recusou a transferência de administração.`;
        }
        const row = node('article', 'law-transfer-event');
        const date = new Date(entry.created_at);
        row.append(node('strong', '', operationNames[entry.operation] || 'Evento de administração'), node('span', '', Number.isNaN(date.getTime()) ? '' : date.toLocaleString('pt-BR')), node('p', '', description)); history.append(row);
      });
    } catch (error) { history.replaceChildren(node('p', 'law-users-feedback', error.message || 'Não foi possível carregar o histórico.')); history.setAttribute('aria-busy', 'false'); }
    form.addEventListener('submit', async (event) => {
      event.preventDefault(); if (!form.reportValidity() || !person.value) return;
      submit.disabled = true; submit.textContent = 'Enviando…'; feedback.textContent = '';
      try { const result = await request('/portal/transfer-admin', { method: 'POST', body: { membership_id: person.value, password: password.value, keep_previous_access: keep.checked } }); feedback.dataset.state = 'success'; feedback.textContent = result.message || 'Enviamos o pedido de aceite.'; form.reset(); }
      catch (error) { feedback.dataset.state = 'error'; feedback.textContent = error.message || 'Não foi possível iniciar a transferência.'; }
      finally { submit.disabled = false; submit.textContent = 'Enviar pedido de aceite'; }
    });
  }
  window.FokusLawAccessUsers = { render, renderTransfer };
})();
