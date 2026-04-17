import axios, { AxiosResponse } from 'axios';
import * as fs from 'fs';
import * as iconv from 'iconv-lite';
import { ensureDir } from './utils';

export interface DownloadResult {
  url: string;
  filePath: string;
  contentType: string;
  success: boolean;
  error?: string;
}

const DEFAULT_HEADERS = {
  'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
  'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8',
  'Accept-Language': 'zh-TW,zh;q=0.9,en-US;q=0.8,en;q=0.7',
  'Accept-Encoding': 'gzip, deflate, br',
};

// ⑩ 指數退避 sleep，可被 AbortSignal 提前中斷
function abortableSleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) { reject(new Error('aborted')); return; }
    const timer = setTimeout(resolve, ms);
    signal?.addEventListener('abort', () => { clearTimeout(timer); reject(new Error('aborted')); }, { once: true });
  });
}

// ② + ⑤ retry：指數退避 + AbortSignal 可即時中斷
async function withRetry<T>(fn: () => Promise<T>, retries = 2, signal?: AbortSignal): Promise<T> {
  let lastErr: unknown;
  for (let i = 0; i <= retries; i++) {
    try {
      return await fn();
    } catch (err) {
      if (signal?.aborted) throw err;
      lastErr = err;
      if (i < retries) {
        // ⑩ 指數退避：第 1 次等 1s，第 2 次等 2s
        await abortableSleep(1000 * Math.pow(2, i), signal).catch(() => { throw err; });
      }
    }
  }
  throw lastErr;
}

export async function fetchUrl(
  url: string,
  timeout = 15000,
  signal?: AbortSignal,
): Promise<AxiosResponse> {
  return withRetry(
    () => axios.get(url, {
      headers: DEFAULT_HEADERS,
      timeout,
      responseType: 'arraybuffer',
      maxRedirects: 5,
      validateStatus: (status) => status < 400,
      signal,
    }),
    2,
    signal,
  );
}

function detectEncoding(buffer: Buffer, contentType: string): string {
  const ctMatch = contentType.match(/charset=([^\s;]+)/i);
  if (ctMatch) return ctMatch[1].trim();
  const head = buffer.slice(0, 4096).toString('ascii');
  const metaMatch =
    head.match(/<meta[^>]+charset=["']?([^"'\s;>]+)/i) ||
    head.match(/<meta[^>]+content=["'][^"']*charset=([^"'\s;>]+)/i);
  if (metaMatch) return metaMatch[1].trim();
  return 'utf-8';
}

export async function downloadFile(
  url: string,
  filePath: string,
  timeout = 15000,
  signal?: AbortSignal,
): Promise<DownloadResult> {
  try {
    const response = await fetchUrl(url, timeout, signal);
    const contentType = response.headers['content-type'] || '';
    ensureDir(filePath);
    fs.writeFileSync(filePath, Buffer.from(response.data));
    return { url, filePath, contentType, success: true };
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    return { url, filePath, contentType: '', success: false, error: message };
  }
}

export async function fetchText(
  url: string,
  timeout = 15000,
  signal?: AbortSignal,
): Promise<{ text: string; contentType: string }> {
  const response = await fetchUrl(url, timeout, signal);
  const contentType = response.headers['content-type'] || '';
  const buffer = Buffer.from(response.data);
  return { text: iconv.decode(buffer, detectEncoding(buffer, contentType)), contentType };
}
