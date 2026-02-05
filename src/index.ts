/**
 * BTS Delivery Telegram Bot
 * @description Personalized notifications and account management for BTS Delivery users
 * @author BTS Delivery Team
 */

import { Bot, Context, session, GrammyError, HttpError } from "grammy";
import { Menu } from "@grammyjs/menu";
import dotenv from "dotenv";
import { logger } from "./utils/logger";
import { db } from "./services/database";
import { registerCommands } from "./handlers/commands";
import { registerCallbacks } from "./handlers/callbacks";
import { NotificationService } from "./services/notifications";
import { startWebhookServer } from "./services/webhook";

dotenv.config();

// Session data interface
interface SessionData {
  linkCode?: string;
  awaitingCode?: boolean;
  role?: string;
  userId?: number;
}

// Custom context with session
export type BotContext = Context & { session: SessionData };

// Initialize bot
const bot = new Bot<BotContext>(process.env.BOT_TOKEN!);

// Session middleware
bot.use(session({
  initial: (): SessionData => ({
    awaitingCode: false,
  }),
}));

// Error handling
bot.catch((err) => {
  const ctx = err.ctx;
  logger.error(`Error while handling update ${ctx.update.update_id}:`);
  const e = err.error;
  
  if (e instanceof GrammyError) {
    logger.error("Error in request:", e.description);
  } else if (e instanceof HttpError) {
    logger.error("Could not contact Telegram:", e);
  } else {
    logger.error("Unknown error:", e);
  }
});

// Start command
bot.command("start", async (ctx) => {
  const startParam = ctx.match; // Deep link parameter
  
  if (startParam && startParam.startsWith("link_")) {
    // Deep link account linking
    const linkCode = startParam.replace("link_", "");
    await handleLinkCode(ctx, linkCode);
    return;
  }
  
  // Check if already linked
  const existingLink = await db.getTelegramLink(ctx.from!.id);
  
  if (existingLink) {
    const user = await db.getUserById(existingLink.user_id);
    await ctx.reply(
      `👋 Welcome back, ${user?.full_name || "there"}!\n\n` +
      `Your BTS Delivery account is linked.\n` +
      `Role: ${existingLink.role?.toUpperCase() || "USER"}\n\n` +
      `Use /help to see available commands.`,
      { parse_mode: "HTML" }
    );
    return;
  }
  
  // New user - show welcome message
  await ctx.reply(
    `🚚 <b>Welcome to BTS Delivery Bot!</b>\n\n` +
    `I'll send you real-time updates about your orders, deliveries, and earnings.\n\n` +
    `<b>To get started:</b>\n` +
    `1️⃣ Open BTS Delivery app or website\n` +
    `2️⃣ Go to Settings → Telegram Notifications\n` +
    `3️⃣ Click "Connect Telegram"\n` +
    `4️⃣ Send me the 6-digit code\n\n` +
    `Or if you have a code, send it now! 📲`,
    { parse_mode: "HTML" }
  );
  
  ctx.session.awaitingCode = true;
});

// Help command
bot.command("help", async (ctx) => {
  const link = await db.getTelegramLink(ctx.from!.id);
  
  let commands = `
🚚 <b>BTS Delivery Bot Commands</b>

<b>General:</b>
/start - Start the bot
/help - Show this help
/status - Check connection status
/settings - Notification preferences
/unlink - Disconnect account
`;

  if (link?.role === "rider") {
    commands += `
<b>🏍️ Rider Commands:</b>
/online - Go online for deliveries
/offline - Go offline
/earnings - View your earnings
/quests - Active quests & bonuses
/sos - Emergency alert
`;
  }
  
  if (link?.role === "customer") {
    commands += `
<b>🛒 Customer Commands:</b>
/track - Track current order
/orders - Order history
/support - Contact support
`;
  }
  
  if (link?.role === "vendor") {
    commands += `
<b>🍽️ Vendor Commands:</b>
/pending - Pending orders
/menu - Manage menu
/stats - Today's statistics
`;
  }
  
  if (link?.role === "admin") {
    commands += `
<b>👨‍💼 Admin Commands:</b>
/broadcast - Send announcement
/metrics - System metrics
/alerts - Recent alerts
`;
  }

  await ctx.reply(commands, { parse_mode: "HTML" });
});

