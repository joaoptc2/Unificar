/**
 * Serviço de arquivos do núcleo (docs/porte-nucleo.md §3.3, §7.2;
 * NC53–NC59) fora dos Documentos (que têm os próprios testes e não mudaram):
 *
 *  - tokens: "..", NUL, barra invertida, absoluto, esquema, link para fora
 *    da raiz, token de OUTRA raiz e a pasta do canal de denúncias são
 *    recusados; o RH acha storage/uploads/... na raiz privada e, para
 *    arquivos antigos, na pública (NC54);
 *  - perfis: o MIME real decide (PNG falso recusado), vazio e acima do teto;
 *  - download POR TIPO num módulo de teste (o DownloadController do RH):
 *    sem a permissão DAQUELE tipo → 403 mesmo com a de outro tipo; 400/404
 *    com os textos do PHP; inline com nosniff e CSP sandbox; a auditoria
 *    `download` antes do envio;
 *  - envio pelo perfil do RH: teto do pedido pelo Content-Length (413),
 *    gravação atômica com nome sorteado e o token no formato do PHP.
 */
import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import multipart from '@fastify/multipart';
import { sql } from 'drizzle-orm';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { MODULOS } from '../../src/modulos';
import {
  PERFIL_CHAT,
  PERFIL_MANUTENCAO,
  PERFIL_RH,
  apagarSemErro,
  baixarPorTipo,
  caminhoDoToken,
  destinoDoEnvio,
  gravarAtomico,
  lerFormularioEmFluxo,
  opcoesDoMultipart,
  pedidoGrandeDemais,
  permDaRotaDeDownload,
  raizesDaConfig,
  PedidoRecusado,
  type RaizesDeArquivo,
  type TipoDeDownload,
} from '../../src/nucleo/arquivos';
import { defineModule } from '../../src/nucleo/modulos';
import { montarAmbiente, type AmbienteTeste } from '../apoio/ambiente';
import { conceder, criarUsuario, limparFixtures } from '../apoio/fixtures';
import { API, comSessao, entrar, type Sessao } from '../apoio/http';

const PREFIXO = 'nucarq_';
const SENHA = 'Senha@Ficticia1';
const PDF = Buffer.from('%PDF-1.4\n1 0 obj<</Type/Catalog>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n');

let pasta: string;
let raizes: RaizesDeArquivo;
let amb: AmbienteTeste;
let soDocumentos: Sessao;
let nenhuma: Sessao;

/** As "linhas" do módulo de teste: id → token e nome (sem tabela). */
const LINHAS = new Map<number, { token: string | null; nome: string | null }>();

const TIPOS: Record<string, TipoDeDownload> = {
  documento: {
    perfil: PERFIL_RH,
    perms: ['rh:employee_documents.view'],
    buscar: async (_db, id) => LINHAS.get(id) ?? null,
  },
  certificado: {
    perfil: PERFIL_RH,
    perms: ['rh:certificates.view'],
    buscar: async (_db, id) => LINHAS.get(id) ?? null,
  },
};

