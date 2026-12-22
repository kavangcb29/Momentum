import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { openMomentumDb } from './db.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const distDir = path.resolve(__dirname, '..', 'dist');
const indexHtmlPath = path.join(distDir, 'index.html');

const START_TIME = Date.now();
const API_TOKEN = process.env.MOMENTUM_API_TOKEN?.trim() || '';
const CORS_ORIGIN = process.env.MOMENTUM_CORS_ORIGIN?.trim() || '';
const ENV_WEBHOOK_URL = process.env.REMINDER_WEBHOOK_URL?.trim() || '';
const ENV_REMINDER_TZ = process.env.REMINDER_TZ?.trim() || 'Asia/Kolkata';

const MAX_BODY_BYTES = 10 * 1024 * 1024; // 10 MB

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
};

if (!fs.existsSync(indexHtmlPath)) {
  console.error(`[momentum] Missing ${indexHtmlPath}. Run "npm run build" before starting.`);
  process.exit(1);
}

const rawPort = process.env.PORT;
const parsedPort = rawPort ? Number.parseInt(rawPort, 10) : 4173;
const port = Number.isInteger(parsedPort) && parsedPort > 0 && parsedPort <= 65535 ? parsedPort : 4173;
const host = process.env.HOST?.trim() || '0.0.0.0';

const db = await openMomentumDb();
const sseClients = new Set();

function applyCors(res) {
  if (!CORS_ORIGIN) return;
  res.setHeader('Access-Control-Allow-Origin', CORS_ORIGIN);
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-API-Key');
}

function sendJson(res, status, data, extraHeaders = {}) {
  applyCors(res);
  const body = JSON.stringify(data);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    ...extraHeaders,
  });
  res.end(body);
}

function safeTokenMatch(provided, expected) {
  if (!expected) return true;
  if (!provided) return false;
  const a = Buffer.from(provided);
  const b = Buffer.from(expected);
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

function isAuthorized(req, reqUrl) {
  if (!API_TOKEN) return true;
  const auth = req.headers.authorization || '';
  if (auth.startsWith('Bearer ')) {
    return safeTokenMatch(auth.slice(7).trim(), API_TOKEN);
  }
  const apiKey = req.headers['x-api-key'];
  if (typeof apiKey === 'string') {
    return safeTokenMatch(apiKey.trim(), API_TOKEN);
  }
  const queryToken = reqUrl.searchParams.get('token');
  if (queryToken) {
    return safeTokenMatch(queryToken.trim(), API_TOKEN);
  }
  return false;
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        reject(new Error('PAYLOAD_TOO_LARGE'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (chunks.length === 0) {
        resolve({});
        return;
      }
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
      } catch {
        reject(new Error('INVALID_JSON'));
      }
    });
    req.on('error', reject);
  });
}

function broadcastEvent(eventName, data) {
  const frame = `event: ${eventName}\ndata: ${JSON.stringify(data)}\n\n`;
  for (const res of sseClients) {
    try {
      res.write(frame);
    } catch {
      sseClients.delete(res);
    }
  }
}

function getDatePartsInTz(date, timeZone) {
  try {
    const formatter = new Intl.DateTimeFormat('en-CA', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      weekday: 'short',
      hour12: false,
    });
    const parts = Object.fromEntries(formatter.formatToParts(date).map((p) => [p.type, p.value]));
    const hh = parts.hour === '24' ? '00' : parts.hour;
    return {
      dateStr: `${parts.year}-${parts.month}-${parts.day}`,
      timeHHMM: `${hh}:${parts.minute}`,
      weekday: parts.weekday,
    };
  } catch {
    const y = date.getFullYear();
    const m = String(date.getMonth() + 1).padStart(2, '0');
    const d = String(date.getDate()).padStart(2, '0');
    const hh = String(date.getHours()).padStart(2, '0');
    const mm = String(date.getMinutes()).padStart(2, '0');
    const weekday = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][date.getDay()];
    return { dateStr: `${y}-${m}-${d}`, timeHHMM: `${hh}:${mm}`, weekday };
  }
}

function isScheduledOnWeekday(habit, weekday) {
  if (!Array.isArray(habit.scheduled_days) || habit.scheduled_days.length === 0) return true;
  return habit.scheduled_days.includes(weekday);
}

function getTargetForHabit(habit) {
  if ((habit.kind === 'counter' || habit.kind === 'numeric') && Number(habit.target) > 0) {
    return Number(habit.target);
  }
  return 1;
}

