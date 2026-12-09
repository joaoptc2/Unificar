/**
 * pdf2-06: as fontes que o deploy/vps instala cobrem o que um documento
 * mostra? A máquina de testes tem Noto Color Emoji e WenQuanYi; o VPS só tem
 * o que o provisionar.sh instala — e, sem fonte de emoji e de CJK, ✅ 📌 🩺 e
 * texto chinês/japonês saíam como caixas vazias no PDF do servidor.
 *
 * O teste lê a lista de pacotes "fonts-*" do provisionar.sh, monta um
 * fontconfig só com os arquivos desses pacotes (dpkg -L, nesta máquina) e
 * gera o PDF com o mesmo motor da API: as fontes embutidas têm de incluir
 * as de emoji e CJK.
 */
import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { MotorPdf } from '../../src/nucleo/documentos/pdf/motor';

const PROVISIONAR = new URL('../../../../../deploy/vps/provisionar.sh', import.meta.url);

/** Os pacotes de fonte do apt_instalar do app novo. */
function pacotesDeFonte(): string[] {
  const texto = readFileSync(PROVISIONAR, 'utf8');
  return [...new Set(texto.match(/\bfonts-[a-z0-9.+-]+/g) ?? [])].filter((p) => !p.endsWith('-'));
}

let pasta: string;
let anterior: string | undefined;

beforeAll(async () => {
  pasta = await mkdtemp(join(tmpdir(), 'unificar-fontes-vps-'));
  const fontes = join(pasta, 'fontes');
  await mkdir(fontes);
  for (const pacote of pacotesDeFonte()) {
    const arquivos = execFileSync('dpkg', ['-L', pacote], { encoding: 'utf8' })
      .split('\n')
      .filter((a) => /\.(ttf|otf|ttc)$/i.test(a));
    for (const a of arquivos)
      await symlink(a, join(fontes, `${pacote}-${basename(a)}`)).catch(() => undefined);
  }
  // As regras de /etc/fonts/conf.d (apelidos sans-serif, emoji...) e SÓ as fontes dos pacotes do VPS.
  await writeFile(
    join(pasta, 'fonts.conf'),
    `<?xml version="1.0"?><!DOCTYPE fontconfig SYSTEM "urn:fontconfig:fonts.dtd"><fontconfig>` +
      `<dir>${fontes}</dir><cachedir>${join(pasta, 'cache')}</cachedir>` +
      `<include ignore_missing="yes">/etc/fonts/conf.d</include></fontconfig>`,
  );
  anterior = process.env.FONTCONFIG_FILE;
  process.env.FONTCONFIG_FILE = join(pasta, 'fonts.conf');
});

afterAll(async () => {
  if (anterior === undefined) delete process.env.FONTCONFIG_FILE;
  else process.env.FONTCONFIG_FILE = anterior;
  await rm(pasta, { recursive: true, force: true });
});

describe('fontes do VPS no PDF do servidor (pdf2-06)', () => {
  it('a lista do provisionar.sh tem fonte de emoji e de CJK, e o PDF as embute', async () => {
    const motor = new MotorPdf({
      executavel: '',
      concorrencia: 1,
      gerandoPorPessoa: 1,
      filaMax: 0,
      esperaMaxMs: 10_000,
      tempoMaxMs: 30_000,
      tamanhoMaxBytes: 40 * 1024 * 1024,
      paginasMax: 10,
      renderizacoesPorNavegador: 100,
      ociosoMs: 60_000,
      semSandbox: true,
    });
    try {
      const r = await motor.gerar({
        html:
          '<!DOCTYPE html><html><head><meta charset="utf-8"></head><body style="font-family:sans-serif">' +
          '<p>Acentos: ação, ênfase.</p><p>Emoji: ✅ ❌ 📌 👍 🩺 💉</p><p>CJK: 医院 病人 東京</p></body></html>',
        promover: '',
        titulo: 'fontes',
        criador: 'teste',
      });
      const arq = join(pasta, 'fontes.pdf');
      await writeFile(arq, r.pdf);
      const fontes = execFileSync('pdffonts', [arq], { encoding: 'utf8' });
      expect(fontes).toMatch(/NotoColorEmoji/);
      expect(fontes).toMatch(/WenQuanYi/);
    } finally {
      await motor.encerrar();
    }
  }, 90_000);
});
