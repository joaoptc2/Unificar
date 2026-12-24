/**
 * Conta: recuperação de senha (AD1–AD7), perfil e "Meus acessos"
 * (AD8–AD10), segurança e 2FA (AD11–AD20) — docs/porte-administracao.md.
 */
import { z } from 'zod';
import { trimPhp } from '../login';
import { CampoTexto, LIMITES_CONTA, OrigemConta, rawurlencodePhp, tamanhoEmCaracteres } from './comum';
import { MENSAGENS_ADMINISTRACAO } from './mensagens';

// ── Recuperação de senha ────────────────────────────────────────────────

/** Validade do link (C/auth.php:293: DATE_ADD(NOW(), INTERVAL 30 MINUTE)). */
export const VALIDADE_REDEFINICAO_MIN = 30;

/** bin2hex(random_bytes(32)): 64 caracteres hexadecimais minúsculos (C/auth.php:291). */
export const TOKEN_REDEFINICAO = /^[0-9a-f]{64}$/;

/** O token tem o formato que o PHP gera? Fora dele, "Link inválido ou expirado." sem ir ao banco. */
export function tokenRedefinicaoValido(token: string): boolean {
  return TOKEN_REDEFINICAO.test(token);
}

/**
 * Limites da recuperação (XA1; novos): por IP, recusa visível (429); por
 * conta, silenciosa (a resposta não muda). Os padrões vêm do webapp.env
 * (RECUPERACAO_POR_IP, RECUPERACAO_POR_CONTA).
 */
export const LIMITES_RECUPERACAO = {
  porIp: 10,
  janelaIpMin: 15,
  porConta: 3,
  janelaContaMin: 60,
  /**
   * Envios NA HORA ao mesmo tempo num processo da API (com o PHP como
   * executor da fila, o e-mail de redefinição sai pelo envio do núcleo depois
   * da resposta; seg1-02 da correção das correções). O PHP manda dentro do
   * pedido, e o pool do PHP-FPM é o teto natural; no Node o teto é este.
   */
  enviosNaHora: 4,
} as const;

/**
 * Domínios dos e-mails substitutos (L5, emailSubstituto): conta sem e-mail
 * de verdade não recebe o link (XA3).
 */
export const DOMINIOS_EMAIL_SUBSTITUTO = ['sem-email.local', 'moodle.local'] as const;

export function ehEmailSubstituto(email: string): boolean {
  const dominio = email.slice(email.lastIndexOf('@') + 1).toLowerCase();
  return email.includes('@') && (DOMINIOS_EMAIL_SUBSTITUTO as readonly string[]).includes(dominio);
}

/**
 * Pedido de recuperação. O PHP não valida o formato (só procura a conta);
 * o servidor apara com o trim() do PHP e responde igual em todos os casos.
 */
export const PedidoRecuperacao = z.object({
  email: z.string().max(320),
});
export type PedidoRecuperacao = z.infer<typeof PedidoRecuperacao>;

/** A resposta é sempre a mesma (AD3). */
export const RespostaRecuperacao = z.object({
  mensagem: z.literal(MENSAGENS_ADMINISTRACAO.recuperacaoEnviada),
});
export type RespostaRecuperacao = z.infer<typeof RespostaRecuperacao>;

/**
 * Redefinição (AD6). O token vem do fragmento do endereço (#token=, XA2);
 * formato errado responde como token expirado, não como erro de validação.
 */
export const RedefinicaoSenha = z.object({
  token: z.string().max(128),
  nova: z.string().max(1024),
  confirmacao: z.string().max(1024),
});
export type RedefinicaoSenha = z.infer<typeof RedefinicaoSenha>;

/** Corpo do e-mail de recuperação (C/auth.php:296-297); o link já vem montado do APP_URL. */
export function corpoEmailRecuperacao(link: string): string {
  return (
    '<p>Para redefinir sua senha, acesse: <a href="' +
    link +
    '">' +
    link +
    '</a></p><p>O link vale por 30 minutos.</p>'
  );
}

/**
 * Link no formato antigo (XA2): o PHP o atende enquanto estiver no ar e o
 * tradutor leva ao /redefinir-senha#token=. Sem prazo de retorno ao PHP
 * (23/12/2026), depois da virada o link pode ir direto ao
 * /redefinir-senha#token=. `base` é o APP_URL sem a barra final.
 */
export function linkRedefinicao(base: string, token: string): string {
  return base.replace(/\/+$/, '') + '/index.php?m=auth&a=reset&token=' + token;
}

// ── Perfil ──────────────────────────────────────────────────────────────

