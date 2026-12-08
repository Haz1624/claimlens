import fs from 'node:fs';
import path from 'node:path';
import { createApp } from './app.js';

function resolveStaticDir(): string | undefined {
  if (process.env.NODE_ENV !== 'production') {
    return undefined;
  }

  const candidates = [
    path.resolve(process.cwd(), 'dist', 'client'),
    path.resolve(process.cwd(), 'dist'),
  ];

  for (const candidate of candidates) {
    if (fs.existsSync(path.join(candidate, 'index.html'))) {
      return candidate;
    }
  }

  return undefined;
}

const port = Number(process.env.PORT) || 3001;
const staticDir = resolveStaticDir();
const app = createApp({ staticDir });

app.listen(port, () => {
  const mode = process.env.NODE_ENV || 'development';
  console.log(`ClaimLens API server listening on http://localhost:${port} (${mode})`);
});
