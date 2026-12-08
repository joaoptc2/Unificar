/**
 * Regressões dos achados da revisão final de 08/12/2026 nas telas e scripts
 * que ainda não têm porte (o PHP de verdade, php -S, e o cliente mariadb):
 *
 *  - RH: a conta criada pelo login do Moodle com o CPF de um funcionário não é
 *    vinculada a ele sozinha ao criar o acesso (tomada da conta e dos dados de
 *    RH/saúde); conta do portal com senha própria continua sendo vinculada;
 *  - Aparência: o CSS gravado pelo filtro antigo é filtrado ao SERVIR, e a
 *    tela avisa ao abrir;
 *  - sql/consultas: os arquivos rodam inteiros (rc 0) com o comando
 *    documentado na MariaDB 10.x — permissoes-producao.sql parava no bloco 2
 *    com "Illegal mix of collations".
 *
 * Dados fictícios (CPFs de teste), apagados no fim.
 */
import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { montarAmbiente, type AmbienteTeste } from '../apoio/ambiente';
import { criarUsuario, limparFixtures } from '../apoio/fixtures';
import { consultarPhp } from '../apoio/php';
import { ClientePhp, RAIZ, ServidorPhp } from '../apoio/servidorPhp';

const P = 'drevf_';
const SENHA = 'Senha@Forte1';
/** CPFs de teste (válidos pelo dígito verificador, de ninguém). */
const CPF_MOODLE = '11144477735';
const CPF_PORTAL = '52998224725';
let amb: AmbienteTeste;
let php: ServidorPhp;
let admin: ClientePhp;

type Linha = Record<string, unknown>;
async function consulta(q: ReturnType<typeof sql>): Promise<Linha[]> {
  const [linhas] = (await amb.deps.banco.db.execute(q)) as unknown as [Linha[]];
  return linhas;
}
const textos = (r: { avisos: { tipo: string; texto: string }[] }) =>
  r.avisos.map((a) => `${a.tipo}: ${a.texto}`);

async function limparRh(): Promise<void> {
  const contas = (await consulta(
    sql`SELECT id FROM users WHERE username IN (${CPF_MOODLE}, ${CPF_PORTAL})`,
  )) as { id: number }[];
  for (const { id } of contas) {
    await consulta(sql`DELETE FROM audit_log WHERE entity = 'users' AND entity_id = ${String(id)}
      AND action LIKE 'employee_access.%'`);
  }
  await consulta(sql`DELETE p FROM rh_user_profile p JOIN users u ON u.id = p.user_id
    WHERE u.username IN (${CPF_MOODLE}, ${CPF_PORTAL})`);
  await consulta(sql`DELETE g FROM permission_grants g JOIN users u ON g.subject_type = 'user' AND g.subject_id = u.id
    WHERE u.username IN (${CPF_MOODLE}, ${CPF_PORTAL})`);
  await consulta(sql`DELETE FROM users WHERE username IN (${CPF_MOODLE}, ${CPF_PORTAL})`);
  await consulta(sql`DELETE FROM rh_employees WHERE cpf IN (${CPF_MOODLE}, ${CPF_PORTAL})`);
}

beforeAll(async () => {
  amb = await montarAmbiente();
  await limparFixtures(amb.deps.banco.db, P);
  await limparRh();
  const [hash] = consultarPhp<string>([{ tipo: 'passwordHash', senha: SENHA }]);
  await criarUsuario(amb.deps.banco.db, { username: `${P}admin`, hash: hash!, admin: true });
  php = await ServidorPhp.iniciar(process.env.DB_NAME ?? 'unificar_webapp_test');
  admin = new ClientePhp(php.url);
  await admin.entrar(`${P}admin`, SENHA);
});

afterAll(async () => {
  await php?.parar();
  if (amb) {
    await limparRh();
    await consulta(sql`DELETE FROM settings WHERE setting_key = 'brand.custom_css'`);
    await limparFixtures(amb.deps.banco.db, P);
    await amb.encerrar();
  }
});