// Status command
bot.command("status", async (ctx) => {
  const link = await db.getTelegramLink(ctx.from!.id);
  
  if (!link) {
    await ctx.reply(
      "❌ Your account is not linked.\n\n" +
      "Use /start to connect your BTS Delivery account."
    );
    return;
  }
  
  const user = await db.getUserById(link.user_id);
  const prefs = await db.getNotificationPreferences(link.user_id);
  
  await ctx.reply(
    `✅ <b>Account Connected</b>\n\n` +
    `👤 Name: ${user?.full_name || "N/A"}\n` +
    `📧 Email: ${user?.email || "N/A"}\n` +
    `🎭 Role: ${link.role?.toUpperCase() || "USER"}\n` +
    `📅 Linked: ${new Date(link.linked_at).toLocaleDateString()}\n\n` +
    `<b>Notification Settings:</b>\n` +
    `📦 Orders: ${prefs?.orders !== false ? "✅" : "❌"}\n` +
    `💰 Earnings: ${prefs?.earnings !== false ? "✅" : "❌"}\n` +
    `🎁 Promotions: ${prefs?.promotions !== false ? "✅" : "❌"}\n` +
    `🚨 Alerts: ${prefs?.alerts !== false ? "✅" : "❌"}`,
    { parse_mode: "HTML" }
  );
});

// Settings command with inline keyboard
bot.command("settings", async (ctx) => {
  const link = await db.getTelegramLink(ctx.from!.id);
  
  if (!link) {
    await ctx.reply("❌ Please link your account first using /start");
    return;
  }
  
  const prefs = await db.getNotificationPreferences(link.user_id);
  
  await ctx.reply(
    "⚙️ <b>Notification Settings</b>\n\n" +
    "Toggle which notifications you want to receive:",
    {
      parse_mode: "HTML",
      reply_markup: {
        inline_keyboard: [
          [
            { 
              text: `${prefs?.orders !== false ? "✅" : "❌"} Order Updates`, 
              callback_data: "toggle_orders" 
            }
          ],
          [
            { 
              text: `${prefs?.earnings !== false ? "✅" : "❌"} Earnings`, 
              callback_data: "toggle_earnings" 
            }
          ],
          [
            { 
              text: `${prefs?.promotions !== false ? "✅" : "❌"} Promotions`, 
              callback_data: "toggle_promotions" 
            }
          ],
          [
            { 
              text: `${prefs?.alerts !== false ? "✅" : "❌"} System Alerts`, 
              callback_data: "toggle_alerts" 
            }
          ],
          [
            { text: "🔙 Done", callback_data: "settings_done" }
          ]
        ]
      }
    }
  );
});

// Unlink command
bot.command("unlink", async (ctx) => {
  const link = await db.getTelegramLink(ctx.from!.id);
  
  if (!link) {
    await ctx.reply("❌ Your account is not linked.");
    return;
  }
  
  await ctx.reply(
    "⚠️ Are you sure you want to disconnect your BTS Delivery account?\n\n" +
    "You will stop receiving notifications.",
    {
      reply_markup: {
        inline_keyboard: [
          [
            { text: "✅ Yes, Disconnect", callback_data: "confirm_unlink" },
            { text: "❌ Cancel", callback_data: "cancel_unlink" }
          ]
        ]
      }
    }
  );
});

// Handle text messages (for link codes)
bot.on("message:text", async (ctx) => {
  const text = ctx.message.text.trim().toUpperCase();
  
  // Check if it looks like a link code (6 alphanumeric characters)
  if (/^[A-Z0-9]{6}$/.test(text)) {
    await handleLinkCode(ctx, text);
    return;
  }
  
  // If awaiting code, remind them
  if (ctx.session.awaitingCode) {
    await ctx.reply(
      "📝 Please enter your 6-digit link code from the BTS Delivery app.\n\n" +
      "The code looks like: ABC123"
    );
  }
});

// Handle link code
async function handleLinkCode(ctx: BotContext, code: string) {
  try {
    const linkData = await db.verifyLinkCode(code);
    
    if (!linkData) {
      await ctx.reply(
        "❌ Invalid or expired code.\n\n" +
        "Please get a new code from the BTS Delivery app."
      );
      return;
    }
    
    // Check if already linked to another account
    const existingLink = await db.getTelegramLink(ctx.from!.id);
    if (existingLink) {
      await ctx.reply(
        "⚠️ Your Telegram is already linked to a BTS account.\n\n" +
        "Use /unlink first to disconnect, then try again."
      );
      return;
    }
    
    // Create the link
    await db.createTelegramLink({
      user_id: linkData.user_id,
      telegram_id: ctx.from!.id,
      chat_id: ctx.chat!.id,
      username: ctx.from!.username || null,
      role: linkData.role,
    });
    
    // Mark code as used
    await db.markCodeUsed(code);
    
    // Get user info
    const user = await db.getUserById(linkData.user_id);
    
    await ctx.reply(
      `🎉 <b>Account Linked Successfully!</b>\n\n` +
      `Welcome, ${user?.full_name || "there"}! 👋\n\n` +
      `You'll now receive notifications for:\n` +
      `📦 Order updates\n` +
      `💰 Earnings & payments\n` +
      `🎁 Promotions & quests\n` +
      `🚨 Important alerts\n\n` +
      `Use /settings to customize your preferences.\n` +
      `Use /help to see all available commands.`,
      { parse_mode: "HTML" }
    );
    
    ctx.session.awaitingCode = false;
    ctx.session.userId = linkData.user_id;
    ctx.session.role = linkData.role;
    
    logger.info(`Account linked: User ${linkData.user_id} -> Telegram ${ctx.from!.id}`);
    
  } catch (error) {
    logger.error("Link code error:", error);
    await ctx.reply("❌ Something went wrong. Please try again.");
  }
}

