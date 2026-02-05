/**
 * Callback query handlers for BTS Delivery Bot
 * Handles inline button presses
 */

import { Bot } from "grammy";
import { BotContext } from "../index";
import { db } from "../services/database";
import { logger } from "../utils/logger";
import axios from "axios";

const BTS_API = process.env.BTS_API_URL || "http://localhost:5001";
const API_KEY = process.env.BTS_API_KEY || "bts_internal_api_key_2024";

// API helper
async function btsApi(method: string, endpoint: string, data?: any) {
  try {
    const response = await axios({
      method,
      url: `${BTS_API}${endpoint}`,
      data,
      headers: {
        "X-API-Key": API_KEY,
        "Content-Type": "application/json",
      },
      timeout: 10000,
    });
    return response.data;
  } catch (error: any) {
    logger.error(`BTS API error: ${endpoint}`, error.message);
    throw error;
  }
}

export function registerCallbacks(bot: Bot<BotContext>) {
  // ============ ORDER ACTIONS ============

  // Accept order (rider)
  bot.callbackQuery(/^accept_order_(.+)$/, async (ctx) => {
    const orderId = ctx.match![1];
    const link = await db.getTelegramLink(ctx.from!.id);

    if (!link || link.role !== "rider") {
      await ctx.answerCallbackQuery("This action is for riders only");
      return;
    }

    try {
      await btsApi("POST", `/api/orders/${orderId}/accept`, {
        riderId: link.user_id,
      });

      await ctx.editMessageText(
        `✅ <b>Order Accepted!</b>\n\n` +
        `Order #${orderId}\n\n` +
        `Head to the pickup location now!\n` +
        `Use the app for navigation.`,
        {
          parse_mode: "HTML",
          reply_markup: {
            inline_keyboard: [[
              { text: "📱 Open in App", url: `https://bts-delivery.com/rider/order/${orderId}` }
            ]]
          }
        }
      );

      await ctx.answerCallbackQuery("Order accepted! ✅");
    } catch (error: any) {
      await ctx.answerCallbackQuery("Failed to accept order. It may already be taken.");
    }
  });

  // Decline order (rider)
  bot.callbackQuery(/^decline_order_(.+)$/, async (ctx) => {
    const orderId = ctx.match![1];

    await ctx.editMessageText(
      `❌ Order #${orderId} declined.\n\n` +
      `You'll receive more orders soon!`
    );

    await ctx.answerCallbackQuery("Order declined");
  });

  // Track order
  bot.callbackQuery(/^track_(.+)$/, async (ctx) => {
    const orderId = ctx.match![1];

    await ctx.answerCallbackQuery("Opening tracker...");
    
    // Could send live location here
    await ctx.reply(
      `📍 <b>Tracking Order #${orderId}</b>\n\n` +
      `Your rider is on the way!\n\n` +
      `For live tracking, please use the BTS Delivery app.`,
      {
        parse_mode: "HTML",
        reply_markup: {
          inline_keyboard: [[
            { text: "📱 Open App", url: `https://bts-delivery.com/track/${orderId}` }
          ]]
        }
      }
    );
  });

  // Rate order
  bot.callbackQuery(/^rate_(.+)$/, async (ctx) => {
    const orderId = ctx.match![1];

    await ctx.editMessageReplyMarkup({
      reply_markup: {
        inline_keyboard: [
          [
            { text: "⭐", callback_data: `rating_${orderId}_1` },
            { text: "⭐⭐", callback_data: `rating_${orderId}_2` },
            { text: "⭐⭐⭐", callback_data: `rating_${orderId}_3` },
          ],
          [
            { text: "⭐⭐⭐⭐", callback_data: `rating_${orderId}_4` },
            { text: "⭐⭐⭐⭐⭐", callback_data: `rating_${orderId}_5` },
          ]
        ]
      }
    });

    await ctx.answerCallbackQuery("Select your rating");
  });

  // Submit rating
  bot.callbackQuery(/^rating_(.+)_(\d)$/, async (ctx) => {
    const orderId = ctx.match![1];
    const rating = parseInt(ctx.match![2]);
    const link = await db.getTelegramLink(ctx.from!.id);

    if (!link) {
      await ctx.answerCallbackQuery("Please link your account first");
      return;
    }

    try {
      await btsApi("POST", `/api/orders/${orderId}/rate`, {
        userId: link.user_id,
        rating,
      });

      await ctx.editMessageText(
        `✅ Thank you for rating!\n\n` +
        `You gave ${"⭐".repeat(rating)} (${rating}/5)\n\n` +
        `Your feedback helps us improve! 🙏`
      );

      await ctx.answerCallbackQuery(`Thank you for ${rating} stars!`);
    } catch (error) {
      await ctx.answerCallbackQuery("Failed to submit rating");
    }
  });

  // Reorder
  bot.callbackQuery(/^reorder_(.+)$/, async (ctx) => {
    const orderId = ctx.match![1];

    await ctx.answerCallbackQuery("Reorder coming soon!");
    
    await ctx.reply(
      `🔄 <b>Reorder</b>\n\n` +
      `To reorder from your previous order, please use the BTS Delivery app.`,
      {
        parse_mode: "HTML",
        reply_markup: {
          inline_keyboard: [[
            { text: "📱 Open App", url: "https://bts-delivery.com" }
          ]]
        }
      }
    );
  });

  // Navigate to order
  bot.callbackQuery(/^navigate_(.+)$/, async (ctx) => {
    const orderId = ctx.match![1];

    // Would fetch actual coordinates
    const lat = 13.7565;
    const lng = 121.0583;

    await ctx.answerCallbackQuery("Opening navigation...");
    
    await ctx.reply(
      `🗺️ <b>Navigation</b>\n\n` +
      `Order #${orderId}\n\n` +
      `Choose your navigation app:`,
      {
        parse_mode: "HTML",
        reply_markup: {
          inline_keyboard: [
            [{ text: "📍 Google Maps", url: `https://www.google.com/maps/dir/?api=1&destination=${lat},${lng}` }],
            [{ text: "🗺️ Waze", url: `https://waze.com/ul?ll=${lat},${lng}&navigate=yes` }]
          ]
        }
      }
    );
  });

  // ============ SOS HANDLERS ============

  bot.callbackQuery(/^sos_(.+)$/, async (ctx) => {
    const type = ctx.match![1];

    if (type === "cancel") {
      await ctx.editMessageText("✅ SOS cancelled.");
      await ctx.answerCallbackQuery("Cancelled");
      return;
    }

    const link = await db.getTelegramLink(ctx.from!.id);
    if (!link) {
      await ctx.answerCallbackQuery("Please link your account first");
      return;
    }

    const typeLabels: Record<string, string> = {
      accident: "🚗 Accident",
      threat: "⚠️ Threat/Danger",
      medical: "🏥 Medical Emergency",
    };

    try {
      // Send SOS to BTS backend
      await btsApi("POST", "/api/rider/emergency-alert", {
        riderId: link.user_id,
        riderName: link.username || `User ${link.user_id}`,
        type,
        timestamp: new Date().toISOString(),
        source: "telegram",
      });

      await ctx.editMessageText(
        `🚨 <b>EMERGENCY ALERT SENT</b>\n\n` +
        `Type: ${typeLabels[type] || type}\n` +
        `Time: ${new Date().toLocaleString()}\n\n` +
        `✅ All admins have been notified.\n` +
        `📞 Emergency: 911\n` +
        `📞 BTS Support: 0917-123-4567\n\n` +
        `<b>Stay safe! Help is on the way.</b>`,
        { parse_mode: "HTML" }
      );

      await ctx.answerCallbackQuery("🚨 Alert sent to all admins!");
    } catch (error) {
      await ctx.answerCallbackQuery("Failed to send alert. Call 911 directly!");
    }
  });

  // ============ SUPPORT HANDLERS ============

  bot.callbackQuery("support_ticket", async (ctx) => {
    await ctx.answerCallbackQuery();
    await ctx.reply(
      "📝 <b>Submit a Support Ticket</b>\n\n" +
      "Please describe your issue in detail and send it as a message.\n\n" +
      "Include:\n" +
      "• Order ID (if applicable)\n" +
      "• Description of the problem\n" +
      "• Any screenshots",
      { parse_mode: "HTML" }
    );
  });

  bot.callbackQuery("support_faq", async (ctx) => {
    await ctx.answerCallbackQuery();
    await ctx.reply(
      "❓ <b>Frequently Asked Questions</b>\n\n" +
      "<b>Q: How do I track my order?</b>\n" +
      "A: Use /track or check the app\n\n" +
      "<b>Q: How do I contact my rider?</b>\n" +
      "A: Tap 'Chat' or 'Call' in the order details\n\n" +
      "<b>Q: How do I get a refund?</b>\n" +
      "A: Contact support within 24 hours\n\n" +
      "<b>Q: How do I change my address?</b>\n" +
      "A: Update it in the app before ordering",
      { parse_mode: "HTML" }
    );
  });

  // ============ LOCATION HANDLER ============

  bot.callbackQuery(/^location_(.+)$/, async (ctx) => {
    const orderId = ctx.match![1];

    await ctx.answerCallbackQuery("Fetching rider location...");

    // Mock location for demo
    await ctx.replyWithLocation(13.7565, 121.0583);
    await ctx.reply(
      `📍 Rider's last known location\n` +
      `Order #${orderId}\n\n` +
      `For real-time tracking, use the app!`
    );
  });

  // ============ CHAT HANDLER ============

  bot.callbackQuery(/^chat_(.+)$/, async (ctx) => {
    const orderId = ctx.match![1];

    await ctx.answerCallbackQuery();
    await ctx.reply(
      `💬 <b>Chat with Rider</b>\n\n` +
      `Order #${orderId}\n\n` +
      `For in-app chat, please use the BTS Delivery app.`,
      {
        parse_mode: "HTML",
        reply_markup: {
          inline_keyboard: [[
            { text: "📱 Open Chat", url: `https://bts-delivery.com/chat/${orderId}` }
          ]]
        }
      }
    );
  });

  logger.info("Callback handlers registered");
}
