#!/usr/bin/env node
/**
 * BiliClient 本地发布自动化：
 * 1. 构建 release APK（或使用 --apk 指定）
 * 2. 用真实浏览器登录蓝奏云（持久化本地会话；首次需登录/验证码）
 * 3. 上传 APK 到固定分享文件夹
 * 4. 读取文件夹分享链接，写入 local-secrets/lanzou-latest.json
 *
 * 凭据/会话只保存在 local-secrets/（已 gitignore），不会提交到仓库。
 */
import { chromium } from 'playwright-core';
import { existsSync, mkdirSync, readFileSync, writeFileSync, copyFileSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(__dirname, '..');
const SECRETS_DIR = join(ROOT, 'local-secrets');
const PROFILE_DIR = join(SECRETS_DIR, 'lanzou-profile');
const ENV_FILE = join(SECRETS_DIR, 'lanzou.env');
const COOKIE_FILE = join(SECRETS_DIR, 'lanzou-cookie.txt');
const RESULT_FILE = join(SECRETS_DIR, 'lanzou-latest.json');

const DEFAULT_FOLDER = 'BiliClient';
const MYDISK_URL = 'https://pc.woozooo.com/mydisk.php';

function parseArgs(argv) {
  const args = { build: true, apk: '', folder: process.env.LANZOU_FOLDER || DEFAULT_FOLDER, headless: false, loginTimeoutMs: 180000 };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--apk') { args.apk = argv[++i] || ''; args.build = false; }
    else if (a === '--no-build') args.build = false;
    else if (a === '--folder') args.folder = argv[++i] || DEFAULT_FOLDER;
    else if (a === '--headless') args.headless = true;
    else if (a === '--headed') args.headless = false;
    else if (a === '--timeout') args.loginTimeoutMs = Math.max(10000, Number(argv[++i]) * 1000 || args.loginTimeoutMs);
    else if (a === '--help' || a === '-h') {
      console.log('用法: node scripts/lanzou-release.mjs [--apk <apk路径>] [--folder BiliClient] [--headless] [--timeout 180]');
      console.log('凭据/会话: local-secrets/lanzou.env 或环境变量 LANZOU_USER / LANZOU_PASS / LANZOU_COOKIE');
      process.exit(0);
    }
  }
  return args;
}

function loadEnvFile() {
  if (!existsSync(ENV_FILE)) return {};
  const out = {};
  const text = readFileSync(ENV_FILE, 'utf8');
  for (const line of text.split(/\r?\n/)) {
    const s = line.trim();
    if (!s || s.startsWith('#')) continue;
    const idx = s.indexOf('=');
    if (idx <= 0) continue;
    const k = s.slice(0, idx).trim();
    let v = s.slice(idx + 1).trim();
    if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) v = v.slice(1, -1);
    out[k] = v;
  }
  return out;
}

