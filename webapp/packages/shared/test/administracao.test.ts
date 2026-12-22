/**
 * Contratos de Conta e Administração (docs/porte-administracao.md §9):
 * padrões, limites e recusas, e as regras puras com os valores que o PHP dá.
 * O gabarito (gabaritos/administracao.php84.json) foi gerado chamando o PHP
 * 8.4 de verdade (gabaritos/administracao.php); o diferencial contra o PHP
 * rodando, com o banco, vem na etapa da API (§7.1).
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { Administracao as A, MENSAGENS_SENHA } from '../src';

interface Gabarito {
  uri: [string, string, string, string][];
  caixa: [string, string, string][];
  porta: [string, string, number][];
  email: [string, string, string][];
  modulos: [string, string, string, boolean, boolean, Record<string, unknown>][];
  geral: [string, string, string, string, Record<string, string>][];
  ficha: [string[], string[], string[] | null, string[] | null][];
}

const G = JSON.parse(
  readFileSync(new URL('./gabaritos/administracao.php84.json', import.meta.url), 'utf8'),
) as Gabarito;

/**
 * Substituto do MailConfig::isEmail para o corpus do gabarito (o validador
 * de verdade, com a expressão do filter_var, está em apps/api e é conferido
 * no diferencial do e-mail do núcleo).
 */
const ehEmail = (v: string) => /^[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)+$/.test(v);

describe('regras com os valores do PHP', () => {
  it.each(G.uri)('Totp::provisioningUri(%j, %j, %j)', (segredo, conta, emissor, esperado) => {
    expect(A.uriOtpauth(segredo, conta, emissor)).toBe(esperado);
  });

  it.each(G.caixa)('MailInbox::normalize(%j, %j)', (campo, cru, esperado) => {
    expect(A.normalizarCampoCaixa(campo as A.CampoCaixa, cru)).toBe(esperado);
  });

  it.each(G.porta)('MailInbox::defaultPort(%j, %j)', (protocolo, seguranca, esperado) => {
    expect(A.portaPadraoCaixa(protocolo, seguranca)).toBe(esperado);
  });

  it.each(G.email)('MailConfig::save, campo %j = %j', (campo, cru, esperado) => {
    expect(A.normalizarCampoEmail(campo as never, cru, 'atual@example.com', ehEmail)).toBe(esperado);
  });

  it.each(G.modulos)(
    'Módulos: rótulo %j, ícone %j, ordem %j',
    (rotulo, icone, ordem, ativo, noTopo, esperado) => {
      const entrada = A.EntradaModulo.parse({ slug: 'rh', rotulo, icone, ordem, ativo, noTopo });
      expect(A.normalizarModulo(entrada)).toEqual(esperado);
    },
  );

  it.each(G.geral)('Configurações: %j, %j, %j, %j', (nome, unidade, ativo, oculto, esperado) => {
    const entrada = A.GravacaoGeral.parse({
      nomeOrganizacao: nome,
      unidadePadrao: unidade,
      sinoAtivo: ativo,
      sinoOculto: oculto,
    });
    expect(A.normalizarGeral(entrada)).toEqual(esperado);
  });

  it.each(G.ficha)(
    'diff da ficha: antes %j, marcadas %j, mostradas %j',
    (antes, marcadas, mostradas, esperado) => {
      expect(A.desejadoDaFicha(antes, marcadas, mostradas ?? undefined)).toEqual(esperado);
    },
  );
});

