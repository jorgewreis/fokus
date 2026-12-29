# Requisitos do modulo identidade e acesso

## Identificacao

- Produto: Fokus Cloud
- Modulo: Identidade, empresas, usuarios e permissoes
- Codigo tecnico: `identity-and-access`
- Status: Em definicao

## Objetivo

Definir a base de identidade e autorizacao compartilhada. A aplicacao detalhada por unidade desta etapa atende ao Fokus Law; Fokus Cloud e Fokus Lead permanecem no modelo funcional anterior ate suas proprias etapas de migracao.

## Escopo

### Dentro do escopo

- Cadastro e autenticacao de usuarios.
- Confirmacao de e-mail.
- Recuperacao e criacao de senha.
- Cadastro de empresa.
- Vinculo entre usuario e empresa.
- Cadastro de unidades, filiais, departamentos ou equipes.
- Vinculo de usuarios a uma ou mais unidades.
- Selecao de empresa ativa.
- Perfis `admin`, `gestor` e `usuario`.
- Permissoes atomicas com escopo por empresa, produto e modulo.
- Transferencia de administracao.
- Suspensao, remocao e restauracao de vinculos.
- Auditoria de eventos sensiveis.
- Para o Fokus Law, perfis protegidos e personalizados com permissoes por setor e atribuições explicitas por usuario.

### Fora do escopo

- Regras juridicas especificas do Fokus Law.
- Regras imobiliarias especificas do Fokus Lead.
- Cobranca, emissao fiscal ou gateway de pagamento.
- Permissoes internas detalhadas de cada produto derivado.

## Requisitos funcionais

| Codigo | Requisito | Criterio de aceite |
| --- | --- | --- |
| RF-IA-001 | Permitir cadastro de usuario administrador durante a criacao de uma empresa. | Ao concluir o cadastro, devem existir usuario, empresa e vinculo `admin` pendente ou ativo conforme a regra de verificacao. |
| RF-IA-002 | Permitir autenticacao por CPF e senha. | O sistema deve autenticar apenas credenciais validas e bloquear acesso de vinculos inativos. |
| RF-IA-003 | Exigir e-mail confirmado para acoes sensiveis. | Transferencia de administracao e convites devem exigir e-mail confirmado quando aplicavel. |
| RF-IA-004 | Permitir recuperacao de senha por e-mail. | O usuario deve receber link temporario para redefinir senha sem expor credenciais. |
| RF-IA-005 | Exigir selecao de empresa ativa quando o usuario possuir mais de uma empresa. | A sessao deve guardar empresa ativa antes de liberar telas protegidas. |
| RF-IA-006 | Permitir convidar usuarios para a empresa e, no Fokus Law, selecionar setores e perfis por setor. | O convite cria ou reutiliza conta global e mantém pendentes apenas as atribuições selecionadas até o aceite. |
| RF-IA-007 | Manter os perfis legados da empresa e permitir perfis Law por setor. | No Law, os perfis protegidos são `unit_admin`, `chief_clerk`, `operator` e `viewer`; perfis personalizados não alteram os protegidos. |
| RF-IA-008 | Permitir transferencia formal de administracao. | A empresa nao pode ficar sem admin nem manter dois admins ativos apos a conclusao. |
| RF-IA-009 | Permitir suspender, remover e restaurar vinculos. | A alteracao deve afetar apenas a empresa selecionada e preservar historico. |
| RF-IA-010 | Registrar eventos sensiveis de identidade e acesso. | Convites, alteracoes de perfil, transferencia e remocoes devem gerar trilha auditavel. |
| RF-IA-011 | Avaliar autorizacao por permissao atomica e escopo. | Toda acao protegida deve validar autenticacao, vinculo, perfil, produto, plano e regra do recurso quando aplicavel. |
| RF-IA-012 | Impedir autorizacao por interface ou por perfil amplo sem catalogo. | A decisao final deve ocorrer no servidor com permissao documentada. |
| RF-IA-013 | Permitir que uma empresa possua varios produtos. | Cada produto deve possuir habilitacao e assinatura proprias dentro da empresa. |
| RF-IA-014 | Permitir unidades internas com identificacao fiscal propria. | Uma filial pode ser unidade da matriz e manter CNPJ proprio sem criar outra empresa no Fokus Cloud. |
| RF-IA-015 | Permitir vinculo do usuario a varias unidades. | O acesso deve respeitar as unidades associadas ao vinculo. |
| RF-IA-016 | Aplicar alteracoes de acesso imediatamente. | Suspensoes, remocoes e mudancas de permissao devem reavaliar ou invalidar sessoes ativas. |
| RF-IA-017 | Autorizar no servidor cada operacao Law por empresa, setor, módulo e permissão. | Chamadas diretas sem acesso válido são negadas por padrão, mesmo que a interface permita a navegação. |
| RF-IA-018 | Permitir perfis personalizados Law limitados às permissões do ator. | Gestores locais não concedem permissões que não possuem nem atribuem `unit_admin`; os perfis padrão são protegidos. |
| RF-IA-019 | Isolar perfis e vínculos Law por setor. | Alterar uma atribuição não altera acesso a outro setor; o administrador da empresa mantém acesso global ao Law. |

