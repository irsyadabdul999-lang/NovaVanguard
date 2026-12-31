import { createRoot } from 'react-dom/client';
import App from './App';
import './index.css';
import { migrateLocalStorage } from './lib/migration';

// Perform one-time migration from old save format to preferences-only format
// This runs before React initialization to ensure clean state
migrateLocalStorage();

const root = createRoot(document.getElementById('root')!);
root.render(<App />);
