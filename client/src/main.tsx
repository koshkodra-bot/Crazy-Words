import './styles/global.css';
import { StrictMode, lazy, Suspense } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Route, Routes } from 'react-router-dom';
import { StageBackground } from './components/ui';
import Home from './pages/Home';
import Host from './pages/Host';
import Play from './pages/Play';

// Adminbereich nur laden, wenn er gebraucht wird – Handys bleiben schlank
const Admin = lazy(() => import('./pages/Admin'));

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <BrowserRouter>
      <StageBackground />
      <Suspense fallback={null}>
        <Routes>
          <Route path="/" element={<Home />} />
          <Route path="/tv" element={<Host />} />
          <Route path="/play" element={<Play />} />
          <Route path="/join/:code" element={<Play />} />
          <Route path="/admin" element={<Admin />} />
          <Route path="*" element={<Home />} />
        </Routes>
      </Suspense>
    </BrowserRouter>
  </StrictMode>,
);