const rotasDeTeste: FastifyPluginAsyncZod = async (app) => {
  await app.register(multipart, opcoesDoMultipart(PERFIL_RH, { quantos: 2, bytesPorCampo: 1024 }));

  app.get(
    '/arquivo',
    {
      config: { perm: permDaRotaDeDownload(TIPOS) },
      schema: {
        querystring: z.object({ tipo: z.string().default(''), id: z.coerce.number().int().default(0) }),
      },
    },
    (req, reply) => baixarPorTipo(req, reply, TIPOS, raizes, req.query),
  );

  app.post(
    '/enviar',
    {
      config: { perm: ['rh:employee_documents.view'] },
      onRequest: async (req, reply) => {
        if (pedidoGrandeDemais(req, PERFIL_RH.tetos.pedido)) {
          return reply.code(413).send({ erro: 'grande', mensagem: 'O envio passou do limite.' });
        }
      },
    },
    async (req, reply) => {
      const destino = destinoDoEnvio(PERFIL_RH, raizes, { sub: 'documents' })!;
      let temporario: string | null = null;
      try {
        const f = await lerFormularioEmFluxo(req, destino.pasta, {
          campoArquivo: 'arquivo',
          camposAceitos: new Set(['titulo']),
          mensagens: { semPasta: 'Sem pasta.', pedidoGrande: 'O envio passou do limite.' },
        });
        temporario = f.arquivo?.temporario ?? null;
        if (!f.arquivo)
          return reply
            .code(400)
            .send({ erro: 'validacao', mensagem: f.descartado ? 'descartado' : 'sem arquivo' });
        const v = await PERFIL_RH.validar(f.arquivo);
        if (v.erros.length > 0) {
          // O temporário sai ANTES da resposta: no finally, a resposta já
          // tinha saído e o teste podia ler a pasta antes do unlink (corrida
          // que aparecia com a máquina carregada).
          await apagarSemErro(temporario);
          temporario = null;
          return reply.code(400).send({ erro: 'validacao', mensagem: v.erros[0] });
        }
        const { nome } = await gravarAtomico(destino.pasta, f.arquivo.temporario, () =>
          PERFIL_RH.nomeNoDisco(v.extensao),
        );
        temporario = null;
        return { token: destino.token(nome), mime: v.mime };
      } catch (e) {
        if (e instanceof PedidoRecusado)
          return reply.code(e.status).send({ erro: e.codigo, mensagem: e.message });
        throw e;
      } finally {
        await apagarSemErro(temporario);
      }
    },
  );
};

/** Um módulo 'rh' só com as rotas de teste (o RH de verdade é a etapa 6). */
const RH_DE_TESTE = defineModule({ slug: 'rh', menu: () => [], rotas: rotasDeTeste });

function gravar(relativo: string, conteudo: Buffer | string = PDF): string {
  const caminho = join(pasta, relativo);
  mkdirSync(join(caminho, '..'), { recursive: true });
  writeFileSync(caminho, conteudo);
  return caminho;
}

function multipartDe(arquivo: { nome: string; conteudo: Buffer; tipo?: string }) {
  const fronteira = '----teste' + Date.now();
  const corpo = Buffer.concat([
    Buffer.from(
      `--${fronteira}\r\nContent-Disposition: form-data; name="titulo"\r\n\r\nFictício\r\n` +
        `--${fronteira}\r\nContent-Disposition: form-data; name="arquivo"; filename="${arquivo.nome}"\r\n` +
        `Content-Type: ${arquivo.tipo ?? 'application/pdf'}\r\n\r\n`,
    ),
    arquivo.conteudo,
    Buffer.from(`\r\n--${fronteira}--\r\n`),
  ]);
  return { corpo, tipo: `multipart/form-data; boundary=${fronteira}` };
}

beforeAll(async () => {
  pasta = mkdtempSync(join(tmpdir(), 'nucleo-arquivos-'));
  mkdirSync(join(pasta, 'uploads'), { recursive: true });
  mkdirSync(join(pasta, 'storage', 'uploads'), { recursive: true });
  raizes = raizesDaConfig({ UPLOADS_DIR: join(pasta, 'uploads'), STORAGE_DIR: join(pasta, 'storage') });
  amb = await montarAmbiente({
    extra: { UPLOADS_DIR: join(pasta, 'uploads'), STORAGE_DIR: join(pasta, 'storage') },
    modulos: [...MODULOS.filter((m) => m.slug !== 'rh'), RH_DE_TESTE],
  });
  const { db } = amb.deps.banco;
  await limparFixtures(db, PREFIXO);
  const idDoc = await criarUsuario(db, { username: `${PREFIXO}doc`, senha: SENHA });
  await conceder(db, 'user', idDoc, 'rh', ['employee_documents.view']);
  await criarUsuario(db, { username: `${PREFIXO}nada`, senha: SENHA });
  soDocumentos = (await entrar(amb.app, `${PREFIXO}doc`, SENHA)).sessao!;
  nenhuma = (await entrar(amb.app, `${PREFIXO}nada`, SENHA)).sessao!;
});

