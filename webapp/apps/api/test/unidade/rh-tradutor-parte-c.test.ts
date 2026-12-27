/**
 * Endereços antigos da parte (c) do RH (docs/porte-rh-parte-c.md §3.5,
 * RHC8, XR205, XR216, XR225), conferidos na etapa Integrar pela cadeia
 * inteira (destinoDoLink → traduzirEnderecoAntigo → enderecosAntigosDoRh →
 * enderecosAntigosParteC): cada padrão da tabela da §3.5, cada link que o
 * PHP e o app gravam em notifications.link e cada Location dos redirecionamentos
 * do PHP desta parte vão para a tela equivalente do app; todo destino existe
 * nas rotas da web (rotasParteC.tsx); o protocolo e a chave do canal e o
 * token da candidatura nunca passam para o destino, nem com valores sorteados.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { MODULOS } from '../../src/modulos';
import { destinoDoLink, traduzirEnderecoAntigo } from '../../src/nucleo/tradutor';
import { escolher, sorteador } from '../apoio/nucleo';

const OPCOES = { basePath: '/app', modulos: MODULOS };
const DO_LINK = { ...OPCOES, appUrl: 'https://portal.exemplo.test' };
const t = (q: string) => traduzirEnderecoAntigo(q, OPCOES);

/** [consulta antiga, caminho esperado (null = nenhum destino), exato] */
type Caso = [string, string | null, boolean?];