function getHabitValue(habit, log) {
  if (log?.progress && typeof log.progress[habit.id] === 'number') {
    return log.progress[habit.id];
  }
  return Array.isArray(log?.completedHabitIds) && log.completedHabitIds.includes(habit.id)
    ? getTargetForHabit(habit)
    : 0;
}

function computeTotals(habits, log, dateStr) {
  const weekday = getDatePartsInTz(new Date(`${dateStr}T12:00:00`), getEffectiveReminderConfig().timezone).weekday;
  const skipped = new Set(Array.isArray(log?.skippedHabitIds) ? log.skippedHabitIds : []);
  const progress = { ...(log?.progress || {}) };
  const completedIds = [];
  let totalPoints = 0;
  let targetPoints = 0;

  for (const h of habits) {
    const scheduled = isScheduledOnWeekday(h, weekday);
    const isSkipped = skipped.has(h.id);
    const target = getTargetForHabit(h);
    const val = getHabitValue(h, { ...log, progress });
    const ratio = target > 0 ? Math.min(1, Math.max(0, val / target)) : 0;

    if (scheduled && !isSkipped) {
      targetPoints += Number(h.points) || 0;
    }

    if (h.kind === 'counter' || h.kind === 'numeric') {
      progress[h.id] = val;
      if (val >= target) {
        completedIds.push(h.id);
        totalPoints += Number(h.points) || 0;
      } else if (val > 0) {
        totalPoints += Math.round((Number(h.points) || 0) * ratio);
      }
    } else if (val >= 1) {
      completedIds.push(h.id);
      totalPoints += Number(h.points) || 0;
    }
  }

  return {
    completedHabitIds: completedIds,
    progress,
    skippedHabitIds: Array.from(skipped),
    totalPoints,
    targetPoints: targetPoints || Number(log?.targetPoints) || 0,
  };
}

function getEffectiveReminderConfig() {
  const stored = db.getSetting('reminderConfig') || {};
  return {
    browserEnabled: Boolean(stored.browserEnabled),
    webhookUrl: typeof stored.webhookUrl === 'string' && stored.webhookUrl.trim()
      ? stored.webhookUrl.trim()
      : ENV_WEBHOOK_URL,
    timezone: typeof stored.timezone === 'string' && stored.timezone.trim()
      ? stored.timezone.trim()
      : ENV_REMINDER_TZ,
    updatedAt: stored.updatedAt || null,
  };
}

function isAllowedWebhookUrl(rawUrl) {
  try {
    const parsed = new URL(rawUrl);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

async function sendWebhookNotification(webhookUrl, title, message, extra = {}) {
  if (!isAllowedWebhookUrl(webhookUrl)) {
    throw new Error('Webhook URL must start with http:// or https://');
  }
  const lower = webhookUrl.toLowerCase();
  const isDiscord = lower.includes('discord.com/api/webhooks') || lower.includes('discordapp.com/api/webhooks');
  const isNtfy = lower.includes('ntfy.sh/') || lower.includes('/ntfy/');

  if (isDiscord) {
    const res = await fetch(webhookUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ content: `**${title}**\n${message}` }),
    });
    if (!res.ok) throw new Error(`Discord webhook responded ${res.status}`);
    return;
  }

  if (isNtfy) {
    const res = await fetch(webhookUrl, {
      method: 'POST',
      headers: {
        Title: title,
        Tags: 'zap,momentum',
      },
      body: message,
    });
    if (!res.ok) throw new Error(`ntfy responded ${res.status}`);
    return;
  }

  const res = await fetch(webhookUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ title, message, source: 'momentum', ...extra }),
  });
  if (!res.ok) throw new Error(`Webhook responded ${res.status}`);
}