afterAll(async () => {
  await limparFixtures(amb.deps.banco.db, PREFIXO);
  await amb.encerrar();
  rmSync(pasta, { recursive: true, force: true });
});

describe('tokens e raízes (NC54, NC59)', () => {
  it('recusa "..", NUL, barra invertida, absoluto, esquema e o que não existe', async () => {
    gravar('uploads/rh/documents/bom.pdf');
    gravar('segredo.pdf');
    for (const token of [
      'uploads/documents/../../../segredo.pdf',
      'storage/uploads/../../segredo.pdf',
      'uploads/documents/bom.pdf\0.png',
      'uploads\\documents\\bom.pdf',
      `${pasta}/segredo.pdf`,
      '/etc/passwd',
      'file:///etc/passwd',
      'uploads/documents/nao-existe.pdf',
      '',
    ]) {
      expect(await caminhoDoToken(PERFIL_RH, raizes, token), token).toBeNull();
    }
    expect(await caminhoDoToken(PERFIL_RH, raizes, 'uploads/documents/bom.pdf')).toBe(
      join(pasta, 'uploads/rh/documents/bom.pdf'),
    );
  });

  it('link simbólico para fora da raiz e diretório são recusados', async () => {
    mkdirSync(join(pasta, 'uploads/rh/documents'), { recursive: true });
    symlinkSync(join(pasta, 'segredo.pdf'), join(pasta, 'uploads/rh/documents/atalho.pdf'));
    expect(await caminhoDoToken(PERFIL_RH, raizes, 'uploads/documents/atalho.pdf')).toBeNull();
    expect(await caminhoDoToken(PERFIL_RH, raizes, 'uploads/documents')).toBeNull();
  });

  it('token de outra raiz não serve: chat, manutenção e Documentos só leem a própria pasta', async () => {
    gravar('uploads/chat/attachments/conversa.pdf');
    gravar('uploads/manutencao/os/foto.pdf');
    gravar('uploads/documentos/hospital_1/doc.pdf');
    // O token do chat no perfil do RH (e vice-versa) não acha nada.
    expect(await caminhoDoToken(PERFIL_RH, raizes, 'uploads/chat/attachments/conversa.pdf')).toBeNull();
    expect(await caminhoDoToken(PERFIL_CHAT, raizes, 'uploads/documents/bom.pdf')).toBeNull();
    expect(await caminhoDoToken(PERFIL_CHAT, raizes, 'uploads/chat/attachments/conversa.pdf')).not.toBeNull();
    // A manutenção não sobe para a pasta do RH nem dos Documentos.
    expect(await caminhoDoToken(PERFIL_MANUTENCAO, raizes, 'os/foto.pdf')).not.toBeNull();
    expect(await caminhoDoToken(PERFIL_MANUTENCAO, raizes, '../rh/documents/bom.pdf')).toBeNull();
    // O RH não alcança os Documentos nem pela raiz privada.
    expect(
      await caminhoDoToken(PERFIL_RH, raizes, 'storage/uploads/../../uploads/documentos/hospital_1/doc.pdf'),
    ).toBeNull();
  });

  it('RH: storage/uploads/... na raiz privada e, para arquivos antigos, na pública; uploads/... só na pública', async () => {
    gravar('storage/uploads/rh/certificates/novo.pdf');
    gravar('uploads/rh/certificates/antigo.pdf');
    expect(await caminhoDoToken(PERFIL_RH, raizes, 'storage/uploads/certificates/novo.pdf')).toBe(
      join(pasta, 'storage/uploads/rh/certificates/novo.pdf'),
    );
    expect(await caminhoDoToken(PERFIL_RH, raizes, 'storage/uploads/certificates/antigo.pdf')).toBe(
      join(pasta, 'uploads/rh/certificates/antigo.pdf'),
    );
    expect(await caminhoDoToken(PERFIL_RH, raizes, 'uploads/certificates/novo.pdf')).toBeNull();
    expect(destinoDoEnvio(PERFIL_RH, raizes, { sub: 'certificates' })!.token('x.pdf')).toBe(
      'storage/uploads/certificates/x.pdf',
    );
    expect(destinoDoEnvio(PERFIL_RH, raizes, { sub: 'photos' })!.token('x.png')).toBe('uploads/photos/x.png');
    expect(destinoDoEnvio(PERFIL_RH, raizes, { sub: '../etc' })!.pasta).toBe(
      join(pasta, 'storage/uploads/rh/etc'),
    );
  });

  it('o anexo do canal de denúncias nunca é lido pelo caminho comum', async () => {
    gravar('storage/uploads/rh/complaints/anexo.pdf');
    expect(await caminhoDoToken(PERFIL_RH, raizes, 'storage/uploads/complaints/anexo.pdf')).toBeNull();
    expect(await caminhoDoToken(PERFIL_RH, raizes, 'complaints/anexo.pdf')).toBeNull();
    expect(
      await caminhoDoToken(PERFIL_RH, raizes, 'storage/uploads/complaints/anexo.pdf', {
        permitirDenuncias: true,
      }),
    ).not.toBeNull();
  });

  it('nem com segmento "." ou vazio no token, nem por link simbólico dentro da raiz (seg1-03)', async () => {
    gravar('storage/uploads/rh/complaints/anexo.pdf');
    gravar('storage/uploads/rh/documents/bom.pdf');
    mkdirSync(join(pasta, 'storage/uploads/rh/documents'), { recursive: true });
    rmSync(join(pasta, 'storage/uploads/rh/documents/atalho.pdf'), { force: true });
    symlinkSync('../complaints/anexo.pdf', join(pasta, 'storage/uploads/rh/documents/atalho.pdf'));
    for (const token of [
      'storage/uploads/./complaints/anexo.pdf',
      'storage/uploads/.//complaints/anexo.pdf',
      'storage/uploads/documents/./../complaints/anexo.pdf',
      'storage/uploads/documents//../complaints/anexo.pdf',
      'storage/uploads/documents/atalho.pdf',
      'uploads/./complaints/anexo.pdf',
      './complaints/anexo.pdf',
    ]) {
      expect(await caminhoDoToken(PERFIL_RH, raizes, token), token).toBeNull();
    }
    // O caminho comum continua achando o que é dele; com a permissão do canal, o atalho chega ao anexo.
    expect(await caminhoDoToken(PERFIL_RH, raizes, 'storage/uploads/documents/bom.pdf')).toBe(
      join(pasta, 'storage/uploads/rh/documents/bom.pdf'),
    );
    expect(
      await caminhoDoToken(PERFIL_RH, raizes, 'storage/uploads/documents/atalho.pdf', {
        permitirDenuncias: true,
      }),
    ).toBe(join(pasta, 'storage/uploads/rh/complaints/anexo.pdf'));
  });
});