describe('tabela da §3.5 (XR225)', () => {
  const casos: Caso[] = [
    // Aniversariantes (RHC1–RHC6)
    ['m=rh&page=birthdays', '/app/rh/aniversariantes', true],
    [
      'm=rh&page=birthdays&month=12&year=2026&department=3',
      '/app/rh/aniversariantes?mes=12&ano=2026&departamento=3',
      true,
    ],
    ['m=rh&page=birthdays&month=abc&year=-1', '/app/rh/aniversariantes', true],
    [
      'm=rh&page=birthdays&action=print&month=2&year=2028',
      '/app/rh/aniversariantes/cartaz?mes=2&ano=2028',
      true,
    ],
    // revisão 2 (fid2-06): o `pdf` do cartaz (o `!empty($_GET['pdf'])` do PHP) chega à tela
    [
      'm=rh&page=birthdays&action=print&month=2&year=2028&pdf=1',
      '/app/rh/aniversariantes/cartaz?mes=2&ano=2028&pdf=1',
      true,
    ],
    [
      'm=rh&page=birthdays&action=print&month=2&year=2028&pdf=sim',
      '/app/rh/aniversariantes/cartaz?mes=2&ano=2028&pdf=1',
      true,
    ],
    [
      'm=rh&page=birthdays&action=print&month=2&year=2028&pdf=0',
      '/app/rh/aniversariantes/cartaz?mes=2&ano=2028',
      true,
    ],
    ['m=rh&page=birthdays&month=2&pdf=1', '/app/rh/aniversariantes?mes=2', true],
    ['m=admin&a=module&slug=rh&tab=birthdays', '/app/admin/rh/aniversariantes', true],
    ['m=admin&a=module&slug=rh&tab=birthdays&action=save', '/app/admin/rh/aniversariantes', true],
    // Recrutamento
    ['m=rh&page=recruitment', '/app/rh/recrutamento', true],
    ['m=rh&page=recruitment&status=aberta', '/app/rh/recrutamento?situacao=aberta', true],
    ['m=rh&page=recruitment&status=fechada', '/app/rh/recrutamento?situacao=fechada', true],
    ['m=rh&page=recruitment&action=create', '/app/rh/recrutamento/nova', true],
    ['m=rh&page=recruitment&action=show&id=7', '/app/rh/recrutamento/7', true],
    ['m=rh&page=recruitment&action=edit&id=7', '/app/rh/recrutamento/7/editar', true],
    ['m=rh&page=recruitment&action=show', '/app/rh/recrutamento', false],
    // os gestos (POST no PHP) caem na lista, sem fingir que é a mesma tela
    ['m=rh&page=recruitment&action=move_candidate', '/app/rh/recrutamento', false],
    ['m=rh&page=recruitment&action=evaluate_candidate', '/app/rh/recrutamento', false],
    ['m=rh&page=recruitment&action=delete', '/app/rh/recrutamento', false],
    // Banco de talentos
    ['m=rh&page=talent_pool', '/app/rh/banco-de-talentos', true],
    [
      'm=rh&page=talent_pool&search=+enf+&area=Sa%C3%BAde&p=3',
      '/app/rh/banco-de-talentos?busca=enf&area=Sa%C3%BAde&pagina=3',
      true,
    ],
    ['m=rh&page=talent_pool&p=1', '/app/rh/banco-de-talentos', true],
    ['m=rh&page=talent_pool&action=show&id=4', '/app/rh/banco-de-talentos/4', true],
    ['m=rh&page=talent_pool&action=export', '/app/rh/banco-de-talentos', false],
    ['m=rh&page=talent_pool&action=remove', '/app/rh/banco-de-talentos', false],
    // Páginas públicas (sem login)
    ['m=rh&page=public_recruitment', '/app/publico/rh/vagas', true],
    ['m=rh&page=public_recruitment&action=apply&job_id=9', '/app/publico/rh/vagas/9', true],
    ['m=rh&page=public_recruitment&action=apply', '/app/publico/rh/vagas', false],
    ['m=rh&page=public_recruitment&action=submit', '/app/publico/rh/vagas', false],
    ['m=rh&page=public_recruitment&action=track', '/app/publico/rh/vagas/acompanhar', false],
    ['m=rh&page=privacy', '/app/publico/rh/privacidade', true],
    ['m=rh&page=privacy&action=delete_candidate', '/app/publico/rh/privacidade', true],
    // Onboarding
    ['m=rh&page=onboarding', '/app/rh/onboarding', true],
    ['m=rh&page=onboarding&action=show&id=2', '/app/rh/onboarding/modelos/2', true],
    ['m=rh&page=onboarding&action=create_template', '/app/rh/onboarding/modelos/novo', true],
    ['m=rh&page=onboarding&action=assign', '/app/rh/onboarding/atribuir', true],
    ['m=rh&page=onboarding&action=progress&employee_id=11', '/app/rh/onboarding/funcionarios/11', true],
    ['m=rh&page=onboarding&action=progress', '/app/rh/onboarding', false],
    ['m=rh&page=onboarding&action=toggle_item', '/app/rh/onboarding', false],
    // Comunicados
    ['m=rh&page=announcements', '/app/rh/comunicados', true],
    ['m=rh&page=announcements&action=create', '/app/rh/comunicados/novo', true],
    ['m=rh&page=announcements&action=edit&id=5', '/app/rh/comunicados/5/editar', true],
    ['m=rh&page=announcements&action=read&id=5', '/app/rh/comunicados/5', true],
    ['m=rh&page=announcements&action=publish', '/app/rh/comunicados', false],
    ['m=rh&page=my&action=announcement&id=5', '/app/rh/comunicados/5/ler', true],
    // Pesquisas
    ['m=rh&page=surveys', '/app/rh/pesquisas', true],
    ['m=rh&page=surveys&action=create', '/app/rh/pesquisas/nova', true],
    ['m=rh&page=surveys&action=edit&id=8', '/app/rh/pesquisas/8/editar', true],
    ['m=rh&page=surveys&action=show&id=8', '/app/rh/pesquisas/8', true],
    ['m=rh&page=surveys&action=close', '/app/rh/pesquisas', false],
    ['m=rh&page=my&action=survey&id=8', '/app/rh/pesquisas/8/responder', true],
    // Canal de denúncias (XR205: protocolo e chave descartados)
    ['m=rh&page=complaints', '/app/rh/denuncias', true],
    ['m=rh&page=complaints&action=show&id=3', '/app/rh/denuncias/3', true],
    ['m=rh&page=complaints&action=receipt', '/app/rh/denuncias', false],
    ['m=rh&page=complaint_track', '/app/canal/acompanhar', true],
    [
      'm=rh&page=complaint_track&protocol=DEN-2026-ABCDEF&key=' + 'ab'.repeat(16),
      '/app/canal/acompanhar',
      false,
    ],
    // A aba Denúncias da Minha Área: desde a junção da etapa 6d é uma aba de
    // verdade (docs/porte-rh-parte-d.md §12.2), não mais o formulário do canal.
    ['m=rh&page=my&tab=denuncias', '/app/rh/minha-area#denuncias', true],
    // Downloads da parte (c) (RHC6)
    ['m=rh&page=files&action=get&type=announcement&id=9', '/app/api/rh/arquivos/announcement/9', true],
    ['m=rh&page=files&action=get&type=resume&id=9', '/app/api/rh/arquivos/resume/9', true],
    ['m=rh&page=files&action=get&type=complaint&id=9', '/app/api/rh/arquivos/complaint/9', true],
    ['m=rh&page=files&action=get&type=complaint', null],
  ];
  it.each(casos)('%s', (q, caminho, exato) => {
    const d = t(q);
    expect(d?.caminho ?? null).toBe(caminho);
    if (caminho !== null && exato !== undefined) expect(d?.exato).toBe(exato);
  });
});

