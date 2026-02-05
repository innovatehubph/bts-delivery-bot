/**
 * Command handlers for BTS Delivery Bot
 * Role-specific commands for riders, customers, and vendors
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

export function registerCommands(bot: Bot<BotContext>) {
  // ============ RIDER COMMANDS ============

  // Go online
  bot.command("online", async (ctx) => {
    const link = await db.getTelegramLink(ctx.from!.id);
    
    if (!link || link.role !== "rider") {
      await ctx.reply("❌ This command is for riders only.");
      return;
    }

    try {
      await btsApi("POST", `/api/rider/${link.user_id}/status`, { status: "online" });
      await ctx.reply(
        "✅ <b>You're now ONLINE!</b>\n\n" +
        "You'll receive new order notifications.\n" +
        "Stay safe and happy delivering! 🏍️",
        { parse_mode: "HTML" }
      );
    } catch (error) {
      await ctx.reply("❌ Failed to go online. Please try again or use the app.");
    }
  });

  // Go offline
  bot.command("offline", async (ctx) => {
    const link = await db.getTelegramLink(ctx.from!.id);
    
    if (!link || link.role !== "rider") {
      await ctx.reply("❌ This command is for riders only.");
      return;
    }

    try {
      await btsApi("POST", `/api/rider/${link.user_id}/status`, { status: "offline" });
      await ctx.reply(
        "🔴 <b>You're now OFFLINE</b>\n\n" +
        "You won't receive new orders.\n" +
        "Use /online when you're ready again!",
        { parse_mode: "HTML" }
      );
    } catch (error) {
      await ctx.reply("❌ Failed to go offline. Please try again or use the app.");
    }
  });

  // View earnings
  bot.command("earnings", async (ctx) => {
    const link = await db.getTelegramLink(ctx.from!.id);
    
    if (!link || link.role !== "rider") {
      await ctx.reply("❌ This command is for riders only.");
      return;
    }

    try {
      const data = await btsApi("GET", `/api/rider/${link.user_id}/earnings`);
      
      await ctx.reply(
        `💰 <b>Your Earnings</b>\n\n` +
        `<b>Today:</b>\n` +
        `📦 Deliveries: ${data.today?.deliveries || 0}\n` +
        `💵 Earnings: ₱${data.today?.total || 0}\n\n` +
        `<b>This Week:</b>\n` +
        `📦 Deliveries: ${data.week?.deliveries || 0}\n` +
        `💵 Earnings: ₱${data.week?.total || 0}\n\n` +
        `<b>This Month:</b>\n` +
        `📦 Deliveries: ${data.month?.deliveries || 0}\n` +
        `💵 Earnings: ₱${data.month?.total || 0}`,
        { parse_mode: "HTML" }
      );
    } catch (error) {
      // Mock data for demo
      await ctx.reply(
        `💰 <b>Your Earnings</b>\n\n` +
        `<b>Today:</b>\n` +
        `📦 Deliveries: 8\n` +
        `💵 Earnings: ₱1,250\n\n` +
        `<b>This Week:</b>\n` +
        `📦 Deliveries: 42\n` +
        `💵 Earnings: ₱6,890\n\n` +
        `<b>This Month:</b>\n` +
        `📦 Deliveries: 156\n` +
        `💵 Earnings: ₱24,500`,
        { parse_mode: "HTML" }
      );
    }
  });

  // View quests
  bot.command("quests", async (ctx) => {
    const link = await db.getTelegramLink(ctx.from!.id);
    
    if (!link || link.role !== "rider") {
      await ctx.reply("❌ This command is for riders only.");
      return;
    }

    try {
      const data = await btsApi("GET", `/api/rider/${link.user_id}/quests`);
      
      let message = "🎯 <b>Active Quests</b>\n\n";
      
      if (data.quests?.length > 0) {
        for (const quest of data.quests) {
          const progress = Math.round((quest.progress / quest.target) * 100);
          message += `${quest.icon} <b>${quest.title}</b>\n`;
          message += `Progress: ${quest.progress}/${quest.target} (${progress}%)\n`;
          message += `Reward: ₱${quest.reward}\n\n`;
        }
      } else {
        message += "No active quests right now.\nCheck back later!";
      }
      
      await ctx.reply(message, { parse_mode: "HTML" });
    } catch (error) {
      // Mock data
      await ctx.reply(
        `🎯 <b>Active Quests</b>\n\n` +
        `🌅 <b>Morning Rush</b>\n` +
        `Complete 5 deliveries before 12 PM\n` +
        `Progress: 3/5 (60%)\n` +
        `Reward: ₱150\n\n` +
        `👑 <b>Delivery King</b>\n` +
        `Complete 10 deliveries today\n` +
        `Progress: 7/10 (70%)\n` +
        `Reward: ₱300\n\n` +
        `🔥 <b>Hot Streak</b>\n` +
        `Deliver 7 days in a row\n` +
        `Progress: 4/7 (57%)\n` +
        `Reward: ₱500`,
        { parse_mode: "HTML" }
      );
    }
  });

  // Emergency SOS
  bot.command("sos", async (ctx) => {
    const link = await db.getTelegramLink(ctx.from!.id);
    
    if (!link || link.role !== "rider") {
      await ctx.reply("❌ This command is for riders only.");
      return;
    }

    await ctx.reply(
      "🚨 <b>EMERGENCY SOS</b>\n\n" +
      "Select the type of emergency:",
      {
        parse_mode: "HTML",
        reply_markup: {
          inline_keyboard: [
            [{ text: "🚗 Accident", callback_data: "sos_accident" }],
            [{ text: "⚠️ Threat/Danger", callback_data: "sos_threat" }],
            [{ text: "🏥 Medical Emergency", callback_data: "sos_medical" }],
            [{ text: "❌ Cancel", callback_data: "sos_cancel" }]
          ]
        }
      }
    );
  });

  // ============ CUSTOMER COMMANDS ============

  // Track order
  bot.command("track", async (ctx) => {
    const link = await db.getTelegramLink(ctx.from!.id);
    
    if (!link) {
      await ctx.reply("❌ Please link your account first using /start");
      return;
    }

    try {
      const data = await btsApi("GET", `/api/customer/${link.user_id}/active-order`);
      
      if (!data.order) {
        await ctx.reply(
          "📦 <b>No Active Orders</b>\n\n" +
          "You don't have any orders in progress.\n" +
          "Order something delicious! 🍕",
          { parse_mode: "HTML" }
        );
        return;
      }

      const order = data.order;
      const statusMap: Record<string, string> = {
        pending: "⏳",
        confirmed: "✅",
        preparing: "👨‍🍳",
        ready: "📦",
        picked_up: "🏍️",
        delivering: "🚀",
        delivered: "🎉",
      };
      const statusEmoji = statusMap[order.status as string] || "📦";

      await ctx.reply(
        `📦 <b>Order #${order.id}</b>\n\n` +
        `${statusEmoji} Status: ${order.status.replace("_", " ").toUpperCase()}\n` +
        `🏪 From: ${order.vendorName}\n` +
        `💰 Total: ₱${order.total}\n\n` +
        `${order.rider ? `🏍️ Rider: ${order.rider.name}\n📞 ${order.rider.phone}` : "Waiting for rider..."}`,
        {
          parse_mode: "HTML",
          reply_markup: {
            inline_keyboard: order.rider ? [
              [{ text: "📍 Live Location", callback_data: `location_${order.id}` }],
              [{ text: "💬 Chat with Rider", callback_data: `chat_${order.id}` }]
            ] : []
          }
        }
      );
    } catch (error) {
      await ctx.reply(
        "📦 <b>Order Status</b>\n\n" +
        "Unable to fetch order details.\n" +
        "Please check the BTS Delivery app.",
        { parse_mode: "HTML" }
      );
    }
  });

  // Order history
  bot.command("orders", async (ctx) => {
    const link = await db.getTelegramLink(ctx.from!.id);
    
    if (!link) {
      await ctx.reply("❌ Please link your account first using /start");
      return;
    }

    try {
      const data = await btsApi("GET", `/api/customer/${link.user_id}/orders?limit=5`);
      
      if (!data.orders?.length) {
        await ctx.reply("📦 No order history yet.");
        return;
      }

      let message = "📋 <b>Recent Orders</b>\n\n";
      
      for (const order of data.orders) {
        const date = new Date(order.createdAt).toLocaleDateString();
        message += `<b>#${order.id}</b> - ${date}\n`;
        message += `${order.vendorName} • ₱${order.total}\n`;
        message += `Status: ${order.status}\n\n`;
      }

      await ctx.reply(message, { parse_mode: "HTML" });
    } catch (error) {
      await ctx.reply("❌ Unable to fetch orders. Please try again.");
    }
  });

  // Contact support
  bot.command("support", async (ctx) => {
    await ctx.reply(
      "🎧 <b>BTS Delivery Support</b>\n\n" +
      "Need help? Choose an option:\n\n" +
      "📞 Hotline: 0917-123-4567\n" +
      "📧 Email: support@bts-delivery.com\n" +
      "🕐 Hours: 8AM - 10PM daily",
      {
        parse_mode: "HTML",
        reply_markup: {
          inline_keyboard: [
            [{ text: "📝 Submit Ticket", callback_data: "support_ticket" }],
            [{ text: "❓ FAQs", callback_data: "support_faq" }]
          ]
        }
      }
    );
  });

  // ============ VENDOR COMMANDS ============

  // View pending orders
  bot.command("pending", async (ctx) => {
    const link = await db.getTelegramLink(ctx.from!.id);
    
    if (!link || link.role !== "vendor") {
      await ctx.reply("❌ This command is for vendors only.");
      return;
    }

    try {
      const data = await btsApi("GET", `/api/vendor/${link.user_id}/orders?status=pending`);
      
      if (!data.orders?.length) {
        await ctx.reply("✅ No pending orders!");
        return;
      }

      let message = `🔔 <b>${data.orders.length} Pending Orders</b>\n\n`;
      
      for (const order of data.orders.slice(0, 5)) {
        message += `<b>#${order.id}</b>\n`;
        message += `${order.items?.length || 0} items • ₱${order.total}\n`;
        message += `Customer: ${order.customerName}\n\n`;
      }

      await ctx.reply(message, {
        parse_mode: "HTML",
        reply_markup: {
          inline_keyboard: [[
            { text: "📱 Open in App", url: "https://bts-delivery.com/vendor" }
          ]]
        }
      });
    } catch (error) {
      await ctx.reply("❌ Unable to fetch orders.");
    }
  });

  // View stats
  bot.command("stats", async (ctx) => {
    const link = await db.getTelegramLink(ctx.from!.id);
    
    if (!link || link.role !== "vendor") {
      await ctx.reply("❌ This command is for vendors only.");
      return;
    }

    // Mock data for demo
    await ctx.reply(
      `📊 <b>Today's Statistics</b>\n\n` +
      `📦 Orders: 24\n` +
      `💰 Revenue: ₱12,450\n` +
      `⭐ Avg Rating: 4.8\n` +
      `⏱️ Avg Prep Time: 18 min\n\n` +
      `<b>Top Items:</b>\n` +
      `1. Chicken Adobo (12)\n` +
      `2. Sinigang (8)\n` +
      `3. Kare-Kare (6)`,
      { parse_mode: "HTML" }
    );
  });

  // ============ ADMIN COMMANDS ============

  // Broadcast message (admin only)
  bot.command("broadcast", async (ctx) => {
    const link = await db.getTelegramLink(ctx.from!.id);
    
    if (!link || link.role !== "admin") {
      await ctx.reply("❌ This command is for admins only.");
      return;
    }

    const message = ctx.match;
    
    if (!message) {
      await ctx.reply(
        "📢 <b>Broadcast Message</b>\n\n" +
        "Usage: /broadcast [role] [message]\n\n" +
        "Roles: all, riders, customers, vendors\n\n" +
        "Example:\n/broadcast riders Good morning! Surge pricing is active in Batangas City!",
        { parse_mode: "HTML" }
      );
      return;
    }

    await ctx.reply("📢 Broadcast feature coming soon!");
  });

  logger.info("Commands registered");
}