describe('RH: criar acesso com usuário = CPF já existente', () => {
  async function funcionario(cpf: string, nome: string): Promise<number> {
    await consulta(sql`INSERT INTO rh_employees (full_name, cpf, birth_date, gender, admission_date, status)
      VALUES (${nome}, ${cpf}, '1990-05-17', 'O', '2026-12-01', 'ativo')`);
    const [{ id }] = (await consulta(sql`SELECT id FROM rh_employees WHERE cpf = ${cpf}`)) as [
      { id: number },
    ];
    return id;
  }
  async function criarAcesso(id: number) {
    await admin.get('index.php?m=admin&a=module&slug=rh&tab=access');
    return admin.postar('index.php?m=admin&a=module&slug=rh&tab=access&action=ensure', { id: String(id) });
  }
  const vinculo = async (empId: number) =>
    consulta(sql`SELECT p.user_id FROM rh_user_profile p WHERE p.employee_id = ${empId}`);

  it('conta criada pelo Moodle com o CPF NÃO é vinculada ao funcionário, e a recusa fica na auditoria', async () => {
    await consulta(sql`INSERT INTO users (name, username, email, password_hash, is_admin, active, auth_source, moodle_user_id)
      VALUES ('Nome Qualquer', ${CPF_MOODLE}, ${`${P}moodle@exemplo.invalid`}, NULL, 0, 1, 'moodle', 96100)`);
    const [{ id: contaId }] = (await consulta(sql`SELECT id FROM users WHERE username = ${CPF_MOODLE}`)) as [
      { id: number },
    ];
    const emp = await funcionario(CPF_MOODLE, `${P}Funcionaria Nova`);
    const r = await criarAcesso(emp);
    expect(textos(r)).toEqual([
      'danger: Já existe um usuário com o CPF 111.444.777-35, criado pelo login do Moodle, e ele NÃO foi vinculado ao funcionário: ' +
        'qualquer pessoa pode ter criado essa conta. Confira com o funcionário se a conta é dele (nome e e-mail em ' +
        'Administração > Usuários) e, se for, vincule pela ficha do funcionário ("Vincular usuário existente").',
    ]);
    expect(await vinculo(emp)).toEqual([]);
    const [a] = await consulta(sql`SELECT details FROM audit_log WHERE action = 'employee_access.link_refused'
      AND entity_id = ${String(contaId)} ORDER BY id DESC LIMIT 1`);
    expect(JSON.parse(String(a!.details))).toEqual({ employee_id: emp, motivo: 'conta_do_moodle' });
  });

  it('conta do portal com senha própria e usuário = CPF continua sendo vinculada (senha mantida), agora com auditoria', async () => {
    const [hash] = consultarPhp<string>([{ tipo: 'passwordHash', senha: 'Senha@Portal1' }]);
    await consulta(sql`INSERT INTO users (name, username, email, password_hash, is_admin, active, auth_source)
      VALUES ('Pessoa do Portal', ${CPF_PORTAL}, ${`${P}portal@exemplo.invalid`}, ${hash!}, 0, 1, 'local')`);
    const [{ id: contaId }] = (await consulta(sql`SELECT id FROM users WHERE username = ${CPF_PORTAL}`)) as [
      { id: number },
    ];
    const emp = await funcionario(CPF_PORTAL, `${P}Funcionario Antigo`);
    const r = await criarAcesso(emp);
    expect(textos(r)).toEqual([
      'success: Já existia um usuário com o CPF 529.982.247-25 — vinculado ao funcionário (senha mantida).',
    ]);
    expect(await vinculo(emp)).toEqual([{ user_id: contaId }]);
    const [a] = await consulta(sql`SELECT details FROM audit_log WHERE action = 'employee_access.link'
      AND entity_id = ${String(contaId)} ORDER BY id DESC LIMIT 1`);
    expect(JSON.parse(String(a!.details))).toEqual({ employee_id: emp, origem: 'cpf' });
  });
});

