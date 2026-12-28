/**
 * Raízes e tokens (docs/porte-nucleo.md §3.3, NC54, NC59). O que o banco
 * guarda é um TOKEN, não um caminho: cada perfil o lê a partir da sua pasta,
 * como o PHP do módulo lê — e o formato continua o do PHP (virada.md DV36:
 * os arquivos e as linhas gravados antes do D são lidos sem conversão, e o
 * R2 até D+1 restaura o retrato, então nada aqui depende de um retorno).
 *
 * | Perfil      | Raiz física                                 | Token                          |
 * | ----------- | ------------------------------------------- | ------------------------------ |
 * | Documentos  | UPLOADS_DIR/documentos/hospital_<unidade>   | só o nome                      |
 * | RH público  | UPLOADS_DIR/rh/<sub>                        | uploads/<sub>/<nome>           |
 * | RH privado  | STORAGE_DIR/uploads/rh/<sub>                | storage/uploads/<sub>/<nome>   |
 * | Chat        | UPLOADS_DIR/chat/<sub>                      | uploads/chat/<sub>/<nome>      |
 * | Manutenção  | STORAGE_DIR/uploads/manutencao/<sub> (novos) | <sub>/<nome>                  |
 * |             | UPLOADS_DIR/manutencao/<sub> (antigos)      | <sub>/<nome>                   |
 *
 * Manutenção (docs/porte-manutencao.md DM4, XM4): a foto da OS pode mostrar
 * um paciente; o arquivo novo vai para a raiz PRIVADA, com o MESMO token do
 * PHP, e a leitura procura primeiro na privada e depois na pública (as fotos
 * gravadas pelo PHP). Sem raiz privada configurada, não há destino (a OS é
 * gravada sem a foto, como o uploadFile do PHP que devolve nulo): nunca a
 * pasta pública.
 *
 * Toda leitura recusa "..", NUL, barra invertida e caminho absoluto, e exige
 * que o caminho real (realpath) seja um arquivo comum DENTRO da raiz do
 * perfil — um link para fora é recusado. A subpasta `complaints/` do RH (o
 * anexo do canal de denúncias) nunca é lida nem enumerada aqui: só a rota da
 * comissão (etapa 6) a pede, explicitamente.
 */
import { lstat, realpath } from 'node:fs/promises';
import { join, relative, sep } from 'node:path';
import type { Config } from '../../config';
import type { PerfilArquivo } from './perfis';

export interface RaizesDeArquivo {
  /** UPLOADS_PATH do PHP (a raiz pública). */
  uploads: string | null;
  /** STORAGE_PATH do PHP (a raiz privada é <storage>/uploads). */
  storage: string | null;
}

export function raizesDaConfig(config: Pick<Config, 'UPLOADS_DIR' | 'STORAGE_DIR'>): RaizesDeArquivo {
  return { uploads: config.UPLOADS_DIR || null, storage: config.STORAGE_DIR || null };
}

/** Subpastas públicas do RH (Upload.php:72): o resto é privado. */
export const SUBPASTAS_PUBLICAS_RH = ['employees', 'photos', 'announcements', 'rewards'] as const;
/** A pasta do anexo do canal de denúncias (Upload.php:46-48): fora de toda leitura comum. */
export const SUBPASTA_DENUNCIAS = 'complaints';

export interface DestinoDoEnvio {
  pasta: string;
  /** O token a gravar no banco para um nome no disco. */
  token(nome: string): string;
}

/**
 * Para onde vai um arquivo novo do perfil e como fica o token (NC53–NC58).
 * `sub` é a subpasta pedida pelo módulo (o RH e o chat a saneiam como o PHP);
 * `unidade` é a da sessão (Documentos). null = sem pasta configurada ou
 * subpasta recusada (a manutenção devolve nulo).
 */
export function destinoDoEnvio(
  perfil: PerfilArquivo,
  raizes: RaizesDeArquivo,
  opcoes: { sub?: string; unidade?: number } = {},
): DestinoDoEnvio | null {
  const { uploads, storage } = raizes;
  switch (perfil.nome) {
    case 'documentos': {
      if (!uploads) return null;
      return {
        pasta: join(uploads, 'documentos', `hospital_${Math.trunc(opcoes.unidade ?? 0)}`),
        token: (nome) => nome,
      };
    }
    case 'rh': {
      const sub = (opcoes.sub ?? 'documents').replace(/[^a-z0-9_-]/gi, '') || 'documents';
      const publica = (SUBPASTAS_PUBLICAS_RH as readonly string[]).includes(sub);
      if (publica) {
        if (!uploads) return null;
        return { pasta: join(uploads, 'rh', sub), token: (nome) => `uploads/${sub}/${nome}` };
      }
      if (!storage) return null;
      return {
        pasta: join(storage, 'uploads', 'rh', sub),
        token: (nome) => `storage/uploads/${sub}/${nome}`,
      };
    }
    case 'chat': {
      if (!uploads) return null;
      const sub = (opcoes.sub ?? 'attachments').replace(/[^a-z0-9_-]/g, '') || 'attachments';
      return { pasta: join(uploads, 'chat', sub), token: (nome) => `uploads/chat/${sub}/${nome}` };
    }
    case 'manutencao': {
      if (!storage) return null;
      const sub = opcoes.sub ?? '';
      if (sub !== '' && !/^[a-z0-9_-]+$/i.test(sub)) return null;
      const raiz = join(storage, 'uploads', 'manutencao');
      const pasta = sub === '' ? raiz : join(raiz, sub);
      return { pasta, token: (nome) => (sub === '' ? nome : `${sub}/${nome}`) };
    }
  }
}

