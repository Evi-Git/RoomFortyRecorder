import { createRoot } from 'react-dom/client';
import App from './App';
import { applyAppearance, watchSystemMotion } from './theme/appearance';

// A load the Content-Security-Policy (index.ejs, csp.js) blocked shows up in
// the app log; the main process forwards "[CSP]" console lines.
document.addEventListener('securitypolicyviolation', (e) => {
  console.warn('[CSP] blocked', e.violatedDirective, e.blockedURI);
});

// Theme, glass and motion on <html> before the first paint.
applyAppearance();
watchSystemMotion();

const container = document.getElementById('root')!;
const root = createRoot(container);

root.render(<App />);
