import { cp, mkdir } from 'node:fs/promises';
import { defineConfig } from 'tsup';

export default defineConfig({
  entry: ['src/server.ts', 'src/worker.ts'],
  format: ['esm'],
  outDir: 'dist',
  target: 'node22',
  sourcemap: true,
  clean: true,
  splitting: false,
  dts: false,
  tsconfig: 'tsconfig.build.json',
  // Runtime prompt templates are read from disk, so ship them next to the bundle.
  onSuccess: async () => {
    await mkdir('dist/prompts', { recursive: true });
    await cp(
      'src/modules/study-notes/study-notes.prompt.txt',
      'dist/prompts/study-notes.prompt.txt',
    );
  },
});
