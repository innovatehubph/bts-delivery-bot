/**
 * Notification Service for BTS Delivery Bot
 * Sends personalized notifications to users via Telegram
 */

import { Bot, Context } from "grammy";
import { db } from "./database";
import { logger } from "../utils/logger";

type NotificationType = 
  | "order_confirmed"
  | "rider_assigned"
  | "order_picked_up"
  | "rider_arriving"
  | "order_delivered"
  | "order_cancelled"
  | "new_order_available"
  | "order_accepted"
  | "earnings_update"
  | "daily_summary"
  | "quest_completed"
  | "document_expiring"
  | "emergency_alert"
  | "promo_code"
  | "system_alert";

interface NotificationPayload {
  type: NotificationType;
  userId: number;
  data: Record<string, any>;
}

export class NotificationService {
  private bot: Bot<Context>;

  constructor(bot: Bot<Context>) {
    this.bot = bot;
  }

  /**
   * Send notification to a user
   */
  async sendNotification(payload: NotificationPayload): Promise<boolean> {
    try {
      const { type, userId, data } = payload;

      // Get telegram link for user
      const link = await db.getTelegramLinkByUserId(userId);
      if (!link) {
        logger.debug(`No telegram link for user ${userId}`);
        return false;
      }

      // Check notification preferences
      const prefs = await db.getNotificationPreferences(userId);
      if (!this.shouldSendNotification(type, prefs)) {
        logger.debug(`Notification ${type} disabled for user ${userId}`);
        return false;
      }

      // Build message
      const message = this.buildMessage(type, data);
      const keyboard = this.buildKeyboard(type, data);

      // Send message
      await this.bot.api.sendMessage(link.chat_id, message, {
        parse_mode: "HTML",
        reply_markup: keyboard,
      });

      // Log notification
      await db.logNotification(link.telegram_id, type, message, "sent");
      logger.info(`Notification sent: ${type} to user ${userId}`);

      return true;
    } catch (error: any) {
      logger.error(`Failed to send notification:`, error);
      
      // Log failure
      const link = await db.getTelegramLinkByUserId(payload.userId);
      if (link) {
        await db.logNotification(
          link.telegram_id,
          payload.type,
          "",
          "failed",
          error.message
        );
      }

      return false;
    }
  }

  /**
   * Send notification to multiple users by role
   */
  async broadcastToRole(
    role: string,
    type: NotificationType,
    data: Record<string, any>
  ): Promise<number> {
    const links = await db.getLinksByRole(role);
    let sent = 0;

    for (const link of links) {
      const success = await this.sendNotification({
        type,
        userId: link.user_id,
        data,
      });
      if (success) sent++;
      
      // Rate limiting: small delay between messages
      await new Promise(resolve => setTimeout(resolve, 50));
    }

    return sent;
  }

  /**
   * Send location message (for live tracking)
   */
  async sendLocation(
    userId: number,
    latitude: number,
    longitude: number,
    caption?: string
  ): Promise<boolean> {
    try {
      const link = await db.getTelegramLinkByUserId(userId);
      if (!link) return false;

      if (caption) {
        await this.bot.api.sendMessage(link.chat_id, caption, { parse_mode: "HTML" });
      }

      await this.bot.api.sendLocation(link.chat_id, latitude, longitude);
      return true;
    } catch (error) {
      logger.error("Failed to send location:", error);
      return false;
    }
  }

  /**
   * Send photo with caption
   */
  async sendPhoto(
    userId: number,
    photoUrl: string,
    caption?: string
  ): Promise<boolean> {
    try {
      const link = await db.getTelegramLinkByUserId(userId);
      if (!link) return false;

      await this.bot.api.sendPhoto(link.chat_id, photoUrl, {
        caption,
        parse_mode: "HTML",
      });
      return true;
    } catch (error) {
      logger.error("Failed to send photo:", error);
      return false;
    }
  }

  /**
   * Check if notification type is enabled in preferences
   */
  private shouldSendNotification(
    type: NotificationType,
    prefs: any
  ): boolean {
    // Map notification types to preference categories
    const orderTypes = [
      "order_confirmed", "rider_assigned", "order_picked_up",
      "rider_arriving", "order_delivered", "order_cancelled",
      "new_order_available", "order_accepted"
    ];
    const earningsTypes = ["earnings_update", "daily_summary", "quest_completed"];
    const promoTypes = ["promo_code"];
    const alertTypes = ["document_expiring", "emergency_alert", "system_alert"];

    if (orderTypes.includes(type)) return prefs?.orders !== false;
    if (earningsTypes.includes(type)) return prefs?.earnings !== false;
    if (promoTypes.includes(type)) return prefs?.promotions !== false;
    if (alertTypes.includes(type)) return prefs?.alerts !== false;

    return true;
  }