describe('links gravados em notifications.link e Locations do PHP desta parte', () => {
  // Os links que o PHP (cron e controllers) e o app (rotina e rotas) gravam
  // no sino — o mesmo texto nos dois — e os redirecionamentos do PHP que um
  // favorito pode ter guardado.
  const casos: [string, string][] = [
    ['index.php?m=rh&page=my&action=announcement&id=12', '/app/rh/comunicados/12/ler'],
    ['index.php?m=rh&page=my&action=survey&id=4', '/app/rh/pesquisas/4/responder'],
    ['index.php?m=rh&page=complaints&action=show&id=3', '/app/rh/denuncias/3'],
    ['index.php?m=rh&page=birthdays&month=12', '/app/rh/aniversariantes?mes=12'],
    ['/index.php?m=rh&page=birthdays&month=2', '/app/rh/aniversariantes?mes=2'],
    [
      'https://portal.exemplo.test/index.php?m=rh&page=my&action=announcement&id=1',
      '/app/rh/comunicados/1/ler',
    ],
    ['index.php?m=rh&page=my&tab=denuncias', '/app/rh/minha-area#denuncias'],
    ['index.php?m=rh&page=my#denuncias', '/app/rh/minha-area#denuncias'],
    ['index.php?m=rh&page=announcements', '/app/rh/comunicados'],
    ['index.php?m=rh&page=surveys', '/app/rh/pesquisas'],
  ];
  it.each(casos)('%s', (link, caminho) => {
    expect(destinoDoLink(link, DO_LINK)?.caminho).toBe(caminho);
  });

  it('link de outro host não vai a lugar nenhum', () => {
    expect(destinoDoLink('https://outro.exemplo.test/index.php?m=rh&page=complaints', DO_LINK)).toBeNull();
  });
});

