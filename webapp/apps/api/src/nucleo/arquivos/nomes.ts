/**
 * Nome e extensão como o PHP os vê, e o nome no disco de cada perfil
 * (docs/porte-nucleo.md NC53–NC58): o arquivo gravado por um lado é achado
 * pelo outro, então o formato do nome é o do PHP.
 */
import { randomBytes, randomInt } from 'node:crypto';
import { agoraSaoPaulo } from '../datas';

/**
 * O $_FILES['...']['name'] do PHP: o PHP tira tudo até a última barra
 * ("/" ou "\") do nome que o navegador mandou (php_ap_basename, rfc1867.c).
 */
export function nomeComoOPhp(nome: string): string {
  const i = Math.max(nome.lastIndexOf('/'), nome.lastIndexOf('\\'));
  return i >= 0 ? nome.slice(i + 1) : nome;
}

/** basename() do PHP (separador "/"; barras do fim ignoradas). */
export function basenamePhp(caminho: string): string {
  const semBarraFinal = caminho.replace(/\/+$/, '');
  const i = semBarraFinal.lastIndexOf('/');
  return i >= 0 ? semBarraFinal.slice(i + 1) : semBarraFinal;
}

/**
 * strtolower(pathinfo($nome, PATHINFO_EXTENSION)): o trecho depois do último
 * ponto do nome base (sem ponto, ''); minúsculas só no ASCII (PHP 8.2+).
 */
export function extensaoComoOPhp(nome: string): string {
  const base = basenamePhp(nome);
  const i = base.lastIndexOf('.');
  if (i < 0) return '';
  return base.slice(i + 1).replace(/[A-Z]+/g, (m) => m.toLowerCase());
}

/**
 * Documentos — uniqid('doc_', true) + '.' + extensão: "doc_" + 8
 * hexadecimais dos segundos + 5 dos microssegundos + um dígito, ".", 8
 * dígitos (o lcg do PHP; aqui sorteados com crypto) — ex.:
 * doc_6b1b4481708519.70097697.pdf.
 */
export function nomeDosDocumentos(extensao: string, agoraMs = Date.now()): string {
  const seg = Math.floor(agoraMs / 1000);
  const usec = (agoraMs % 1000) * 1000 + randomInt(1000);
  const hex = `${seg.toString(16).padStart(8, '0')}${usec.toString(16).padStart(5, '0')}`;
  const lcg = `${randomInt(10)}.${String(randomInt(100_000_000)).padStart(8, '0')}`;
  return `doc_${hex}${lcg}.${extensao}`;
}

/** RH — bin2hex(random_bytes(16)) . '_' . time() . '.' . $ext (Upload.php:164). */
export function nomeDoRh(extensao: string, agoraMs = Date.now()): string {
  return `${randomBytes(16).toString('hex')}_${Math.floor(agoraMs / 1000)}.${extensao}`;
}

/** Chat — bin2hex(random_bytes(16)) . '.' . $ext (chat Upload.php:59). */
export function nomeDoChat(extensao: string): string {
  return `${randomBytes(16).toString('hex')}.${extensao}`;
}

/** Manutenção — date('Ymd_His') . '_' . bin2hex(random_bytes(6)) . '.' . $ext (config.php:369). */
export function nomeDaManutencao(extensao: string, agora = new Date()): string {
  const d = agoraSaoPaulo(agora).replace(/[-:]/g, '').replace(' ', '_');
  return `${d}_${randomBytes(6).toString('hex')}.${extensao}`;
}
