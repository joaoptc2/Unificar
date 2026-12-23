/**
 * QR do autenticador (docs/porte-administracao.md AD14): desenhado aqui
 * mesmo, a partir da URI otpauth://, sem mandar o segredo a serviço nenhum
 * (U1) — a mesma biblioteca e a mesma versão que o PHP serve localmente
 * (qrcode-generator 1.4.4, licença MIT; o arquivo do pacote é idêntico ao de
 * assets/core/vendor/qrcode-generator-1.4.4/qrcode.js, conferido pelo
 * SHA-256) e o mesmo desenho do assets/core/twofa-qr.js: SVG com um módulo
 * por unidade, ampliado por um inteiro (bordas nítidas), margem branca de 4
 * módulos e nível M de correção.
 *
 * Sem estilo nem script embutido: cabe na CSP do app (style-src 'self').
 */
import { useMemo } from 'react';
import qrcode from 'qrcode-generator';

const MARGEM = 4;

export function QrCode({ uri, rotulo = 'QR Code 2FA' }: { uri: string; rotulo?: string }) {
  const desenho = useMemo(() => {
    if (!uri.startsWith('otpauth://')) return null;
    // Tipo 0 = a menor versão em que a URI cabe (a URI é ASCII: o
    // provisioningUri codifica o resto).
    const qr = qrcode(0, 'M');
    qr.addData(uri);
    qr.make();
    const n = qr.getModuleCount();
    const total = n + 2 * MARGEM;
    const escala = Math.max(2, Math.ceil(180 / total));
    let d = '';
    for (let l = 0; l < n; l++) {
      for (let c = 0; c < n; c++) {
        if (qr.isDark(l, c)) d += `M${c + MARGEM} ${l + MARGEM}h1v1h-1z`;
      }
    }
    return { d, total, lado: total * escala };
  }, [uri]);
  if (!desenho) return null;
  return (
    <svg
      viewBox={`0 0 ${desenho.total} ${desenho.total}`}
      width={desenho.lado}
      height={desenho.lado}
      shapeRendering="crispEdges"
      role="img"
      aria-label={rotulo}
      data-teste="qr-2fa"
    >
      <rect width={desenho.total} height={desenho.total} fill="#ffffff" />
      <path d={desenho.d} fill="#000000" />
    </svg>
  );
}