describe('perfis: o MIME real decide (NC53, NC56)', () => {
  const recebido = (relativo: string, nome: string) => {
    const temporario = join(pasta, relativo);
    return { nome, tipoDoNavegador: 'image/png', temporario, bytes: readFileSync(temporario).length };
  };

  it('RH: PNG falso (texto) recusado pelo conteúdo; extensão fora da lista; acima de 5 MB', async () => {
    gravar('validar/falso.png', 'isto não é uma imagem');
    expect((await PERFIL_RH.validar(recebido('validar/falso.png', 'foto.png'))).erros).toEqual([
      'Tipo de arquivo não permitido: text/plain',
    ]);
    gravar('validar/script.php', PDF);
    expect((await PERFIL_RH.validar(recebido('validar/script.php', 'script.php'))).erros[0]).toBe(
      'Extensão de arquivo não permitida: .php',
    );
    const grande = { ...recebido('validar/script.php', 'grande.pdf'), bytes: 5_242_881 };
    expect((await PERFIL_RH.validar(grande)).erros[0]).toBe(
      'Arquivo excede o tamanho máximo permitido (5MB).',
    );
    gravar('validar/bom.pdf', PDF);
    expect(await PERFIL_RH.validar(recebido('validar/bom.pdf', 'bom.pdf'))).toEqual({
      erros: [],
      mime: 'application/pdf',
      extensao: 'pdf',
    });
  });

  it('chat: vazio e extensão que não bate com o conteúdo', async () => {
    gravar('validar/vazio.txt', '');
    expect((await PERFIL_CHAT.validar(recebido('validar/vazio.txt', 'vazio.txt'))).erros).toEqual([
      'Arquivo vazio.',
    ]);
    expect((await PERFIL_CHAT.validar(recebido('validar/bom.pdf', 'bom.jpg'))).erros).toEqual([
      'A extensão do arquivo não corresponde ao seu conteúdo.',
    ]);
  });
});

