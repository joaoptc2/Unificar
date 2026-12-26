/**
 * As telas da parte (b) que saíram do pacote principal (telasParteB.ts), cada
 * uma dentro do seu Suspense: o pedaço baixa na primeira que abrir, com o
 * "Carregando" enquanto isso, como as da parte (c) (rotasParteC.tsx). O
 * main.tsx as importa daqui com os mesmos nomes de antes da junção da etapa 6c.
 */
import { lazy, Suspense, type ComponentType } from 'react';
import { Carregando } from '../../componentes/Estados';

const carregar = () => import('./telasParteB');
type Telas = Awaited<ReturnType<typeof carregar>>;

function tela<K extends keyof Telas>(nome: K): ComponentType {
  const Tela = lazy(() => carregar().then((m) => ({ default: m[nome] as ComponentType })));
  function ComCarga() {
    return (
      <Suspense fallback={<Carregando />}>
        <Tela />
      </Suspense>
    );
  }
  ComCarga.displayName = nome;
  return ComCarga;
}

export const Agenda = tela('Agenda');
export const FormularioCompromisso = tela('FormularioCompromisso');
export const Escalas = tela('Escalas');
export const EscalaMensal = tela('EscalaMensal');
export const ImpressaoEscalaMensal = tela('ImpressaoEscalaMensal');
export const Ferias = tela('Ferias');
export const FormularioFerias = tela('FormularioFerias');
export const Vencimentos = tela('Vencimentos');
export const FormularioVencimento = tela('FormularioVencimento');