## Requisitos nao funcionais

| Codigo | Categoria | Requisito | Criterio de aceite |
| --- | --- | --- | --- |
| RNF-IA-001 | Seguranca | Toda consulta protegida deve respeitar usuario autenticado, empresa ativa e perfil. | Testes devem cobrir tentativa de acesso cruzado entre empresas. |
| RNF-IA-002 | Integridade | Cada empresa deve ter exatamente um administrador ativo. | Banco e aplicacao devem impedir estados invalidos. |
| RNF-IA-003 | Privacidade | Dados pessoais devem ser minimizados e mascarados quando exibidos em historicos. | Historicos nao devem expor CPF integral sem necessidade. |
| RNF-IA-004 | Manutencao | Regras comuns de acesso devem ficar na plataforma base. | Produtos derivados devem consumir permissoes sem duplicar logica central. |
| RNF-IA-005 | Auditoria | Eventos sensiveis devem ser rastreaveis. | Cada evento deve registrar ator, empresa, alvo, data e resultado. |
| RNF-IA-006 | Evolucao | O modelo deve permitir permissoes por produto e modulo sem duplicar a autorizacao base. | Novas permissoes devem seguir o catalogo atomico e preservar o isolamento por empresa. |
| RNF-IA-007 | Integridade | CPF e CNPJ nao podem identificar duas empresas ativas. | O banco deve impor unicidade do documento normalizado. |
| RNF-IA-008 | Seguranca | O escopo de unidade nao pode ampliar o escopo do perfil. | Toda consulta de unidade deve validar empresa, vinculo e unidade associados. |

## Dados envolvidos

- `users`
- `companies`
- `company_memberships`
- `company_units`
- `law_units`
- `law_access_roles`
- `law_access_role_permissions`
- `law_unit_memberships`
- `customer_permissions`
- tabelas de convites ou tokens
- tabelas de transferencia de administracao
- tabela de auditoria

## Perfis legados da empresa

| Perfil | Uso |
| --- | --- |
| `admin` | Administra empresa, usuarios, assinatura e transferencia de administracao. |
| `gestor` | Atua em operacoes liberadas pelo produto, sem controlar administracao da empresa. |
| `usuario` | Usa funcionalidades operacionais liberadas pelo produto. |

No Fokus Law, esses perfis legados são mapeados na migração para `chief_clerk` e `operator`, respectivamente, em cada setor ativo existente. Setores futuros recebem apenas atribuições explícitas. O administrador da empresa mantém acesso global. Essa migração não altera os controles funcionais do Cloud ou Lead.

## Eventos auditaveis

- Cadastro de empresa.
- Confirmacao de e-mail.
- Login e logout relevantes para seguranca.
- Convite de usuario.
- Aceite de vinculo.
- Alteracao de perfil.
- Suspensao, remocao e restauracao de vinculo.
- Inicio, aceite, cancelamento ou conclusao de transferencia de administracao.

## Dependencias

