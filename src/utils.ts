import * as path from 'path';
import * as fs from 'fs';
import * as mime from 'mime-types';
import { URL } from 'url';

export function resolveUrl(base: string, relative: string): string | null {
  try {
    if (relative.startsWith('data:') || relative.startsWith('javascript:') || relative.startsWith('mailto:') || relative.startsWith('#')) {
      return null;
    }
    return new URL(relative, base).href;
  } catch {
    return null;
  }
}

export function isSameOrigin(urlA: string, urlB: string): boolean {
  try {
    return new URL(urlA).origin === new URL(urlB).origin;
  } catch {
    return false;
  }
}

export function urlToFilePath(targetUrl: string, baseUrl: string, outputDir: string): string {
  const parsed = new URL(targetUrl);
  let pathname = parsed.pathname;

  // ✅ 修正：去除 query string 對路徑的污染（?v=1.2.3 在 Windows 是非法字元）
  // 若有 query string，用短 hash 區分不同版本的同名檔案
  const search = parsed.search;
  if (search) {
    const ext = path.extname(pathname);
    const base = pathname.slice(0, pathname.length - ext.length);
    const hash = Math.abs(hashStr(search)).toString(36).slice(0, 6);
    pathname = `${base}_${hash}${ext}`;
  }

  // 若路徑以 / 結尾或沒有副檔名，視為 index.html
  if (pathname.endsWith('/')) {
    pathname += 'index.html';
  } else if (!path.extname(pathname)) {
    pathname += '/index.html';
  }

  const relativePath = pathname.replace(/^\//, '');
  return path.join(outputDir, relativePath);
}

function hashStr(s: string): number {
  let h = 0;
  for (let i = 0; i < s.length; i++) {
    h = (Math.imul(31, h) + s.charCodeAt(i)) | 0;
  }
  return h;
}

export function getRelativePath(from: string, to: string): string {
  const fromDir = path.dirname(from);
  let rel = path.relative(fromDir, to);
  rel = rel.split(path.sep).join('/');
  if (!rel.startsWith('.')) {
    rel = './' + rel;
  }
  return rel;
}

// ✅ 修正：直接用 recursive:true，不需要先 existsSync
export function ensureDir(filePath: string): void {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
}

export function guessExtension(url: string, contentType?: string): string {
  const urlExt = path.extname(new URL(url).pathname);
  if (urlExt) return urlExt;
  if (contentType) {
    const mimeExt = mime.extension(contentType.split(';')[0].trim());
    if (mimeExt) return '.' + mimeExt;
  }
  return '';
}

export function normalizeUrl(url: string): string {
  try {
    const parsed = new URL(url);
    parsed.hash = '';
    return parsed.href;
  } catch {
    return url;
  }
}
