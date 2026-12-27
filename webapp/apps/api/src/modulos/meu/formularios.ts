/**
 * Formulários de solicitação (formularios.php, formulario.php e lib.php;
 * docs/porte-meu-espaco.md MS71–MS84). Só o dono edita; os outros veem os
 * ativos de donos ativos.
 *
 * Trava das perguntas (XMS6): salvar, excluir e enviar travam a linha do
 * formulário (FOR UPDATE) e contam os pedidos DENTRO da transação. Um envio
 * que chega enquanto alguém edita espera o salvar terminar (e confere as
 * respostas contra as perguntas já gravadas); um salvar depois de um envio
 * vê o pedido e não apaga as perguntas que ele responde.
 */
import { sql } from 'drizzle-orm';
import type { Db } from '@unificar/db';
import { Meu } from '@unificar/shared';
import {
  RecusaMeu,
  avisar,
  comoDb,
  cortar,
  idInserido,
  invalido,
  linhas,
  linkMeu,
  naoEncontrado,
  type Eu,
} from './comum';

const M = Meu.MENSAGENS_MEU;
const N = Meu.NOVAS_MENSAGENS_MEU;
const L = Meu.LIMITES_MEU;

interface LinhaFormulario {
  id: number;
  user_id: number;
  titulo: string;
  descricao: string | null;
  ativo: number;
  dono_nome: string;
  dono_ativo: number;
}

interface LinhaCampo {
  id: number;
  rotulo: string;
  tipo: Meu.TipoCampoMeu;
  opcoes: string | null;
  obrigatorio: number;
  ajuda: string | null;
  ordem: number;
}

function opcoesDe(json: string | null): string[] {
  if (json === null || json === '') return [];
  try {
    const v: unknown = JSON.parse(json);
    return Array.isArray(v) ? v.map((x) => String(x)) : [];
  } catch {
    return [];
  }
}

function campoDaLinha(c: LinhaCampo): Meu.CampoResposta {
  return {
    id: Number(c.id),
    rotulo: c.rotulo,
    tipo: c.tipo,
    opcoes: opcoesDe(c.opcoes),
    obrigatorio: Number(c.obrigatorio) === 1,
    ajuda: c.ajuda,
    ordem: Number(c.ordem),
  };
}

async function camposDe(t: Db, id: number): Promise<LinhaCampo[]> {
  return linhas<LinhaCampo>(
    await t.execute(sql`
      SELECT id, rotulo, tipo, opcoes, obrigatorio, ajuda, ordem FROM meu_formulario_campos
       WHERE formulario_id = ${id} ORDER BY ordem, id`),
  );
}

async function usosDe(t: Db, id: number): Promise<number> {
  const [c] = linhas<{ c: number }>(
    await t.execute(sql`SELECT COUNT(*) AS c FROM meu_solicitacoes WHERE formulario_id = ${id}`),
  );
  return Number(c?.c ?? 0);
}

/** meu_formulario($id, $doDono): o cabeçalho com o nome e a situação do dono; travado quando pedido. */
async function cabecalho(
  t: Db,
  id: number,
  dono: number | null,
  travar: boolean,
): Promise<LinhaFormulario | null> {
  const doDono = dono === null ? sql.raw('') : sql` AND f.user_id = ${dono}`;
  const trava = sql.raw(travar ? ' FOR UPDATE' : '');
  const [f] = linhas<LinhaFormulario>(
    await t.execute(sql`
      SELECT f.id, f.user_id, f.titulo, f.descricao, f.ativo, u.name AS dono_nome, u.active AS dono_ativo
        FROM meu_formularios f JOIN users u ON u.id = f.user_id
       WHERE f.id = ${id}${doDono}${trava}`),
  );
  return f ?? null;
}

