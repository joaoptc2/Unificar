/**
 * Contratos da Intranet: o que eles aceitam, recusam e completam. As regras
 * de negócio (título vazio, layout inválido) são do servidor; aqui só a
 * forma, os padrões e a leitura dos parâmetros como o PHP os lê.
 */
import { describe, expect, it } from 'vitest';
import {
  BYTES_MAX_MEDIUMTEXT,
  CARACTERES_MAX_CONTRATO_MEDIUMTEXT,
  ConsultaCopiaPublica,
  ConsultaPaginaDocumento,
  FiltroDocumentos,
  RestauracaoResposta,
  SalvarDocumentoEntrada,
  SalvarLayoutCampos,
} from '../src';

describe('SalvarDocumentoEntrada', () => {
  it('só o título é obrigatório; o resto tem o padrão do formulário vazio', () => {
    expect(SalvarDocumentoEntrada.parse({ titulo: 'Política' })).toEqual({
      titulo: 'Política',
      nota: '',
      conteudoHtml: '',
      layoutId: null,
      capaLayoutId: null,
      capaHtml: '',
      fonte: '',
      tamanho: '',
      status: '',
      publico: false,
    });
  });

  it('status é texto livre (o servidor decide: só "published" publica)', () => {
    expect(SalvarDocumentoEntrada.parse({ titulo: 'x', status: 'arquivado' }).status).toBe('arquivado');
  });

  it('deixa o limite da coluna para o servidor (fid-09) e só recusa o abuso', () => {
    // 16 MB + 1 só ASCII: o MariaDB conta bytes e o servidor recusa com a
    // mensagem própria (D10); o contrato não pode recusar antes, com o
    // genérico "Dados inválidos na requisição.".
    const naColuna = SalvarDocumentoEntrada.safeParse({
      titulo: 'x',
      conteudoHtml: 'a'.repeat(BYTES_MAX_MEDIUMTEXT + 1),
    });
    expect(naColuna.success).toBe(true);
    const abuso = SalvarDocumentoEntrada.safeParse({
      titulo: 'x',
      conteudoHtml: 'a'.repeat(CARACTERES_MAX_CONTRATO_MEDIUMTEXT + 1),
    });
    expect(abuso.success).toBe(false);
  });
});

describe('parâmetros lidos como o PHP', () => {
  it('v ausente, lixo ou negativo vira 0 (a versão atual), como (int) $_GET["v"]', () => {
    expect(ConsultaPaginaDocumento.parse({}).v).toBe(0);
    expect(ConsultaPaginaDocumento.parse({ v: 'abc' }).v).toBe(0);
    expect(ConsultaPaginaDocumento.parse({ v: '3' })).toEqual({ modo: 'ver', v: 3 });
    expect(ConsultaPaginaDocumento.parse({ v: '-2' }).v).toBe(-2);
  });

  it('status do filtro aceita qualquer texto (valor desconhecido lista todos)', () => {
    expect(FiltroDocumentos.parse({ status: 'xyz' })).toEqual({ q: '', status: 'xyz' });
  });

  it('token da cópia pública ausente vira vazio (o servidor responde "não disponível")', () => {
    expect(ConsultaCopiaPublica.parse({})).toEqual({ token: '' });
  });
});

describe('SalvarLayoutCampos', () => {
  it('campos repetíveis do multipart viram lista com um ou vários valores', () => {
    expect(SalvarLayoutCampos.parse({ fontes: 'Arial' }).fontes).toEqual(['Arial']);
    expect(SalvarLayoutCampos.parse({ fontes: ['Arial', 'Georgia'] }).fontes).toEqual(['Arial', 'Georgia']);
    expect(SalvarLayoutCampos.parse({}).tamanhosFonte).toEqual([]);
  });

  it('ausente continua ausente (o padrão do PHP difere de vazio)', () => {
    const c = SalvarLayoutCampos.parse({ margemSuperior: '' });
    expect(c.margemSuperior).toBe('');
    expect(c.margemDireita).toBeUndefined();
  });
});

describe('RestauracaoResposta', () => {
  it('versão inexistente: restaurado false, sem mensagem', () => {
    expect(RestauracaoResposta.parse({ restaurado: false, mensagem: null })).toEqual({
      restaurado: false,
      mensagem: null,
    });
    expect(RestauracaoResposta.safeParse({ restaurado: true, mensagem: 'x' }).success).toBe(false);
  });
});