/** Um módulo em "Meus acessos" (AD9): efetivas / total do catálogo. */
export const AcessoDoModulo = z.object({
  slug: z.string(),
  nome: z.string(),
  icone: z.string(),
  efetivas: z.number().int().nonnegative(),
  total: z.number().int().nonnegative(),
});
export type AcessoDoModulo = z.infer<typeof AcessoDoModulo>;

export const Perfil = z.object({
  nome: z.string(),
  email: z.string(),
  usuario: z.string(),
  telefone: z.string(),
  origem: OrigemConta,
  acessos: z.array(AcessoDoModulo),
  /** Em ordem alfabética (XA6). */
  grupos: z.array(z.string()),
  /**
   * O Node não grava esta conta (administrador com o gravador pela visão,
   * DA2/XA27): a tela avisa e deixa os campos só de leitura (web2-01), como
   * a "Senha e 2FA".
   */
  gravacaoBloqueada: z.boolean(),
});
export type Perfil = z.infer<typeof Perfil>;

export const GravacaoPerfil = z.object({
  nome: CampoTexto,
  telefone: CampoTexto.default(''),
});
export type GravacaoPerfil = z.input<typeof GravacaoPerfil>;

/**
 * Problema com o perfil, na ordem: nome vazio (C/auth.php:164), depois os
 * tetos (XA5). Recebe os valores já aparados.
 */
export function problemaNoPerfil(nome: string, telefone: string): string | null {
  if (nome === '') return MENSAGENS_ADMINISTRACAO.informeONome;
  if (tamanhoEmCaracteres(nome) > LIMITES_CONTA.nome) return MENSAGENS_ADMINISTRACAO.nomeLongo;
  if (tamanhoEmCaracteres(telefone) > LIMITES_CONTA.telefone) return MENSAGENS_ADMINISTRACAO.telefoneLongo;
  return null;
}

// ── Segurança e 2FA ─────────────────────────────────────────────────────

export const EstadoSeguranca = z.object({
  /** A conta tem senha local (password_hash não nulo). */
  senhaLocal: z.boolean(),
  origem: OrigemConta,
  trocaObrigatoria: z.boolean(),
  doisFatores: z.enum(['ativo', 'configurando', 'desligado']),
  /** Em produção, conta de administrador não é gravada pelo app (DA2, AD113). */
  gravacaoBloqueada: z.boolean(),
});
export type EstadoSeguranca = z.infer<typeof EstadoSeguranca>;

/** Segredo em configuração (AD16): a chave base32 e a URI para o QR desenhado na tela. */
export const ConfiguracaoDoisFatores = z.object({
  chave: z.string().regex(/^[A-Z2-7]+$/),
  uri: z.string().startsWith('otpauth://totp/'),
});
export type ConfiguracaoDoisFatores = z.infer<typeof ConfiguracaoDoisFatores>;

export const CodigoDoisFatores = z.object({
  codigo: z.string().max(32),
});
export type CodigoDoisFatores = z.infer<typeof CodigoDoisFatores>;

/** O código como o Totp::verify lê: só os dígitos, e precisa ter 6 (N/Totp.php:21-27). */
export function codigoDoisFatores(cru: string): string | null {
  const digitos = cru.replace(/\D/g, '');
  return digitos.length === 6 ? digitos : null;
}

/** 20 bytes em base32 (Totp::generateSecret, N/Totp.php:15-19). */
export const BYTES_SEGREDO_2FA = 20;

/** Segredo em configuração no Redis (XA8): 10 minutos. */
export const VALIDADE_CONFIGURACAO_2FA_S = 600;

/** Limite das tentativas de código na ativação e na desativação (XA8; novo). */
export const LIMITE_CODIGO_2FA = { tentativas: 5, janelaMin: 15 } as const;

/** Marca de auditoria da ativação com o QR local (C/auth.php:257; sql/consultas/2fa-qr-externo-producao.sql). */
export const DETALHES_2FA_ATIVADO = { qr: 'local' } as const;

/** Totp::provisioningUri (N/Totp.php:47-53), igual byte a byte. */
export function uriOtpauth(segredo: string, conta: string, emissor: string): string {
  return (
    'otpauth://totp/' +
    rawurlencodePhp(emissor + ':' + conta) +
    '?secret=' +
    segredo +
    '&issuer=' +
    rawurlencodePhp(emissor) +
    '&algorithm=SHA1&digits=6&period=30'
  );
}

/** Nome e telefone como o PHP lê do formulário (trim). */
export function limparPerfil(entrada: GravacaoPerfil): { nome: string; telefone: string } {
  return { nome: trimPhp(entrada.nome), telefone: trimPhp(entrada.telefone ?? '') };
}
