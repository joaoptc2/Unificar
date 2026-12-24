// Catálogo de permissões: a FONTE é este arquivo, escrito à mão (AD119).
// Enquanto o PHP existir, o mesmo catálogo vive em modules/*/module.php: quem
// muda um muda o outro, e `pnpm conferir:catalogo` falha se divergirem.
// Exceção: as permissões e os presets da Manutenção têm fonte em
// packages/shared/src/manutencao/catalogo.ts (PERMISSOES_MANUTENCAO,
// PRESETS_MANUTENCAO); o bloco `manutencao` abaixo é a cópia deles, e
// packages/shared/test/manutencao.test.ts falha se a cópia, o catálogo da
// Manutenção e o module.php divergirem (a conferência que o gerar-permkeys
// fazia com o FONTE_TS).

export const CATALOGO = {
  chat: {
    nome: 'Comunicação',
    icone: 'bi-chat-dots',
    descricao: 'Chat interno por canais e mensagens diretas.',
    todos: false,
    temRotaPublica: false,
    temCron: false,
    nomePorPessoa: false,
    permissoes: {
      chat: {
        rotulo: 'Chat (mensagens)',
        acoes: {
          view: 'Visualizar',
          create: 'Enviar mensagens',
          edit: 'Editar próprias mensagens',
          delete: 'Excluir próprias mensagens',
          moderate: 'Moderar: fixar/excluir de terceiros',
        },
      },
      settings: {
        rotulo: 'Mensagens (configuração)',
        acoes: {
          view: 'Visualizar',
          edit: 'Alterar',
        },
      },
      channels: {
        rotulo: 'Canais',
        acoes: {
          view: 'Visualizar',
          create: 'Criar',
          edit: 'Editar (configurações/membros)',
          delete: 'Arquivar',
        },
      },
      search: {
        rotulo: 'Busca de mensagens',
        acoes: {
          view: 'Visualizar',
        },
      },
      categories: {
        rotulo: 'Categorias de canais (configuração)',
        acoes: {
          view: 'Visualizar',
          create: 'Criar',
          edit: 'Editar',
          delete: 'Excluir',
        },
      },
      emojis: {
        rotulo: 'Emojis personalizados (configuração)',
        acoes: {
          view: 'Visualizar',
          create: 'Criar',
          delete: 'Excluir',
        },
      },
    },
    presets: {
      admin: { rotulo: 'Administrador', chaves: ['*'] },
      manager: { rotulo: 'Gestor', chaves: ['chat.view', 'chat.create', 'chat.edit', 'chat.delete', 'channels.*', 'search.view', 'categories.*', 'emojis.*'] },
      member: { rotulo: 'Membro', chaves: ['chat.view', 'chat.create', 'chat.edit', 'chat.delete', 'channels.view', 'channels.create', 'search.view'] },
    },
  },
  documentos: {
    nome: 'Documentos',
    icone: 'bi-file-earmark-text',
    descricao: 'Gestão documental (controlados e não controlados), editor com layouts do hospital, indicadores de qualidade e planos de ação (PDCA).',
    todos: false,
    temRotaPublica: false,
    temCron: true,
    nomePorPessoa: false,
    permissoes: {
      dashboard: {
        rotulo: 'Dashboard (inclui conformidade)',
        acoes: {
          view: 'Visualizar',
        },
      },
      documents: {
        rotulo: 'Documentos (controlados e não controlados)',
        acoes: {
          view: 'Visualizar',
          create: 'Criar (upload ou editor)',
          edit: 'Editar',
          delete: 'Excluir',
          approve: 'Aprovar/Reprovar',
          acknowledge: 'Dar ciência',
          export: 'Exportar / imprimir PDF',
        },
      },
      indicators: {
        rotulo: 'Indicadores (painel unificado)',
        acoes: {
          view: 'Visualizar',
          create: 'Criar',
          edit: 'Editar',
          delete: 'Excluir',
          record: 'Lançar dados',
          import: 'Importar',
          export: 'Exportar',
        },
      },
      actions: {
        rotulo: 'Planos de ação',
        acoes: {
          view: 'Visualizar',
          create: 'Criar',
          edit: 'Editar',
          delete: 'Excluir',
        },
      },
      sectors: {
        rotulo: 'Setores (configuração)',
        acoes: {
          view: 'Visualizar',
          create: 'Criar',
          edit: 'Editar',
          delete: 'Excluir',
          assign: 'Incluir/remover usuários no setor',
          view_all: 'Ver TODOS os setores (ignora o vínculo do usuário)',
        },
      },
      categories: {
        rotulo: 'Categorias de documentos (configuração)',
        acoes: {
          view: 'Visualizar',
          create: 'Criar',
          edit: 'Editar',
          delete: 'Excluir',
        },
      },
      layouts: {
        rotulo: 'Layouts de documentos (padronização)',
        acoes: {
          view: 'Visualizar',
          create: 'Criar',
          edit: 'Editar',
          delete: 'Excluir',
        },
      },
    },
    presets: {
      admin: { rotulo: 'Administrador', chaves: ['*'] },
      gestor: { rotulo: 'Gestor', chaves: ['dashboard.*', 'documents.*', 'indicators.*', 'actions.*', 'sectors.*', 'categories.*', 'layouts.view'] },
      operador: { rotulo: 'Operador', chaves: ['dashboard.view', 'documents.view', 'documents.create', 'documents.acknowledge', 'documents.export', 'indicators.view', 'indicators.record', 'actions.view'] },
    },
  },
  enfermagem: {
    nome: 'Enfermagem',
    icone: 'bi-heart-pulse',
    descricao: 'Busca Fonada da CCIH — vigilância pós-alta de infecção de sítio cirúrgico (ISC).',
    todos: false,
    temRotaPublica: false,
    temCron: false,
    nomePorPessoa: false,
    permissoes: {
      ccih: {
        rotulo: 'Busca Fonada (vigilância pós-alta)',
        acoes: {
          view: 'Ver a vigilância, o painel e o relatório',
          manage: 'Cadastrar cirurgias e registrar ligações/questionário',
          classify: 'Avaliação da CCIH (classificação ANVISA e notificação)',
          import: 'Importar cirurgias de planilha',
          export: 'Exportar / imprimir o relatório de indicadores',
          config: 'Gerenciar as listas (procedimentos e médicos)',
        },
      },
    },
    presets: {
      admin: { rotulo: 'Administrador', chaves: ['*'] },
      ccih: { rotulo: 'CCIH (enfermagem/médico)', chaves: ['ccih.*'] },
      operador: { rotulo: 'Operador da busca fonada', chaves: ['ccih.view', 'ccih.manage', 'ccih.export'] },
      visualizador: { rotulo: 'Visualizador (indicadores)', chaves: ['ccih.view', 'ccih.export'] },
    },
  },
  intranet: {
    nome: 'Intranet',
    icone: 'bi-newspaper',
    descricao: 'Documentos institucionais com layout padronizado, versionamento e exportação em PDF.',
    todos: false,
    temRotaPublica: true,
    temCron: false,
    nomePorPessoa: false,
    permissoes: {
      documents: {
        rotulo: 'Documentos',
        acoes: {
          view: 'Visualizar',
          create: 'Criar',
          edit: 'Editar',
          delete: 'Excluir',
          publish: 'Publicar / tornar público',
          export: 'Exportar PDF',
        },
      },
      history: {
        rotulo: 'Histórico de edições',
        acoes: {
          view: 'Visualizar',
          restore: 'Restaurar versão',
        },
      },
      layouts: {
        rotulo: 'Layouts de documentos (padronização)',
        acoes: {
          view: 'Visualizar',
          create: 'Criar',
          edit: 'Editar',
          delete: 'Excluir',
        },
      },
    },
    presets: {
      admin: { rotulo: 'Administrador', chaves: ['*'] },
      editor: { rotulo: 'Editor', chaves: ['documents.view', 'documents.create', 'documents.edit', 'documents.export', 'history.view', 'history.restore', 'layouts.view'] },
      leitor: { rotulo: 'Leitor', chaves: ['documents.view', 'documents.export'] },
    },
  },
  manutencao: {
    nome: 'Manutenção',
    icone: 'bi-tools',
    descricao: 'Equipamentos (código único, etiquetas com código de barras/QR), ordens de serviço, preventivas, calibração e limpeza.',
    todos: false,
    temRotaPublica: true,
    temCron: true,
    nomePorPessoa: false,
    permissoes: {
      dashboard: {
        rotulo: 'Dashboard',
        acoes: {
          view: 'Visualizar',
        },
      },
      equipment: {
        rotulo: 'Equipamentos',
        acoes: {
          view: 'Visualizar (inclui histórico, busca por código e etiquetas)',
          create: 'Criar',
          edit: 'Editar',
          delete: 'Excluir',
        },
      },
      service_orders: {
        rotulo: 'Ordens de Serviço',
        acoes: {
          view: 'Visualizar',
          create: 'Criar',
          edit: 'Editar',
          delete: 'Excluir',
        },
      },
      stock: {
        rotulo: 'Estoque',
        acoes: {
          view: 'Visualizar',
          create: 'Criar/Movimentar',
          edit: 'Editar',
          delete: 'Excluir',
        },
      },
      maintenance: {
        rotulo: 'Manutenção Preventiva',
        acoes: {
          view: 'Visualizar',
          create: 'Criar',
          edit: 'Editar',
          delete: 'Excluir',
        },
      },
      calibration: {
        rotulo: 'Calibração',
        acoes: {
          view: 'Visualizar',
          create: 'Criar',
          edit: 'Editar',
          delete: 'Excluir',
        },
      },
      cleaning: {
        rotulo: 'Limpeza',
        acoes: {
          view: 'Visualizar',
          create: 'Criar/Executar',
          edit: 'Editar',
          delete: 'Excluir',
        },
      },
      inspections: {
        rotulo: 'Inspeções',
        acoes: {
          view: 'Visualizar',
          create: 'Criar/Executar',
          edit: 'Editar',
          delete: 'Excluir',
        },
      },
      technicians: {
        rotulo: 'Técnicos',
        acoes: {
          view: 'Visualizar',
          create: 'Criar',
          edit: 'Editar',
          delete: 'Excluir',
        },
      },
      calendar: {
        rotulo: 'Calendário',
        acoes: {
          view: 'Visualizar',
        },
      },
      indicators: {
        rotulo: 'Indicadores',
        acoes: {
          view: 'Visualizar',
        },
      },
      heatmap: {
        rotulo: 'Mapa de Calor',
        acoes: {
          view: 'Visualizar',
        },
      },
      anvisa: {
        rotulo: 'Relatório ANVISA',
        acoes: {
          view: 'Visualizar',
        },
      },
      qr_locations: {
        rotulo: 'QR Codes (locais)',
        acoes: {
          view: 'Visualizar',
          create: 'Criar',
          edit: 'Editar',
          delete: 'Excluir',
        },
      },
      notifications: {
        rotulo: 'Notificações',
        acoes: {
          view: 'Visualizar',
        },
      },
      search: {
        rotulo: 'Busca Global',
        acoes: {
          view: 'Visualizar',
        },
      },
      export: {
        rotulo: 'Exportação (CSV/Impressão)',
        acoes: {
          view: 'Visualizar',
        },
      },
      sectors: {
        rotulo: 'Setores (configuração)',
        acoes: {
          view: 'Visualizar',
          create: 'Criar',
          edit: 'Editar',
          delete: 'Excluir',
        },
      },
      categories: {
        rotulo: 'Categorias de equipamentos (configuração)',
        acoes: {
          view: 'Visualizar',
          create: 'Criar',
          edit: 'Editar',
          delete: 'Excluir',
        },
      },
    },
    presets: {
      admin: { rotulo: 'Administrador', chaves: ['*'] },
      manager: { rotulo: 'Gestor', chaves: ['dashboard.view', 'equipment.*', 'categories.*', 'service_orders.*', 'stock.*', 'maintenance.*', 'calibration.*', 'cleaning.*', 'inspections.*', 'technicians.*', 'calendar.view', 'indicators.view', 'heatmap.view', 'anvisa.view', 'qr_locations.*', 'notifications.view', 'search.view', 'export.view'] },
      maintenance: { rotulo: 'Manutenção', chaves: ['service_orders.view', 'service_orders.create', 'service_orders.edit', 'equipment.view', 'equipment.create', 'equipment.edit', 'categories.view', 'stock.view', 'stock.create', 'stock.edit', 'maintenance.view', 'maintenance.create', 'maintenance.edit', 'calibration.view', 'calibration.create', 'calibration.edit', 'technicians.view', 'technicians.create', 'technicians.edit', 'inspections.view', 'inspections.create', 'inspections.edit', 'dashboard.view', 'notifications.view', 'indicators.view', 'calendar.view', 'search.view', 'export.view', 'anvisa.view'] },
      cleaning: { rotulo: 'Limpeza', chaves: ['cleaning.*', 'dashboard.view', 'notifications.view', 'indicators.view', 'calendar.view', 'search.view', 'export.view'] },
      viewer: { rotulo: 'Visualizador', chaves: ['dashboard.view', 'equipment.view', 'categories.view', 'service_orders.view', 'stock.view', 'maintenance.view', 'calibration.view', 'cleaning.view', 'inspections.view', 'technicians.view', 'calendar.view', 'indicators.view', 'heatmap.view', 'anvisa.view', 'qr_locations.view', 'notifications.view', 'search.view', 'export.view'] },
    },
  },
  meu: {
    nome: 'Meu espaço',
    icone: 'bi-person-workspace',
    descricao: 'Sua agenda, suas notas e suas tarefas — o que é só seu, num lugar só.',
    todos: true,
    temRotaPublica: false,
    temCron: false,
    nomePorPessoa: true,
    permissoes: {
      agenda: {
        rotulo: 'Agenda pessoal',
        acoes: {
          view: 'Ver a própria agenda',
          manage: 'Criar, editar e excluir compromissos',
        },
      },
      notas: {
        rotulo: 'Bloco de notas',
        acoes: {
          view: 'Ver as próprias notas',
          manage: 'Criar, editar e excluir notas',
        },
      },
      tarefas: {
        rotulo: 'Tarefas',
        acoes: {
          view: 'Ver as próprias tarefas',
          manage: 'Criar, editar, concluir e excluir tarefas',
        },
      },
      solicitacoes: {
        rotulo: 'Solicitações',
        acoes: {
          view: 'Ver as solicitações que me envolvem',
          enviar: 'Pedir algo a outra pessoa',
          responder: 'Aceitar, recusar e concluir o que recebi',
        },
      },
      email: {
        rotulo: 'Caixa de e-mail pessoal',
        acoes: {
          view: 'Abrir e ler a própria caixa',
          manage: 'Configurar os dados de conexão',
          enviar: 'Responder mensagens',
        },
      },
      assistente: {
        rotulo: 'Assistente (IA)',
        acoes: {
          usar: 'Usar o assistente',
        },
      },
      formularios: {
        rotulo: 'Formulários de solicitação',
        acoes: {
          view: 'Ver e preencher formulários',
          manage: 'Criar e editar os meus formulários',
        },
      },
    },
    presets: {
      padrao: { rotulo: 'Uso pessoal (todos)', chaves: ['*'] },
    },
  },
  planejamento: {
    nome: 'Planejamento',
    icone: 'bi-kanban',
    descricao: 'Planos de trabalho, quadros (Kanban/Scrum), fluxogramas, mapas de processo, diagramas e modelos.',
    todos: false,
    temRotaPublica: false,
    temCron: false,
    nomePorPessoa: false,
    permissoes: {
      dashboard: {
        rotulo: 'Painel',
        acoes: {
          view: 'Visualizar',
        },
      },
      plans: {
        rotulo: 'Planos de trabalho e planejamento organizacional',
        acoes: {
          view: 'Visualizar',
          create: 'Criar',
          edit: 'Editar (inclui itens, progresso e status)',
          delete: 'Excluir / arquivar',
          export: 'Exportar / imprimir',
        },
      },
      boards: {
        rotulo: 'Quadros (Kanban / Scrum)',
        acoes: {
          view: 'Visualizar',
          create: 'Criar quadros',
          edit: 'Configurar quadros (colunas, membros)',
          delete: 'Excluir / arquivar quadros',
          cards: 'Criar, editar e mover cartões',
        },
      },
      diagrams: {
        rotulo: 'Diagramas, fluxogramas e mapas de processo',
        acoes: {
          view: 'Visualizar',
          create: 'Criar',
          edit: 'Editar (gera versões)',
          delete: 'Excluir',
          export: 'Exportar SVG / PNG / imprimir',
        },
      },
      templates: {
        rotulo: 'Modelos predefinidos',
        acoes: {
          view: 'Visualizar e usar',
          create: 'Criar',
          edit: 'Editar',
          delete: 'Excluir',
        },
      },
    },
    presets: {
      admin: { rotulo: 'Administrador', chaves: ['*'] },
      gestor: { rotulo: 'Gestor', chaves: ['dashboard.view', 'plans.*', 'boards.*', 'diagrams.*', 'templates.*'] },
      colaborador: { rotulo: 'Colaborador', chaves: ['dashboard.view', 'plans.view', 'plans.edit', 'plans.export', 'boards.view', 'boards.create', 'boards.cards', 'diagrams.view', 'diagrams.create', 'diagrams.edit', 'diagrams.export', 'templates.view'] },
      leitor: { rotulo: 'Leitor', chaves: ['dashboard.view', 'plans.view', 'plans.export', 'boards.view', 'diagrams.view', 'diagrams.export', 'templates.view'] },
    },
  },
  rh: {
    nome: 'RH',
    icone: 'bi-people',
    descricao: 'Funcionários, portal do funcionário, férias, escalas, recrutamento, comunicados, pesquisas e brindes.',
    todos: false,
    temRotaPublica: true,
    temCron: true,
    nomePorPessoa: false,
    permissoes: {
      dashboard: {
        rotulo: 'Dashboard',
        acoes: {
          view: 'Visualizar',
        },
      },
      my: {
        rotulo: 'Minha Área (portal do funcionário)',
        acoes: {
          view: 'Acessar (férias, comunicados, pesquisas, brindes, solicitações)',
        },
      },
      employees: {
        rotulo: 'Funcionários',
        acoes: {
          view: 'Visualizar (inclui ficha e impressão)',
          create: 'Criar (gera o acesso padrão ao portal)',
          edit: 'Editar',
          delete: 'Excluir / anonimizar (LGPD)',
          export: 'Exportar CSV',
        },
      },
      employee_access: {
        rotulo: 'Acessos dos funcionários (configuração)',
        acoes: {
          view: 'Visualizar',
          manage: 'Criar / redefinir acessos padrão (CPF + nascimento)',
        },
      },
      employee_documents: {
        rotulo: 'Documentos de funcionários',
        acoes: {
          view: 'Visualizar / baixar',
          create: 'Enviar',
          delete: 'Excluir',
        },
      },
      certificates: {
        rotulo: 'Atestados médicos',
        acoes: {
          view: 'Visualizar / baixar',
          create: 'Registrar',
        },
      },
      expirations: {
        rotulo: 'Vencimentos',
        acoes: {
          view: 'Visualizar',
          create: 'Criar',
          edit: 'Editar',
          delete: 'Excluir',
          export: 'Exportar CSV',
        },
      },
      schedules: {
        rotulo: 'Agenda',
        acoes: {
          view: 'Visualizar',
          create: 'Criar',
          edit: 'Editar',
          delete: 'Excluir',
        },
      },
      vacations: {
        rotulo: 'Férias',
        acoes: {
          view: 'Visualizar',
          create: 'Criar',
          edit: 'Editar / aprovar',
          delete: 'Excluir',
        },
      },
      shifts: {
        rotulo: 'Escalas',
        acoes: {
          view: 'Visualizar',
          create: 'Criar',
          edit: 'Editar',
          delete: 'Excluir',
        },
      },
      trainings: {
        rotulo: 'Treinamentos',
        acoes: {
          view: 'Visualizar',
          create: 'Registrar (catálogo e conclusões)',
          delete: 'Excluir',
        },
      },
      birthdays: {
        rotulo: 'Aniversariantes',
        acoes: {
          view: 'Visualizar',
          export: 'Exportar A4 (impressão / PDF)',
          configure: 'Personalizar layout do A4',
        },
      },
      recruitment: {
        rotulo: 'Processos seletivos',
        acoes: {
          view: 'Visualizar',
          create: 'Criar',
          edit: 'Editar / mover candidatos',
          delete: 'Excluir',
        },
      },
      talent_pool: {
        rotulo: 'Banco de talentos',
        acoes: {
          view: 'Visualizar',
          delete: 'Excluir',
          export: 'Exportar CSV',
        },
      },
      announcements: {
        rotulo: 'Comunicados',
        acoes: {
          view: 'Visualizar',
          create: 'Criar / publicar (portal e e-mail)',
          edit: 'Editar',
          delete: 'Excluir',
        },
      },
      surveys: {
        rotulo: 'Pesquisas',
        acoes: {
          view: 'Visualizar / responder',
          create: 'Criar / publicar (portal e e-mail)',
          edit: 'Editar / encerrar',
          delete: 'Excluir',
        },
      },
      requests: {
        rotulo: 'Solicitações',
        acoes: {
          view: 'Visualizar',
          create: 'Criar (portal)',
          respond: 'Responder',
        },
      },
      rewards: {
        rotulo: 'Brindes (troca de pontos)',
        acoes: {
          view: 'Visualizar catálogo e resgates',
          create: 'Cadastrar brindes',
          edit: 'Editar brindes',
          delete: 'Excluir brindes',
          respond: 'Aprovar / entregar / recusar resgates',
        },
      },
      warnings: {
        rotulo: 'Advertências',
        acoes: {
          create: 'Registrar',
          delete: 'Excluir',
        },
      },
      onboarding: {
        rotulo: 'Onboarding / Offboarding',
        acoes: {
          view: 'Visualizar',
          edit: 'Atualizar checklists',
          manage_templates: 'Gerenciar templates e atribuições',
        },
      },
      departments: {
        rotulo: 'Departamentos (configuração)',
        acoes: {
          view: 'Visualizar',
          create: 'Criar',
          edit: 'Editar',
          delete: 'Excluir',
        },
      },
      positions: {
        rotulo: 'Cargos (configuração)',
        acoes: {
          view: 'Visualizar',
          create: 'Criar',
          edit: 'Editar',
          delete: 'Excluir',
        },
      },
      salary_history: {
        rotulo: 'Histórico salarial',
        acoes: {
          view: 'Ver',
          create: 'Lançar',
          delete: 'Excluir',
        },
      },
      dependents: {
        rotulo: 'Dependentes',
        acoes: {
          create: 'Cadastrar',
          delete: 'Excluir',
        },
      },
      scores: {
        rotulo: 'Pontuação de funcionários',
        acoes: {
          create: 'Lançar',
          delete: 'Excluir',
        },
      },
      compliments: {
        rotulo: 'Elogios',
        acoes: {
          create: 'Registrar',
          delete: 'Excluir',
        },
      },
      vaccines: {
        rotulo: 'Vacinas dos funcionários',
        acoes: {
          view: 'Visualizar (painel e aba da ficha)',
          edit: 'Registrar doses, validar comprovantes e solicitar renovação',
          delete: 'Excluir registros',
          config: 'Gerenciar o catálogo de vacinas (configuração)',
        },
      },
      complaints: {
        rotulo: 'Canal de denúncias (anônimo)',
        acoes: {
          create: 'Abrir denúncia anônima (portal)',
          view: 'Ver as denúncias (comissão de ética)',
          respond: 'Apurar, responder e encerrar denúncias',
        },
      },
      signatures: {
        rotulo: 'Assinaturas digitais',
        acoes: {
          view: 'Verificar',
          create: 'Assinar',
        },
      },
    },
    presets: {
      admin: { rotulo: 'Administrador', chaves: ['*'] },
      rh: { rotulo: 'RH', chaves: ['dashboard.view', 'employees.*', 'employee_access.*', 'employee_documents.*', 'certificates.*', 'expirations.*', 'schedules.*', 'vacations.*', 'shifts.*', 'trainings.*', 'birthdays.*', 'recruitment.*', 'talent_pool.*', 'announcements.*', 'surveys.*', 'requests.*', 'rewards.*', 'warnings.*', 'salary_history.*', 'dependents.*', 'scores.*', 'compliments.*', 'signatures.*', 'vaccines.*', 'onboarding.*', 'departments.*', 'positions.*'] },
      gestor: { rotulo: 'Gestor', chaves: ['dashboard.view', 'employees.view', 'employee_documents.view', 'certificates.view', 'expirations.view', 'schedules.view', 'schedules.create', 'schedules.edit', 'vacations.view', 'vacations.edit', 'shifts.view', 'shifts.create', 'shifts.edit', 'trainings.view', 'birthdays.view', 'birthdays.export', 'recruitment.view', 'talent_pool.view', 'onboarding.view', 'onboarding.edit', 'vaccines.view', 'announcements.view', 'surveys.view', 'requests.view', 'rewards.view'] },
      visualizador: { rotulo: 'Visualizador', chaves: ['dashboard.view', 'employees.view', 'birthdays.view', 'announcements.view'] },
      funcionario: { rotulo: 'Funcionário', chaves: ['my.view', 'requests.view', 'requests.create', 'announcements.view', 'surveys.view', 'rewards.view', 'complaints.create'] },
      comissao: { rotulo: 'Comissão de ética (denúncias)', chaves: ['complaints.view', 'complaints.respond'] },
    },
  },
} as const;

