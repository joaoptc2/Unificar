/**
 * Aplica a marca (nome e cores calculadas pela API, como Core\Branding) no
 * documento. As variáveis entram por CSSOM (style.setProperty), que a CSP
 * permite; um <style> embutido seria bloqueado por style-src 'self'.
 */
import type { Marca } from '@unificar/shared';

export function aplicarMarca(marca: Marca, titulo?: string): void {
  const raiz = document.documentElement;
  for (const [nome, valor] of Object.entries(marca.variaveis)) raiz.style.setProperty(nome, valor);
  document.title = titulo ? `${titulo} — ${marca.nome}` : marca.nome;
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', marca.corTema);
}

/**
 * Classe do <body> por tipo de tela: o legado usa portal-body (shell) e
 * portal-bare (entrada, erros sem sessão); papel-corpo é a tela do papel
 * timbrado (barra + documento, sem o shell); man-publico, as páginas
 * públicas da Manutenção (o body.bg-light de qr_scan.php, anonymous_os.php e
 * track_os.php).
 */
export function classeDoCorpo(
  classe: 'portal-body' | 'portal-bare' | 'papel-corpo' | 'man-publico' | 'pdg-print-corpo',
): void {
  document.body.className = classe;
}
