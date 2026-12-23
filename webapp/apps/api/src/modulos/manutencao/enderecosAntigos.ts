/**
 * Endereços antigos da Manutenção → telas do app (docs/porte-manutencao.md
 * MA100–MA103; DM7). Lidos como o roteador do PHP os lê (M/index.php:22-79,
 * M/pages/equipment.php:20-28): `page` em minúsculas só [a-z0-9-] (padrão
 * dashboard), `action` em minúsculas só [a-z_], ids pelo (int) do PHP.
 *
 * Os endereços impressos e distribuídos (QR das etiquetas já coladas, links
 * dos locais com QR e links anônimos) respondem PARA SEMPRE: o app continua
 * gravando e imprimindo esse formato (sem prazo de retorno desde 23/12/2026;
 * o formato novo pode ser adotado a partir da virada, DM7). Os tokens
 * do local e da OS anônima passam para minúsculas (as colunas não
 * diferenciam caixa e o PHP acha o registro em qualquer caixa: fid1-04) e
 * só levam [a-f0-9] (o resto sai; vazio = sem destino); o de rastreamento,
 * que só existe migrado do legado, passa como veio (aparado, até 64
 * caracteres visíveis); o código da etiqueta passa como texto (o PHP aceita
 * também o patrimonial e a série).
 * Páginas da parte (b) e as desconhecidas caem na entrada do módulo com
 * `exato: false`. Nenhum destino sai do domínio (o tradutor do núcleo monta
 * e confere o caminho).
 */
import { inteiroPositivoPhp, type MapaEnderecosAntigos } from '../../nucleo/tradutor';

const ENTRADA = { caminho: '/manutencao', exato: false } as const;

/** trim() do PHP sobre um parâmetro que pode faltar. */
const texto = (v: string | undefined): string => (v ?? '').replace(/^[ \t\n\r\0\v]+|[ \t\n\r\0\v]+$/g, '');

/**
 * O token do local e da OS anônima: em minúsculas e só hexadecimal, até 64
 * (o que o PHP grava). Antes as letras A–F maiúsculas eram apagadas e saía
 * outro token (fid1-04).
 */
const token = (v: string | undefined): string =>
  (v ?? '')
    .toLowerCase()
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

export const enderecosAntigosDaManutencao: MapaEnderecosAntigos = (q, via) => {
  if (via === 'admin') {
    // index.php?m=admin&a=module&slug=manutencao&tab=... (admin_panel.php)
    const aba = q.texto('tab') ?? '';
    if (aba === 'sectors') return { caminho: '/admin/manutencao/setores', exato: true };
    if (aba === 'categories') return { caminho: '/admin/manutencao/categorias', exato: true };
    return { caminho: '/admin/manutencao', exato: aba === '' };
  }

  const pagina = (q.texto('page') ?? 'dashboard').toLowerCase().replace(/[^a-z0-9-]/g, '') || 'dashboard';
  const acao = (q.texto('action') ?? '').toLowerCase().replace(/[^a-z_]/g, '');
  const id = () => inteiroPositivoPhp(q.texto('id'));

  switch (pagina) {
    case 'login':
    case 'register':
    case 'logout':
      return { caminho: '/', exato: false };

    case 'equipment': {
      const a = acao === '' ? 'list' : acao;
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
      const tipo = (q.texto('type') ?? '').toLowerCase().replace(/[^a-z_]/g, '');
      if (tipo !== 'service_orders') return ENTRADA;
      const formato = q.texto('format') === 'print' ? 'impressao' : 'csv';
      return { caminho: `/api/manutencao/os/${formato}`, exato: true };
    }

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
      // dashboard, as páginas da parte (b) e as desconhecidas: a entrada do módulo.
      return ENTRADA;
  }
};