function findEdge() {
  const candidates = [
    process.env.EDGE_PATH,
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
    'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
    'C:/Program Files/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  ].filter(Boolean);
  for (const p of candidates) {
    if (existsSync(p)) return p;
  }
  throw new Error('未找到 Edge/Chrome，可通过 EDGE_PATH 指定浏览器路径');
}

function readVersionName() {
  const gradle = readFileSync(join(ROOT, 'android-shell', 'app', 'build.gradle'), 'utf8');
  const m = gradle.match(/versionName\s+['"]([^'"]+)['"]/);
  return m ? m[1] : '0.0.0';
}

/** 按发布规则自动把版本号末位 +1（等价 +0.01），versionCode 同步 +1 */
function bumpReleaseVersion() {
  const gradlePath = join(ROOT, 'android-shell', 'app', 'build.gradle');
  let text = readFileSync(gradlePath, 'utf8');
  const nameMatch = text.match(/(versionName\s+['"])([^'"]+)(['"])/);
  if (!nameMatch) throw new Error('build.gradle 中未找到 versionName');
  const parts = nameMatch[2].split('.').map((x) => Number(x) || 0);
  if (!parts.length) parts.push(0);
  parts[parts.length - 1] += 1;
  const nextName = parts.join('.');
  text = text.replace(/(versionName\s+['"])[^'"]+(['"])/, '$1' + nextName + '$2');
  const codeMatch = text.match(/(versionCode\s+)(\d+)/);
  if (codeMatch) {
    text = text.replace(/(versionCode\s+)\d+/, '$1' + (Number(codeMatch[2]) + 1));
  }
  writeFileSync(gradlePath, text, 'utf8');
  return nextName;
}

function buildReleaseApk() {
  const gradlew = process.platform === 'win32'
    ? join(ROOT, 'android-shell', 'gradlew.bat')
    : join(ROOT, 'android-shell', 'gradlew');
  const version = bumpReleaseVersion();
  console.log('[1/4] 版本号自动 +0.01 → v' + version + '，构建 release APK…');
  const r = spawnSync(gradlew, ['assembleRelease'], {
    cwd: join(ROOT, 'android-shell'),
    stdio: 'inherit',
    shell: process.platform === 'win32',
  });
  if (r.status !== 0) throw new Error('assembleRelease 构建失败');
  const src = join(ROOT, 'android-shell', 'app', 'build', 'outputs', 'apk', 'release', 'app-release.apk');
  if (!existsSync(src)) throw new Error('未找到 release APK：' + src);
  const dst = join(ROOT, `BiliClient-${version}-release.apk`);
  copyFileSync(src, dst);
  return dst;
}

async function ensureLoggedIn(page, args, env) {
  console.log('[2/4] 打开蓝奏云…');
  await page.goto(MYDISK_URL, { waitUntil: 'domcontentloaded', timeout: 45000 }).catch(() => {});
  await page.waitForTimeout(1500);

  async function isLoggedIn() {
    try {
      if (page.url().includes('accounts.woozooo.com')) return false;
      return await page.evaluate(() => {
        return !!document.querySelector('#folder_id_bibao') || /退出/.test(document.body?.innerText || '');
      });
    } catch {
      return false;
    }
  }

  if (await isLoggedIn()) return;

  const user = env.LANZOU_USER || process.env.LANZOU_USER || '';
  const pass = env.LANZOU_PASS || process.env.LANZOU_PASS || '';
  const hasLoginForm = await page.locator('#username').count().catch(() => 0);
  if (hasLoginForm && user && pass) {
    console.log('检测到登录页，使用本地凭据自动登录…');
    await page.fill('#username', user);
    await page.fill('#password', pass);
    await page.locator('#s3').click().catch(async () => {
      await page.locator('#password').press('Enter').catch(() => {});
    });
    await page.waitForTimeout(2500);
  } else {
    console.log('需要登录：请在弹出的浏览器中完成登录（含验证码/滑块，如有）。');
  }

  const start = Date.now();
  while (Date.now() - start < args.loginTimeoutMs) {
    if (await isLoggedIn()) return;
    if (args.headless) break;
    await page.waitForTimeout(1500);
  }
  if (await isLoggedIn()) return;
  throw new Error('蓝奏云未登录或登录超时。请设置 local-secrets/lanzou.env 的 LANZOU_USER/LANZOU_PASS，或首次用有界面浏览器登录一次。');
}

async function openManagerPage(page) {
  if (await page.locator('#folder_id_bibao').count()) return;
  const src = await page.evaluate(() => {
    const f = document.querySelector('#mainframe');
    return f && f.src ? f.src : '';
  }).catch(() => '');
  if (src) {
    await page.goto(src, { waitUntil: 'domcontentloaded', timeout: 45000 });
  }
  await page.waitForSelector('#folder_id_bibao', { state: 'attached', timeout: 20000 });
  await page.waitForTimeout(800);
}

async function enterRoot(page) {
  await page.evaluate(() => {
    try { if (typeof folder === 'function') folder(-1); } catch (e) {}
  });
  await page.waitForFunction(() => {
    const el = document.querySelector('#folder_id_bibao');
    return el && String(el.value) === '-1';
  }, null, { timeout: 10000 }).catch(() => {});
  await page.waitForTimeout(700);
}

async function ensureFolder(page, folderName) {
  console.log('[3/4] 准备固定分享文件夹：' + folderName);
  await enterRoot(page);
  const found = await page.evaluate((name) => {
    const rows = Array.from(document.querySelectorAll('.f_tb[id^="fol"]'));
    for (const row of rows) {
      const link = row.querySelector('.follink');
      const label = (link?.textContent || '').trim();
      if (label === name) {
        const m = (link?.getAttribute('onclick') || '').match(/folder\((\d+)\)/);
        if (m) return { id: m[1] };
      }
    }
    return null;
  }, folderName);
  let folderId = found && found.id;
  if (!folderId) {
    const created = await page.evaluate(async (name) => {
      const body = new URLSearchParams({
        task: '2',
        parent_id: '0',
        folder_name: name,
        folder_description: 'BiliClient 客户端自动更新安装包',
      });
      const res = await fetch('/doupload.php', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: body.toString(),
      });
      return res.json();
    }, folderName);
    if (!created || String(created.zt) !== '1') {
      throw new Error('创建蓝奏云文件夹失败：' + JSON.stringify(created));
    }
    folderId = String(created.text || '').trim();
    if (!folderId) throw new Error('创建文件夹未返回 id：' + JSON.stringify(created));
    await page.waitForTimeout(500);
  }
  console.log('使用文件夹 id=' + folderId);
  try {
    await Promise.all([
      page.waitForResponse((r) => r.url().includes('/doupload.php') && r.request().method() === 'POST', { timeout: 12000 }),
      page.evaluate((id) => { try { folder(Number(id)); } catch (e) { folder(id); } }, folderId),
    ]);
  } catch {
    await page.evaluate((id) => { try { folder(Number(id)); } catch (e) { folder(id); } }, folderId).catch(() => {});
  }
  await page.waitForTimeout(800);
  const cur = await page.evaluate(() => String(document.querySelector('#folder_id_bibao')?.value || ''));
  if (cur !== String(folderId)) {
    throw new Error('进入目标文件夹失败，当前 folder_id=' + cur);
  }
  return folderId;
}

