/**
 * PDF: a recusa pelo texto fora das imagens (PDF_HTML_MAX_MB, pdf-01) e pelos
 * elementos (PDF_ELEMENTOS_MAX, pdf2-01) pela medida, ANTES de montar —
 * docs/porte-documentos.md, §21.6, "Sondas ao vivo".
 *
 * Antes, um papel abaixo de PDF_PAPEL_MAX_MB e do teto da refiltragem era
 * montado (e refiltrado, estilizado e conferido) para só então ser recusado
 * por bytesFora acima de 1,5 MB: 400–480 ms de laço parado na sonda ao vivo
 * para um 422 que a medida já sabia. Aqui montarPapel é observado: com a
 * recusa antecipada, ele não é chamado.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import * as Motor from '@unificar/documentos';
import type { PedidoPdf } from '../../src/nucleo/documentos/pdf/motor';
import { gerarHashSenha } from '../../src/nucleo/senhas';
import { limparTentativas, montarAmbiente, type AmbienteTeste } from '../apoio/ambiente';
import {
  criarDocumento,
  criarSetor,
  limparDocumentos,
  raizDeTeste,
  vincular,
  type RaizDeTeste,
} from '../apoio/documentos';
import { conceder, criarUsuario, limparFixtures } from '../apoio/fixtures';
import { API, comSessao, entrar, type Sessao } from '../apoio/http';

vi.mock('@unificar/documentos', async (original) => {
  const real = await original<typeof Motor>();
  return { ...real, montarPapel: vi.fn(real.montarPapel) };
});

const P = 'tdpt_';
const SENHA = 'Senha@Forte1';
const DOC = `${API}/documentos`;

let amb: AmbienteTeste;
let raiz: RaizDeTeste;
let setor: number;
let sessao: Sessao;

function pedir(url: string) {
  const s = comSessao(sessao);
  return amb.app.inject({ method: 'GET', url, cookies: s.cookies, headers: s.headers });
}

beforeAll(async () => {
  raiz = raizDeTeste();
  amb = await montarAmbiente({ extra: { UPLOADS_DIR: raiz.uploads } });
  const db = amb.deps.banco.db;
  await limparFixtures(db, P);
  await limparDocumentos(db, P);
  setor = await criarSetor(db, `${P}Qualidade`, { codigo: 'QPT' });
  const login = `${P}leitor`;
  const id = await criarUsuario(db, {
    username: login,
    hash: await gerarHashSenha(SENHA),
    nome: 'Pessoa leitora',
  });
  await conceder(db, 'user', id, 'documentos', ['documents.view', 'documents.export']);
  await vincular(db, id, setor);
  await limparTentativas(amb.deps);
  const r = await entrar(amb.app, login, SENHA);
  if (!r.sessao) throw new Error('login falhou');
  sessao = r.sessao;
}, 60_000);

afterAll(async () => {
  vi.restoreAllMocks();
  const db = amb.deps.banco.db;
  await limparDocumentos(db, P);
  await limparFixtures(db, P);
  await amb.encerrar();
  raiz.apagar();
}, 60_000);

async function pdfComMotorFalso(id: number) {
  const espiao = vi.spyOn(amb.app.motorPdf, 'gerar').mockImplementation(async (p) => {
    const pedido: PedidoPdf = typeof p === 'function' ? await p() : p;
    return {
      pdf: new Uint8Array(pedido.html.length > 0 ? 1000 : 0),
      paginas: 1,
      ms: 1,
      requisicoesBloqueadas: 0,
    };
  });
  try {
    return await pedir(`${DOC}/documentos/${id}/pdf`);
  } finally {
    espiao.mockRestore();
  }
}

describe('§21.6, sondas ao vivo: PDF recusado pelo texto fora das imagens antes de montar', () => {
  it('capa com 8 000 {{titulo}} e título de 250 letras (~2 MB de texto, abaixo de PDF_PAPEL_MAX_MB): 422 pdf_grande sem montar o papel', async () => {
    const id = await criarDocumento(amb.deps.banco.db, {
      titulo: `${P}${'t'.repeat(240)}`,
      setor,
      origem: 'editor',
      conteudo: '<p>x</p>',
      capa: `<p>${'{{titulo}} '.repeat(8_000)}</p>`,
    });
    const montar = vi.mocked(Motor.montarPapel);
    montar.mockClear();
    const r = await pdfComMotorFalso(id);
    expect(r.statusCode).toBe(422);
    expect(r.json()).toMatchObject({ erro: 'pdf_grande' });
    // antes: montado (e conferido) e só então recusado por bytesFora
    expect(montar).not.toHaveBeenCalled();
  });

  it('capa com 30 000 <li> (acima de PDF_ELEMENTOS_MAX, texto abaixo de PDF_HTML_MAX_MB) e uma variável em atributo: 422 sem montar', async () => {
    const id = await criarDocumento(amb.deps.banco.db, {
      titulo: `${P}lista`,
      setor,
      origem: 'editor',
      conteudo: '<p>x</p>',
      capa: `<ul>${'<li>x</li>'.repeat(30_000)}</ul><p><b title="{{titulo}}">x</b></p>`,
    });
    const montar = vi.mocked(Motor.montarPapel);
    montar.mockClear();
    const r = await pdfComMotorFalso(id);
    expect(r.statusCode).toBe(422);
    expect(r.json()).toMatchObject({ erro: 'pdf_grande' });
    // antes: montado e refiltrado, e só então recusado pela contagem de elementos (pdf2-01)
    expect(montar).not.toHaveBeenCalled();
  });

  it('controle: o mesmo documento com 500 {{titulo}} (texto pequeno) é montado e gerado', async () => {
    const id = await criarDocumento(amb.deps.banco.db, {
      titulo: `${P}${'u'.repeat(240)}`,
      setor,
      origem: 'editor',
      conteudo: '<p>x</p>',
      capa: `<p>${'{{titulo}} '.repeat(500)}</p>`,
    });
    const montar = vi.mocked(Motor.montarPapel);
    montar.mockClear();
    const r = await pdfComMotorFalso(id);
    expect(r.statusCode).toBe(200);
    expect(montar).toHaveBeenCalledTimes(1);
  });
});