describe('download por tipo (NC55, XN18)', () => {
  const baixar = (s: Sessao | null, consulta: string) =>
    amb.app.inject({ method: 'GET', url: `${API}/rh/arquivo?${consulta}`, ...(s ? comSessao(s) : {}) });

  it('sem sessão 401; sem nenhuma permissão dos tipos 403 antes do handler', async () => {
    expect((await baixar(null, 'tipo=documento&id=1')).statusCode).toBe(401);
    expect((await baixar(nenhuma, 'tipo=documento&id=1')).statusCode).toBe(403);
  });

  it('com a permissão de documentos e sem a de certificados: certificado → 403 "Sem permissão."', async () => {
    gravar('storage/uploads/rh/certificates/cert.pdf');
    LINHAS.set(20, { token: 'storage/uploads/certificates/cert.pdf', nome: 'Certificado.pdf' });
    const r = await baixar(soDocumentos, 'tipo=certificado&id=20');
    expect(r.statusCode).toBe(403);
    expect(r.body).toBe('Sem permissão.');
  });

  it('documento: 200 inline, MIME real, nosniff, CSP sandbox e a auditoria antes do envio', async () => {
    gravar('storage/uploads/rh/documents/ficha.pdf');
    LINHAS.set(10, { token: 'storage/uploads/documents/ficha.pdf', nome: 'Ficha de admissão' });
    const r = await baixar(soDocumentos, 'tipo=documento&id=10');
    expect(r.statusCode).toBe(200);
    expect(r.headers['content-type']).toBe('application/pdf');
    expect(r.headers['content-disposition']).toBe(
      `inline; filename="Ficha de admissao.pdf"; filename*=UTF-8''Ficha%20de%20admiss%C3%A3o.pdf`,
    );
    expect(r.headers['x-content-type-options']).toBe('nosniff');
    expect(r.headers['content-security-policy']).toBe("default-src 'none'; sandbox");
    expect(r.rawPayload.equals(PDF)).toBe(true);
    const aud = (await amb.deps.banco.db.execute(
      sql`SELECT module, entity, entity_id, details FROM audit_log a JOIN users u ON u.id = a.user_id
           WHERE u.username = ${`${PREFIXO}doc`} AND a.action = 'download' ORDER BY a.id DESC LIMIT 1`,
    )) as unknown as [Record<string, unknown>[]];
    expect(aud[0][0]).toEqual({ module: 'rh', entity: 'documento', entity_id: '10', details: null });
  });

  it('400 e 404 com os textos do PHP; token com ".." ou da pasta de denúncias → "Arquivo não disponível."', async () => {
    const casos: [string, number, string][] = [
      ['tipo=&id=10', 400, 'Requisição inválida.'],
      ['tipo=documento&id=0', 400, 'Requisição inválida.'],
      ['tipo=outro&id=10', 400, 'Tipo inválido.'],
      ['tipo=documento&id=999', 404, 'Arquivo não encontrado.'],
    ];
    LINHAS.set(11, { token: null, nome: null });
    casos.push(['tipo=documento&id=11', 404, 'Arquivo não encontrado.']);
    LINHAS.set(12, { token: 'storage/uploads/documents/sumiu.pdf', nome: null });
    casos.push(['tipo=documento&id=12', 404, 'Arquivo não disponível.']);
    LINHAS.set(13, { token: 'storage/uploads/documents/../../../../segredo.pdf', nome: null });
    casos.push(['tipo=documento&id=13', 404, 'Arquivo não disponível.']);
    gravar('storage/uploads/rh/complaints/anexo.pdf');
    LINHAS.set(14, { token: 'storage/uploads/complaints/anexo.pdf', nome: null });
    casos.push(['tipo=documento&id=14', 404, 'Arquivo não disponível.']);
    for (const [consulta, status, texto] of casos) {
      const r = await baixar(soDocumentos, consulta);
      expect([r.statusCode, r.body], consulta).toEqual([status, texto]);
    }
  });
});

