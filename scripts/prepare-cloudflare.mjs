// Cloudflare Pages 发布前的准备：在线上包（dist/netlify，由 npm run build:netlify 生成）里写一份 _headers。
// 缓存规则和 netlify.toml 里的一致：带哈希的 /assets/* 永久缓存，首页和 manifest 每次都回源确认。
// Netlify 也认 _headers，内容相同，两边发布同一个目录互不影响。
// 再把联机转发（cloud/pages/：_worker.js、_routes.json）放进去；带目录参数时顺手摆好部署目录：<目录>/wrangler.toml + <目录>/site。
// 用法：npm run build:netlify && node scripts/prepare-cloudflare.mjs <仓库外的空目录> && cd <那个目录> && npx wrangler pages deploy --project-name yunlan-mall --branch main
// （要用目录里的 wrangler.toml：房间服务器的服务绑定写在里面，漏了它联机同域名那条路就断了，只剩备用地址）
import { cp, copyFile, writeFile, stat } from 'node:fs/promises';
import path from 'node:path';

const out = 'dist/netlify';
export const CLOUDFLARE_HEADERS = `/assets/*
  Cache-Control: public, max-age=31536000, immutable

/
  Cache-Control: public, max-age=0, must-revalidate

/index.html
  Cache-Control: public, max-age=0, must-revalidate

/manifest.webmanifest
  Content-Type: application/manifest+json; charset=utf-8
  Cache-Control: public, max-age=0, must-revalidate
`;

if (import.meta.url === `file://${process.argv[1]}`) {
  await stat(path.join(out, 'index.html')).catch(() => { throw new Error(`先运行 npm run build:netlify（没找到 ${out}/index.html）`); });
  await writeFile(path.join(out, '_headers'), CLOUDFLARE_HEADERS);
  for (const f of ['_worker.js', '_routes.json']) await copyFile(path.join('cloud/pages', f), path.join(out, f));
  console.log(`${out}：_headers（缓存规则）、_worker.js、_routes.json（联机转发）已写好`);
  const target = process.argv[2];
  if (target) { await cp(out, path.join(target, 'site'), { recursive: true }); await copyFile('cloud/pages/wrangler.toml', path.join(target, 'wrangler.toml')); console.log(`部署目录：${target}`); }
}
