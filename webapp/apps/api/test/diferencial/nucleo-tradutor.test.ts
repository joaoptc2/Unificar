/**
 * Tradutor de endereços antigos (docs/porte-nucleo.md §7.1; NC60–NC64): a
 * lista dos padrões dos mapas de Documentos e da Intranet, do núcleo e dos
 * links de NC16, gerada com valores sorteados. Para cada um, os parâmetros
 * que o PHP lê (parse_str, FILTER_VALIDATE_INT, (int)) são conferidos contra
 * o PHP de verdade, e o destino é a rota do app equivalente à tela que o PHP
 * abriria; nenhuma saída começa por `//`, tem esquema, barra invertida ou
 * espaço, ou sai do BASE_PATH — nem para entradas sorteadas ao acaso.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { MODULOS } from '../../src/modulos';
import {
  destinoDoLink,
  inteiroPositivoPhp,
  inteiroValidoPhp,
  lerConsultaPhp,
  traduzirEnderecoAntigo,
} from '../../src/nucleo/tradutor';
import { montarAmbiente, type AmbienteTeste } from '../apoio/ambiente';
import { criarUsuario, limparFixtures } from '../apoio/fixtures';
import { consultarNucleoPhp, escolher, sorteador } from '../apoio/nucleo';
import { ClientePhp, ServidorPhp } from '../apoio/servidorPhp';

const OPCOES = { basePath: '/app', modulos: MODULOS };
const DO_LINK = { ...OPCOES, appUrl: 'https://portal.exemplo.test' };
const t = (q: string) => traduzirEnderecoAntigo(q, OPCOES);

describe('mapas de cada padrão (NC61–NC63)', () => {
  const casos: [string, string | null, boolean?][] = [
    // núcleo
    ['', '/app/', true],
    ['m=auth&a=notifications', '/app/notificacoes', true],
    ['m=auth&a=notification_open&id=9', '/app/notificacoes', false],
    // Conta (etapa 3, porte-administracao.md AD120)
    ['m=auth&a=login', '/app/entrar', true],
    ['m=auth&a=two_factor', '/app/entrar', true],
    ['m=auth&a=forgot', '/app/esqueci-senha', true],
    [`m=auth&a=reset&token=${'ab'.repeat(32)}`, `/app/redefinir-senha#token=${'ab'.repeat(32)}`, true],
    // XA2: token fora do formato do PHP não vai a lugar nenhum além da recuperação.
    ['m=auth&a=reset&token=%22%3E%3Cscript%3E', '/app/esqueci-senha', false],
    [`m=auth&a=reset&token=${'AB'.repeat(32)}`, '/app/esqueci-senha', false],
    ['m=auth&a=profile', '/app/perfil', true],
    ['m=auth&a=security', '/app/perfil/seguranca', true],
    ['m=auth&a=security&force=1', '/app/perfil/seguranca', true],
    ['m=auth&a=portal', '/app/', true],
    ['m=auth', '/app/', true],
    ['m=auth&a=logout', '/app/', false],
    ['m=auth&a=do_login', null],
    ['m=auth&a=forgot_send', null],
    ['m=auth&a=reset_save', null],
    ['m=auth&a=twofa_activate', null],
    // fid2-03: sem m=, o index.php leva ao mesmo C/auth.php (a ação de `a`).
    ['a=forgot', '/app/esqueci-senha', true],
    [`a=reset&token=${'ab'.repeat(32)}`, `/app/redefinir-senha#token=${'ab'.repeat(32)}`, true],
    ['a=reset&token=curto', '/app/esqueci-senha', false],
    ['a=profile', '/app/perfil', true],
    ['a=security', '/app/perfil/seguranca', true],
    ['a=notifications', '/app/notificacoes', true],
    ['a=portal', '/app/', true],
    ['a=', '/app/', true],
    ['a=xpto', null],
    ['a=forgot_send', null],
    // fid1-02 do núcleo: m vazio é o mesmo controlador de m=auth, que lê a ação de `a` (index.php:55-58).
    ['a=notification_open&id=5', '/app/notificacoes', false],
    ['a=logout', '/app/', false],
    ['a=acao-que-nao-existe', null],
    ['m=auth&a=', '/app/', true],
    ['m=admin&a=', null],
    ['m=admin&a=audit', '/app/admin/auditoria', true],
    ['m=admin&a=audit&module=documentos', '/app/admin/auditoria?modulo=documentos', true],
    ['m=admin&a=layouts', '/app/admin/layouts', true],
    ['m=admin&a=layout_form', '/app/admin/layouts/novo', true],
    ['m=admin&a=layout_form&id=3', '/app/admin/layouts/3', true],
    ['m=admin&a=layout_preview&id=3', '/app/admin/layouts/3/previa', true],
    ['m=admin&a=layout_preview', null],
    // Administração (etapa 3, AD120)
    ['m=admin', '/app/admin', true],
    ['m=admin&a=index', '/app/admin', true],
    ['m=admin&a=users', '/app/admin/usuarios', true],
    ['m=admin&a=users&q=maria+s%C3%A1', '/app/admin/usuarios?busca=maria%20s%C3%A1', true],
    ['m=admin&a=user_form', '/app/admin/usuarios/novo', true],
    ['m=admin&a=user_form&id=12', '/app/admin/usuarios/12', true],
    ['m=admin&a=user_perms&id=12', '/app/admin/usuarios/12/permissoes', true],
    ['m=admin&a=user_perms', null],
    ['m=admin&a=groups', '/app/admin/grupos', true],
    ['m=admin&a=group_form', '/app/admin/grupos/novo', true],
    ['m=admin&a=group_form&id=3', '/app/admin/grupos/3', true],
    ['m=admin&a=modules', '/app/admin/modulos', true],
    ['m=admin&a=settings', '/app/admin/configuracoes', true],
    ['m=admin&a=migrations', '/app/admin/atualizacoes', true],
    ['m=admin&a=health', '/app/admin/checkup', true],
    ['m=admin&a=backup', '/app/admin/backup', true],
    ['m=admin&a=backup&tab=agenda', '/app/admin/backup', false],
    ['m=admin&a=mail', '/app/admin/email', true],
    ['m=admin&a=mail&tab=config', '/app/admin/email', true],
    ['m=admin&a=mail&tab=layout', '/app/admin/email/layout', true],
    ['m=admin&a=mail&tab=test', '/app/admin/email/teste', true],
    ['m=admin&a=mail&tab=inbox', '/app/admin/email/recebimento', true],
    ['m=admin&a=mail&tab=queue', '/app/admin/email/fila', true],
    ['m=admin&a=mail&tab=diag', '/app/admin/email/diagnostico', true],
    ['m=admin&a=mail&tab=log', '/app/admin/email/historico', true],
    ['m=admin&a=mail&tab=log&id=7', '/app/admin/email/historico/7', true],
    ['m=admin&a=mail&tab=xpto', '/app/admin/email', false],
    // fid2-04: array_key_exists sem mudar a caixa; nada herdado do protótipo.
    ['m=admin&a=mail&tab=LOG', '/app/admin/email', false],
    ['m=admin&a=mail&tab=Queue', '/app/admin/email', false],
    ['m=admin&a=mail&tab=LOG&id=7', '/app/admin/email', false],
    ['m=admin&a=mail&tab=constructor', '/app/admin/email', false],
    ['m=admin&a=mail&tab=__proto__', '/app/admin/email', false],
    ['m=admin&a=mail&tab=toString', '/app/admin/email', false],
    ['m=admin&a=mail&tab=hasOwnProperty', '/app/admin/email', false],
    ['m=admin&a=mailqueue', '/app/admin/email/fila', true],
    // ações só de POST: sem destino
    ['m=admin&a=user_save', null],
    ['m=admin&a=user_delete', null],
    ['m=admin&a=group_save', null],
    ['m=admin&a=cleanup_run', null],
    ['m=admin&a=migrations_apply', null],
    ['m=admin&a=mailqueue_process', null],
    ['m=admin&a=mail_save', null],
    ['m=admin&a=backup_create', null],
    ['m=admin&a=theme_save', null],
    // Assistente (IA), etapa 8 (porte-meu-espaco.md MS15)
    ['m=admin&a=assistente', '/app/admin/assistente', true],
    // Aparência (etapa 4, docs/porte-aparencia.md §3.9): a tela e a galeria
    ['m=admin&a=appearance', '/app/admin/aparencia', true],
    ['m=admin&a=surfaces', '/app/admin/aparencia/galeria', true],
    // Documentos (parte 1)
    ['m=documentos&url=documents', '/app/documentos/controlados', true],
    [
      'm=documentos&url=documents&filter=expired&status=approved&category=Qualidade+e+Seguran%C3%A7a&search=a%26b&page=2',
      '/app/documentos/controlados?filtro=expired&status=approved&categoria=Qualidade%20e%20Seguran%C3%A7a&busca=a%26b&pagina=2',
      true,
    ],
    ['m=documentos&url=documents/uncontrolled&page=3', '/app/documentos/nao-controlados?pagina=3', true],
    ['m=documentos&url=documents/create', '/app/documentos/novo', true],
    ['m=documentos&url=documents/create&type=uncontrolled', '/app/documentos/novo?tipo=nao-controlado', true],
    ['m=documentos&url=documents%2Fview&id=12', '/app/documentos/12', true],
    ['m=documentos&url=documents/view/12', '/app/documentos/12', true],
    ['m=documentos&url=documents/view&id=abc', null],
    ['m=documentos&url=documents/view&id=012', null],
    ['m=documentos&url=documents/view&id=-1', null],
    ['m=documentos&url=documents/edit&id=5', '/app/documentos/5/editar', true],
    [
      'm=documentos&url=documents/print/5&version=2&pdf=1',
      '/app/documentos/5/papel?versao=2&imprimir=1',
      true,
    ],
    ['m=documentos&url=documents/print/5&pdf=0', '/app/documentos/5/papel', true],
    ['m=documentos&url=documents/download&id=5', '/app/api/documentos/documentos/5/arquivo', true],
    [
      'm=documentos&url=documents/download-version&id=5&version_id=8',
      '/app/api/documentos/documentos/5/versoes/8/arquivo',
      true,
    ],
    [
      'm=documentos&url=documents/export&filter=all&search=x',
      '/app/api/documentos/controlados/csv?filtro=all&busca=x',
      true,
    ],
    [
      'm=documentos&url=documents/export&type=uncontrolled&category=c',
      '/app/api/documentos/nao-controlados/csv?categoria=c',
      true,
    ],
    ['m=documentos&url=notifications&filter=unread', '/app/documentos/notificacoes?filtro=unread', true],
    ['m=documentos&url=admin', '/app/admin/documentos', true],
    ['m=documentos&url=admin/sectors', '/app/admin/documentos/setores', true],
    ['m=documentos&url=admin/categories', '/app/admin/documentos/categorias', true],
    ['m=admin&a=module&slug=documentos', '/app/admin/documentos', true],
    ['m=admin&a=module&slug=documentos&tab=categories', '/app/admin/documentos/categorias', true],
    [
      'm=admin&a=module&slug=documentos&tab=sector_users&sector=4',
      '/app/admin/documentos/setores/4/usuarios',
      true,
    ],
    // fid2-01: a aba normalizada como o slug (admin.php:326).
    ['m=admin&a=module&slug=documentos&tab=Sectors', '/app/admin/documentos/setores', true],
    ['m=admin&a=module&slug=DOCUMENTOS&tab=CATEGORIES', '/app/admin/documentos/categorias', true],
    ['m=admin&a=module&slug=documentos&tab=sectors%20', '/app/admin/documentos/setores', true],
    ['m=admin&a=module&slug=documentos&tab=...', '/app/admin/documentos', true],
    // vc-fid-01: o K (U+212A) no meio do nome some (o toLowerCase do JS o faria "k").
    ['m=admin&a=module&slug=documentos&tab=se%E2%84%AActors', '/app/admin/documentos/setores', true],
    ['m=admin&a=module&slug=docu%E2%84%AAmentos&tab=categories', '/app/admin/documentos/categorias', true],
    ['m=admin&a=module&slug=documentos&tab=sekctors', null],
    // Parte 2 (DI110)
    ['m=documentos', '/app/documentos', true],
    ['m=documentos&url=dashboard', '/app/documentos', true],
    ['m=documentos&url=dashboard/switch-sector&sector_id=3', null],
    ['m=documentos&url=reports', '/app/documentos#conformidade', true],
    ['m=documentos&url=profile', '/app/documentos', false],
    ['m=documentos&url=profile/change-password', '/app/documentos', false],
    ['m=documentos&url=profile/switch-sector', null],
    [
      'm=documentos&url=indicators&type=monthly&search=+taxa+&category=Seguran%C3%A7a&accreditation=ONA&responsible_user_id=7&goal=met',
      '/app/documentos/indicadores?periodicidade=monthly&busca=taxa&categoria=Seguran%C3%A7a&acreditacao=ONA&responsavel=7&meta=met',
      true,
    ],
    ['m=documentos&url=indicators/dashboard', '/app/documentos/indicadores', true],
    [
      'm=documentos&url=indicators/templates&category=CCIH&search=infec',
      '/app/documentos/indicadores/modelos?categoria=CCIH&busca=infec',
      true,
    ],
    [
      'm=documentos&url=indicators/create&template=taxa_ocupacao',
      '/app/documentos/indicadores/novo?modelo=taxa_ocupacao',
      true,
    ],
    ['m=documentos&url=indicators/view&id=2', '/app/documentos/indicadores/2', true],
    ['m=documentos&url=indicators/view/9&id=2', '/app/documentos/indicadores/9', true],
    ['m=documentos&url=indicators/view', null],
    ['m=documentos&url=indicators/edit&id=2', '/app/documentos/indicadores/2/editar', true],
    [
      'm=documentos&url=indicators/data&id=2&data_id=15',
      '/app/documentos/indicadores/2/lancamento?lancamento=15',
      true,
    ],
    ['m=documentos&url=indicators/data/2', '/app/documentos/indicadores/2/lancamento', true],
    ['m=documentos&url=indicators/import&id=2', '/app/documentos/indicadores/2/importar', true],
    ['m=documentos&url=indicators/import/2', null],
    [
      'm=documentos&url=indicators/export&id=2&format=csv',
      '/app/api/documentos/indicadores/2/exportar?formato=csv',
      true,
    ],
    [
      'm=documentos&url=indicators/actions&indicator_id=4',
      '/app/documentos/planos-de-acao?indicador=4',
      true,
    ],
    ['m=documentos&url=indicators/actions', '/app/documentos/planos-de-acao', true],
    ['m=documentos&url=api/indicator-data&id=3', '/app/api/documentos/indicadores/3/serie', true],
    ['m=documentos&url=api/indicator-data', null],
    ['m=documentos&url=api/sectors', null],
    ['m=documentos&url=documents/approve&id=2', null],
    ...[
      'store',
      'update',
      'delete',
      'store-data',
      'delete-data',
      'action-store',
      'action-update-status',
      'action-relink',
      'desconhecida',
    ].map((a): [string, null] => [`m=documentos&url=indicators/${a}&id=2`, null]),
    // Intranet
    ['m=intranet', '/app/intranet/documentos', true],
    [
      'm=intranet&page=documents&q=pol%C3%ADtica&status=published',
      '/app/intranet/documentos?q=pol%C3%ADtica&status=published',
      true,
    ],
    ['m=intranet&page=editor', '/app/intranet/editor', true],
    ['m=intranet&page=editor&id=7', '/app/intranet/editor/7', true],
    ['m=intranet&page=history&id=7', '/app/intranet/documentos/7/historico', true],
    ['m=intranet&page=view&id=7&v=3', '/app/intranet/documentos/7/ver?v=3', true],
    ['m=intranet&page=PRINT&id=7abc', '/app/intranet/documentos/7/imprimir', true],
    ['m=intranet&page=DOC%E2%84%AAuments', '/app/intranet/documentos', true],
    ['m=intranet&page=dockuments', null],
    ['m=intranet&page=preview&id=2', '/app/intranet/layouts/2/previa', true],
    ['m=intranet&page=layouts&action=edit&id=2', '/app/admin/layouts', true],
    [
      'm=intranet&page=public&token=ABCdef12&pdf=1',
      '/app/publico/intranet/documento?token=def12&pdf=1',
      true,
    ],
    ['m=intranet&page=public', null],
    // Manutenção (parte a; os casos estão em manutencao-tradutor.test.ts)
    ['m=manutencao&page=os&id=9', '/app/manutencao', false],
    ['m=manutencao&page=service-orders&action=edit&id=9', '/app/manutencao/os/9', true],
    // Comunicação (os casos estão em chat-enderecos.test.ts); o perfil vai à tela do núcleo
    ['m=chat&page=profile', '/app/perfil', true],
    ['m=chat&page=channels&action=create', '/app/chat/canais/novo', true],
    ['m=chat&page=canal&id=1', null],
    // canal de denúncias (RH parte c, XR225): a tela da comissão
    ['m=rh&page=complaints&action=show&id=5', '/app/rh/denuncias/5', true],
  ];
  for (const [q, caminho, exato] of casos) {
    it(q || '(vazio)', () => {
      const d = t(q);
      if (caminho === null) expect(d).toBeNull();
      else expect(d).toEqual({ caminho, exato });
    });
  }
});

describe('os links gravados (NC16, NC60)', () => {
  const casos: [string | null, string | null][] = [
    ['index.php?m=documentos&url=documents%2Fview&id=12', '/app/documentos/12'],
    ['/index.php?m=documentos&url=documents/view&id=12', '/app/documentos/12'],
    ['index.php?m=intranet&page=view&id=4#topo', '/app/intranet/documentos/4/ver'],
    [
      'https://portal.exemplo.test/index.php?m=intranet&page=history&id=4',
      '/app/intranet/documentos/4/historico',
    ],
    ['http://PORTAL.exemplo.test/pasta/index.php?m=intranet', '/app/intranet/documentos'],
    ['https://atacante.test/index.php?m=intranet', null],
    ['https://portal.exemplo.test.atacante.test/index.php?m=intranet', null],
    ['https://usuario:senha@portal.exemplo.test/index.php?m=intranet', null],
    ['//atacante.test/index.php?m=intranet', null],
    ['javascript:alert(1)', null],
    ['index.php\\..\\x', null],
    ['outra.php?m=intranet', null],
    ['https://portal.exemplo.test/outra.php?m=intranet', null],
    ['index.php', '/app/'],
    ['', null],
    [null, null],
    // O RH está portado por inteiro (partes a, b, c e d, etapas 6a a 6d): as
    // férias, as pesquisas e as solicitações têm tela própria. Uma página do
    // RH sem tela, como `scores` (só POST: lançar e apagar pontos na ficha,
    // C/ScoreController.php), cai na entrada do módulo — e continua caindo,
    // porque nunca terá tela (as junções das etapas 6c e 6d trocaram a página
    // "não portada" daqui: antes as pesquisas, depois as solicitações).
    ['index.php?m=rh&page=vacations#ferias', '/app/rh/ferias'],
    ['index.php?m=rh&page=surveys', '/app/rh/pesquisas'],
    ['index.php?m=rh&page=requests', '/app/rh/solicitacoes'],
    ['index.php?m=rh&page=scores', '/app/rh'],
  ];
  for (const [link, caminho] of casos) {
    it(String(link), () => expect(destinoDoLink(link, DO_LINK)?.caminho ?? null).toBe(caminho));
  }
});

/** Consultas sorteadas com a cara das que o PHP grava e das que um atacante tentaria. */
function consultasSorteadas(): string[] {
  const r = sorteador(4064);
  const valores = [
    '12',
    '0',
    '-3',
    '012',
    '+7',
    ' 9 ',
    '7abc',
    'abc',
    '',
    '%20',
    '%00',
    '1e3',
    '99999999999999999999',
    '3.5',
  ];
  const textos = [
    'a b',
    'a+b',
    'a%26b',
    'ç',
    '%C3%A7',
    '%E9',
    '<x>',
    'a%2Fb',
    '..%2F..',
    'javascript%3A',
    '%5C',
  ];
  const chaves = [
    'm',
    'a',
    'url',
    'id',
    'page',
    'v',
    'q',
    'status',
    'filter',
    'search',
    'category',
    'type',
    'version',
    'version_id',
    'pdf',
    'token',
    'tab',
    'sector',
    'slug',
    'module',
    'id[]',
    'm[]',
    'pa.ge',
    'url ',
    ' id',
  ];
  const ms = ['documentos', 'intranet', 'auth', 'admin', 'rh', 'DOCUMENTOS', 'docu%6Dentos', ''];
  const urls = [
    'documents',
    'documents%2Fview',
    'documents/view/5',
    'documents/print/3',
    'documents/download-version',
    'admin/sectors',
    '/documents/edit/',
    'notifications',
    'dashboard',
    '',
  ];
  const saida: string[] = [];
  for (let i = 0; i < 400; i++) {
    const partes = [`m=${escolher(r, ms)}`];
    if (r() < 0.7) partes.push(`url=${escolher(r, urls)}`);
    const n = Math.floor(r() * 5);
    for (let j = 0; j < n; j++)
      partes.push(`${escolher(r, chaves)}=${r() < 0.5 ? escolher(r, valores) : escolher(r, textos)}`);
    saida.push(partes.join('&'));
  }
  return saida;
}