describe('envio pelo perfil do RH (NC53, teto por rota)', () => {
  const enviar = (s: Sessao, corpo: Buffer, tipo: string, extra: Record<string, string> = {}) =>
    amb.app.inject({
      method: 'POST',
      url: `${API}/rh/enviar`,
      payload: corpo,
      ...comSessao(s, { 'content-type': tipo, ...extra }),
    });

  it('grava com nome sorteado, sem temporário sobrando, e devolve o token no formato do PHP', async () => {
    const m = multipartDe({ nome: 'Ficha.pdf', conteudo: PDF });
    const r = await enviar(soDocumentos, m.corpo, m.tipo);
    expect(r.statusCode).toBe(200);
    const { token, mime } = r.json<{ token: string; mime: string }>();
    expect(mime).toBe('application/pdf');
    expect(token).toMatch(/^storage\/uploads\/documents\/[a-f0-9]{32}_\d+\.pdf$/);
    expect(await caminhoDoToken(PERFIL_RH, raizes, token)).not.toBeNull();
    expect(
      readdirSync(join(pasta, 'storage/uploads/rh/documents')).filter((n) => n.startsWith('.envio-')),
    ).toEqual([]);
  });

  it('conteúdo que não bate: 400 com o texto do PHP e nada gravado', async () => {
    const dir = join(pasta, 'storage/uploads/rh/documents');
    const antes = readdirSync(dir).length;
    const m = multipartDe({ nome: 'foto.png', conteudo: Buffer.from('texto puro'), tipo: 'image/png' });
    const r = await enviar(soDocumentos, m.corpo, m.tipo);
    expect(r.statusCode).toBe(400);
    expect(r.json().mensagem).toBe('Tipo de arquivo não permitido: text/plain');
    // O temporário sai no finally da rota, que roda depois de a resposta ir
    // embora: o inject() pode voltar antes do unlink (a intermitência vista
    // nas rodadas completas, maior com a máquina carregada). Espera-se o
    // temporário sumir, até 5 s.
    await expect.poll(() => readdirSync(dir).length, { timeout: 5000 }).toBe(antes);
  });

  it('Content-Length acima do teto do perfil: 413 antes de ler o corpo', async () => {
    const m = multipartDe({ nome: 'Ficha.pdf', conteudo: PDF });
    const r = await enviar(soDocumentos, m.corpo, m.tipo, {
      'content-length': String(PERFIL_RH.tetos.pedido + 1),
    });
    expect(r.statusCode).toBe(413);
  });

  it('arquivo acima do teto do arquivo: descartado pelo parser, sem temporário', async () => {
    const m = multipartDe({
      nome: 'grande.pdf',
      conteudo: Buffer.concat([PDF, Buffer.alloc(PERFIL_RH.tetos.arquivo)]),
    });
    const r = await enviar(soDocumentos, m.corpo, m.tipo);
    expect(r.statusCode).toBe(400);
    expect(r.json().mensagem).toBe('descartado');
    expect(
      readdirSync(join(pasta, 'storage/uploads/rh/documents')).filter((n) => n.startsWith('.envio-')),
    ).toEqual([]);
  });

  it('sem a permissão da rota: 403; sem CSRF: 403', async () => {
    const m = multipartDe({ nome: 'Ficha.pdf', conteudo: PDF });
    expect((await enviar(nenhuma, m.corpo, m.tipo)).statusCode).toBe(403);
    const semCsrf = await amb.app.inject({
      method: 'POST',
      url: `${API}/rh/enviar`,
      payload: m.corpo,
      cookies: comSessao(soDocumentos).cookies,
      headers: { 'content-type': m.tipo },
    });
    expect(semCsrf.statusCode).toBe(403);
  });
});
