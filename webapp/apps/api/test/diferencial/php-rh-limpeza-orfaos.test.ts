/**
 * Limpeza de arquivos órfãos do RH (modules/rh/cron/cleanup.php) — correção
 * urgente U3 da migração total, 12/12/2026 — contra o PHP de verdade.
 *
 * A rotina de hora em hora apagava, depois de 24 h, todo arquivo da pasta
 * privada documents/ que não estivesse em rh_employee_documents.file_path
 * nem em rh_expirations.file_path. Mas a mesma pasta guarda os certificados
 * de treinamento (rh_training_records.certificate_path) e os anexos de
 * advertência (rh_warnings.file_path): eram apagados um dia depois do envio,
 * com o registro apontando para um arquivo que não existe mais.
 *
 * Agora a referência é a lista de TODAS as colunas de arquivo do RH; o que a
 * rotina não reconhece (nome que o Upload não gera) ou não consegue
 * conferir (falha ao ler as referências) fica, e a saída registra. O órfão
 * de verdade, com mais de 24 h, continua sendo apagado.
 *
 * Também o script somente leitura scripts/rh-arquivos-perdidos.php, que conta
 * por tabela os registros que apontam para arquivo inexistente (a perda que
 * já aconteceu), sem nomes, e a consulta sql/consultas/rh-arquivos-producao.sql
 * (o teto da perda pelo banco, que não enxerga o disco).
 *
 * Dados fictícios (prefixo durgb3_, CPF 000.000.048-55), apagados no fim.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { montarAmbiente, type AmbienteTeste } from '../apoio/ambiente';
import { CONFIG_PHP, RAIZ } from '../apoio/servidorPhp';

const BANCO = process.env.DB_NAME ?? 'unificar_webapp_test';
const CPF = '00000004855';
const NOME = 'Pessoa Fictícia Durgbtres';

let amb: AmbienteTeste;
let pasta = '';
let configPhp = '';
/** Pasta pública "legada" do RH (RH_UPLOADS_PATH) só deste teste — nunca a uploads/ do repositório. */
let publica = '';
let empId = 0;

type Linha = Record<string, unknown>;
async function consulta(q: ReturnType<typeof sql>): Promise<Linha[]> {
  const [linhas] = (await amb.deps.banco.db.execute(q)) as unknown as [Linha[]];
  return linhas;
}

/** Nome como o Upload::handle gera: 32 hex + "_" + time() + extensão. */
const nomeUpload = (ext = 'pdf') =>
  `${randomBytes(16).toString('hex')}_${Math.floor(Date.now() / 1000) - 3 * 86400}.${ext}`;
const privado = (sub: string, nome: string) => join(pasta, 'uploads', 'rh', sub, nome);
/** Cria o arquivo com data de 3 dias atrás (passou da margem de 24 h), ou de agora. */
function arquivo(caminho: string, velho = true): void {
  mkdirSync(join(caminho, '..'), { recursive: true });
  writeFileSync(caminho, '%PDF-1.4 fictício\n');
  if (velho) {
    const t = Date.now() / 1000 - 3 * 86400;
    utimesSync(caminho, t, t);
  }
}

/** Roda a limpeza do RH como o cron.php a chama (CRON_AUTORIZADO), com a pasta de dados do teste. */
function limpeza(antes = ''): string {
  return execFileSync(
    process.env.PHP_BIN ?? 'php',
    [
      '-r',
      `require ${JSON.stringify(join(RAIZ, 'core/bootstrap.php'))};
       require_once ${JSON.stringify(join(RAIZ, 'modules/rh/app/helpers/Autoloader.php'))};
       Autoloader::register();
       define('RH_UPLOADS_PATH', $argv[1]);
       define('CRON_AUTORIZADO', true);
       ${antes}
       require ${JSON.stringify(join(RAIZ, 'modules/rh/cron/cleanup.php'))};`,
      '--',
      publica,
    ],
    {
      cwd: RAIZ,
      encoding: 'utf8',
      env: { ...process.env, UNIFICAR_DB_NAME: BANCO, UNIFICAR_CONFIG: configPhp },
    },
  );
}

function perdidos(...args: string[]): { codigo: number; saida: string } {
  return perdidosNoBanco(BANCO, ...args);
}
function perdidosNoBanco(banco: string, ...args: string[]): { codigo: number; saida: string } {
  try {
    const saida = execFileSync(
      process.env.PHP_BIN ?? 'php',
      [join(RAIZ, 'scripts/rh-arquivos-perdidos.php'), ...args],
      {
        cwd: RAIZ,
        encoding: 'utf8',
        env: { ...process.env, UNIFICAR_DB_NAME: banco, UNIFICAR_CONFIG: configPhp },
        stdio: ['ignore', 'pipe', 'pipe'],
      },
    );
    return { codigo: 0, saida };
  } catch (e) {
    const err = e as { status: number; stdout: string; stderr: string };
    return { codigo: err.status, saida: `${err.stdout}${err.stderr}` };
  }
}