  /**
   * Build notification message based on type
   */
  private buildMessage(type: NotificationType, data: Record<string, any>): string {
    switch (type) {
      // Customer notifications
      case "order_confirmed":
        return `✅ <b>Order Confirmed!</b>\n\n` +
          `Order #${data.orderId}\n` +
          `${data.items?.length || 0} items from ${data.vendorName}\n` +
          `Total: ₱${data.total}\n\n` +
          `We're preparing your order! 🍽️`;

      case "rider_assigned":
        return `🏍️ <b>Rider Assigned!</b>\n\n` +
          `${data.riderName} is picking up your order.\n` +
          `📞 ${data.riderPhone || "Contact via app"}\n\n` +
          `Order #${data.orderId}`;

      case "order_picked_up":
        return `📦 <b>Order Picked Up!</b>\n\n` +
          `Your order is on the way!\n` +
          `Estimated arrival: ${data.eta || "15-20 mins"}\n\n` +
          `Order #${data.orderId}`;

      case "rider_arriving":
        return `🚀 <b>Rider Arriving!</b>\n\n` +
          `Your rider is nearby!\n` +
          `Please be ready to receive your order.\n\n` +
          `Order #${data.orderId}`;

      case "order_delivered":
        return `🎉 <b>Order Delivered!</b>\n\n` +
          `Enjoy your meal! 😋\n\n` +
          `Order #${data.orderId}\n` +
          `Total: ₱${data.total}\n\n` +
          `Please rate your experience! ⭐`;

      case "order_cancelled":
        return `❌ <b>Order Cancelled</b>\n\n` +
          `Order #${data.orderId} has been cancelled.\n` +
          `Reason: ${data.reason || "N/A"}\n\n` +
          `${data.refundNote || "Any payments will be refunded."}`;

      // Rider notifications
      case "new_order_available":
        return `🔔 <b>New Order Available!</b>\n\n` +
          `📍 Pickup: ${data.pickupAddress}\n` +
          `📍 Delivery: ${data.deliveryAddress}\n` +
          `📏 Distance: ${data.distance} km\n` +
          `💰 Earnings: ₱${data.earnings}\n\n` +
          `Accept quickly before it's gone!`;

      case "order_accepted":
        return `✅ <b>Order Accepted!</b>\n\n` +
          `Order #${data.orderId}\n` +
          `📍 Pickup: ${data.pickupAddress}\n` +
          `🏪 Vendor: ${data.vendorName}\n\n` +
          `Head to pickup now! 🏃`;

      case "earnings_update":
        return `💰 <b>Earnings Update</b>\n\n` +
          `Order #${data.orderId} completed!\n` +
          `Base: ₱${data.basePay}\n` +
          `Tips: ₱${data.tips || 0}\n` +
          `Bonus: ₱${data.bonus || 0}\n` +
          `<b>Total: ₱${data.total}</b>`;

      case "daily_summary":
        return `📊 <b>Daily Summary</b>\n\n` +
          `🚚 Deliveries: ${data.deliveries}\n` +
          `⏱️ Hours Online: ${data.hoursOnline}h\n` +
          `💰 Earnings: ₱${data.earnings}\n` +
          `⭐ Rating: ${data.rating}\n\n` +
          `Great work today! 💪`;

      case "quest_completed":
        return `🏆 <b>Quest Completed!</b>\n\n` +
          `${data.questName}\n` +
          `Reward: ₱${data.reward}\n\n` +
          `Keep going! 🚀`;

      case "document_expiring":
        return `⚠️ <b>Document Expiring!</b>\n\n` +
          `Your ${data.documentType} expires in ${data.daysLeft} days.\n\n` +
          `Please renew it to continue delivering.`;

      case "emergency_alert":
        return `🚨 <b>EMERGENCY ALERT</b>\n\n` +
          `Rider: ${data.riderName}\n` +
          `Type: ${data.alertType}\n` +
          `Location: ${data.location || "Unknown"}\n` +
          `Time: ${new Date().toLocaleString()}\n\n` +
          `<b>Immediate attention required!</b>`;

      case "promo_code":
        return `🎁 <b>Special Offer!</b>\n\n` +
          `${data.title}\n\n` +
          `Use code: <code>${data.code}</code>\n` +
          `${data.description}\n\n` +
          `Valid until: ${data.expiresAt}`;

      case "system_alert":
        return `ℹ️ <b>System Notice</b>\n\n${data.message}`;

      default:
        return data.message || "You have a new notification from BTS Delivery.";
    }
  }

  /**
   * Build inline keyboard based on notification type
   */
  private buildKeyboard(type: NotificationType, data: Record<string, any>): any {
    switch (type) {
      case "order_confirmed":
      case "order_picked_up":
      case "rider_arriving":
        return {
          inline_keyboard: [[
            { text: "📍 Track Order", callback_data: `track_${data.orderId}` }
          ]]
        };

      case "order_delivered":
        return {
          inline_keyboard: [[
            { text: "⭐ Rate Order", callback_data: `rate_${data.orderId}` },
            { text: "🔄 Reorder", callback_data: `reorder_${data.orderId}` }
          ]]
        };

      case "new_order_available":
        return {
          inline_keyboard: [[
            { text: "✅ Accept Order", callback_data: `accept_order_${data.orderId}` },
            { text: "❌ Decline", callback_data: `decline_order_${data.orderId}` }
          ]]
        };

      case "order_accepted":
        return {
          inline_keyboard: [[
            { text: "🗺️ Navigate", callback_data: `navigate_${data.orderId}` },
            { text: "📞 Call Vendor", callback_data: `call_vendor_${data.orderId}` }
          ]]
        };

      case "promo_code":
        return {
          inline_keyboard: [[
            { text: "🛒 Order Now", url: data.orderUrl || "https://bts-delivery.com" }
          ]]
        };

      default:
        return undefined;
    }
  }
}