async function checkAndSendReminders() {
  const cfg = getEffectiveReminderConfig();
  if (!cfg.webhookUrl) return;

  const { dateStr, timeHHMM, weekday } = getDatePartsInTz(new Date(), cfg.timezone);
  const habits = db.getActiveHabits();
  const todayLog = db.getLog(dateStr);
  if (todayLog?.isRestDay) return;

  const completed = new Set(todayLog?.completedHabitIds || []);
  const skipped = new Set(todayLog?.skippedHabitIds || []);

  for (const h of habits) {
    if (!h.reminderTime || h.reminderTime !== timeHHMM) continue;
    if (!isScheduledOnWeekday(h, weekday)) continue;
    if (completed.has(h.id) || skipped.has(h.id)) continue;

    const sentKey = `reminder_sent:${dateStr}:${h.id}`;
    if (db.getMeta(sentKey)) continue;

    try {
      const target = getTargetForHabit(h);
      const val = getHabitValue(h, todayLog);
      const detail = h.kind === 'counter' || h.kind === 'numeric'
        ? `Progress: ${val}/${target}${h.unit ? ` ${h.unit}` : ''}`
        : h.minimum_resilient || `Worth +${h.points} pts today.`;
      await sendWebhookNotification(
        cfg.webhookUrl,
        `Momentum: ${h.icon || '⚡'} ${h.name}`,
        detail,
        { habitId: h.id, date: dateStr, time: timeHHMM }
      );
      db.setMeta(sentKey, new Date().toISOString());
    } catch (err) {
      console.warn(`[momentum-reminders] Failed for ${h.id}:`, err?.message || err);
    }
  }
}

