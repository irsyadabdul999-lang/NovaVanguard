import { createRoot } from 'react-dom/client';
import App from './App';
import { migrateLocalStorage } from './lib/migration';
import './index.css';

migrateLocalStorage();

const root = createRoot(document.getElementById('root')!);
root.render(<App />);