describe('setUserGrants e o que mudou', () => {
  const catalogo = ['a.view', 'a.edit', 'b.view', 'b.edit'];

  it('grava só o que difere do herdado (N/Perms.php:370-414)', () => {
    expect(A.registrosDoUsuario(catalogo, ['a.view', 'b.view', 'x.y'], ['a.view', 'a.edit'])).toEqual([
      { chave: 'a.edit', permitido: false },
      { chave: 'b.view', permitido: true },
    ]);
  });

  it("módulo 'todos': herdado é o catálogo inteiro, desmarcar vira negação", () => {
    expect(A.registrosDoUsuario(catalogo, ['a.view', 'a.edit', 'b.view'], catalogo)).toEqual([
      { chave: 'b.edit', permitido: false },
    ]);
  });

  it('concedidas e revogadas na ordem do catálogo', () => {
    expect(A.mudancasDoModulo(catalogo, ['b.edit', 'a.view'], ['a.edit', 'a.view'])).toEqual({
      concedidas: ['a.edit'],
      revogadas: ['b.edit'],
    });
  });

  it('membros: só o que a tela mudou, sobre os membros de agora (XA12)', () => {
    // A tela mostrou 1 e 2; tirou o 2 e pôs o 3. Outra aba já tinha posto o 4.
    expect(A.diferencaDeMembros([1, 2, 4], [1, 3], [1, 2])).toEqual({ entrar: [3], sair: [2] });
    // Marcar quem já entrou por outra aba não insere de novo.
    expect(A.diferencaDeMembros([1, 3], [1, 3], [1])).toEqual({ entrar: [], sair: [] });
  });
});

describe('conta', () => {
  it('a troca de senha de administrador aponta o comando do servidor (DA2), com o mesmo texto nas duas telas', () => {
    expect(MENSAGENS_SENHA.administrador).toBe(A.MENSAGENS_ADMINISTRACAO.contaDeAdministrador);
    expect(MENSAGENS_SENHA.administrador).toContain('unificar-contas');
  });

  it('token: só o formato do bin2hex(random_bytes(32))', () => {
    expect(A.tokenRedefinicaoValido('a'.repeat(64))).toBe(true);
    expect(A.tokenRedefinicaoValido('A'.repeat(64))).toBe(false);
    expect(A.tokenRedefinicaoValido('a'.repeat(63))).toBe(false);
    expect(A.tokenRedefinicaoValido('a'.repeat(64) + '\n')).toBe(false);
  });

  it('link no formato antigo, a partir do APP_URL (XA2)', () => {
    expect(A.linkRedefinicao('https://portal.example.com/', 'ab')).toBe(
      'https://portal.example.com/index.php?m=auth&a=reset&token=ab',
    );
  });

  it('corpo do e-mail igual ao do PHP (C/auth.php:296-297)', () => {
    expect(A.corpoEmailRecuperacao('L')).toBe(
      '<p>Para redefinir sua senha, acesse: <a href="L">L</a></p><p>O link vale por 30 minutos.</p>',
    );
  });

  it('e-mails substitutos não recebem o link (XA3)', () => {
    expect(A.ehEmailSubstituto('12@sem-email.local')).toBe(true);
    expect(A.ehEmailSubstituto('x@MOODLE.local')).toBe(true);
    expect(A.ehEmailSubstituto('ana@example.com')).toBe(false);
    expect(A.ehEmailSubstituto('sem-email.local')).toBe(false);
  });

  it('código do 2FA: só dígitos, seis (N/Totp.php:21-27)', () => {
    expect(A.codigoDoisFatores(' 123 456 ')).toBe('123456');
    expect(A.codigoDoisFatores('12345')).toBeNull();
    expect(A.codigoDoisFatores('1234567')).toBeNull();
  });

  it('perfil: nome obrigatório e os tetos (XA5)', () => {
    expect(A.problemaNoPerfil('', '')).toBe(A.MENSAGENS_ADMINISTRACAO.informeONome);
    expect(A.problemaNoPerfil('é'.repeat(150), '9'.repeat(40))).toBeNull();
    expect(A.problemaNoPerfil('é'.repeat(151), '')).toBe(A.MENSAGENS_ADMINISTRACAO.nomeLongo);
    expect(A.problemaNoPerfil('Ana', '9'.repeat(41))).toBe(A.MENSAGENS_ADMINISTRACAO.telefoneLongo);
    expect(A.limparPerfil({ nome: '\u00a0Ana\t', telefone: ' 1 ' })).toEqual({
      nome: '\u00a0Ana',
      telefone: '1',
    });
  });

  it('a resposta da recuperação é sempre a mesma', () => {
    expect(A.RespostaRecuperacao.safeParse({ mensagem: 'outra' }).success).toBe(false);
    expect(
      A.RespostaRecuperacao.parse({
        mensagem: 'Se o e-mail existir, enviaremos as instruções de redefinição.',
      }),
    ).toBeTruthy();
  });
});