async function handleApi(req, res, reqUrl) {
  const pathname = reqUrl.pathname;
  const method = req.method || 'GET';

  if (method === 'OPTIONS') {
    applyCors(res);
    res.writeHead(204);
    res.end();
    return;
  }

  // Public health check (no sensitive data)
  if (pathname === '/api/health' && method === 'GET') {
    const health = db.getHealth();
    const cfg = getEffectiveReminderConfig();
    sendJson(res, 200, {
      ok: true,
      service: 'momentum',
      engine: health.engine,
      counts: health.counts,
      authRequired: Boolean(API_TOKEN),
      remindersConfigured: Boolean(cfg.webhookUrl),
      serverTime: new Date().toISOString(),
      uptimeSec: Math.floor((Date.now() - START_TIME) / 1000),
    });
    return;
  }

  if (!isAuthorized(req, reqUrl)) {
    sendJson(res, 401, { ok: false, error: 'Unauthorized: missing or invalid API token' });
    return;
  }

  // SSE live updates stream
  if (pathname === '/api/events' && method === 'GET') {
    applyCors(res);
    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    });
    res.write(`event: ready\ndata: ${JSON.stringify({ serverTime: new Date().toISOString(), engine: db.engine })}\n\n`);
    sseClients.add(res);
    req.on('close', () => sseClients.delete(res));
    return;
  }

  // Delta sync pull
  if (pathname === '/api/sync' && method === 'GET') {
    const since = reqUrl.searchParams.get('since') || '';
    const changes = db.pullChanges(since);
    sendJson(res, 200, {
      ok: true,
      engine: db.engine,
      serverTime: new Date().toISOString(),
      ...changes,
    });
    return;
  }

  // Delta sync push
  if (pathname === '/api/sync' && method === 'POST') {
    let body;
    try {
      body = await readJsonBody(req);
    } catch (err) {
      const code = err?.message === 'PAYLOAD_TOO_LARGE' ? 413 : 400;
      sendJson(res, code, { ok: false, error: err?.message || 'Invalid request body' });
      return;
    }

    const result = db.pushChanges(body);
    if (result.applied > 0) {
      broadcastEvent('sync', { serverTime: result.serverTime, applied: result.applied });
    }
    sendJson(res, 200, { ok: true, engine: db.engine, ...result });
    return;
  }

  // Automation: active habits list
  if (pathname === '/api/habits' && method === 'GET') {
    sendJson(res, 200, { ok: true, habits: db.getActiveHabits() });
    return;
  }

  // Automation: today's status summary
  if (pathname === '/api/today' && method === 'GET') {
    const cfg = getEffectiveReminderConfig();
    const fallbackToday = getDatePartsInTz(new Date(), cfg.timezone);
    const dateParam = reqUrl.searchParams.get('date');
    const dateStr = dateParam && /^\d{4}-\d{2}-\d{2}$/.test(dateParam) ? dateParam : fallbackToday.dateStr;
    const weekday = getDatePartsInTz(new Date(`${dateStr}T12:00:00`), cfg.timezone).weekday;
    const habits = db.getActiveHabits();
    const log = db.getLog(dateStr);
    const totals = computeTotals(habits, log, dateStr);
    const skipped = new Set(totals.skippedHabitIds);
    const done = new Set(totals.completedHabitIds);

    sendJson(res, 200, {
      ok: true,
      date: dateStr,
      weekday,
      isRestDay: Boolean(log?.isRestDay),
      totalPoints: totals.totalPoints,
      targetPoints: totals.targetPoints,
      completedCount: totals.completedHabitIds.length,
      habits: habits.map((h) => ({
        id: h.id,
        name: h.name,
        category: h.category,
        kind: h.kind || 'binary',
        points: h.points,
        target: getTargetForHabit(h),
        unit: h.unit || null,
        scheduledToday: isScheduledOnWeekday(h, weekday),
        completed: done.has(h.id),
        skipped: skipped.has(h.id),
        value: getHabitValue(h, log),
      })),
    });
    return;
  }

  // Automation: check / increment / set / skip a single habit
  const checkMatch = pathname.match(/^\/api\/habits\/([^/]+)\/check$/);
  if (checkMatch && method === 'POST') {
    let habitId;
    try {
      habitId = decodeURIComponent(checkMatch[1]);
    } catch {
      sendJson(res, 400, { ok: false, error: 'Invalid habit ID' });
      return;
    }

    const habits = db.getActiveHabits();
    const habit = habits.find((h) => h.id === habitId);
    if (!habit) {
      sendJson(res, 404, { ok: false, error: `Habit "${habitId}" not found` });
      return;
    }

    let body;
    try {
      body = await readJsonBody(req);
    } catch {
      sendJson(res, 400, { ok: false, error: 'Invalid JSON body' });
      return;
    }

    const cfg = getEffectiveReminderConfig();
    const dateStr =
      typeof body.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(body.date)
        ? body.date
        : getDatePartsInTz(new Date(), cfg.timezone).dateStr;

    const now = new Date().toISOString();
    const existingLog = db.getLog(dateStr) || {
      date: dateStr,
      completedHabitIds: [],
      progress: {},
      skippedHabitIds: [],
      totalPoints: 0,
      targetPoints: habits.reduce((s, h) => s + (Number(h.points) || 0), 0),
      memorableMoment: '',
      isRestDay: false,
    };

    const mode = body.mode || (typeof body.delta === 'number' ? 'inc' : typeof body.value === 'number' ? 'set' : 'toggle');
    const progress = { ...(existingLog.progress || {}) };
    const skipped = new Set(Array.isArray(existingLog.skippedHabitIds) ? existingLog.skippedHabitIds : []);
    const target = getTargetForHabit(habit);
    const currentVal = getHabitValue(habit, existingLog);
    const step = Number(habit.step) > 0 ? Number(habit.step) : 1;

    if (mode === 'skip') {
      skipped.add(habit.id);
    } else if (mode === 'unskip') {
      skipped.delete(habit.id);
    } else if (mode === 'inc') {
      skipped.delete(habit.id);
      const delta = typeof body.delta === 'number' ? body.delta : step;
      progress[habit.id] = Math.max(0, currentVal + delta);
    } else if (mode === 'set') {
      skipped.delete(habit.id);
      progress[habit.id] = Math.max(0, Number(body.value) || 0);
    } else {
      // toggle
      skipped.delete(habit.id);
      progress[habit.id] = currentVal >= target ? 0 : target;
    }

    const draftLog = {
      ...existingLog,
      progress,
      skippedHabitIds: Array.from(skipped),
      updatedAt: now,
      deletedAt: null,
    };
    const totals = computeTotals(habits, draftLog, dateStr);
    const updatedLog = { ...draftLog, ...totals };

    const pushPayload = { logs: [updatedLog] };
    if (typeof body.note === 'string') {
      pushPayload.habitNotes = [
        {
          id: `${dateStr}__${habit.id}`,
          habitId: habit.id,
          date: dateStr,
          note: body.note,
          updatedAt: now,
          deletedAt: null,
        },
      ];
    }

    const resPush = db.pushChanges(pushPayload);
    broadcastEvent('sync', { serverTime: resPush.serverTime, applied: resPush.applied, habitId: habit.id, date: dateStr });

    sendJson(res, 200, {
      ok: true,
      habitId: habit.id,
      date: dateStr,
      value: updatedLog.progress[habit.id] ?? (updatedLog.completedHabitIds.includes(habit.id) ? target : 0),
      completed: updatedLog.completedHabitIds.includes(habit.id),
      skipped: updatedLog.skippedHabitIds.includes(habit.id),
      totalPoints: updatedLog.totalPoints,
      targetPoints: updatedLog.targetPoints,
      log: updatedLog,
    });
    return;
  }

  // Reminder config
  if (pathname === '/api/reminders/config' && method === 'GET') {
    const cfg = getEffectiveReminderConfig();
    sendJson(res, 200, {
      ok: true,
      config: {
        browserEnabled: cfg.browserEnabled,
        hasWebhook: Boolean(cfg.webhookUrl),
        webhookPreview: cfg.webhookUrl ? `${cfg.webhookUrl.slice(0, 28)}...` : '',
        timezone: cfg.timezone,
        updatedAt: cfg.updatedAt,
      },
    });
    return;
  }

  if (pathname === '/api/reminders/config' && method === 'PUT') {
    let body;
    try {
      body = await readJsonBody(req);
    } catch {
      sendJson(res, 400, { ok: false, error: 'Invalid JSON body' });
      return;
    }

    const prev = db.getSetting('reminderConfig') || {};
    const nextWebhook =
      typeof body.webhookUrl === 'string'
        ? body.webhookUrl.trim()
        : (prev.webhookUrl || '');

    if (nextWebhook && !isAllowedWebhookUrl(nextWebhook)) {
      sendJson(res, 400, { ok: false, error: 'Webhook URL must start with http:// or https://' });
      return;
    }

    const saved = db.setSetting('reminderConfig', {
      browserEnabled: Boolean(body.browserEnabled ?? prev.browserEnabled),
      webhookUrl: nextWebhook,
      timezone: typeof body.timezone === 'string' && body.timezone.trim()
        ? body.timezone.trim()
        : (prev.timezone || ENV_REMINDER_TZ),
      updatedAt: new Date().toISOString(),
    });
    broadcastEvent('sync', { serverTime: saved.updatedAt, applied: 1 });
    sendJson(res, 200, { ok: true, hasWebhook: Boolean(saved.webhookUrl), timezone: saved.timezone });
    return;
  }

  if (pathname === '/api/reminders/test' && method === 'POST') {
    const cfg = getEffectiveReminderConfig();
    if (!cfg.webhookUrl) {
      sendJson(res, 400, { ok: false, error: 'Configure a webhook URL first (ntfy, Discord, or custom HTTP endpoint).' });
      return;
    }
    try {
      await sendWebhookNotification(
        cfg.webhookUrl,
        'Momentum Test Reminder',
        'Your HomeDroid reminder webhook is connected and working!'
      );
      sendJson(res, 200, { ok: true, sent: true });
    } catch (err) {
      sendJson(res, 502, { ok: false, error: err?.message || 'Failed to send test webhook' });
    }
    return;
  }

  // Export portable JSON snapshot
  if (pathname === '/api/export' && method === 'GET') {
    const snap = db.getFullSnapshot();
    const dateStamp = getDatePartsInTz(new Date(), getEffectiveReminderConfig().timezone).dateStr;
    sendJson(res, 200, snap, {
      'Content-Disposition': `attachment; filename="momentum-export-${dateStamp}.json"`,
    });
    return;
  }

  // Bulk import snapshot
  if (pathname === '/api/import' && method === 'POST') {
    let body;
    try {
      body = await readJsonBody(req);
    } catch (err) {
      sendJson(res, 400, { ok: false, error: err?.message || 'Invalid JSON body' });
      return;
    }

    const logsArr = Array.isArray(body.logs)
      ? body.logs
      : body.logs && typeof body.logs === 'object'
        ? Object.values(body.logs)
        : [];
    const settingsMap = {};
    if (body.settings && typeof body.settings === 'object') {
      settingsMap.app = body.settings;
    }
    if (body.reminderConfig && typeof body.reminderConfig === 'object') {
      settingsMap.reminderConfig = body.reminderConfig;
    }

    const result = db.pushChanges({
      habits: Array.isArray(body.habits) ? body.habits : [],
      logs: logsArr,
      habitNotes: Array.isArray(body.habitNotes) ? body.habitNotes : [],
      settings: settingsMap,
    });
    if (result.applied > 0) {
      broadcastEvent('sync', { serverTime: result.serverTime, applied: result.applied });
    }
    sendJson(res, 200, { ok: true, ...result });
    return;
  }

  // Safe live SQLite backup download
  if (pathname === '/api/backup/sqlite' && method === 'GET') {
    const backupFile = db.createBackupFile();
    const dateStamp = getDatePartsInTz(new Date(), getEffectiveReminderConfig().timezone).dateStr;
    const ext = db.engine === 'sqlite' ? 'db' : 'json';
    const contentType = db.engine === 'sqlite' ? 'application/x-sqlite3' : 'application/json; charset=utf-8';
    const stat = fs.statSync(backupFile);

    applyCors(res);
    res.writeHead(200, {
      'Content-Type': contentType,
      'Content-Length': stat.size,
      'Content-Disposition': `attachment; filename="momentum-backup-${dateStamp}.${ext}"`,
      'Cache-Control': 'no-store',
    });

    const stream = fs.createReadStream(backupFile);
    const cleanup = () => {
      fs.unlink(backupFile, () => {});
    };
    stream.on('end', cleanup);
    stream.on('error', cleanup);
    res.on('close', cleanup);
    stream.pipe(res);
    return;
  }

  sendJson(res, 404, { ok: false, error: `Unknown API route: ${method} ${pathname}` });
}

