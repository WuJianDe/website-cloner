import express, { Request, Response } from 'express';
import * as path from 'path';
import * as fs from 'fs';
import { crawl, CrawlerOptions } from './crawler';

const app = express();
const PORT = Number(process.env.PORT) || 3000;

app.use(express.static(path.join(__dirname, '../public')));
app.use(express.json());

let isCrawling = false;
let crawlAbortController: AbortController | null = null;

app.get('/api/crawl', async (req: Request, res: Response) => {
  const { url, output, depth, maxPages, concurrency, externalAssets } = req.query as Record<string, string>;

  if (!url) { res.status(400).json({ error: '請提供目標 URL' }); return; }

  try { new URL(url); } catch {
    res.status(400).json({ error: '無效的 URL 格式' }); return;
  }

  if (isCrawling) { res.status(409).json({ error: '目前有其他任務進行中，請稍後再試' }); return; }

  const hostname = new URL(url).hostname.replace(/\./g, '_');
  const outputDirName = output || `${hostname}_${Date.now()}`;
  const outputDir = path.join(process.cwd(), 'downloads', outputDirName);

  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders();

  const send = (data: object) => { res.write(`data: ${JSON.stringify(data)}\n\n`); };

  // ⑥ SSE heartbeat：每 25 秒推送一次 comment，防止連線被中斷
  const heartbeat = setInterval(() => { res.write(': heartbeat\n\n'); }, 25000);

  isCrawling = true;
  crawlAbortController = new AbortController();
  send({ type: 'start', message: `開始抓取: ${url}`, outputDir: outputDirName });

  const options: CrawlerOptions = {
    url,
    outputDir,
    maxDepth: parseInt(depth || '2', 10),
    maxPages: parseInt(maxPages || '50', 10),
    concurrency: parseInt(concurrency || '5', 10),
    followExternalAssets: externalAssets === 'true',
    verbose: false,
    timeout: 15000,
    signal: crawlAbortController.signal,
    onProgress: ({ type, message }) => send({ type, message }),
  };

  try {
    const stats = await crawl(options);
    if (crawlAbortController.signal.aborted) {
      send({ type: 'cancelled', message: '已取消' });
    } else {
      send({ type: 'done', stats, outputDir: outputDirName, message: `完成！共 ${stats.pagesCrawled} 頁，${stats.assetsDownloaded} 個資源` });
    }
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    send({ type: 'error', message: `發生錯誤: ${msg}` });
  } finally {
    clearInterval(heartbeat);
    isCrawling = false;
    crawlAbortController = null;
    res.end();
  }
});

app.post('/api/cancel', (_req: Request, res: Response) => {
  if (!isCrawling || !crawlAbortController) {
    res.json({ ok: false, message: '目前沒有進行中的任務' }); return;
  }
  crawlAbortController.abort();
  res.json({ ok: true });
});

// ④ 用 withFileTypes 避免每筆都呼叫 statSync
// ⑧ 回傳結構化資料（domain + 可讀日期）
app.get('/api/downloads', (_req: Request, res: Response) => {
  const downloadsDir = path.join(process.cwd(), 'downloads');
  if (!fs.existsSync(downloadsDir)) { res.json([]); return; }

  const entries = fs.readdirSync(downloadsDir, { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .map((d) => {
      const parts = d.name.split('_');
      const ts = parseInt(parts[parts.length - 1], 10);
      const domain = parts.slice(0, parts.length - 1).join('.').replace(/_/g, '.');
      const date = isNaN(ts) ? '' : new Date(ts).toLocaleString('zh-TW', {
        year: 'numeric', month: '2-digit', day: '2-digit',
        hour: '2-digit', minute: '2-digit', hour12: false,
      });
      return { dir: d.name, domain, date, ts: isNaN(ts) ? 0 : ts };
    })
    .sort((a, b) => b.ts - a.ts);

  res.json(entries);
});

// ⑨ 刪除下載資料夾
app.delete('/api/downloads/:name', (req: Request, res: Response) => {
  const name = String(req.params.name);
  // 防止路徑穿越攻擊
  if (name.includes('..') || name.includes('/') || name.includes('\\')) {
    res.status(400).json({ error: '無效的目錄名稱' }); return;
  }
  const targetDir = path.join(process.cwd(), 'downloads', name);
  if (!fs.existsSync(targetDir)) {
    res.status(404).json({ error: '找不到該目錄' }); return;
  }
  try {
    fs.rmSync(targetDir, { recursive: true, force: true });
    res.json({ ok: true });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    res.status(500).json({ error: msg });
  }
});

app.use('/downloads', express.static(path.join(process.cwd(), 'downloads')));

app.listen(PORT, '127.0.0.1', () => {
  console.log(`\n🌐 網站爬取工具已啟動！`);
  console.log(`   開啟瀏覽器前往: http://127.0.0.1:${PORT}\n`);
});