describe('usuários', () => {
  const base = { nome: 'Ana', usuario: 'ana', email: 'ana@example.com' };
  const ctx = { novo: false, propriaConta: false, eraAdmin: false, ehEmail };

  it('recusas antes da duplicidade, na ordem do PHP (C/admin.php:676-694)', () => {
    expect(A.problemaAntesDaDuplicidade({ ...base, nome: '' })).toBe(
      A.MENSAGENS_ADMINISTRACAO.preenchaUsuario,
    );
    expect(A.problemaAntesDaDuplicidade({ ...base, usuario: 'a:b', email: 'c:d' })).toBe(
      A.MENSAGENS_ADMINISTRACAO.usuarioComDoisPontos,
    );
    expect(A.problemaAntesDaDuplicidade({ ...base, email: 'c:d@example.com' })).toBe(
      A.MENSAGENS_ADMINISTRACAO.emailComDoisPontos,
    );
    expect(A.problemaAntesDaDuplicidade(base)).toBeNull();
  });

  it('recusas depois da duplicidade (PHP e XA10)', () => {
    const d = { ...base, senha: '', ativo: true, admin: false };
    expect(A.problemaDepoisDaDuplicidade(d, { ...ctx, novo: true })).toBe(
      A.MENSAGENS_ADMINISTRACAO.definaSenhaInicial,
    );
    expect(A.problemaDepoisDaDuplicidade({ ...d, email: 'nao-e-email' }, ctx)).toBe(
      A.MENSAGENS_ADMINISTRACAO.emailInvalido,
    );
    expect(A.problemaDepoisDaDuplicidade({ ...d, senha: '1234567' }, ctx)).toBe(
      'A nova senha deve ter pelo menos 8 caracteres.',
    );
    expect(A.problemaDepoisDaDuplicidade({ ...d, senha: 'çãoéà12' }, ctx)).toBeNull();
    expect(A.problemaDepoisDaDuplicidade({ ...d, ativo: false }, { ...ctx, propriaConta: true })).toBe(
      A.MENSAGENS_ADMINISTRACAO.naoDesativarPropria,
    );
    expect(A.problemaDepoisDaDuplicidade(d, { ...ctx, propriaConta: true, eraAdmin: true })).toBe(
      A.MENSAGENS_ADMINISTRACAO.naoRebaixarPropria,
    );
    expect(A.problemaDepoisDaDuplicidade({ ...d, usuario: 'u'.repeat(101) }, ctx)).toBe(
      A.MENSAGENS_ADMINISTRACAO.usuarioLongo,
    );
  });

  it('auditoria da edição só com nomes de campo e ids (XA11)', () => {
    const antes = {
      name: 'Ana',
      username: 'ana',
      email: 'a@example.com',
      is_admin: 0,
      active: 1,
      force_password_change: 0,
    };
    const depois = { ...antes, name: 'Ana B', is_admin: 1 };
    const detalhes = A.detalhesDaEdicao(antes, depois, true, { entrou: [3], saiu: [] });
    expect(detalhes).toEqual({
      campos: ['name', 'is_admin'],
      senha_redefinida: true,
      admin: { de: 0, para: 1 },
      grupos: { entrou: [3], saiu: [] },
    });
    expect(JSON.stringify(detalhes)).not.toContain('Ana');
  });

  it('filtro: página a partir de 1, busca com teto', () => {
    expect(A.FiltroUsuarios.parse({})).toEqual({ busca: '', pagina: 1 });
    expect(A.FiltroUsuarios.parse({ pagina: '3' }).pagina).toBe(3);
    expect(A.FiltroUsuarios.safeParse({ pagina: '0' }).success).toBe(false);
    expect(A.FiltroUsuarios.safeParse({ busca: 'x'.repeat(191) }).success).toBe(false);
  });
});

