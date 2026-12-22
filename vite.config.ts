import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import path from 'path';
import {defineConfig, type Plugin} from 'vite';
import {assetManifestFrom, addViewportFallbacks, addHasFallbacks} from './src/build/legacySupport';

// 11-26 Codex P2: 오프라인에서 한 번도 열지 않은 화면 파일(JS·CSS)은 열리지 않았다.
// 빌드할 때 화면 파일 목록(asset-manifest.json)을 만들고, 서비스 워커가 설치될 때 미리 받아 둔다.
// 오래된 브라우저 대비: dvh 앞에 vh 대체 선언, :has(.클래스) 규칙에 .has-클래스 대체 규칙을 덧붙인다.
function legacySupport(): Plugin {
  return {
    name: 'rainpath-legacy-support',
    apply: 'build',
    generateBundle(_options, bundle) {
      for (const file of Object.values(bundle)) {
        if (file.type === 'asset' && file.fileName.endsWith('.css') && typeof file.source === 'string') {
          file.source = addHasFallbacks(addViewportFallbacks(file.source));
        }
      }
      this.emitFile({type: 'asset', fileName: 'asset-manifest.json', source: JSON.stringify(assetManifestFrom(Object.keys(bundle)))});
    },
  };
}

export default defineConfig(() => {
  return {
    plugins: [react(), tailwindcss(), legacySupport()],
    resolve: {
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
    },
    server: {
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modifyâfile watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