/** "Meus formulários" (ativos primeiro, título, usos) e "de outras pessoas" (MS72, MS73). */
export async function listar(db: Db, eu: Eu): Promise<Meu.ListaFormulariosResposta> {
  const meus = linhas<{ id: number; titulo: string; descricao: string | null; ativo: number; usos: number }>(
    await db.execute(sql`
      SELECT f.id, f.titulo, f.descricao, f.ativo,
             (SELECT COUNT(*) FROM meu_solicitacoes s WHERE s.formulario_id = f.id) AS usos
        FROM meu_formularios f WHERE f.user_id = ${eu.id} ORDER BY f.ativo DESC, f.titulo`),
  );
  const outros = linhas<{ id: number; titulo: string; descricao: string | null; dono: string }>(
    await db.execute(sql`
      SELECT f.id, f.titulo, f.descricao, u.name AS dono FROM meu_formularios f
        JOIN users u ON u.id = f.user_id
       WHERE f.ativo = 1 AND f.user_id <> ${eu.id} AND u.active = 1
       ORDER BY u.name, f.titulo LIMIT ${sql.raw(String(L.formulariosDeOutros))}`),
  );
  return {
    meus: meus.map((f) => ({
      id: Number(f.id),
      titulo: f.titulo,
      descricao: f.descricao,
      ativo: Number(f.ativo) === 1,
      donoNome: eu.nome,
      usos: Number(f.usos),
    })),
    deOutros: outros.map((f) => ({
      id: Number(f.id),
      titulo: f.titulo,
      descricao: f.descricao,
      ativo: true,
      donoNome: f.dono,
    })),
  };
}

/** O meu, para editar: perguntas e usos (MS76, MS77). */
export async function meu(db: Db, eu: number, id: number): Promise<Meu.FormularioResposta> {
  const f = await cabecalho(db, id, eu, false);
  if (!f) throw naoEncontrado(M.formularioNaoEncontrado);
  return {
    id: Number(f.id),
    titulo: f.titulo,
    descricao: f.descricao,
    ativo: Number(f.ativo) === 1,
    donoNome: f.dono_nome,
    usos: await usosDe(db, id),
    campos: (await camposDe(db, id)).map(campoDaLinha),
  };
}

/**
 * Salvar (formularios.php:28-71): título obrigatório; editar só o próprio;
 * cabeçalho e perguntas numa transação; perguntas travadas quando já houve
 * pedido (contado dentro da transação; XMS6). Devolve o id e se as
 * perguntas ficaram como estavam.
 */
export async function salvar(
  db: Db,
  eu: number,
  id: number | null,
  entrada: Meu.FormularioEntrada,
): Promise<{ id: number; congelado: boolean }> {
  const erro = Meu.conferirFormulario(entrada);
  if (erro) throw invalido(erro);
  const descricao = Meu.vazioPhp(entrada.descricao) ? null : entrada.descricao;
  if (Meu.bytesUtf8(entrada.descricao) > L.bytesTexto) throw invalido(N.textoLongoDemais);
  const titulo = cortar(entrada.titulo, L.caracteresTitulo);
  const campos = Meu.normalizarCampos(entrada.campos ?? []);
  const ativo = entrada.ativo ? 1 : 0;
  return db.transaction(async (tx) => {
    const t = comoDb(tx);
    let alvo: number;
    let congelado = false;
    if (id === null) {
      alvo = idInserido(
        await t.execute(sql`
          INSERT INTO meu_formularios (user_id, titulo, descricao, ativo) VALUES (${eu}, ${titulo}, ${descricao}, ${ativo})`),
      );
    } else {
      const f = await cabecalho(t, id, eu, true);
      if (!f) throw naoEncontrado(M.formularioNaoEncontrado);
      alvo = id;
      congelado = (await usosDe(t, id)) > 0;
      await t.execute(sql`
        UPDATE meu_formularios SET titulo = ${titulo}, descricao = ${descricao}, ativo = ${ativo}
         WHERE id = ${id} AND user_id = ${eu}`);
    }
    if (!congelado) {
      await t.execute(sql`DELETE FROM meu_formulario_campos WHERE formulario_id = ${alvo}`);
      for (const c of campos) {
        await t.execute(sql`
          INSERT INTO meu_formulario_campos (formulario_id, rotulo, tipo, opcoes, obrigatorio, ajuda, ordem)
          VALUES (${alvo}, ${c.rotulo}, ${c.tipo}, ${c.opcoes}, ${c.obrigatorio}, ${c.ajuda}, ${c.ordem})`);
      }
    }
    return { id: alvo, congelado };
  });
}

/** Excluir (formularios.php:73-85): travado pelos pedidos → 409 com o texto do PHP. */
export async function excluir(db: Db, eu: number, id: number): Promise<void> {
  await db.transaction(async (tx) => {
    const t = comoDb(tx);
    const f = await cabecalho(t, id, eu, true);
    if (!f) throw naoEncontrado(M.formularioNaoEncontrado);
    const usos = await usosDe(t, id);
    if (usos > 0) throw new RecusaMeu(409, 'congelado', M.formularioCongeladoExcluir(usos));
    await t.execute(sql`DELETE FROM meu_formularios WHERE id = ${id} AND user_id = ${eu}`);
  });
}