- Modelo relacional em `docs/06-data/relational-model.md`.
- Politica de controle de acesso em `docs/07-security/access-control-policy.md`.
- Modelo de permissoes e perfis em `docs/07-security/permission-model.md`.
- Ciclo de vida da conta global em `docs/05-requirements/user-account-lifecycle.md`.
- Modelo de empresas, unidades e vinculos em `docs/06-data/company-and-unit-model.md`.
- Fluxo arquitetural em `docs/03-architecture/identity-and-access-flow.md`.

## Perguntas em aberto

- O login por CPF deve aceitar mascara ou apenas numeros?
- O perfil `gestor` deve ter permissoes globais padrao ou permissoes variaveis por produto?
- Convites expirados devem poder ser reenviados automaticamente?
- A empresa deve poder ter administradores temporarios ou somente transferencia definitiva?
- Eventos de login devem aparecer para o usuario final ou apenas em auditoria interna?

## Diretorio unificado de usuarios do Backoffice

- Administrador comercial e superadministrador consultam as contas de empresas em `/backoffice/usuarios`, com busca por nome ou e-mail e paginacao no servidor. As contas internas ficam em `/backoffice/administradores`, so para quem tem `platform.security.manage`; `/backoffice/seguranca` permanece como rota compativel e abre essa pagina.
- Cada cadastro e uma linha propria. Contas internas (`platform_admins`) e de empresas (`users`) permanecem separadas mesmo quando usam o mesmo e-mail.
- Os detalhes de usuarios de empresas exibem vinculos atuais e assinaturas vigentes da empresa associada. CPF completo e incluido apenas na resposta autorizada ao superadministrador.
- Convites, reenvio de convite, bloqueio, desbloqueio, desativacao, mudanca de papel e edicao de contas internas permanecem exclusivos do superadministrador, em Administradores. Em `/backoffice/usuarios` o superadministrador convida pessoas para empresas e redefine o segundo fator; o resto e consulta.
- Cada entrada no backoffice abre um registro em `platform_admin_sessions`. O superadministrador ve as sessoes abertas em `/backoffice/sessoes` e encerra uma delas, menos a propria sessao atual; a sessao encerrada e recusada na requisicao seguinte. Bloqueio, desativacao e mudanca de papel encerram todas as sessoes da conta.
- Os chamados de suporte ficam em `/backoffice/suporte`, para quem tem `platform.companies.manage`. Entrar no Law por um chamado exige tambem `platform.law_support`, uma conta do Law vinculada, um chamado aberto com unidade ligada ao Law e um motivo; o Cloud registra o motivo e abre a tela de entrada do Law ja preenchida, e a pessoa confirma la com senha e segundo fator.
- Os avisos na faixa do topo do Fokus Law ficam em `/backoffice/avisos-no-law`, para quem tem `platform.notices.manage`, concedida ao superadministrador. O texto nao leva nome de pessoa nem dado de processo e nao muda depois de publicado: para corrigir, a equipe encerra o aviso e publica outro.
- As sugestoes de quem usa o Fokus Law ficam em `/backoffice/sugestoes-do-law` e os participantes do beta em `/backoffice/beta-do-law`, para quem tem `platform.suggestions.manage`, concedida ao superadministrador. O texto original e lido so pelo autor e por essa equipe; as outras unidades recebem o texto publico, sem autor nem unidade. Numero de processo e CPF sao recusados no envio e na publicacao.
- O pedido de recuperacao do segundo fator de uma conta de empresa pode ser aprovado pelo administrador da empresa, no portal, ou pela equipe, em `/backoffice/suporte`. A equipe escreve como conferiu a identidade para aprovar, ou o motivo para recusar; os dois ficam na auditoria.
- A Trilha de auditoria (`/backoffice/auditoria`) mostra ao administrador comercial so as acoes comerciais. As demais acoes exigem `platform.audit.view_all`; as entradas no sistema, o e-mail, o IP e o aparelho aparecem so para o superadministrador, na tela e na exportacao. Cada exportacao fica na auditoria.
- A alteracao de nome e imediata. A alteracao de e-mail interno depende de token de uso unico com hash, validade de 24 horas, confirmacao no novo endereco, encerramento das sessoes e auditoria; o endereco antigo recebe aviso e continua ativo ate a confirmacao.