async function limpar(): Promise<void> {
  await consulta(sql`DELETE FROM rh_employees WHERE cpf = ${CPF}`);
}

beforeAll(async () => {
  amb = await montarAmbiente();
  await limpar();
  pasta = mkdtempSync(join(tmpdir(), 'unificar-rh-orfaos-'));
  publica = join(pasta, 'publico-rh');
  mkdirSync(join(pasta, 'logs'));
  mkdirSync(join(pasta, 'cache'));
  configPhp = join(pasta, 'config.php');
  writeFileSync(
    configPhp,
    `<?php
$c = require ${JSON.stringify(CONFIG_PHP)};
$c['paths']['storage'] = ${JSON.stringify(pasta)};
return $c;
`,
  );
  await consulta(sql`INSERT INTO rh_employees (full_name, cpf, birth_date, gender, admission_date)
                     VALUES (${NOME}, ${CPF}, '1990-01-01', 'O', '2020-01-01')`);
  const [e] = await consulta(sql`SELECT id FROM rh_employees WHERE cpf = ${CPF}`);
  empId = Number(e?.id);
});

afterAll(async () => {
  if (pasta) rmSync(pasta, { recursive: true, force: true });
  if (amb) {
    await limpar();
    await amb.encerrar();
  }
});

describe('RH, limpeza de órfãos: todas as colunas de arquivo contam como referência (U3)', () => {
  it('certificado de treinamento e anexo de advertência sobrevivem; o órfão de verdade com mais de 24 h é apagado', async () => {
    const certificado = nomeUpload();
    const advertencia = nomeUpload();
    const documento = nomeUpload();
    const vencimento = nomeUpload();
    const atestado = nomeUpload();
    const advertenciaLegada = nomeUpload(); // gravada por versão antiga na pasta pública
    const orfao = nomeUpload();
    const orfaoLegado = nomeUpload();
    const orfaoNovo = nomeUpload();
    const estranho = 'arquivo-colocado-a-mao.pdf'; // nome que o Upload não gera

    for (const n of [certificado, advertencia, documento, vencimento, orfao, orfaoNovo, estranho])
      arquivo(privado('documents', n), n !== orfaoNovo);
    arquivo(privado('certificates', atestado));
    arquivo(join(publica, 'documents', advertenciaLegada));
    arquivo(join(publica, 'documents', orfaoLegado));

    await consulta(sql`INSERT INTO rh_training_records (employee_id, title, completed_at, certificate_path)
                       VALUES (${empId}, 'Treinamento fictício', '2026-11-01', ${`storage/uploads/documents/${certificado}`})`);
    await consulta(sql`INSERT INTO rh_warnings (employee_id, type, reason, incident_date, file_path)
                       VALUES (${empId}, 'escrita', 'Motivo fictício', '2026-11-02', ${`storage/uploads/documents/${advertencia}`}),
                              (${empId}, 'verbal', 'Motivo fictício antigo', '2025-01-02', ${`uploads/documents/${advertenciaLegada}`})`);
    await consulta(sql`INSERT INTO rh_employee_documents (employee_id, doc_type, title, file_path)
                       VALUES (${empId}, 'Outro', 'Documento fictício', ${`storage/uploads/documents/${documento}`})`);
    await consulta(sql`INSERT INTO rh_expirations (employee_id, type, title, expiry_date, file_path)
                       VALUES (${empId}, 'outro', 'Vencimento fictício', '2027-01-01', ${`storage/uploads/documents/${vencimento}`})`);
    await consulta(sql`INSERT INTO rh_medical_certificates (employee_id, issue_date, days, file_path)
                       VALUES (${empId}, '2026-11-03', 1, ${`storage/uploads/certificates/${atestado}`})`);

    const saida = limpeza();
    expect(saida).toContain('Limpeza concluída');

    // referenciados: ficam (antes: certificado e advertências eram apagados)
    expect(existsSync(privado('documents', certificado)), 'certificado de treinamento').toBe(true);
    expect(existsSync(privado('documents', advertencia)), 'anexo de advertência').toBe(true);
    expect(
      existsSync(join(publica, 'documents', advertenciaLegada)),
      'anexo de advertência (pasta antiga)',
    ).toBe(true);
    expect(existsSync(privado('documents', documento)), 'documento do funcionário').toBe(true);
    expect(existsSync(privado('documents', vencimento)), 'anexo de vencimento').toBe(true);
    expect(existsSync(privado('certificates', atestado)), 'atestado').toBe(true);
    // órfãos de verdade com mais de 24 h: apagados (nas duas pastas)
    expect(existsSync(privado('documents', orfao)), 'órfão').toBe(false);
    expect(existsSync(join(publica, 'documents', orfaoLegado)), 'órfão na pasta antiga').toBe(false);
    // dentro da margem de 24 h: fica
    expect(existsSync(privado('documents', orfaoNovo)), 'órfão recente').toBe(true);
    // na dúvida, não apaga e registra (sem o nome do arquivo na saída)
    expect(existsSync(privado('documents', estranho)), 'nome que o Upload não gera').toBe(true);
    expect(saida).toMatch(/Arquivos órfãos removidos: 2\b/);
    expect(saida).toMatch(/mantido\(s\) na dúvida[^\n]*: 1\b/);
    expect(saida).not.toContain(estranho);
  });

  it('se não consegue ler alguma referência, não apaga nada e registra', async () => {
    const orfao = nomeUpload();
    arquivo(privado('documents', orfao));
    // Na conexão da rotina, uma tabela temporária com o mesmo nome esconde a
    // de verdade: "SELECT file_path FROM rh_warnings" falha, como falharia
    // num banco sem a coluna.
    const saida = limpeza(`Database::getInstance()->exec('CREATE TEMPORARY TABLE rh_warnings (x INT)');`);
    expect(existsSync(privado('documents', orfao)), 'nada é apagado sem conferir todas as referências').toBe(
      true,
    );
    expect(saida).toContain('limpeza de órfãos suspensa');
    expect(saida).toContain('rh_warnings.file_path');
    expect(saida).toContain('Limpeza concluída');
  });
});

