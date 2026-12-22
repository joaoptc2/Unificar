/**
 * Senhas guardadas no banco sem texto claro (NC29; N/MailSecret.php): o
 * MESMO formato e a MESMA chave do PHP, para que uma senha cifrada por um
 * lado seja lida pelo outro (diferencial: cifrar no PHP e decifrar no Node,
 * e o contrário).
 *
 *   v1:<base64(nonce de 12 bytes | tag de 16 | texto cifrado)>
 *   AES-256-GCM, chave = sha256("mail.secret|" + app.key) em bytes
 *
 * O APP_KEY do Node é o valor exato da app.key do config.php; vazio conta
 * como app.key AUSENTE ("sem-chave", o padrão do Config::get do PHP, que só
 * vale quando a chave não existe no config.php). Uma app.key presente e
 * vazia (ou null) faz o PHP usar sha256("mail.secret|"), que nenhum APP_KEY
 * reproduz (fid1-04): é config.php editado à mão — o install.php sempre gera
 * a chave — e o caminho é gerar uma, gravá-la nos dois e cadastrar de novo as
 * senhas. Em produção a fila recusa o APP_KEY vazio (tarefas/filaEmail.ts);
 * para um config.php sem app.key, APP_KEY=sem-chave é o equivalente exato.
 * Usada em mail.pass, mail.inbox.password e ia.chave.
 */
import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';
import { Nucleo } from '@unificar/shared';

const S = Nucleo.SEGREDO_EMAIL;

function chave(appKey: string): Buffer {
  return createHash('sha256')
    .update(`${S.rotuloDaChave}${appKey === '' ? S.chaveAusente : appKey}`, 'utf8')
    .digest();
}

/**
 * base64_decode($v, true) do PHP: espaços e quebras são pulados; caractere
 * fora do alfabeto, dado depois do '=', grupo final de 1 caractere ou
 * preenchimento errado → null.
 */
export function base64EstritoPhp(texto: string): Buffer | null {
  let dados = '';
  let preenchimento = 0;
  for (const c of texto) {
    if (c === '=') {
      preenchimento++;
      continue;
    }
    if (c === ' ' || c === '\t' || c === '\r' || c === '\n') continue;
    if (!/^[A-Za-z0-9+/]$/.test(c) || preenchimento > 0) return null;
    dados += c;
  }
  if (dados.length % 4 === 1) return null;
  if (preenchimento > 0 && (preenchimento > 2 || (dados.length + preenchimento) % 4 !== 0)) return null;
  return Buffer.from(dados, 'base64');
}

/** MailSecret::hide: '' fica ''; o resto vira v1:. */
export function cifrarSegredo(claro: string, appKey: string): string {
  if (claro === '') return '';
  const nonce = randomBytes(S.bytesNonce);
  const c = createCipheriv('aes-256-gcm', chave(appKey), nonce);
  const cifrado = Buffer.concat([c.update(claro, 'utf8'), c.final()]);
  return `${S.prefixoCifrado}${Buffer.concat([nonce, c.getAuthTag(), cifrado]).toString('base64')}`;
}

/**
 * MailSecret::reveal: vazio → vazio; p1: → o base64 decodificado; sem prefixo
 * → o próprio texto (gravado antes do formato); v1: com menos de 29 bytes,
 * base64 inválido, tag recusada ou chave errada → vazio.
 */
export function revelarSegredo(guardado: string, appKey: string): string {
  if (guardado === '') return '';
  if (guardado.startsWith(S.prefixoOfuscado)) {
    return base64EstritoPhp(guardado.slice(3))?.toString('utf8') ?? '';
  }
  if (!guardado.startsWith(S.prefixoCifrado)) return guardado;
  const bruto = base64EstritoPhp(guardado.slice(3));
  if (!bruto || bruto.length < S.bytesNonce + S.bytesTag + 1) return '';
  try {
    const d = createDecipheriv('aes-256-gcm', chave(appKey), bruto.subarray(0, S.bytesNonce));
    d.setAuthTag(bruto.subarray(S.bytesNonce, S.bytesNonce + S.bytesTag));
    return Buffer.concat([d.update(bruto.subarray(S.bytesNonce + S.bytesTag)), d.final()]).toString('utf8');
  } catch {
    return '';
  }
}

/** MailSecret::unreadable: v1: que não abre com esta chave ("senha ilegível" na tela). */
export function segredoIlegivel(guardado: string, appKey: string): boolean {
  return guardado.startsWith(S.prefixoCifrado) && revelarSegredo(guardado, appKey) === '';
}

/** MailSecret::appKeyIsDefault: a chave é vazia ou a do exemplo (cifrar protege pouco). */
export function chaveDeExemplo(appKey: string): boolean {
  return appKey === '' || appKey.includes(S.chaveDeExemplo);
}
