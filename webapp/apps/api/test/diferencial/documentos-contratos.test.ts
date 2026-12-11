/**
 * Diferenciais dos contratos de Documentos (parte 1, @unificar/shared →
 * Documentos): as constantes e os rótulos copiados do módulo PHP, conferidos
 * contra o PHP de verdade (modules/documentos/includes/config.php,
 * includes/helpers.php e models/document.php, carregados sem banco e sem
 * sessão), e os textos fixos dos avisos, procurados literalmente no código
 * do PHP. Plano completo em docs/porte-documentos.md, §7.
 */
import { execFileSync, execSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { Documentos } from '@unificar/shared';

const RAIZ = resolve(dirname(fileURLToPath(import.meta.url)), '../../../../..');

const DIAS = [-400, -31, -30, -2, -1, 0, 1, 2, 29, 30, 31, 32, 365, 400];
const STATUS = ['draft', 'pending_review', 'approved', 'expired', 'archived', 'outro'];
/** Tamanhos de 0 a 10 GB: as potências de 1024 e vizinhas, os empates do round() e sorteados (semente fixa). */
const TAMANHOS = (() => {
  const t = new Set<number>([0, 1, 2, 511, 512, 1000, 1023, 52_428_800, 10 * 1024 ** 3, 10 * 1024 ** 3 + 1]);
  for (const k of [1, 2, 3]) for (const d of [-2, -1, 0, 1, 2]) t.add(1024 ** k + d);
  // m/1024 com 25m/256 terminando em ,5: o empate do round(..., 2).
  for (let m = 0; m < 1024; m++) if ((25 * m) % 256 === 128) t.add(7 * 1024 + m);
  let x = 20251211;
  for (let i = 0; i < 400; i++) {
    x = (x * 1103515245 + 12345) % 2147483648;
    // Ordens de grandeza alternadas: bytes, KB, MB e GB (até 10 GB).
    t.add(Math.floor((x / 2147483648) * Math.min(1024 ** ((i % 4) + 1), 10 * 1024 ** 3)));
  }
  return [...t].sort((a, b) => a - b);
})();
const EXTENSOES = [
  'pdf',
  'PDF',
  'doc',
  'docx',
  'xls',
  'xlsx',
  'jpg',
  'jpeg',
  'png',
  'txt',
  'gif',
  '',
  'Docx',
];

interface RespostaPhp {
  tipos: Record<string, string>;
  maxArquivo: number;
  rotuloMaxArquivo: string;
  avisoDias: number;
  porPagina: number;
  modulo: [string, string];
  campos: [string, string][];
  status: string[];
  situacao: [string, string][];
  bytes: string[];
  icones: string[];
}

/** Carrega só as definições do módulo (sem banco, sem sessão) e devolve o que o teste compara. */
function consultarModulo(): RespostaPhp {
  const codigo = `
    define('APP_DEBUG', false);
    define('UPLOADS_PATH', '/nao-existe');
    $m = $argv[1] . '/modules/documentos';
    require $m . '/includes/config.php';
    require $m . '/includes/helpers.php';
    require $m . '/models/document.php';
    $dias = json_decode($argv[2], true);
    $status = json_decode($argv[3], true);
    $tamanhos = json_decode($argv[4], true);
    $extensoes = json_decode($argv[5], true);
    $campos = _document_tracked_fields();
    echo json_encode([
      'tipos' => UPLOAD_ALLOWED_TYPES,
      'maxArquivo' => UPLOAD_MAX_SIZE,
      'rotuloMaxArquivo' => format_bytes(UPLOAD_MAX_SIZE),
      'avisoDias' => NOTIFY_DAYS_BEFORE,
      'porPagina' => PAGINATION_PER_PAGE,
      'modulo' => [APP_NAME, APP_VERSION],
      'campos' => array_map(null, array_keys($campos), array_values($campos)),
      'status' => array_map('document_status_label', $status),
      'situacao' => array_map(fn ($d) => [expiry_class($d), expiry_label($d)], $dias),
      'bytes' => array_map('format_bytes', $tamanhos),
      'icones' => array_map('file_icon', $extensoes),
    ], JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
  `;
  const saida = execFileSync(
    process.env.PHP_BIN ?? 'php',
    [
      '-r',
      codigo,
      RAIZ,
      JSON.stringify(DIAS),
      JSON.stringify(STATUS),
      JSON.stringify(TAMANHOS),
      JSON.stringify(EXTENSOES),
    ],
    { encoding: 'utf8' },
  );
  return JSON.parse(saida) as RespostaPhp;
}

describe('constantes e rótulos × modules/documentos', () => {
  const php = consultarModulo();

  it('UPLOAD_ALLOWED_TYPES: mesmas extensões, na mesma ordem, e mesmos MIME', () => {
    expect(Documentos.TIPOS_ARQUIVO_DOCUMENTO).toEqual(php.tipos);
    expect(Object.keys(Documentos.TIPOS_ARQUIVO_DOCUMENTO)).toEqual(Object.keys(php.tipos));
  });

  it('UPLOAD_MAX_SIZE e o rótulo do aviso (format_bytes)', () => {
    expect(Documentos.UPLOAD_DOCUMENTOS.bytesMaxArquivo).toBe(php.maxArquivo);
    expect(Documentos.UPLOAD_DOCUMENTOS.rotuloMaxArquivo).toBe(php.rotuloMaxArquivo);
    expect(Documentos.MENSAGENS_DOCUMENTOS.arquivoGrande).toBe(
      `Arquivo excede o tamanho máximo permitido (${php.rotuloMaxArquivo}).`,
    );
  });

  it('NOTIFY_DAYS_BEFORE, PAGINATION_PER_PAGE e a identidade do api/index', () => {
    expect(Documentos.AVISO_DIAS.padrao).toBe(php.avisoDias);
    expect(Documentos.POR_PAGINA_DOCUMENTOS).toBe(php.porPagina);
    const situacao = Documentos.SituacaoModuloResposta.parse({
      app: php.modulo[0],
      versao: php.modulo[1],
      status: 'ok',
    });
    expect([situacao.app, situacao.versao]).toEqual(php.modulo);
  });

  it('_document_tracked_fields(): mesmos campos e rótulos, na mesma ordem', () => {
    expect(Documentos.ROTULOS_CAMPOS_HISTORICO.map(([c, r]) => [c, r])).toEqual(php.campos);
  });

  it('document_status_label(): rótulos dos cinco status (e o valor cru para os demais)', () => {
    const ts = STATUS.map((s) =>
      Documentos.StatusDocumento.safeParse(s).success
        ? Documentos.ROTULOS_STATUS_DOCUMENTO[s as Documentos.StatusDocumento]
        : s,
    );
    expect(ts).toEqual(php.status);
  });

  it('expiry_class()/expiry_label(): situação da validade de -400 a 400 dias', () => {
    const classes: Record<string, string> = { vencido: 'danger', proximo: 'warning', valido: 'success' };
    const ts = DIAS.map((d) => {
      const s = Documentos.situacaoDaValidade(d);
      return [classes[s.classe], s.rotulo];
    });
    expect(ts).toEqual(php.situacao);
  });

  it('format_bytes(): o tamanho do arquivo na visualização, de 0 a 10 GB', () => {
    expect(TAMANHOS.length).toBeGreaterThan(300);
    expect(TAMANHOS.map((b) => Documentos.formatarBytes(b))).toEqual(php.bytes);
  });

  it('file_icon(): o ícone de cada extensão (e o padrão para as demais)', () => {
    expect(EXTENSOES.map((e) => Documentos.iconeDoArquivo(e))).toEqual(php.icones);
  });
});

describe('textos dos avisos × código do PHP', () => {
  const arquivos = execSync(
    "git ls-files 'modules/documentos/*.php' 'assets/documentos/*.js' 'index.php' 'core/*.php'",
    { cwd: RAIZ, encoding: 'utf8' },
  )
    .trim()
    .split('\n');
  const fonte = arquivos.map((a) => readFileSync(resolve(RAIZ, a), 'utf8')).join('\n');
  /** Os que só existem no app novo (divergências X6, X7, X14 e X18 de docs/porte-documentos.md). */
  const novos = new Set([
    'pedidoGrande',
    'enviosDemais',
    'downloadsDemais',
    'exportacoesDemais',
    'gravacoesGrandesDemais',
    'subrecursoRecusado',
    'campoLongo',
    'campoGrande',
  ]);

  it('todo texto fixo vindo do PHP aparece literalmente no código do PHP', () => {
    const fixos: [string, string][] = [];
    for (const [k, v] of Object.entries(Documentos.MENSAGENS_DOCUMENTOS) as [string, unknown][]) {
      if (typeof v === 'string' && !novos.has(k)) fixos.push([k, v]);
    }
    expect(fixos.length).toBeGreaterThan(60);
    const faltando = fixos.filter(([k, v]) => k !== 'arquivoGrande' && !fonte.includes(v));
    expect(faltando).toEqual([]);
  });

  it('os textos montados têm as mesmas partes fixas do PHP', () => {
    const m = Documentos.MENSAGENS_DOCUMENTOS;
    const partes = [
      'Nenhum documento controlado encontrado',
      'Nenhum documento não controlado encontrado',
      "' no setor em foco'",
      "'Documento atualizado com sucesso!'",
      "' Nova versão registrada.'",
      "'Erro no envio do arquivo (código '",
      "'Tipo de arquivo não permitido ('",
      "'Tipo MIME do arquivo não é permitido ('",
      "'Revisão registrada. Próxima em '",
      "'Usuários do setor atualizados (%d incluído(s), %d removido(s)).'",
    ];
    for (const p of partes) expect(fonte, p).toContain(p);
    expect(m.listaControladosVazia(true)).toBe('Nenhum documento controlado encontrado no setor em foco.');
    expect(m.listaNaoControladosVazia(false)).toBe('Nenhum documento não controlado encontrado.');
    expect(m.documentoAtualizado(true)).toBe('Documento atualizado com sucesso! Nova versão registrada.');
    expect(m.documentoAtualizado(false)).toBe('Documento atualizado com sucesso!');
    expect(m.erroEnvioArquivo(3)).toBe('Erro no envio do arquivo (código 3).');
    expect(m.extensaoNaoPermitida('exe')).toBe('Tipo de arquivo não permitido (exe).');
    expect(m.mimeNaoPermitido('text/html')).toBe('Tipo MIME do arquivo não é permitido (text/html).');
    expect(m.revisaoRegistrada(12)).toBe('Revisão registrada. Próxima em 12 meses.');
    expect(m.usuariosDoSetorAtualizados(2, 1)).toBe(
      'Usuários do setor atualizados (2 incluído(s), 1 removido(s)).',
    );
  });
});