/** Slugs dos módulos, na ordem do glob() do PHP (ordem inicial de Core\Modules::all). */
export const SLUGS = ['chat', 'documentos', 'enfermagem', 'intranet', 'manutencao', 'meu', 'planejamento', 'rh'] as const;

/** Toda permissão existente, no formato "<módulo>:<recurso>.<ação>". */
export type PermKey =
  | 'chat:chat.view'
  | 'chat:chat.create'
  | 'chat:chat.edit'
  | 'chat:chat.delete'
  | 'chat:chat.moderate'
  | 'chat:settings.view'
  | 'chat:settings.edit'
  | 'chat:channels.view'
  | 'chat:channels.create'
  | 'chat:channels.edit'
  | 'chat:channels.delete'
  | 'chat:search.view'
  | 'chat:categories.view'
  | 'chat:categories.create'
  | 'chat:categories.edit'
  | 'chat:categories.delete'
  | 'chat:emojis.view'
  | 'chat:emojis.create'
  | 'chat:emojis.delete'
  | 'documentos:dashboard.view'
  | 'documentos:documents.view'
  | 'documentos:documents.create'
  | 'documentos:documents.edit'
  | 'documentos:documents.delete'
  | 'documentos:documents.approve'
  | 'documentos:documents.acknowledge'
  | 'documentos:documents.export'
  | 'documentos:indicators.view'
  | 'documentos:indicators.create'
  | 'documentos:indicators.edit'
  | 'documentos:indicators.delete'
  | 'documentos:indicators.record'
  | 'documentos:indicators.import'
  | 'documentos:indicators.export'
  | 'documentos:actions.view'
  | 'documentos:actions.create'
  | 'documentos:actions.edit'
  | 'documentos:actions.delete'
  | 'documentos:sectors.view'
  | 'documentos:sectors.create'
  | 'documentos:sectors.edit'
  | 'documentos:sectors.delete'
  | 'documentos:sectors.assign'
  | 'documentos:sectors.view_all'
  | 'documentos:categories.view'
  | 'documentos:categories.create'
  | 'documentos:categories.edit'
  | 'documentos:categories.delete'
  | 'documentos:layouts.view'
  | 'documentos:layouts.create'
  | 'documentos:layouts.edit'
  | 'documentos:layouts.delete'
  | 'enfermagem:ccih.view'
  | 'enfermagem:ccih.manage'
  | 'enfermagem:ccih.classify'
  | 'enfermagem:ccih.import'
  | 'enfermagem:ccih.export'
  | 'enfermagem:ccih.config'
  | 'intranet:documents.view'
  | 'intranet:documents.create'
  | 'intranet:documents.edit'
  | 'intranet:documents.delete'
  | 'intranet:documents.publish'
  | 'intranet:documents.export'
  | 'intranet:history.view'
  | 'intranet:history.restore'
  | 'intranet:layouts.view'
  | 'intranet:layouts.create'
  | 'intranet:layouts.edit'
  | 'intranet:layouts.delete'
  | 'manutencao:dashboard.view'
  | 'manutencao:equipment.view'
  | 'manutencao:equipment.create'
  | 'manutencao:equipment.edit'
  | 'manutencao:equipment.delete'
  | 'manutencao:service_orders.view'
  | 'manutencao:service_orders.create'
  | 'manutencao:service_orders.edit'
  | 'manutencao:service_orders.delete'
  | 'manutencao:stock.view'
  | 'manutencao:stock.create'
  | 'manutencao:stock.edit'
  | 'manutencao:stock.delete'
  | 'manutencao:maintenance.view'
  | 'manutencao:maintenance.create'
  | 'manutencao:maintenance.edit'
  | 'manutencao:maintenance.delete'
  | 'manutencao:calibration.view'
  | 'manutencao:calibration.create'
  | 'manutencao:calibration.edit'
  | 'manutencao:calibration.delete'
  | 'manutencao:cleaning.view'
  | 'manutencao:cleaning.create'
  | 'manutencao:cleaning.edit'
  | 'manutencao:cleaning.delete'
  | 'manutencao:inspections.view'
  | 'manutencao:inspections.create'
  | 'manutencao:inspections.edit'
  | 'manutencao:inspections.delete'
  | 'manutencao:technicians.view'
  | 'manutencao:technicians.create'
  | 'manutencao:technicians.edit'
  | 'manutencao:technicians.delete'
  | 'manutencao:calendar.view'
  | 'manutencao:indicators.view'
  | 'manutencao:heatmap.view'
  | 'manutencao:anvisa.view'
  | 'manutencao:qr_locations.view'
  | 'manutencao:qr_locations.create'
  | 'manutencao:qr_locations.edit'
  | 'manutencao:qr_locations.delete'
  | 'manutencao:notifications.view'
  | 'manutencao:search.view'
  | 'manutencao:export.view'
  | 'manutencao:sectors.view'
  | 'manutencao:sectors.create'
  | 'manutencao:sectors.edit'
  | 'manutencao:sectors.delete'
  | 'manutencao:categories.view'
  | 'manutencao:categories.create'
  | 'manutencao:categories.edit'
  | 'manutencao:categories.delete'
  | 'meu:agenda.view'
  | 'meu:agenda.manage'
  | 'meu:notas.view'
  | 'meu:notas.manage'
  | 'meu:tarefas.view'
  | 'meu:tarefas.manage'
  | 'meu:solicitacoes.view'
  | 'meu:solicitacoes.enviar'
  | 'meu:solicitacoes.responder'
  | 'meu:email.view'
  | 'meu:email.manage'
  | 'meu:email.enviar'
  | 'meu:assistente.usar'
  | 'meu:formularios.view'
  | 'meu:formularios.manage'
  | 'planejamento:dashboard.view'
  | 'planejamento:plans.view'
  | 'planejamento:plans.create'
  | 'planejamento:plans.edit'
  | 'planejamento:plans.delete'
  | 'planejamento:plans.export'
  | 'planejamento:boards.view'
  | 'planejamento:boards.create'
  | 'planejamento:boards.edit'
  | 'planejamento:boards.delete'
  | 'planejamento:boards.cards'
  | 'planejamento:diagrams.view'
  | 'planejamento:diagrams.create'
  | 'planejamento:diagrams.edit'
  | 'planejamento:diagrams.delete'
  | 'planejamento:diagrams.export'
  | 'planejamento:templates.view'
  | 'planejamento:templates.create'
  | 'planejamento:templates.edit'
  | 'planejamento:templates.delete'
  | 'rh:dashboard.view'
  | 'rh:my.view'
  | 'rh:employees.view'
  | 'rh:employees.create'
  | 'rh:employees.edit'
  | 'rh:employees.delete'
  | 'rh:employees.export'
  | 'rh:employee_access.view'
  | 'rh:employee_access.manage'
  | 'rh:employee_documents.view'
  | 'rh:employee_documents.create'
  | 'rh:employee_documents.delete'
  | 'rh:certificates.view'
  | 'rh:certificates.create'
  | 'rh:expirations.view'
  | 'rh:expirations.create'
  | 'rh:expirations.edit'
  | 'rh:expirations.delete'
  | 'rh:expirations.export'
  | 'rh:schedules.view'
  | 'rh:schedules.create'
  | 'rh:schedules.edit'
  | 'rh:schedules.delete'
  | 'rh:vacations.view'
  | 'rh:vacations.create'
  | 'rh:vacations.edit'
  | 'rh:vacations.delete'
  | 'rh:shifts.view'
  | 'rh:shifts.create'
  | 'rh:shifts.edit'
  | 'rh:shifts.delete'
  | 'rh:trainings.view'
  | 'rh:trainings.create'
  | 'rh:trainings.delete'
  | 'rh:birthdays.view'
  | 'rh:birthdays.export'
  | 'rh:birthdays.configure'
  | 'rh:recruitment.view'
  | 'rh:recruitment.create'
  | 'rh:recruitment.edit'
  | 'rh:recruitment.delete'
  | 'rh:talent_pool.view'
  | 'rh:talent_pool.delete'
  | 'rh:talent_pool.export'
  | 'rh:announcements.view'
  | 'rh:announcements.create'
  | 'rh:announcements.edit'
  | 'rh:announcements.delete'
  | 'rh:surveys.view'
  | 'rh:surveys.create'
  | 'rh:surveys.edit'
  | 'rh:surveys.delete'
  | 'rh:requests.view'
  | 'rh:requests.create'
  | 'rh:requests.respond'
  | 'rh:rewards.view'
  | 'rh:rewards.create'
  | 'rh:rewards.edit'
  | 'rh:rewards.delete'
  | 'rh:rewards.respond'
  | 'rh:warnings.create'
  | 'rh:warnings.delete'
  | 'rh:onboarding.view'
  | 'rh:onboarding.edit'
  | 'rh:onboarding.manage_templates'
  | 'rh:departments.view'
  | 'rh:departments.create'
  | 'rh:departments.edit'
  | 'rh:departments.delete'
  | 'rh:positions.view'
  | 'rh:positions.create'
  | 'rh:positions.edit'
  | 'rh:positions.delete'
  | 'rh:salary_history.view'
  | 'rh:salary_history.create'
  | 'rh:salary_history.delete'
  | 'rh:dependents.create'
  | 'rh:dependents.delete'
  | 'rh:scores.create'
  | 'rh:scores.delete'
  | 'rh:compliments.create'
  | 'rh:compliments.delete'
  | 'rh:vaccines.view'
  | 'rh:vaccines.edit'
  | 'rh:vaccines.delete'
  | 'rh:vaccines.config'
  | 'rh:complaints.create'
  | 'rh:complaints.view'
  | 'rh:complaints.respond'
  | 'rh:signatures.view'
  | 'rh:signatures.create';

