import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

const local = { host: '127.0.0.1', port: 5173, strictPort: true };

export default defineConfig({
    plugins: [react()],
    // Relative paths, so the site also works in a subfolder on GitHub Pages.
    base: './',
    server: local,
    preview: local,
});