async function uploadApk(page, apkPath) {
  console.log('[4/4] 上传 APK：' + apkPath + '（' + (statSync(apkPath).size / 1048576).toFixed(2) + ' MB）');
  // 展开上传面板
  await page.locator('.diskdao3').click({ force: true }).catch(() => {});
  await page.waitForTimeout(400);
  const input = page.locator('#filePicker input[type=file]').first();
  await input.setInputFiles(apkPath);
  await page.waitForFunction(() => {
    const btn = document.querySelector('.uploadBtn');
    return !!btn && !btn.classList.contains('disabled') && /开始上传/.test(btn.textContent || '');
  }, null, { timeout: 20000 }).catch(() => {});

  const responsePromise = page.waitForResponse((r) => r.url().includes('/html5up.php') && r.request().method() === 'POST', { timeout: 300000 });
  await page.evaluate(() => {
    const btn = document.querySelector('.uploadBtn');
    if (btn) btn.click();
  });
  const resp = await responsePromise;
  const text = await resp.text();
  let json;
  try { json = JSON.parse(text); } catch { throw new Error('上传返回非 JSON：' + text.slice(0, 200)); }
  if (String(json.zt) === '9') throw new Error('蓝奏云登录状态失效，请重新登录');
  if (String(json.zt) !== '1') throw new Error('上传失败：' + JSON.stringify(json).slice(0, 300));
  const item = Array.isArray(json.text) ? json.text[0] : null;
  if (!item || !item.id) throw new Error('上传成功但未返回文件 id：' + text.slice(0, 300));
  const baseName = apkPath.replace(/\\/g, '/').split('/').pop() || '';
  console.log('上传成功：' + baseName + '（id=' + item.id + '）');
  return { fileId: String(item.id), fileName: baseName, fileShare: item };
}