describe('Aparência: CSS gravado pelo filtro antigo', () => {
  it('é filtrado ao servir (inclusive para a tela de login) e a tela avisa ao abrir', async () => {
    const antigo =
      'body{color:#224466} body{background:u\\rl(https://ext.example/antigo.png)} ' +
      '.b{background:image-set("https://ext.example/b.png" 1x)}';
    await consulta(
      sql`REPLACE INTO settings (setting_key, setting_value) VALUES ('brand.custom_css', ${antigo})`,
    );
    const anonimo = new ClientePhp(php.url);
    const login = await anonimo.get('index.php?m=auth&a=login');
    const href = /index\.php\?m=auth&amp;a=brand_css&amp;v=([0-9a-f]+)/.exec(login.corpo);
    expect(href).not.toBeNull();
    const css = await anonimo.get(`index.php?m=auth&a=brand_css&v=${href![1]}`);
    expect(css.corpo).toContain('body{color:#224466} body{background:none} .b{background:none}');
    expect(css.corpo).not.toContain('ext.example');
    const tela = await admin.get('index.php?m=admin&a=appearance');
    expect(tela.corpo).toContain('O CSS gravado abaixo não passa inteiro pelo filtro de segurança atual');
    // CSS comum: nenhum aviso
    await consulta(
      sql`REPLACE INTO settings (setting_key, setting_value) VALUES ('brand.custom_css', '.selo{color:#0d5c8f}')`,
    );
    const limpa = await admin.get('index.php?m=admin&a=appearance');
    expect(limpa.corpo).not.toContain('não passa inteiro pelo filtro');
    await consulta(sql`DELETE FROM settings WHERE setting_key = 'brand.custom_css'`);
  });
});

describe('sql/consultas: cada arquivo roda inteiro com o comando documentado', () => {
  it('rc 0 com --default-character-set=utf8mb4 e sem ele; permissoes-producao.sql chega ao bloco 7', async () => {
    const db = amb.deps.banco.db;
    const u = await criarUsuario(db, { username: `${P}negado`, senha: SENHA });
    await consulta(sql`INSERT INTO permission_grants (subject_type, subject_id, module_slug, perm_key, allowed)
      VALUES ('user', ${u}, 'meu', 'solicitacoes.view', 0)`);
    await consulta(
      sql`INSERT INTO audit_log (action, entity, entity_id, details) VALUES ('perms.user_update', 'users', ${String(u)}, NULL)`,
    );
    const conexao = [
      ...(process.env.DB_HOST ? ['-h', process.env.DB_HOST, '-P', process.env.DB_PORT ?? '3306'] : []),
      '-u',
      process.env.DB_USER ?? 'root',
      ...(process.env.DB_PASSWORD ? [`-p${process.env.DB_PASSWORD}`] : []),
    ];
    const banco = process.env.DB_NAME ?? 'unificar_webapp_test';
    const pasta = join(RAIZ, 'sql/consultas');
    const arquivos = readdirSync(pasta).filter((f) => f.endsWith('-producao.sql'));
    expect(arquivos.length).toBeGreaterThanOrEqual(7);
    const rodar = (extra: string[], arquivo: string) =>
      execFileSync('mariadb', [...extra, ...conexao, banco], {
        input: readFileSync(join(pasta, arquivo)),
        encoding: 'utf8',
        maxBuffer: 16 * 1024 * 1024,
      });
    for (const arquivo of arquivos) {
      for (const extra of [['--default-character-set=utf8mb4'], []]) {
        expect(() => rodar(extra, arquivo), `${arquivo} ${extra.join(' ')}`).not.toThrow();
      }
    }
    const saida = rodar(['--default-character-set=utf8mb4'], 'permissoes-producao.sql');
    expect(saida).toContain('salvo_por_user_id'); // bloco 2
    expect(saida).toMatch(/user_id\tnome\tlast_login_at/); // bloco 7
    await consulta(
      sql`DELETE FROM audit_log WHERE action = 'perms.user_update' AND entity_id = ${String(u)}`,
    );
  });
});