// Callback query handlers
bot.callbackQuery(/^toggle_/, async (ctx) => {
  const link = await db.getTelegramLink(ctx.from!.id);
  if (!link) {
    await ctx.answerCallbackQuery("Please link your account first");
    return;
  }
  
  const setting = ctx.callbackQuery.data.replace("toggle_", "");
  await db.toggleNotificationPreference(link.user_id, setting);
  
  // Refresh the settings message
  const prefs = await db.getNotificationPreferences(link.user_id);
  
  await ctx.editMessageReplyMarkup({
    reply_markup: {
      inline_keyboard: [
        [{ text: `${prefs?.orders !== false ? "✅" : "❌"} Order Updates`, callback_data: "toggle_orders" }],
        [{ text: `${prefs?.earnings !== false ? "✅" : "❌"} Earnings`, callback_data: "toggle_earnings" }],
        [{ text: `${prefs?.promotions !== false ? "✅" : "❌"} Promotions`, callback_data: "toggle_promotions" }],
        [{ text: `${prefs?.alerts !== false ? "✅" : "❌"} System Alerts`, callback_data: "toggle_alerts" }],
        [{ text: "🔙 Done", callback_data: "settings_done" }]
      ]
    }
  });
  
  await ctx.answerCallbackQuery(`${setting} notifications toggled`);
});

bot.callbackQuery("settings_done", async (ctx) => {
  await ctx.editMessageText("✅ Settings saved!");
  await ctx.answerCallbackQuery();
});

bot.callbackQuery("confirm_unlink", async (ctx) => {
  const link = await db.getTelegramLink(ctx.from!.id);
  if (link) {
    await db.deleteTelegramLink(ctx.from!.id);
    await ctx.editMessageText(
      "✅ Account disconnected.\n\n" +
      "You will no longer receive notifications.\n" +
      "Use /start to reconnect anytime."
    );
    logger.info(`Account unlinked: Telegram ${ctx.from!.id}`);
  }
  await ctx.answerCallbackQuery();
});

bot.callbackQuery("cancel_unlink", async (ctx) => {
  await ctx.editMessageText("👍 Your account remains connected.");
  await ctx.answerCallbackQuery();
});

// Register additional command handlers
registerCommands(bot);
registerCallbacks(bot);

// Initialize and start
async function main() {
  try {
    // Initialize database
    await db.initialize();
    logger.info("Database initialized");
    
    // Set bot commands (non-critical, skip if rate-limited)
    try {
      await bot.api.setMyCommands([
        { command: "start", description: "Start the bot / Link account" },
        { command: "help", description: "Show available commands" },
        { command: "status", description: "Check connection status" },
        { command: "settings", description: "Notification preferences" },
        { command: "track", description: "Track your order" },
        { command: "earnings", description: "View earnings (riders)" },
        { command: "unlink", description: "Disconnect account" },
      ]);
      logger.info("Bot commands registered");
    } catch (err: any) {
      // Skip if rate-limited - commands are already set from before
      if (err?.error_code === 429) {
        logger.warn(`Rate limited for setMyCommands, skipping (retry after ${err?.parameters?.retry_after}s)`);
      } else {
        logger.error("Failed to set commands:", err);
      }
    }
    
    // Start webhook server for receiving notifications from BTS backend
    startWebhookServer(bot);
    
    // Start bot
    logger.info("Starting BTS Delivery Bot...");
    await bot.start({
      onStart: (botInfo) => {
        logger.info(`Bot @${botInfo.username} is running!`);
      },
    });
    
  } catch (error) {
    logger.error("Failed to start bot:", error);
    process.exit(1);
  }
}

main();

export { bot };