async function fetchShareUrls(page, folderId, fileId) {
  const folderShare = await page.evaluate(async (fid) => {
    const body = new URLSearchParams({ task: '18', folder_id: String(fid) });
    const res = await fetch('/doupload.php', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: body.toString(),
    });
    return res.json();
  }, folderId);
  let folderUrl = '';
  let folderPwd = '';
  if (folderShare && String(folderShare.zt) === '1' && folderShare.info) {
    folderUrl = folderShare.info.new_url || '';
    if (Number(folderShare.info.onof) === 1) folderPwd = folderShare.info.pwd || '';
  }

  const fileShare = await page.evaluate(async (id) => {
    const body = new URLSearchParams({ task: '22', file_id: String(id) });
    const res = await fetch('/doupload.php', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: body.toString(),
    });
    return res.json();
  }, fileId);
  let fileUrl = '';
  let filePwd = '';
  if (fileShare && String(fileShare.zt) === '1' && fileShare.info) {
    filePwd = fileShare.info.pwd || '';
    if (fileShare.info.new_url) {
      fileUrl = fileShare.info.new_url;
    } else if (fileShare.info.is_newd && fileShare.info.f_id) {
      fileUrl = String(fileShare.info.is_newd).replace(/\/$/, '') + '/' + fileShare.info.f_id;
    }
  }
  return { folderUrl, folderPwd, fileUrl, filePwd };
}

const args = parseArgs(process.argv.slice(2));
const env = loadEnvFile();
mkdirSync(SECRETS_DIR, { recursive: true });
mkdirSync(PROFILE_DIR, { recursive: true });

let apkPath = args.apk ? resolve(process.cwd(), args.apk) : '';
if (args.build) {
  apkPath = buildReleaseApk();
} else if (!apkPath || !existsSync(apkPath)) {
  throw new Error('未指定有效 APK：请传 --apk <路径> 或运行构建（默认 assembleRelease）');
}
const version = readVersionName();

let context;
try {
  const executablePath = findEdge();
  context = await chromium.launchPersistentContext(PROFILE_DIR, {
    executablePath,
    headless: args.headless,
    viewport: { width: 1250, height: 900 },
    userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0.0.0 Safari/537.36',
  });

  const cookieRaw = env.LANZOU_COOKIE || process.env.LANZOU_COOKIE || (existsSync(COOKIE_FILE) ? readFileSync(COOKIE_FILE, 'utf8').trim() : '');
  if (cookieRaw) {
    const cookies = cookieRaw.split(';').map((s) => s.trim()).filter(Boolean).map((pair) => {
      const i = pair.indexOf('=');
      if (i <= 0) return null;
      return { name: pair.slice(0, i).trim(), value: pair.slice(i + 1).trim(), domain: '.woozooo.com', path: '/' };
    }).filter(Boolean);
    if (cookies.length) await context.addCookies(cookies).catch(() => {});
  }

  const page = context.pages()[0] || await context.newPage();
  await ensureLoggedIn(page, args, env);
  await openManagerPage(page);
  const folderId = await ensureFolder(page, args.folder);
  const uploaded = await uploadApk(page, apkPath);
  const shares = await fetchShareUrls(page, folderId, uploaded.fileId);

  const result = {
    version,
    apk: apkPath,
    folderName: args.folder,
    folderId: String(folderId),
    fileId: uploaded.fileId,
    fileName: uploaded.fileName,
    folderUrl: shares.folderUrl,
    folderPwd: shares.folderPwd,
    fileUrl: shares.fileUrl,
    filePwd: shares.filePwd,
    updatedAt: new Date().toISOString(),
  };
  writeFileSync(RESULT_FILE, JSON.stringify(result, null, 2), 'utf8');
  console.log('\n发布完成：');
  console.log('  版本：v' + version);
  console.log('  文件夹分享：' + (shares.folderUrl || '(未获取到)'));
  console.log('  文件分享：' + (shares.fileUrl || '(未获取到)'));
  console.log('  元数据：' + RESULT_FILE);
} finally {
  if (context) await context.close().catch(() => {});
}
