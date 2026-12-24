/**
 * Lacunas da conferência final da Aparência (docs/porte-aparencia.md, "Conferência
 * final"): requisitos que tinham o serviço testado, mas não a rota. Numa CÓPIA do
 * banco de testes — o caso AP48 renomeia `brand_themes` na cópia e devolve o nome
 * no fim (nada da tabela legada muda no banco de testes nem em outro lugar).
 */
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Aparencia } from '@unificar/shared';
import { montarAmbiente, type AmbienteTeste } from '../apoio/ambiente';
import { criarUsuario } from '../apoio/fixtures';
import { API, comSessao, entrar, type Sessao } from '../apoio/http';
import { apagarBanco, copiarBanco, nomeDaCopia } from '../apoio/nucleo';

const A = Aparencia;
const M = A.MENSAGENS_APARENCIA;
const P = 'apafech_';
const SENHA = 'Senha@Ficticia3';
const AP = `${API}/aparencia`;
const banco = nomeDaCopia('apa_fech');

let amb: AmbienteTeste;
let sessao: Sessao;
const db = () => amb.deps.banco.db;

beforeAll(async () => {
  copiarBanco(banco);
  amb = await montarAmbiente({ extra: { DB_NAME: banco } });
  await criarUsuario(db(), { username: `${P}global`, senha: SENHA, admin: true });
  sessao = (await entrar(amb.app, `${P}global`, SENHA)).sessao!;
}, 90_000);

afterAll(async () => {
  await amb?.encerrar();
  apagarBanco(banco);
});

const pedir = (metodo: 'GET' | 'POST', url: string, payload?: unknown) =>
  amb.app.inject({
    method: metodo,
    url,
    ...comSessao(sessao, {}),
    ...(payload === undefined ? {} : { payload: payload as string }),
  });
const gravarChave = (k: string, v: string | null) =>
  db().execute(
    sql`INSERT INTO settings (setting_key, setting_value) VALUES (${k}, ${v})
        ON DUPLICATE KEY UPDATE setting_value = VALUES(setting_value)`,
  );

describe('AP47: a tela avisa quando o CSS gravado não passa inteiro pelo filtro atual', () => {
  it('CSS gravado antes do filtro (com @import) → cssFiltradoAoServir; o css-livre.css já sai filtrado', async () => {
    // Como o PHP de antes do filtro de hoje podia ter gravado (Branding.php:734-737).
    await gravarChave(
      'brand.custom_css',
      "@import url('https://fora.example/x.css');\n.cartao { color: #123456; }",
    );
    const tela = await pedir('GET', AP);
    expect(tela.statusCode).toBe(200);
    expect(tela.json<Aparencia.TelaAparencia>().cssFiltradoAoServir).toBe(true);
    const servido = (await amb.app.inject({ method: 'GET', url: '/app/css-livre.css' })).body;
    expect(servido).not.toMatch(/@import|fora\.example/);
    expect(servido).toContain('#123456');
    expect(M.cssFiltradoAoServir).toMatch(
      /^O CSS gravado abaixo não passa inteiro pelo filtro de segurança atual/,
    );
  });

  it('CSS que o filtro não muda (só espaços nas pontas) → sem aviso', async () => {
    await gravarChave('brand.custom_css', '  .cartao { color: #123456; }\n');
    expect((await pedir('GET', AP)).json<Aparencia.TelaAparencia>().cssFiltradoAoServir).toBe(false);
    await gravarChave('brand.custom_css', null);
    expect((await pedir('GET', AP)).json<Aparencia.TelaAparencia>().cssFiltradoAoServir).toBe(false);
  });
});

describe('AP48: sem a tabela brand_themes, a lista some e salvar devolve "Não foi possível salvar o tema."', () => {
  it('lista indisponível, salvar 422 com a mensagem do PHP, a tela continua abrindo', async () => {
    await db().execute(sql`RENAME TABLE brand_themes TO brand_themes_fora_ap48`);
    try {
      const lista = await pedir('GET', `${AP}/temas`);
      expect(lista.statusCode).toBe(200);
      expect(lista.json()).toEqual({ disponivel: false, proprios: [], retornos: [] });

      const salvar = await pedir('POST', `${AP}/temas`, { nome: 'Tema da conferência' });
      expect(salvar.statusCode).toBe(422);
      expect(salvar.json<{ mensagem: string }>().mensagem).toBe(M.temaNaoSalvo);

      expect((await pedir('GET', AP)).statusCode).toBe(200);
    } finally {
      await db().execute(sql`RENAME TABLE brand_themes_fora_ap48 TO brand_themes`);
    }
    // Com a tabela de volta, a lista volta (e os prontos são semeados, AP49).
    const depois = (await pedir('GET', `${AP}/temas`)).json<Aparencia.ListaTemas>();
    expect(depois.disponivel).toBe(true);
    expect(depois.proprios.length).toBeGreaterThan(0);
  });
});