describe('todo destino existe nas rotas da web (rotasParteC.tsx)', () => {
  const fonte = readFileSync(join(__dirname, '../../../web/src/paginas/rh/rotasParteC.tsx'), 'utf8');
  // Rotas dentro da área /rh (relativas), da Administração (a aba, no bloco
  // ADMIN_C) e de fora do shell (absolutas).
  const blocoAdmin = /const ADMIN_C[^;]*;/s.exec(fonte)?.[0] ?? '';
  const admin = [...blocoAdmin.matchAll(/path:\s*'([^']+)'/g)].map((m) => `/admin/rh/${m[1]}`);
  const caminhos = [...fonte.replace(blocoAdmin, '').matchAll(/path:\s*'([^']+)'/g)].map((m) => m[1]!);
  const absolutas = caminhos.filter((c) => c.startsWith('/'));
  const relativas = caminhos.filter((c) => !c.startsWith('/'));
  const padroes = [...absolutas, ...relativas.map((c) => `/rh/${c}`), ...admin].map(
    (c) => new RegExp(`^/app${c.replace(/:[a-z]+/gi, '\\d+')}$`),
  );
  const consultas = [
    'm=rh&page=birthdays',
    'm=rh&page=birthdays&action=print',
    'm=admin&a=module&slug=rh&tab=birthdays',
    'm=rh&page=recruitment',
    'm=rh&page=recruitment&action=create',
    'm=rh&page=recruitment&action=show&id=1',
    'm=rh&page=recruitment&action=edit&id=1',
    'm=rh&page=talent_pool',
    'm=rh&page=talent_pool&action=show&id=1',
    'm=rh&page=public_recruitment',
    'm=rh&page=public_recruitment&action=apply&job_id=1',
    'm=rh&page=public_recruitment&action=track',
    'm=rh&page=privacy',
    'm=rh&page=onboarding',
    'm=rh&page=onboarding&action=show&id=1',
    'm=rh&page=onboarding&action=create_template',
    'm=rh&page=onboarding&action=assign',
    'm=rh&page=onboarding&action=progress&employee_id=1',
    'm=rh&page=announcements',
    'm=rh&page=announcements&action=create',
    'm=rh&page=announcements&action=edit&id=1',
    'm=rh&page=announcements&action=read&id=1',
    'm=rh&page=my&action=announcement&id=1',
    'm=rh&page=surveys',
    'm=rh&page=surveys&action=create',
    'm=rh&page=surveys&action=edit&id=1',
    'm=rh&page=surveys&action=show&id=1',
    'm=rh&page=my&action=survey&id=1',
    'm=rh&page=complaints',
    'm=rh&page=complaints&action=show&id=1',
    'm=rh&page=complaint_track',
    // (`page=my&tab=denuncias` vai para a Minha Área, que é da parte d:
    // rotasParteD.tsx, conferida em implantacao-rh-parte-d.test.ts.)
  ];
  it.each(consultas)('%s', (q) => {
    const d = t(q);
    expect(d).not.toBeNull();
    const semConsulta = d!.caminho.split('?')[0]!;
    expect(
      padroes.some((p) => p.test(semConsulta)),
      `${semConsulta} não está nas rotas da web`,
    ).toBe(true);
  });
});

describe('protocolo, chave e token nunca passam para o destino (XR205, XR216)', () => {
  it('com valores sorteados, em qualquer ordem e com parâmetros a mais', () => {
    const r = sorteador(20261225);
    const alfabeto = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    const hex = '0123456789abcdef';
    const de = (fonte: string, n: number) =>
      Array.from({ length: n }, () => escolher(r, [...fonte])).join('');
    for (let i = 0; i < 300; i++) {
      const protocolo = `DEN-2026-${de(alfabeto, 6)}`;
      const chave = de(hex, 32);
      const token = de(hex, 64);
      const partes = escolher(r, [
        [`page=complaint_track`, `protocol=${protocolo}`, `key=${chave}`],
        [`page=public_recruitment`, `action=track`, `token=${token}`],
        [`page=complaints`, `action=show`, `id=${i + 1}`, `key=${chave}`],
        [`page=my`, `tab=denuncias`, `protocol=${protocolo}`],
      ]);
      const extra = escolher(r, ['', `&x=${de(hex, 4)}`, '&action=index']);
      const embaralhadas = [...partes].sort(() => (r() < 0.5 ? -1 : 1));
      const q = `m=rh&${embaralhadas.join('&')}${extra}`;
      for (const d of [t(q), destinoDoLink(`index.php?${q}`, DO_LINK)]) {
        expect(d, q).not.toBeNull();
        expect(d!.caminho.startsWith('/app/'), q).toBe(true);
        for (const segredo of [protocolo, chave, token]) expect(d!.caminho, q).not.toContain(segredo);
      }
    }
  });
});