describe('Produção: registros que apontam para arquivo inexistente (U3)', () => {
  it('conta por tabela e coluna, só leitura e sem nomes; --ids mostra os ids dos registros', async () => {
    const sumiu = nomeUpload();
    await consulta(sql`INSERT INTO rh_training_records (employee_id, title, completed_at, certificate_path)
                       VALUES (${empId}, 'Treinamento fictício perdido', '2026-10-01', ${`storage/uploads/documents/${sumiu}`})`);
    const [r] = await consulta(
      sql`SELECT id FROM rh_training_records WHERE certificate_path LIKE ${`%${sumiu}`}`,
    );
    const antes = await consulta(sql`SELECT COUNT(*) AS n FROM rh_training_records`);

    const contagem = perdidos();
    expect(contagem.codigo, contagem.saida).toBe(0);
    expect(contagem.saida).toMatch(/rh_training_records\.certificate_path\s+\d+\s+1\b/);
    expect(contagem.saida).not.toContain(sumiu);
    expect(contagem.saida).not.toContain(NOME);
    expect(contagem.saida).not.toContain('Treinamento fictício');

    const ids = perdidos('--ids');
    expect(ids.codigo).toBe(0);
    expect(ids.saida).toContain(String(r?.id));
    expect(ids.saida).not.toContain(sumiu);

    // não grava nada
    expect(await consulta(sql`SELECT COUNT(*) AS n FROM rh_training_records`)).toEqual(antes);
    expect(perdidos('--aplicar').codigo).toBe(2);

    // Banco errado (sem as tabelas do RH): não dá "0 perdidos" com rc 0 — diz que não leu e sai com erro.
    const errado = perdidosNoBanco('information_schema');
    expect(errado.codigo, errado.saida).toBe(1);
    expect(errado.saida).toContain('(não lida)');
    expect(errado.saida).toMatch(/não foi possível ler \d+ coluna/);
    expect(errado.saida).not.toMatch(/^Total de registros sem o arquivo: 0\.$/m);
  });

  it('a consulta de produção (só SELECT) dá o teto da perda: certificados e advertências com mais de 24 h', async () => {
    const comandos = readFileSync(join(RAIZ, 'sql/consultas/rh-arquivos-producao.sql'), 'utf8')
      .split('\n')
      .filter((l) => !l.trimStart().startsWith('--'))
      .join('\n')
      .split(';')
      .map((c) => c.trim())
      .filter((c) => c !== '' && !/^SET NAMES/i.test(c));
    for (const c of comandos) expect(c).toMatch(/^SELECT\b/i);
    const linha = async () => {
      const l = await consulta(sql.raw(comandos[0]!));
      return Number(l.find((x) => x.coluna === 'rh_training_records.certificate_path')?.registros ?? 0);
    };
    const antes = await linha();
    await consulta(sql`INSERT INTO rh_training_records (employee_id, title, completed_at, certificate_path, created_at)
                       VALUES (${empId}, 'Treinamento fictício antigo', '2026-09-01',
                               ${`storage/uploads/documents/${nomeUpload()}`}, NOW() - INTERVAL 3 DAY)`);
    expect(await linha()).toBe(antes + 1);
    // nenhum nome nas linhas devolvidas
    for (const c of comandos) expect(JSON.stringify(await consulta(sql.raw(c)))).not.toContain(NOME);
  });
});
