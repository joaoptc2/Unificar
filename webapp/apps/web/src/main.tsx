/**
 * Ponto de entrada do PWA. Bootstrap e Bootstrap Icons vêm do npm e são
 * empacotados pelo Vite (nada de CDN: a CSP só permite 'self').
 */
import 'bootstrap/dist/css/bootstrap.min.css';
import 'bootstrap-icons/font/bootstrap-icons.min.css';
import './estilos/portal.css';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { createBrowserRouter } from 'react-router';
import { RouterProvider } from 'react-router/dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { registerSW } from 'virtual:pwa-register';
import { BASE } from './api';
import { Shell } from './componentes/Shell';
import { Entrar } from './paginas/Entrar';
import { Inicio } from './paginas/Inicio';
import { Modulo } from './paginas/Modulo';
import { NaoEncontrada } from './paginas/NaoEncontrada';
import { TrocarSenha } from './paginas/TrocarSenha';

const roteador = createBrowserRouter(
  [
    { path: '/entrar', element: <Entrar /> },
    { path: '/trocar-senha', element: <TrocarSenha /> },
    {
      path: '/',
      element: <Shell />,
      children: [
        { index: true, element: <Inicio /> },
        { path: ':slug', element: <Modulo /> },
        { path: '*', element: <NaoEncontrada /> },
      ],
    },
  ],
  { basename: BASE },
);

const cliente = new QueryClient({ defaultOptions: { queries: { refetchOnWindowFocus: true } } });

// Service worker só no build de produção (em dev o Vite serve tudo).
if (import.meta.env.PROD) registerSW({ immediate: true });

createRoot(document.getElementById('raiz')!).render(
  <StrictMode>
    <QueryClientProvider client={cliente}>
      <RouterProvider router={roteador} />
    </QueryClientProvider>
  </StrictMode>,
);