/**
 * Abrir o de outra pessoa (formulario.php:24-39): inativo → 404; dono
 * inativo → 404; o próprio → 409 "é seu" (o PHP levava à edição com o aviso).
 */
function conferirAberto(f: LinhaFormulario | null, eu: number): LinhaFormulario {
  if (!f || Number(f.ativo) !== 1) throw naoEncontrado(M.formularioDesativado);
  if (Number(f.dono_ativo) !== 1) throw naoEncontrado(M.donoInativo);
  if (Number(f.user_id) === eu) throw new RecusaMeu(409, 'formulario_seu', M.formularioEhSeu);
  return f;
}

export async function paraResponder(db: Db, eu: number, id: number): Promise<Meu.FormularioResposta> {
  const f = conferirAberto(await cabecalho(db, id, null, false), eu);
  return {
    id: Number(f.id),
    titulo: f.titulo,
    descricao: f.descricao,
    ativo: true,
    donoNome: f.dono_nome,
    usos: 0,
    campos: (await camposDe(db, id)).map(campoDaLinha),
  };
}

/**
 * Enviar (formulario.php:42-89): conferência de cada resposta, as
 * obrigatórias faltando ("Faltou responder: …") recusam tudo; pedido e
 * respostas numa transação com o formulário travado; aviso ao dono.
 */
export async function enviar(
  db: Db,
  eu: Eu,
  id: number,
  entrada: Meu.EnvioFormularioEntrada,
): Promise<{ id: number; mensagem: string }> {
  if (Meu.bytesUtf8(entrada.mensagem) > L.bytesTexto) throw invalido(N.textoLongoDemais);
  return db.transaction(async (tx) => {
    const t = comoDb(tx);
    const f = conferirAberto(await cabecalho(t, id, null, true), eu.id);
    const respostas: [number, Meu.RespostaConferidaMeu][] = [];
    const faltando: string[] = [];
    for (const c of await camposDe(t, id)) {
      const v = Meu.conferirRespostaMeu(
        { tipo: c.tipo, opcoes: c.opcoes },
        entrada.campo?.[String(c.id)] ?? null,
      );
      if (v === null) {
        if (Number(c.obrigatorio) === 1) faltando.push(c.rotulo);
        continue;
      }
      respostas.push([Number(c.id), v]);
    }
    if (faltando.length > 0) throw invalido(Meu.mensagemFaltouResponder(faltando));
    // A coluna da resposta é TEXT: uma múltipla escolha com milhares de
    // marcadas (repetidas, como no PHP) passava do teto e virava 500
    // (revisão 1, seg1-05; o PHP dava erro do banco, PDMS14). Recusa antes de gravar.
    if (respostas.some(([, [, texto]]) => Meu.bytesUtf8(texto) > L.bytesTexto))
      throw invalido(N.textoLongoDemais);
    const titulo = cortar(Meu.vazioPhp(entrada.titulo) ? f.titulo : entrada.titulo, L.caracteresTitulo);
    const mensagem = Meu.vazioPhp(entrada.mensagem) ? null : entrada.mensagem;
    const novo = idInserido(
      await t.execute(sql`
        INSERT INTO meu_solicitacoes (remetente_id, destinatario_id, formulario_id, titulo, mensagem)
        VALUES (${eu.id}, ${Number(f.user_id)}, ${id}, ${titulo}, ${mensagem})`),
    );
    for (const [campoId, [nota, texto]] of respostas) {
      await t.execute(sql`
        INSERT INTO meu_formulario_respostas (solicitacao_id, campo_id, nota, resposta)
        VALUES (${novo}, ${campoId}, ${nota}, ${texto})`);
    }
    await avisar(t, {
      para: Number(f.user_id),
      tipo: 'solicitacao',
      titulo: M.avisoFormularioPreenchido(eu.nome),
      mensagem: cortar(f.titulo, L.caracteresTituloNoAviso),
      link: linkMeu({ page: 'solicitacoes', ver: novo }),
    });
    return { id: novo, mensagem: M.enviadoPara(f.dono_nome) };
  });
}