/** O token tem algo que nenhuma leitura aceita? ("..", NUL, barra invertida, absoluto, esquema). */
export function tokenRecusado(token: string): boolean {
  return (
    token === '' ||
    token.includes('..') ||
    token.includes('\0') ||
    token.includes('\\') ||
    token.startsWith('/') ||
    /^[A-Za-z][A-Za-z0-9+.-]*:/.test(token)
  );
}

/** O caminho real do arquivo, se for um arquivo comum dentro da raiz; senão null. */
async function dentroDaRaiz(raiz: string, relativo: string): Promise<string | null> {
  try {
    const base = await realpath(raiz);
    const real = await realpath(join(base, relativo));
    if (!real.startsWith(base + sep)) return null;
    return (await lstat(real)).isFile() ? real : null;
  } catch {
    return null;
  }
}

/** A primeira pasta do caminho real abaixo da raiz real ('complaints', 'documents'...). */
async function primeiroSegmento(raiz: string, real: string): Promise<string> {
  return relative(await realpath(raiz), real).split(sep)[0] ?? '';
}

/**
 * O arquivo de um token gravado, como o PHP do perfil o acharia (NC54 para o
 * RH: storage/uploads/... procura na raiz privada e depois na pública —
 * arquivos antigos —, uploads/... e sem prefixo só na pública). null =
 * recusado ou não existe.
 */
export async function caminhoDoToken(
  perfil: PerfilArquivo,
  raizes: RaizesDeArquivo,
  token: string,
  opcoes: { unidade?: number; permitirDenuncias?: boolean } = {},
): Promise<string | null> {
  if (tokenRecusado(token)) return null;
  const { uploads, storage } = raizes;
  switch (perfil.nome) {
    case 'documentos': {
      // basename(file_path): um nome simples, sem começar por ponto (nenhum temporário de envio sai daqui).
      const nome = token.slice(token.lastIndexOf('/') + 1);
      if (!uploads || !/^[A-Za-z0-9_][A-Za-z0-9_.-]*$/.test(nome)) return null;
      return dentroDaRaiz(
        join(uploads, 'documentos'),
        join(`hospital_${Math.trunc(opcoes.unidade ?? 0)}`, nome),
      );
    }
    case 'rh': {
      let resto = token;
      let raizesRh: (string | null)[] = [uploads ? join(uploads, 'rh') : null];
      if (resto.startsWith('storage/uploads/')) {
        resto = resto.slice('storage/uploads/'.length);
        raizesRh = [storage ? join(storage, 'uploads', 'rh') : null, uploads ? join(uploads, 'rh') : null];
      } else if (resto.startsWith('uploads/')) {
        resto = resto.slice('uploads/'.length);
      }
      resto = resto.replace(/^\/+/, '');
      if (resto === '') return null;
      // O RH grava <sub saneada>/<nome>: segmento "." ou vazio é token fora do formato (seg1-03).
      if (resto.split('/').some((s) => s === '' || s === '.')) return null;
      if (!opcoes.permitirDenuncias && resto.split('/')[0] === SUBPASTA_DENUNCIAS) return null;
      for (const raiz of raizesRh) {
        if (!raiz) continue;
        const achado = await dentroDaRaiz(raiz, resto);
        if (!achado) continue;
        // A guarda vale sobre o caminho resolvido: um link simbólico dentro da raiz não leva ao canal.
        if (!opcoes.permitirDenuncias && (await primeiroSegmento(raiz, achado)) === SUBPASTA_DENUNCIAS)
          return null;
        return achado;
      }
      return null;
    }
    case 'chat': {
      if (!uploads || !token.startsWith('uploads/chat/')) return null;
      return dentroDaRaiz(join(uploads, 'chat'), token.slice('uploads/chat/'.length));
    }
    case 'manutencao': {
      // Privada primeiro (as novas, DM4), depois a pública (as do PHP).
      for (const raiz of [
        storage ? join(storage, 'uploads', 'manutencao') : null,
        uploads ? join(uploads, 'manutencao') : null,
      ]) {
        if (!raiz) continue;
        const achado = await dentroDaRaiz(raiz, token);
        if (achado) return achado;
      }
      return null;
    }
  }
}
