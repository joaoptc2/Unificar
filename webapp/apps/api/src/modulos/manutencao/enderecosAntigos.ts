/**
 * Endereços antigos da Manutenção → telas do app (docs/porte-manutencao.md
 * MA100–MA103; DM7). Lidos como o roteador do PHP os lê (M/index.php:22-79,
 * M/pages/equipment.php:20-28): `page` em minúsculas só [a-z0-9-] (padrão
 * dashboard), ids pelo (int) do PHP. O `action` é lido como cada página o
 * lê (fid2-01): só a de equipamentos o normaliza (minúsculas, só [a-z_],
 * equipment.php:20); as outras comparam o valor cru (`$_GET['action'] ===
 * 'plans'`) e qualquer outro valor mostra a lista.
 *
 * Os endereços impressos e distribuídos (QR das etiquetas já coladas, links
 * dos locais com QR e links anônimos) respondem PARA SEMPRE: o app continua
 * gravando e imprimindo esse formato (padrão aplicado, virada.md DV36; o
 * formato novo pode ser adotado a partir da virada, DM7, e o tradutor
 * continua atendendo o antigo). Os tokens
 * do local e da OS anônima passam para minúsculas (as colunas não
 * diferenciam caixa e o PHP acha o registro em qualquer caixa: fid1-04) e
 * só levam [a-f0-9] (o resto sai; vazio = sem destino); o de rastreamento,
 * que só existe migrado do legado, passa como veio (aparado, até 64
 * caracteres visíveis); o código da etiqueta passa como texto (o PHP aceita
 * também o patrimonial e a série).
 * As páginas da parte (b) têm destino próprio (§18.3.4, MA267); só a
 * página desconhecida cai na entrada do módulo com `exato: false`. Nenhum
 * destino sai do domínio (o tradutor do núcleo monta e confere o caminho).
 */
import { inteiroPhp, Manutencao } from '@unificar/shared';
import {
  inteiroPositivoPhp,
  minusculasPhp,
  type ConsultaAntiga,
  type MapaEnderecosAntigos,
} from '../../nucleo/tradutor';

const ENTRADA = { caminho: '/manutencao', exato: false } as const;

/** trim() do PHP sobre um parâmetro que pode faltar. */
const texto = (v: string | undefined): string => (v ?? '').replace(/^[ \t\n\r\0\v]+|[ \t\n\r\0\v]+$/g, '');

/**
 * O token do local e da OS anônima: em minúsculas e só hexadecimal, até 64
 * (o que o PHP grava). Antes as letras A–F maiúsculas eram apagadas e saía
 * outro token (fid1-04).
 */
const token = (v: string | undefined): string =>
  minusculasPhp(v ?? '')
    .replace(/[^a-f0-9]/g, '')
    .slice(0, 64);

/**
 * O token de rastreamento (só migrado do legado, formato não conferido): o
 * texto aparado, se for só caracteres visíveis até 64; senão, sem destino.
 */
const tokenDeRastreio = (v: string | undefined): string => {
  const t = texto(v);
  return /^[\x21-\x7e]{1,64}$/.test(t) ? t : '';
};

/**
 * fid1-01: o `from`/`to` da limpeza (cleaning.php:499-504). Ausente → nada
 * (a tela usa o padrão do PHP: hoje − 30 / hoje). Presente e vazio, ou fora
 * de AAAA-MM-DD de calendário (manDataValida) → "todas", o marcador que a
 * tela lê como campo em branco (sem limite), como o PHP. Antes o vazio e o
 * inválido sumiam do endereço e a tela aplicava o padrão de 30 dias.
 * Presente como lista (`from[]=…`): o `is_string` do PHP falha e também vale
 * "sem limite" (correção das correções; antes caía no padrão de 30 dias).
 */
export const SEM_LIMITE_DE_DATA = 'todas';
const dataDaLimpeza = (q: ConsultaAntiga, nome: 'from' | 'to'): string => {
  if (!q.tem(nome)) return '';
  const v = q.texto(nome);
  return v !== undefined && Manutencao.dataDigitadaValida(v) ? v : SEM_LIMITE_DE_DATA;
};

