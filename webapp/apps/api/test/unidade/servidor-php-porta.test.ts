/**
 * O php -S dos testes só conta como pronto quando é ELE que responde
 * (test/apoio/servidorPhp.ts; achado R7b-1 da junção da etapa 7b). Antes, a
 * porta fixa ocupada não era conferida e o laço de prontidão aceitava o
 * primeiro 200 de index.php?m=auth&a=login — o do servidor de outra frente,
 * com o banco dela —, enquanto o php recém-criado morria com "Address already
 * in use". Aqui o "servidor alheio" é um http do Node que responde 200 a tudo,
 * e a raiz servida pelo php é uma pasta com um index.php que se identifica:
 * nada disto usa banco.
 */
import { chmodSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { ServidorPhp, portaPedida } from '../apoio/servidorPhp';

/** Um banco qualquer: o config dos testes só repete o nome (conferirConfigPhp); ninguém conecta. */
const BANCO = 'servidor_php_porta_sem_banco';
const IDENTIDADE = 'php deste teste';

let pasta: string;
let raiz: string;
const fechar: (() => Promise<void>)[] = [];

beforeAll(() => {
  pasta = mkdtempSync(join(tmpdir(), 'php-porta-'));
  raiz = join(pasta, 'raiz');
  mkdirSync(raiz);
  writeFileSync(join(raiz, 'index.php'), `<?php echo '${IDENTIDADE}';`);
});
afterEach(async () => {
  for (const f of fechar.splice(0).reverse()) await f();
});
afterAll(() => rmSync(pasta, { recursive: true, force: true }));

/** Um servidor de outra pessoa, na porta dada (0 = qualquer): responde 200 a tudo. */
async function alheio(porta = 0): Promise<number> {
  const s: Server = createServer((_req, res) => {
    res.writeHead(200, { 'content-type': 'text/html' });
    res.end('servidor alheio');
  });
  await new Promise<void>((ok, falha) => {
    s.once('error', falha);
    s.listen(porta, '127.0.0.1', () => ok());
  });
  fechar.push(() => new Promise<void>((ok) => s.close(() => ok())));
  return (s.address() as { port: number }).port;
}

const corpo = async (url: string) => (await fetch(`${url}/index.php`)).text();

describe('ServidorPhp.iniciar só aceita o próprio php', () => {
  it('recusa a porta fixa já ocupada (antes falava com o servidor alheio)', async () => {
    const porta = await alheio();
    const subida = ServidorPhp.iniciar(BANCO, {}, { raizPublica: raiz, porta });
    // Se subisse, pararia no fim (sem deixar processo para trás).
    subida.then((s) => fechar.push(() => s.parar())).catch(() => {});
    await expect(subida).rejects.toThrow(`A porta ${porta} pedida para o php -S já está em uso`);
  });

  it('sem porta fixa, sobe numa livre e é o próprio php que responde', async () => {
    const php = await ServidorPhp.iniciar(BANCO, {}, { raizPublica: raiz });
    fechar.push(() => php.parar());
    expect(await corpo(php.url)).toBe(IDENTIDADE);
  });

  it('se outro processo pega a porta da faixa entre a escolha e o php ouvir, vai para a próxima', async () => {
    // Uma faixa de portas que estavam livres agora.
    const base = await alheio();
    await fechar.pop()!();
    const faixaAntes = process.env.FAIXA_PORTAS_PHP_TESTE;
    const binAntes = process.env.PHP_BIN;
    // O "php" desta subida: na primeira vez, avisa que a porta já foi
    // escolhida e espera a vez — e o teste põe o servidor alheio nela.
    const sinais = mkdtempSync(join(pasta, 'sinais-'));
    const envelope = join(sinais, 'php');
    writeFileSync(
      envelope,
      [
        '#!/usr/bin/env bash',
        'case " $* " in *" -S "*)',
        '  if [ ! -e "$SONDA_SINAIS/feito" ]; then',
        '    : > "$SONDA_SINAIS/feito"; : > "$SONDA_SINAIS/esperando"',
        '    while [ ! -e "$SONDA_SINAIS/liberado" ]; do sleep 0.05; done',
        '  fi;;',
        'esac',
        'exec "$SONDA_PHP" "$@"',
        '',
      ].join('\n'),
    );
    chmodSync(envelope, 0o755);
    const ambiente = { SONDA_SINAIS: sinais, SONDA_PHP: binAntes ?? 'php' };
    process.env.FAIXA_PORTAS_PHP_TESTE = `${base}-${base + 20}`;
    process.env.PHP_BIN = envelope;
    try {
      const subida = ServidorPhp.iniciar(BANCO, ambiente, { raizPublica: raiz });
      subida.then((s) => fechar.push(() => s.parar())).catch(() => {});
      const limite = Date.now() + 10_000;
      while (!existsSync(join(sinais, 'esperando'))) {
        if (Date.now() > limite) throw new Error('o php -S não chegou a ser chamado');
        await new Promise((r) => setTimeout(r, 20));
      }
      // A porta escolhida é a primeira livre da faixa: a outra pessoa a pega agora.
      const tomada = await alheio(base);
      writeFileSync(join(sinais, 'liberado'), '');
      const php = await subida;
      expect(php.url).not.toBe(`http://127.0.0.1:${tomada}`);
      expect(await corpo(php.url)).toBe(IDENTIDADE);
      expect(await corpo(`http://127.0.0.1:${tomada}`)).toBe('servidor alheio');
    } finally {
      if (faixaAntes === undefined) delete process.env.FAIXA_PORTAS_PHP_TESTE;
      else process.env.FAIXA_PORTAS_PHP_TESTE = faixaAntes;
      if (binAntes === undefined) delete process.env.PHP_BIN;
      else process.env.PHP_BIN = binAntes;
    }
  });
});

describe('portaPedida', () => {
  it('sem a variável, nenhuma porta fixa; com ela, a porta mais o deslocamento', () => {
    const antes = process.env.SONDA_PORTA_PHP;
    try {
      delete process.env.SONDA_PORTA_PHP;
      expect(portaPedida('SONDA_PORTA_PHP', 3)).toBeUndefined();
      process.env.SONDA_PORTA_PHP = '';
      expect(portaPedida('SONDA_PORTA_PHP')).toBeUndefined();
      process.env.SONDA_PORTA_PHP = 'abc';
      expect(portaPedida('SONDA_PORTA_PHP', 1)).toBeUndefined();
      process.env.SONDA_PORTA_PHP = '9530';
      expect(portaPedida('SONDA_PORTA_PHP')).toBe(9530);
      expect(portaPedida('SONDA_PORTA_PHP', 3)).toBe(9533);
    } finally {
      if (antes === undefined) delete process.env.SONDA_PORTA_PHP;
      else process.env.SONDA_PORTA_PHP = antes;
    }
  });
});
