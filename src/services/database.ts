/**
 * Database service for BTS Delivery Bot
 * Handles telegram links, users, and notification preferences
 */

import { Pool } from "pg";
import { logger } from "../utils/logger";

interface TelegramLink {
  id: number;
  user_id: number;
  telegram_id: number;
  chat_id: number;
  username: string | null;
  role: string;
  linked_at: Date;
  is_active: boolean;
}

interface User {
  id: number;
  email: string;
  full_name: string;
  phone: string;
  role: string;
}

interface NotificationPreferences {
  orders: boolean;
  earnings: boolean;
  promotions: boolean;
  alerts: boolean;
}

interface LinkCode {
  code: string;
  user_id: number;
  role: string;
  expires_at: Date;
}

class Database {
  private pool: Pool | null = null;
  private isConnected: boolean = false;

  constructor() {
    // Connection will be initialized in initialize()
  }

  async initialize() {
    try {
      this.pool = new Pool({
        host: 'localhost',
        port: 5432,
        database: 'btsdelivery',
        user: 'btsuser',
        password: 'btspass123',
      });
      
      // Test connection
      const client = await this.pool.connect();
      client.release();
      this.isConnected = true;
      logger.info("Database connected successfully");
    } catch (error) {
      logger.warn("Database connection failed, running in memory-only mode:", error);
      this.isConnected = false;
      return; // Don't throw, continue without DB
    }
    // Create necessary tables if they don't exist
    await this.query(`
      CREATE TABLE IF NOT EXISTS telegram_links (
        id SERIAL PRIMARY KEY,
        user_id INTEGER NOT NULL,
        telegram_id BIGINT UNIQUE NOT NULL,
        chat_id BIGINT NOT NULL,
        username VARCHAR(255),
        role VARCHAR(50) DEFAULT 'customer',
        linked_at TIMESTAMP DEFAULT NOW(),
        is_active BOOLEAN DEFAULT true
      );

      CREATE TABLE IF NOT EXISTS telegram_link_codes (
        code VARCHAR(6) PRIMARY KEY,
        user_id INTEGER NOT NULL,
        role VARCHAR(50) DEFAULT 'customer',
        expires_at TIMESTAMP NOT NULL,
        used BOOLEAN DEFAULT false,
        created_at TIMESTAMP DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS telegram_notification_preferences (
        id SERIAL PRIMARY KEY,
        user_id INTEGER UNIQUE NOT NULL,
        orders BOOLEAN DEFAULT true,
        earnings BOOLEAN DEFAULT true,
        promotions BOOLEAN DEFAULT true,
        alerts BOOLEAN DEFAULT true,
        updated_at TIMESTAMP DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS telegram_notification_log (
        id SERIAL PRIMARY KEY,
        telegram_id BIGINT NOT NULL,
        notification_type VARCHAR(100),
        message TEXT,
        status VARCHAR(50),
        sent_at TIMESTAMP DEFAULT NOW(),
        error TEXT
      );

      CREATE INDEX IF NOT EXISTS idx_telegram_links_user ON telegram_links(user_id);
      CREATE INDEX IF NOT EXISTS idx_telegram_links_telegram ON telegram_links(telegram_id);
      CREATE INDEX IF NOT EXISTS idx_link_codes_expires ON telegram_link_codes(expires_at);
    `);

    logger.info("Database tables initialized");
  }

  // ============ Helper ============
  
  private async query(sql: string, params: any[] = []): Promise<any> {
    if (!this.pool || !this.isConnected) {
      return { rows: [], rowCount: 0 };
    }
    return await this.pool.query(sql, params);
  }

  // ============ Telegram Links ============

  async getTelegramLink(telegramId: number): Promise<TelegramLink | null> {
    const result = await this.query(
      "SELECT * FROM telegram_links WHERE telegram_id = $1 AND is_active = true",
      [telegramId]
    );
    return result.rows[0] || null;
  }

  async getTelegramLinkByUserId(userId: number): Promise<TelegramLink | null> {
    const result = await this.query(
      "SELECT * FROM telegram_links WHERE user_id = $1 AND is_active = true",
      [userId]
    );
    return result.rows[0] || null;
  }

  async createTelegramLink(data: {
    user_id: number;
    telegram_id: number;
    chat_id: number;
    username: string | null;
    role: string;
  }): Promise<TelegramLink> {
    const result = await this.query(
      `INSERT INTO telegram_links (user_id, telegram_id, chat_id, username, role)
       VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (telegram_id) DO UPDATE SET
         user_id = $1, chat_id = $3, username = $4, role = $5, is_active = true, linked_at = NOW()
       RETURNING *`,
      [data.user_id, data.telegram_id, data.chat_id, data.username, data.role]
    );
    
    // Initialize notification preferences
    await this.initNotificationPreferences(data.user_id);
    
    return result.rows[0];
  }