function sendFile(req, res, filePath, cacheControl) {
  const ext = path.extname(filePath).toLowerCase();
  const contentType = MIME_TYPES[ext] || 'application/octet-stream';

  fs.stat(filePath, (statErr, stat) => {
    if (statErr || !stat.isFile()) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Not Found');
      return;
    }

    res.writeHead(200, {
      'Content-Type': contentType,
      'Content-Length': stat.size,
      'Cache-Control': cacheControl,
      'X-Content-Type-Options': 'nosniff',
    });

    if (req.method === 'HEAD') {
      res.end();
      return;
    }

    const stream = fs.createReadStream(filePath);
    stream.on('error', () => {
      if (!res.headersSent) {
        res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
      }
      res.end('Internal Server Error');
    });
    stream.pipe(res);
  });
}

const server = http.createServer(async (req, res) => {
  let reqUrl;
  let pathname;
  try {
    reqUrl = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
    pathname = decodeURIComponent(reqUrl.pathname);
  } catch {
    res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Bad Request');
    return;
  }

  if (pathname.startsWith('/api/')) {
    try {
      await handleApi(req, res, reqUrl);
    } catch (err) {
      console.error('[momentum-api] Unhandled error:', err);
      if (!res.headersSent) {
        sendJson(res, 500, { ok: false, error: 'Internal server error' });
      }
    }
    return;
  }

  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.writeHead(405, { 'Content-Type': 'text/plain; charset=utf-8', Allow: 'GET, HEAD' });
    res.end('Method Not Allowed');
    return;
  }

  const normalized = path.posix.normalize(pathname);
  const candidate = path.resolve(distDir, '.' + normalized);

  if (candidate !== distDir && !candidate.startsWith(distDir + path.sep)) {
    res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Forbidden');
    return;
  }

  const isAsset = normalized.startsWith('/assets/');
  const isSwOrManifest = normalized === '/sw.js' || normalized === '/manifest.webmanifest';
  const cacheControl = isAsset
    ? 'public, max-age=31536000, immutable'
    : isSwOrManifest || normalized === '/index.html'
      ? 'no-cache'
      : 'public, max-age=3600';

  if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
    sendFile(req, res, candidate, cacheControl);
    return;
  }

  if (path.extname(normalized)) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Not Found');
    return;
  }

  // SPA fallback
  sendFile(req, res, indexHtmlPath, 'no-cache');
});

const heartbeatTimer = setInterval(() => {
  broadcastEvent('ping', { t: Date.now() });
}, 25000);
heartbeatTimer.unref();

const reminderTimer = setInterval(() => {
  checkAndSendReminders().catch((err) => {
    console.warn('[momentum-reminders] Tick error:', err?.message || err);
  });
}, 60000);
reminderTimer.unref();

server.listen(port, host, () => {
  console.log(
    `[momentum] Serving dist/ + ${db.engine.toUpperCase()} API at http://${host}:${port} (data: ${db.dataDir}, auth: ${API_TOKEN ? 'token' : 'open/tailnet'})`
  );
});

function shutdown(signal) {
  console.log(`[momentum] Received ${signal}, shutting down...`);
  clearInterval(heartbeatTimer);
  clearInterval(reminderTimer);
  for (const res of sseClients) {
    try {
      res.end();
    } catch {
      // ignore
    }
  }
  sseClients.clear();
  server.close(() => {
    try {
      db.close();
    } catch {
      // ignore
    }
    process.exit(0);
  });
  setTimeout(() => process.exit(1), 5000).unref();
}

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