describe('o que o PHP lê da query, conferido contra o PHP (NC60)', () => {
  it('parse_str, FILTER_VALIDATE_INT e (int) iguais aos do PHP', () => {
    const consultas = consultasSorteadas();
    const [lidos, inteirosValidos, inteiros] = consultarNucleoPhp<unknown[]>([
      { tipo: 'parseStr', valores: consultas },
      {
        tipo: 'filtroInteiro',
        valores: [
          '12',
          '0',
          '-3',
          '012',
          '+7',
          ' 9 ',
          '7abc',
          'abc',
          '',
          '1e3',
          '99999999999999999999',
          '3.5',
          '\t5\n',
        ],
      },
      {
        tipo: 'inteiro',
        valores: ['12', '0', '-3', '012', '+7', ' 9 ', '7abc', 'abc', '', '1e3', '3.5', '\t5\n'],
      },
    ]);
    const chaves = [
      'm',
      'a',
      'url',
      'id',
      'page',
      'v',
      'q',
      'status',
      'filter',
      'search',
      'category',
      'type',
      'version',
      'version_id',
      'pdf',
      'token',
      'tab',
      'sector',
      'slug',
      'module',
      'pa_ge',
      'url_',
    ];
    for (const [i, consulta] of consultas.entries()) {
      const php = (lidos as Record<string, unknown>[])[i]!;
      const node = lerConsultaPhp(consulta);
      for (const k of chaves) {
        const v = php[k];
        expect([consulta, k, node.texto(k)]).toEqual([consulta, k, typeof v === 'string' ? v : undefined]);
        // isset($_GET[k]): veio como texto ou como lista (o `id[]=` e o `m[]=` sorteados).
        expect([consulta, k, node.tem(k)]).toEqual([
          consulta,
          k,
          Object.prototype.hasOwnProperty.call(php, k),
        ]);
      }
    }
    const filtros = [
      '12',
      '0',
      '-3',
      '012',
      '+7',
      ' 9 ',
      '7abc',
      'abc',
      '',
      '1e3',
      '99999999999999999999',
      '3.5',
      '\t5\n',
    ];
    expect(filtros.map((v) => inteiroValidoPhp(v))).toEqual(
      (inteirosValidos as (number | null)[]).map((n) => (n !== null && n > 0 ? n : null)),
    );
    const ints = ['12', '0', '-3', '012', '+7', ' 9 ', '7abc', 'abc', '', '1e3', '3.5', '\t5\n'];
    expect(ints.map((v) => inteiroPositivoPhp(v))).toEqual(
      (inteiros as number[]).map((n) => (n > 0 ? n : null)),
    );
  });
});

