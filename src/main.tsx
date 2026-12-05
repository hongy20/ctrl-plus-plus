import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BenchApp } from './bench/BenchApp.tsx';
import { DebugLogger } from './core/debug-logger.ts';
import { WebBleHubAdapter } from './lwp/adapter.ts';
import { VehicleSession } from './session/vehicle-session.ts';
import './index.css';

const logger = new DebugLogger({ enabled: false });
const adapter = new WebBleHubAdapter();
const session = new VehicleSession(adapter, logger);

const rootEl = document.getElementById('root');
if (rootEl) {
  createRoot(rootEl).render(
    <StrictMode>
      <BenchApp session={session} />
    </StrictMode>,
  );
}
