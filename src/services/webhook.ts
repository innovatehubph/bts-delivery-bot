/**
 * Webhook Server for BTS Delivery Bot
 * Receives notifications from BTS Delivery backend and forwards to Telegram users
 */

import http from "http";
import { URL } from "url";
import { Bot, Context } from "grammy";
import { NotificationService } from "./notifications";
import { db } from "./database";
import { logger } from "../utils/logger";

// PORT will be set when startWebhookServer is called
let PORT: number | string = 5008;
const API_KEY = process.env.BTS_API_KEY || "bts_internal_api_key_2024";

let notificationService: NotificationService;
let botInstance: Bot<Context>;

/**
 * Start the webhook server
 */
export function startWebhookServer(bot?: Bot<any>) {
  // Set PORT from env
  PORT = process.env.WEBHOOK_PORT || 5008;
  
  if (bot) {
    botInstance = bot as Bot<Context>;
    notificationService = new NotificationService(botInstance);
  }

  const server = http.createServer(async (req, res) => {
    // CORS headers
    res.setHeader("Access-Control-Allow-Origin", "*");
    res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
    res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization, X-API-Key");

    if (req.method === "OPTIONS") {
      res.writeHead(200);
      res.end();
      return;
    }

    const url = new URL(req.url!, `http://localhost:${PORT}`);

    // Health check
    if (url.pathname === "/health" && req.method === "GET") {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ status: "ok", service: "bts-delivery-bot" }));
      return;
    }

    // Verify API key
    const apiKey = req.headers["x-api-key"] || req.headers["authorization"]?.replace("Bearer ", "");
    if (apiKey !== API_KEY) {
      res.writeHead(401, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ error: "Unauthorized" }));
      return;
    }

    try {
      // Parse body for POST requests
      let body: any = {};
      if (req.method === "POST") {
        body = await parseBody(req);
      }

      // Route handlers
      switch (url.pathname) {
        case "/api/notify":
          await handleNotify(body, res);
          break;

        case "/api/notify/bulk":
          await handleBulkNotify(body, res);
          break;

        case "/api/broadcast":
          await handleBroadcast(body, res);
          break;

        case "/api/link-code":
          await handleCreateLinkCode(body, res);
          break;

        case "/api/check-link":
          await handleCheckLink(url, res);
          break;

        case "/api/send-location":
          await handleSendLocation(body, res);
          break;

        case "/api/send-photo":
          await handleSendPhoto(body, res);
          break;

        default:
          res.writeHead(404, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ error: "Not found" }));
      }
    } catch (error: any) {
      logger.error("Webhook error:", error);
      res.writeHead(500, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ error: error.message }));
    }
  });

  server.listen(PORT, () => {
    logger.info(`Webhook server listening on port ${PORT}`);
  });

  return server;
}

/**
 * Parse request body
 */
function parseBody(req: http.IncomingMessage): Promise<any> {
  return new Promise((resolve, reject) => {
    let data = "";
    req.on("data", chunk => data += chunk);
    req.on("end", () => {
      try {
        resolve(data ? JSON.parse(data) : {});
      } catch (e) {
        reject(new Error("Invalid JSON"));
      }
    });
    req.on("error", reject);
  });
}

/**
 * Send single notification
 * POST /api/notify
 * Body: { type, userId, data }
 */
async function handleNotify(body: any, res: http.ServerResponse) {
  const { type, userId, data } = body;

  if (!type || !userId) {
    res.writeHead(400, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ error: "Missing type or userId" }));
    return;
  }

  const success = await notificationService.sendNotification({
    type,
    userId,
    data: data || {},
  });

  res.writeHead(200, { "Content-Type": "application/json" });
  res.end(JSON.stringify({ success, userId, type }));
}

/**
 * Send bulk notifications
 * POST /api/notify/bulk
 * Body: { notifications: [{ type, userId, data }] }
 */
async function handleBulkNotify(body: any, res: http.ServerResponse) {
  const { notifications } = body;

  if (!Array.isArray(notifications)) {
    res.writeHead(400, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ error: "notifications must be an array" }));
    return;
  }

  const results = await Promise.all(
    notifications.map(n => 
      notificationService.sendNotification({
        type: n.type,
        userId: n.userId,
        data: n.data || {},
      })
    )
  );

  const sent = results.filter(r => r).length;

  res.writeHead(200, { "Content-Type": "application/json" });
  res.end(JSON.stringify({ 
    success: true, 
    total: notifications.length,
    sent,
    failed: notifications.length - sent
  }));
}

/**
 * Broadcast to all users with specific role
 * POST /api/broadcast
 * Body: { role, type, data }
 */
async function handleBroadcast(body: any, res: http.ServerResponse) {
  const { role, type, data } = body;

  if (!role || !type) {
    res.writeHead(400, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ error: "Missing role or type" }));
    return;
  }

  const sent = await notificationService.broadcastToRole(role, type, data || {});

  res.writeHead(200, { "Content-Type": "application/json" });
  res.end(JSON.stringify({ success: true, role, sent }));
}

/**
 * Create link code for user
 * POST /api/link-code
 * Body: { userId, role }
 */
async function handleCreateLinkCode(body: any, res: http.ServerResponse) {
  const { userId, role } = body;

  if (!userId) {
    res.writeHead(400, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ error: "Missing userId" }));
    return;
  }

  const code = await db.createLinkCode(userId, role || "customer");
  const botUsername = "btsdeliverybot";
  const deepLink = `https://t.me/${botUsername}?start=link_${code}`;

  res.writeHead(200, { "Content-Type": "application/json" });
  res.end(JSON.stringify({ 
    success: true, 
    code, 
    deepLink,
    expiresIn: "5 minutes"
  }));
}

/**
 * Check if user has telegram linked
 * GET /api/check-link?userId=123
 */
async function handleCheckLink(url: URL, res: http.ServerResponse) {
  const userId = url.searchParams.get("userId");

  if (!userId) {
    res.writeHead(400, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ error: "Missing userId" }));
    return;
  }

  const link = await db.getTelegramLinkByUserId(parseInt(userId));

  res.writeHead(200, { "Content-Type": "application/json" });
  res.end(JSON.stringify({ 
    linked: !!link,
    username: link?.username || null,
    linkedAt: link?.linked_at || null
  }));
}

/**
 * Send location to user
 * POST /api/send-location
 * Body: { userId, latitude, longitude, caption? }
 */
async function handleSendLocation(body: any, res: http.ServerResponse) {
  const { userId, latitude, longitude, caption } = body;

  if (!userId || !latitude || !longitude) {
    res.writeHead(400, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ error: "Missing required fields" }));
    return;
  }

  const success = await notificationService.sendLocation(
    userId,
    latitude,
    longitude,
    caption
  );

  res.writeHead(200, { "Content-Type": "application/json" });
  res.end(JSON.stringify({ success }));
}

/**
 * Send photo to user
 * POST /api/send-photo
 * Body: { userId, photoUrl, caption? }
 */
async function handleSendPhoto(body: any, res: http.ServerResponse) {
  const { userId, photoUrl, caption } = body;

  if (!userId || !photoUrl) {
    res.writeHead(400, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ error: "Missing required fields" }));
    return;
  }

  const success = await notificationService.sendPhoto(userId, photoUrl, caption);

  res.writeHead(200, { "Content-Type": "application/json" });
  res.end(JSON.stringify({ success }));
}