  async deleteTelegramLink(telegramId: number): Promise<void> {
    await this.query(
      "UPDATE telegram_links SET is_active = false WHERE telegram_id = $1",
      [telegramId]
    );
  }

  async getAllActiveLinks(): Promise<TelegramLink[]> {
    const result = await this.query(
      "SELECT * FROM telegram_links WHERE is_active = true"
    );
    return result.rows;
  }

  async getLinksByRole(role: string): Promise<TelegramLink[]> {
    const result = await this.query(
      "SELECT * FROM telegram_links WHERE role = $1 AND is_active = true",
      [role]
    );
    return result.rows;
  }

  // ============ Link Codes ============

  async createLinkCode(userId: number, role: string): Promise<string> {
    // Generate 6-character alphanumeric code
    const code = Math.random().toString(36).substring(2, 8).toUpperCase();
    const expiresAt = new Date(Date.now() + 5 * 60 * 1000); // 5 minutes

    await this.query(
      `INSERT INTO telegram_link_codes (code, user_id, role, expires_at)
       VALUES ($1, $2, $3, $4)
       ON CONFLICT (code) DO UPDATE SET user_id = $2, role = $3, expires_at = $4, used = false`,
      [code, userId, role, expiresAt]
    );

    return code;
  }

  async verifyLinkCode(code: string): Promise<LinkCode | null> {
    const result = await this.query(
      `SELECT * FROM telegram_link_codes 
       WHERE code = $1 AND used = false AND expires_at > NOW()`,
      [code.toUpperCase()]
    );
    return result.rows[0] || null;
  }

  async markCodeUsed(code: string): Promise<void> {
    await this.query(
      "UPDATE telegram_link_codes SET used = true WHERE code = $1",
      [code.toUpperCase()]
    );
  }

  // ============ Users ============

  async getUserById(userId: number): Promise<User | null> {
    const result = await this.query(
      "SELECT id, email, CONCAT(first_name, ' ', last_name) as full_name, phone, role FROM users WHERE id = $1",
      [userId]
    );
    return result.rows[0] || null;
  }

  // ============ Notification Preferences ============

  async initNotificationPreferences(userId: number): Promise<void> {
    await this.query(
      `INSERT INTO telegram_notification_preferences (user_id)
       VALUES ($1)
       ON CONFLICT (user_id) DO NOTHING`,
      [userId]
    );
  }

  async getNotificationPreferences(userId: number): Promise<NotificationPreferences | null> {
    const result = await this.query(
      "SELECT orders, earnings, promotions, alerts FROM telegram_notification_preferences WHERE user_id = $1",
      [userId]
    );
    return result.rows[0] || { orders: true, earnings: true, promotions: true, alerts: true };
  }

  async toggleNotificationPreference(userId: number, setting: string): Promise<void> {
    const validSettings = ["orders", "earnings", "promotions", "alerts"];
    if (!validSettings.includes(setting)) return;

    await this.query(
      `UPDATE telegram_notification_preferences 
       SET ${setting} = NOT ${setting}, updated_at = NOW()
       WHERE user_id = $1`,
      [userId]
    );
  }

  async updateNotificationPreferences(
    userId: number,
    prefs: Partial<NotificationPreferences>
  ): Promise<void> {
    const updates: string[] = [];
    const values: any[] = [userId];
    let idx = 2;

    for (const [key, value] of Object.entries(prefs)) {
      if (["orders", "earnings", "promotions", "alerts"].includes(key)) {
        updates.push(`${key} = $${idx}`);
        values.push(value);
        idx++;
      }
    }

    if (updates.length > 0) {
      await this.query(
        `UPDATE telegram_notification_preferences 
         SET ${updates.join(", ")}, updated_at = NOW()
         WHERE user_id = $1`,
        values
      );
    }
  }

  // ============ Notification Logging ============

  async logNotification(
    telegramId: number,
    type: string,
    message: string,
    status: string,
    error?: string
  ): Promise<void> {
    await this.query(
      `INSERT INTO telegram_notification_log (telegram_id, notification_type, message, status, error)
       VALUES ($1, $2, $3, $4, $5)`,
      [telegramId, type, message.substring(0, 1000), status, error]
    );
  }

  // ============ Cleanup ============

  async cleanupExpiredCodes(): Promise<number> {
    const result = await this.query(
      "DELETE FROM telegram_link_codes WHERE expires_at < NOW() OR used = true"
    );
    return result.rowCount || 0;
  }
}

export const db = new Database();