export const PERM_KEYS: readonly PermKey[] = [
  'chat:chat.view',
  'chat:chat.create',
  'chat:chat.edit',
  'chat:chat.delete',
  'chat:chat.moderate',
  'chat:settings.view',
  'chat:settings.edit',
  'chat:channels.view',
  'chat:channels.create',
  'chat:channels.edit',
  'chat:channels.delete',
  'chat:search.view',
  'chat:categories.view',
  'chat:categories.create',
  'chat:categories.edit',
  'chat:categories.delete',
  'chat:emojis.view',
  'chat:emojis.create',
  'chat:emojis.delete',
  'documentos:dashboard.view',
  'documentos:documents.view',
  'documentos:documents.create',
  'documentos:documents.edit',
  'documentos:documents.delete',
  'documentos:documents.approve',
  'documentos:documents.acknowledge',
  'documentos:documents.export',
  'documentos:indicators.view',
  'documentos:indicators.create',
  'documentos:indicators.edit',
  'documentos:indicators.delete',
  'documentos:indicators.record',
  'documentos:indicators.import',
  'documentos:indicators.export',
  'documentos:actions.view',
  'documentos:actions.create',
  'documentos:actions.edit',
  'documentos:actions.delete',
  'documentos:sectors.view',
  'documentos:sectors.create',
  'documentos:sectors.edit',
  'documentos:sectors.delete',
  'documentos:sectors.assign',
  'documentos:sectors.view_all',
  'documentos:categories.view',
  'documentos:categories.create',
  'documentos:categories.edit',
  'documentos:categories.delete',
  'documentos:layouts.view',
  'documentos:layouts.create',
  'documentos:layouts.edit',
  'documentos:layouts.delete',
  'enfermagem:ccih.view',
  'enfermagem:ccih.manage',
  'enfermagem:ccih.classify',
  'enfermagem:ccih.import',
  'enfermagem:ccih.export',
  'enfermagem:ccih.config',
  'intranet:documents.view',
  'intranet:documents.create',
  'intranet:documents.edit',
  'intranet:documents.delete',
  'intranet:documents.publish',
  'intranet:documents.export',
  'intranet:history.view',
  'intranet:history.restore',
  'intranet:layouts.view',
  'intranet:layouts.create',
  'intranet:layouts.edit',
  'intranet:layouts.delete',
  'manutencao:dashboard.view',
  'manutencao:equipment.view',
  'manutencao:equipment.create',
  'manutencao:equipment.edit',
  'manutencao:equipment.delete',
  'manutencao:service_orders.view',
  'manutencao:service_orders.create',
  'manutencao:service_orders.edit',
  'manutencao:service_orders.delete',
  'manutencao:stock.view',
  'manutencao:stock.create',
  'manutencao:stock.edit',
  'manutencao:stock.delete',
  'manutencao:maintenance.view',
  'manutencao:maintenance.create',
  'manutencao:maintenance.edit',
  'manutencao:maintenance.delete',
  'manutencao:calibration.view',
  'manutencao:calibration.create',
  'manutencao:calibration.edit',
  'manutencao:calibration.delete',
  'manutencao:cleaning.view',
  'manutencao:cleaning.create',
  'manutencao:cleaning.edit',
  'manutencao:cleaning.delete',
  'manutencao:inspections.view',
  'manutencao:inspections.create',
  'manutencao:inspections.edit',
  'manutencao:inspections.delete',
  'manutencao:technicians.view',
  'manutencao:technicians.create',
  'manutencao:technicians.edit',
  'manutencao:technicians.delete',
  'manutencao:calendar.view',
  'manutencao:indicators.view',
  'manutencao:heatmap.view',
  'manutencao:anvisa.view',
  'manutencao:qr_locations.view',
  'manutencao:qr_locations.create',
  'manutencao:qr_locations.edit',
  'manutencao:qr_locations.delete',
  'manutencao:notifications.view',
  'manutencao:search.view',
  'manutencao:export.view',
  'manutencao:sectors.view',
  'manutencao:sectors.create',
  'manutencao:sectors.edit',
  'manutencao:sectors.delete',
  'manutencao:categories.view',
  'manutencao:categories.create',
  'manutencao:categories.edit',
  'manutencao:categories.delete',
  'meu:agenda.view',
  'meu:agenda.manage',
  'meu:notas.view',
  'meu:notas.manage',
  'meu:tarefas.view',
  'meu:tarefas.manage',
  'meu:solicitacoes.view',
  'meu:solicitacoes.enviar',
  'meu:solicitacoes.responder',
  'meu:email.view',
  'meu:email.manage',
  'meu:email.enviar',
  'meu:assistente.usar',
  'meu:formularios.view',
  'meu:formularios.manage',
  'planejamento:dashboard.view',
  'planejamento:plans.view',
  'planejamento:plans.create',
  'planejamento:plans.edit',
  'planejamento:plans.delete',
  'planejamento:plans.export',
  'planejamento:boards.view',
  'planejamento:boards.create',
  'planejamento:boards.edit',
  'planejamento:boards.delete',
  'planejamento:boards.cards',
  'planejamento:diagrams.view',
  'planejamento:diagrams.create',
  'planejamento:diagrams.edit',
  'planejamento:diagrams.delete',
  'planejamento:diagrams.export',
  'planejamento:templates.view',
  'planejamento:templates.create',
  'planejamento:templates.edit',
  'planejamento:templates.delete',
  'rh:dashboard.view',
  'rh:my.view',
  'rh:employees.view',
  'rh:employees.create',
  'rh:employees.edit',
  'rh:employees.delete',
  'rh:employees.export',
  'rh:employee_access.view',
  'rh:employee_access.manage',
  'rh:employee_documents.view',
  'rh:employee_documents.create',
  'rh:employee_documents.delete',
  'rh:certificates.view',
  'rh:certificates.create',
  'rh:expirations.view',
  'rh:expirations.create',
  'rh:expirations.edit',
  'rh:expirations.delete',
  'rh:expirations.export',
  'rh:schedules.view',
  'rh:schedules.create',
  'rh:schedules.edit',
  'rh:schedules.delete',
  'rh:vacations.view',
  'rh:vacations.create',
  'rh:vacations.edit',
  'rh:vacations.delete',
  'rh:shifts.view',
  'rh:shifts.create',
  'rh:shifts.edit',
  'rh:shifts.delete',
  'rh:trainings.view',
  'rh:trainings.create',
  'rh:trainings.delete',
  'rh:birthdays.view',
  'rh:birthdays.export',
  'rh:birthdays.configure',
  'rh:recruitment.view',
  'rh:recruitment.create',
  'rh:recruitment.edit',
  'rh:recruitment.delete',
  'rh:talent_pool.view',
  'rh:talent_pool.delete',
  'rh:talent_pool.export',
  'rh:announcements.view',
  'rh:announcements.create',
  'rh:announcements.edit',
  'rh:announcements.delete',
  'rh:surveys.view',
  'rh:surveys.create',
  'rh:surveys.edit',
  'rh:surveys.delete',
  'rh:requests.view',
  'rh:requests.create',
  'rh:requests.respond',
  'rh:rewards.view',
  'rh:rewards.create',
  'rh:rewards.edit',
  'rh:rewards.delete',
  'rh:rewards.respond',
  'rh:warnings.create',
  'rh:warnings.delete',
  'rh:onboarding.view',
  'rh:onboarding.edit',
  'rh:onboarding.manage_templates',
  'rh:departments.view',
  'rh:departments.create',
  'rh:departments.edit',
  'rh:departments.delete',
  'rh:positions.view',
  'rh:positions.create',
  'rh:positions.edit',
  'rh:positions.delete',
  'rh:salary_history.view',
  'rh:salary_history.create',
  'rh:salary_history.delete',
  'rh:dependents.create',
  'rh:dependents.delete',
  'rh:scores.create',
  'rh:scores.delete',
  'rh:compliments.create',
  'rh:compliments.delete',
  'rh:vaccines.view',
  'rh:vaccines.edit',
  'rh:vaccines.delete',
  'rh:vaccines.config',
  'rh:complaints.create',
  'rh:complaints.view',
  'rh:complaints.respond',
  'rh:signatures.view',
  'rh:signatures.create',
];
