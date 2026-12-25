import { createRoot } from 'react-dom/client';
import './tokens.css';
import { PortalApp } from './PortalApp';

createRoot(document.getElementById('root')!).render(<PortalApp />);