/** O filtro de situação da calibração (MA226): só os três valores; outro vale como "todas" (sem filtro). */
const statusDeCalibracao = (v: string | undefined): string =>
  v === 'overdue' || v === 'due_soon' || v === 'ok' ? v : '';

export const enderecosAntigosDaManutencao: MapaEnderecosAntigos = (q, via) => {
  if (via === 'admin') {
    // index.php?m=admin&a=module&slug=manutencao&tab=... (admin_panel.php)
    const aba = q.texto('tab') ?? '';
    if (aba === 'sectors') return { caminho: '/admin/manutencao/setores', exato: true };
    if (aba === 'categories') return { caminho: '/admin/manutencao/categorias', exato: true };
    return { caminho: '/admin/manutencao', exato: aba === '' };
  }

  // strtolower do PHP 8 (minusculasPhp): só A–Z. O toLowerCase do JS trocaria
  // também o "K" do Kelvin (U+212A) e o "İ" (U+0130), que o PHP deixa e o
  // preg_replace depois tira: "stocK" seria Estoque aqui e página desconhecida
  // no PHP (junção da etapa 7b com a 5, int5r-04).
  const pagina = minusculasPhp(q.texto('page') ?? 'dashboard').replace(/[^a-z0-9-]/g, '') || 'dashboard';
  // fid2-01: cru, como calibration/cleaning/inspections/maintenance/stock/service_orders.php o comparam.
  const acao = q.texto('action') ?? '';
  // Só equipment.php normaliza: strtolower e preg_replace('/[^a-z_]/', '').
  const acaoDeEquipamentos = minusculasPhp(acao).replace(/[^a-z_]/g, '');
  const id = () => inteiroPositivoPhp(q.texto('id'));

  switch (pagina) {
    case 'login':
    case 'register':
    case 'logout':
      return { caminho: '/', exato: false };

    case 'equipment': {
      const a = acaoDeEquipamentos === '' ? 'list' : acaoDeEquipamentos;
      if (a === 'lookup') {
        return {
          caminho: '/manutencao/equipamentos/buscar',
          consulta: [['codigo', texto(q.texto('code'))]],
          exato: true,
        };
      }
      if (a === 'history' || a === 'detail' || a === 'view') {
        const n = id();
        return n
          ? { caminho: `/manutencao/equipamentos/${n}`, exato: true }
          : { caminho: '/manutencao/equipamentos', exato: false };
      }
      if (a === 'edit') {
        const n = id();
        return n
          ? { caminho: `/manutencao/equipamentos/${n}/editar`, exato: true }
          : { caminho: '/manutencao/equipamentos', exato: false };
      }
      if (a === 'label') {
        return {
          caminho: '/api/manutencao/equipamentos/etiquetas',
          consulta: [
            ['ids', texto(q.texto('ids'))],
            ['id', texto(q.texto('id'))],
            ['tamanho', texto(q.texto('size'))],
            ['ocultar', texto(q.texto('hide'))],
            ['tinta', texto(q.texto('tinta'))],
          ],
          exato: true,
        };
      }
      if (a === 'categories') return { caminho: '/admin/manutencao/categorias', exato: true };
      if (a === 'list') {
        const setor = inteiroPositivoPhp(q.texto('filter_sector'));
        const categoria = inteiroPositivoPhp(q.texto('filter_category'));
        return {
          caminho: '/manutencao/equipamentos',
          consulta: [
            ['busca', texto(q.texto('filter'))],
            ['status', q.texto('filter_status') ?? ''],
            ['criticidade', q.texto('filter_criticality') ?? ''],
            ['setor', setor ? String(setor) : ''],
            ['categoria', categoria ? String(categoria) : ''],
            ['pagina', inteiroPositivoPhp(q.texto('pg')) ? String(inteiroPositivoPhp(q.texto('pg'))) : ''],
          ],
          exato: true,
        };
      }
      return { caminho: '/manutencao/equipamentos', exato: false };
    }

    case 'service-orders': {
      if (acao === 'edit') {
        const n = id();
        return n
          ? { caminho: `/manutencao/os/${n}`, exato: true }
          : { caminho: '/manutencao/os', exato: false };
      }
      const equipamento = inteiroPositivoPhp(q.texto('equipment_id'));
      if (equipamento) {
        return {
          caminho: '/manutencao/os',
          consulta: [
            ['nova', '1'],
            ['equipamento', String(equipamento)],
          ],
          exato: true,
        };
      }
      const pg = inteiroPositivoPhp(q.texto('pg'));
      return {
        caminho: '/manutencao/os',
        consulta: [
          ['busca', texto(q.texto('filter'))],
          ['status', q.texto('filter_status') ?? ''],
          ['tipo', q.texto('filter_type') ?? ''],
          ['pagina', pg ? String(pg) : ''],
        ],
        exato: acao === '' || acao === 'list',
      };
    }

    case 'qr-locations':
      return { caminho: '/manutencao/locais-qr', exato: true };
    case 'notifications':
      return { caminho: '/manutencao/notificacoes', exato: true };
    case 'search':
      return { caminho: '/manutencao/busca', consulta: [['q', texto(q.texto('q'))]], exato: true };

    case 'export': {
      const tipo = minusculasPhp(q.texto('type') ?? '').replace(/[^a-z_]/g, '');
      const formato = q.texto('format') === 'print' ? 'impressao' : 'csv';
      if (tipo === 'service_orders') return { caminho: `/api/manutencao/os/${formato}`, exato: true };
      // MA263, MA264: só o filtro de situação vai junto (o PHP também não filtra por equipamento).
      if (tipo === 'calibrations') {
        return {
          caminho: `/api/manutencao/calibracoes/${formato}`,
          consulta: [['status', statusDeCalibracao(q.texto('status'))]],
          exato: true,
        };
      }
      if (tipo === 'cleaning') return { caminho: `/api/manutencao/limpeza/${formato}`, exato: true };
      return ENTRADA;
    }

    // ---------------------------------------------------------- parte (b), §18.3.4
    case 'dashboard':
      // A entrada do módulo (MA266): o Painel para quem tem dashboard.view.
      return { caminho: '/manutencao', exato: true };

    case 'maintenance': {
      if (acao === 'add') {
        const equipamento = inteiroPositivoPhp(q.texto('equipment_id'));
        return {
          caminho: '/manutencao/preventivas',
          consulta: [
            ['novo', '1'],
            ['equipamento', equipamento ? String(equipamento) : ''],
          ],
          exato: true,
        };
      }
      const plano = id();
      return {
        caminho: '/manutencao/preventivas',
        consulta: [['plano', plano ? String(plano) : '']],
        exato: acao === '' || acao === 'list',
      };
    }

    case 'calibration': {
      const equipamento = inteiroPositivoPhp(q.texto('equipment_id'));
      if (acao === 'execute') {
        return equipamento
          ? {
              caminho: '/manutencao/calibracao/executar',
              consulta: [['equipamento', String(equipamento)]],
              exato: true,
            }
          : { caminho: '/manutencao/calibracao', exato: false };
      }
      return {
        caminho: '/manutencao/calibracao',
        consulta: [
          ['status', statusDeCalibracao(q.texto('status'))],
          ['equipamento', equipamento ? String(equipamento) : ''],
        ],
        exato: acao === '' || acao === 'list',
      };
    }

    case 'calendar': {
      const mes = texto(q.texto('month'));
      return {
        caminho: '/manutencao/calendario',
        consulta: [['mes', /^\d{4}-\d{2}$/.test(mes) ? mes : '']],
        exato: true,
      };
    }

    case 'stock': {
      if (acao === 'edit') {
        const n = id();
        return n
          ? { caminho: `/manutencao/estoque/${n}`, exato: true }
          : { caminho: '/manutencao/estoque', exato: false };
      }
      const saldo = q.texto('filter_stock');
      const pg = inteiroPositivoPhp(q.texto('pg'));
      return {
        caminho: '/manutencao/estoque',
        consulta: [
          ['busca', texto(q.texto('filter'))],
          ['saldo', saldo === 'low' || saldo === 'ok' ? saldo : ''],
          ['pagina', pg ? String(pg) : ''],
        ],
        exato: acao === '' || acao === 'list',
      };
    }

    case 'technicians':
      return { caminho: '/manutencao/tecnicos', exato: true };

    case 'cleaning': {
      if (acao === 'plans') return { caminho: '/manutencao/limpeza/checklists', exato: true };
      if (acao === 'record') {
        const checklist = inteiroPositivoPhp(q.texto('schedule_id'));
        return {
          caminho: '/manutencao/limpeza/registrar',
          consulta: [['checklist', checklist ? String(checklist) : '']],
          exato: true,
        };
      }
      const setor = inteiroPositivoPhp(q.texto('sector_id'));
      const tipo = q.texto('type') ?? '';
      return {
        caminho: '/manutencao/limpeza',
        consulta: [
          ['setor', setor ? String(setor) : ''],
          ['tipo', ['concurrent', 'terminal', 'preparatory'].includes(tipo) ? tipo : ''],
          ['de', dataDaLimpeza(q, 'from')],
          ['ate', dataDaLimpeza(q, 'to')],
        ],
        exato: acao === '' || acao === 'list',
      };
    }

    case 'inspections': {
      if (acao === 'routes') return { caminho: '/manutencao/inspecoes/rotas', exato: true };
      if (acao === 'execute') {
        const rota = inteiroPositivoPhp(q.texto('route_id'));
        return {
          caminho: '/manutencao/inspecoes/executar',
          consulta: [['rota', rota ? String(rota) : '']],
          exato: true,
        };
      }
      return { caminho: '/manutencao/inspecoes', exato: acao === '' || acao === 'list' };
    }

    case 'indicators':
      return { caminho: '/manutencao/indicadores', exato: true };

    case 'heatmap': {
      // fid1-02: (int)($_GET['period'] ?? 30) do heatmap.php:16 — '090', '90abc',
      // '90.5' e '9e1' valem 90; fora de 30/90/365 (e '0x5A', que é 0) vale 30,
      // o padrão da tela (sem `periodo` no endereço).
      const v = q.texto('period');
      const p = v === undefined ? 0 : inteiroPhp(v);
      return {
        caminho: '/manutencao/mapa-de-calor',
        consulta: [['periodo', p === 30 || p === 90 || p === 365 ? String(p) : '']],
        exato: true,
      };
    }

    case 'anvisa-report':
      return { caminho: '/manutencao/anvisa', exato: true };

    case 'admin': {
      // pages/admin.php: tab, action ou o POST com "categor" → Categorias, senão Setores.
      const sinal = `${q.texto('tab') ?? ''} ${q.texto('action') ?? ''}`;
      return {
        caminho: sinal.includes('categor') ? '/admin/manutencao/categorias' : '/admin/manutencao/setores',
        exato: true,
      };
    }

    case 'qr-scan': {
      const t = token(q.texto('token'));
      if (t === '') return null;
      const v = q.texto('v') === 'manutencao' ? 'manutencao' : '';
      return {
        caminho: '/publico/manutencao/local',
        consulta: [
          ['token', t],
          ['v', v],
        ],
        exato: true,
      };
    }
    case 'anonymous-os': {
      const t = token(q.texto('token'));
      return t === '' ? null : { caminho: '/publico/manutencao/os', consulta: [['token', t]], exato: true };
    }
    case 'track-os': {
      const t = tokenDeRastreio(q.texto('token'));
      return t === ''
        ? null
        : { caminho: '/publico/manutencao/rastrear', consulta: [['token', t]], exato: true };
    }

    default:
      // As páginas desconhecidas: a entrada do módulo.
      return ENTRADA;
  }
};