describe('o tradutor nunca devolve endereço para fora do domínio (NC64)', () => {
  it('nem para consultas sorteadas, nem para links sorteados', () => {
    const r = sorteador(77);
    const lixo = [
      '//',
      '\\',
      'http://x',
      'javascript:',
      '%2F%2F',
      '\r\n',
      ' ',
      '..',
      '@',
      '#',
      '?',
      'index.php',
    ];
    const entradas = [...consultasSorteadas()];
    for (let i = 0; i < 300; i++) {
      entradas.push(
        Array.from({ length: 1 + Math.floor(r() * 6) }, () =>
          escolher(r, [...lixo, 'm=intranet&page=public&token=', 'id=1&']),
        ).join(''),
      );
    }
    for (const e of entradas) {
      for (const d of [t(e), destinoDoLink(e, DO_LINK), destinoDoLink(`index.php?${e}`, DO_LINK)]) {
        if (d === null) continue;
        expect(d.caminho.startsWith('/app/') || d.caminho === '/app/').toBe(true);
        expect(d.caminho).not.toMatch(/^\/\/|\\|\s|^[a-z]+:/i);
        expect(d.caminho.startsWith('//')).toBe(false);
      }
    }
  });
});

describe('a tela que o PHP abre para cada endereço do núcleo é a do destino (fid1-02, NC63)', () => {
  const PREFIXO = 'nuctrad_';
  const SENHA = 'Senha@Ficticia1';
  let amb: AmbienteTeste;
  let servidor: ServidorPhp;

  beforeAll(async () => {
    amb = await montarAmbiente();
    await limparFixtures(amb.deps.banco.db, PREFIXO);
    await criarUsuario(amb.deps.banco.db, { username: `${PREFIXO}admin`, senha: SENHA, admin: true });
    servidor = await ServidorPhp.iniciar(
      process.env.DB_NAME ?? 'unificar_webapp_test',
      {},
      { sessoesProprias: true },
    );
  }, 60_000);

  afterAll(async () => {
    await servidor?.parar();
    await limparFixtures(amb.deps.banco.db, PREFIXO);
    await amb.encerrar();
  });

  it('m vazio = m=auth (a ação vem de a), m=admin sem a = a Visão geral', async () => {
    const php = new ClientePhp(servidor.url);
    await php.entrar(`${PREFIXO}admin`, SENHA);
    // [query, título da tela do PHP (null = 404 "Ação não encontrada"), destino no app, exato]
    const casos: [string, string | null, string | null, boolean?][] = [
      ['', 'Início', '/app/', true],
      ['a=portal', 'Início', '/app/', true],
      ['m=auth', 'Início', '/app/', true],
      ['m=auth&a=portal', 'Início', '/app/', true],
      ['a=notifications', 'Notificações', '/app/notificacoes', true],
      ['m=auth&a=notifications', 'Notificações', '/app/notificacoes', true],
      // Conta (etapa 3, AD120): o perfil e a tela de senha e 2FA
      ['a=profile', 'Meu perfil', '/app/perfil', true],
      ['a=security', 'Senha e 2FA', '/app/perfil/seguranca', true],
      ['a=acao-inexistente', null, null],
      ['m=admin', 'Administração', '/app/admin', true],
      ['m=admin&a=index', 'Administração', '/app/admin', true],
      ['m=admin&a=audit', 'Auditoria', '/app/admin/auditoria', true],
    ];
    for (const [q, titulo, caminho, exato] of casos) {
      const r = await php.get(`index.php${q === '' ? '' : `?${q}`}`);
      const tituloPhp = /<title>([^<]*)<\/title>/.exec(r.corpo)?.[1] ?? '';
      if (titulo === null) expect(r.status, q).toBe(404);
      else {
        expect(r.status, q).toBe(200);
        expect(tituloPhp.split(' — ')[0], q).toBe(titulo);
      }
      expect(t(q), q).toEqual(caminho === null ? null : { caminho, exato });
    }
    // O perfil pedido pelo chat (modules/chat/index.php:39-41): o PHP manda ao do núcleo, e o app também.
    const perfil = await php.get('index.php?m=chat&page=profile');
    expect(perfil.destino).toMatch(/index\.php\?m=auth&a=profile$/);
    expect(perfil.status).toBe(200);
    expect(/<title>([^<]*)<\/title>/.exec(perfil.corpo)?.[1]?.split(' — ')[0]).toBe('Meu perfil');
    expect(t('m=chat&page=profile')).toEqual({ caminho: '/app/perfil', exato: true });
    expect(t(new URL(perfil.destino!, servidor.url).search.slice(1))).toEqual(t('m=chat&page=profile'));
    // Abrir (marca como lida) leva o PHP de volta à tela geral: o app vai à tela geral, sem "exato".
    expect(t('a=notification_open&id=5')).toEqual({ caminho: '/app/notificacoes', exato: false });
  });

  it('fid2-01: a aba do painel de Documentos é normalizada como no admin.php (minúsculas, só [a-z0-9_-])', async () => {
    const php = new ClientePhp(servidor.url);
    await php.entrar(`${PREFIXO}admin`, SENHA);
    const base = 'm=admin&a=module&slug=documentos';
    // [tab cru (já codificado), marca da aba que o PHP abre (null = 403), destino no app]
    const casos: [string, string | null, string | null][] = [
      ['sectors', 'Novo Setor', '/app/admin/documentos/setores'],
      ['Sectors', 'Novo Setor', '/app/admin/documentos/setores'],
      ['SECTORS', 'Novo Setor', '/app/admin/documentos/setores'],
      ['sectors%20', 'Novo Setor', '/app/admin/documentos/setores'],
      ['se.ctors', 'Novo Setor', '/app/admin/documentos/setores'],
      ['CATEGORIES', 'Nova Categoria', '/app/admin/documentos/categorias'],
      ['%20categories', 'Nova Categoria', '/app/admin/documentos/categorias'],
      ['Sector_Users&sector=1', 'Usuários do setor', '/app/admin/documentos/setores/1/usuarios'],
      // Só o A–Z vira minúscula (o strtolower do PHP 8): o "K" do Kelvin é tirado, não vira "k".
      ['%E2%84%AAategories', null, null],
      ['x', null, null],
    ];
    for (const [aba, marca, caminho] of casos) {
      const q = `${base}&tab=${aba}`;
      const r = await php.get(`index.php?${q}`);
      if (marca === null) expect(r.status, q).toBe(403);
      else {
        expect(r.status, q).toBe(200);
        expect(r.corpo, q).toContain(marca);
      }
      expect(t(q), q).toEqual(caminho === null ? null : { caminho, exato: true });
    }
  });

  it('vc-fid-01: o K (Kelvin) no meio de um nome válido some, como no PHP (o toLowerCase do JS o faria "k")', async () => {
    // O strtolower do PHP 8 só mexe em A–Z: os bytes do U+212A ficam e o filtro os tira, então
    // "se<K>ctors" vira "sectors" no PHP; com o toLowerCase do JS viraria "sekctors" (nenhuma tela).
    const php = new ClientePhp(servidor.url);
    await php.entrar(`${PREFIXO}admin`, SENHA);
    const K = '%E2%84%AA';
    // [query, marca da tela que o PHP abre (null = 403/404), destino no app]
    const casos: [string, string | null, string | null][] = [
      [`m=admin&a=module&slug=documentos&tab=se${K}ctors`, 'Novo Setor', '/app/admin/documentos/setores'],
      [
        `m=admin&a=module&slug=documentos&tab=cate${K}gories`,
        'Nova Categoria',
        '/app/admin/documentos/categorias',
      ],
      [`m=admin&a=module&slug=docu${K}mentos&tab=sectors`, 'Novo Setor', '/app/admin/documentos/setores'],
      // o que o toLowerCase do JS daria: nenhuma tela no PHP
      ['m=admin&a=module&slug=documentos&tab=sekctors', null, null],
      [`m=intranet&page=DOC${K}uments`, 'Documentos da Intranet', '/app/intranet/documentos'],
      [`m=intranet&page=documen${K}ts`, 'Documentos da Intranet', '/app/intranet/documentos'],
      ['m=intranet&page=dockuments', null, null],
    ];
    for (const [q, marca, caminho] of casos) {
      const r = await php.get(`index.php?${q}`);
      if (marca === null) expect([403, 404], q).toContain(r.status);
      else {
        expect(r.status, q).toBe(200);
        expect(r.corpo, q).toContain(marca);
      }
      expect(t(q), q).toEqual(caminho === null ? null : { caminho, exato: true });
    }
  });
});