describe('painéis, checkup, backup e migrações', () => {
  const abas = [
    { chave: 'setores', rotulo: 'Setores', icone: 'bi-x', perm: 'sectors.view', escondida: false },
    {
      chave: 'cat',
      rotulo: 'Categorias',
      icone: 'bi-x',
      perm: ['categories.view', 'categories.edit'],
      escondida: false,
    },
    { chave: 'livre', rotulo: 'Livre', icone: 'bi-x', perm: null, escondida: true },
  ];

  it('abas alcançáveis (AdminPanel::tabsFor)', () => {
    expect(A.abasAlcancaveis(abas, true, () => false)).toHaveLength(3);
    // Sem `perm`, só o admin global: (array) null é lista vazia no PHP.
    expect(A.abasAlcancaveis(abas, false, (c) => c === 'categories.edit').map((a) => a.chave)).toEqual([
      'cat',
    ]);
  });

  it('resumo do checkup com os textos do PHP (C/admin.php:1597-1614)', () => {
    expect(A.resumoDoCheckup([{ nivel: 'ok' }, { nivel: 'info' }]).titulo).toBe('Tudo certo');
    expect(A.resumoDoCheckup([{ nivel: 'aviso' }, { nivel: 'aviso' }]).titulo).toBe(
      'Nada impede o funcionamento, mas há 2 recomendação(ões)',
    );
    const r = A.resumoDoCheckup([{ nivel: 'erro' }, { nivel: 'aviso' }, { nivel: 'ok' }]);
    expect(r.titulo).toBe('1 item(ns) precisam de atenção');
    expect(r.contagem).toEqual({ ok: 1, aviso: 1, erro: 1, info: 0 });
  });

  it('idade do backup', () => {
    expect(A.nivelDoBackup(null)).toBe('erro');
    expect(A.nivelDoBackup(26)).toBe('ok');
    expect(A.nivelDoBackup(26.5)).toBe('aviso');
    expect(A.nivelDoBackup(51)).toBe('erro');
  });

  it('estado do backup: só números, datas e ids', () => {
    expect(
      A.EstadoBackup.parse({
        backup: {
          fim: '2026-12-22 03:10:00',
          snapshot: 'ab12cd34',
          bytesBanco: 10,
          arquivos: 2,
          bytesAdicionados: 1,
        },
      }).backup?.snapshot,
    ).toBe('ab12cd34');
    expect(A.EstadoBackup.safeParse({ backup: { fim: 'ontem', snapshot: 'x' } }).success).toBe(false);
  });

  it('migrações: tolerados, nota e trecho (N/Migrations.php)', () => {
    expect(A.erroToleradoNaMigracao(1060, '')).toBe(true);
    expect(A.erroToleradoNaMigracao(1005, "errno: 121 'Duplicate key'")).toBe(true);
    expect(A.erroToleradoNaMigracao(1005, 'errno: 150')).toBe(false);
    expect(A.erroToleradoNaMigracao(1064, '')).toBe(false);
    expect(A.notaDaMigracao(3, 1)).toBe('3 statements; 1 pulados');
    expect(A.trechoDoComando('ALTER  TABLE\n\tx\u00a0ADD ' + 'é'.repeat(100))).toBe(
      'ALTER TABLE x\u00a0ADD ' + 'é'.repeat(72),
    );
    expect(['010_b.sql', '002_a.sql', '010_a.sql', '9_x.sql'].sort(A.ordemNatural)).toEqual([
      '002_a.sql',
      '9_x.sql',
      '010_a.sql',
      '010_b.sql',
    ]);
  });

  it('limpeza: só alvos conhecidos, com o piso de cada um', () => {
    const r = A.normalizarLimpeza(
      A.GravacaoLimpeza.parse({ ligada: false, prazos: { audit: '3', inventado: '9' } }),
    );
    expect(r['cleanup.enabled']).toBe('0');
    expect(r).not.toHaveProperty('cleanup.inventado_days');
    expect(Number(r['cleanup.audit_days'])).toBeGreaterThanOrEqual(3);
  });

  it('caminho do teste: desconhecido vira smtp', () => {
    expect(A.caminhoDoTeste('queue')).toBe('queue');
    expect(A.caminhoDoTeste('sendmail')).toBe('smtp');
    expect(A.dicaDoTeste('LIMITE')).toContain('ferramenta de disparo');
    expect(A.dicaDoTeste(null)).toBe('');
  });

  it("rawurlencode do PHP codifica ! * ' ( ) e deixa o ~", () => {
    expect(A.rawurlencodePhp("a!b*c'd(e)f~g")).toBe('a%21b%2Ac%27d%28e%29f~g');
  });
});
