/**
 * Logger utility for BTS Delivery Bot
 */

import winston from "winston";

const { combine, timestamp, printf, colorize } = winston.format;

const logFormat = printf(({ level, message, timestamp, ...meta }) => {
  const metaStr = Object.keys(meta).length ? JSON.stringify(meta) : "";
  return `${timestamp} [${level}]: ${message} ${metaStr}`;
});

export const logger = winston.createLogger({
  level: process.env.LOG_LEVEL || "info",
  format: combine(
    timestamp({ format: "YYYY-MM-DD HH:mm:ss" }),
    logFormat
  ),
  transports: [
    // Console output
    new winston.transports.Console({
      format: combine(
        colorize(),
        timestamp({ format: "YYYY-MM-DD HH:mm:ss" }),
        logFormat
      ),
    }),
    // File output
    new winston.transports.File({
      filename: "/var/log/bts-delivery-bot/error.log",
      level: "error",
    }),
    new winston.transports.File({
      filename: "/var/log/bts-delivery-bot/combined.log",
    }),
  ],
});

// Create log directory
import fs from "fs";
const logDir = "/var/log/bts-delivery-bot";
if (!fs.existsSync(logDir)) {
  fs.mkdirSync(logDir, { recursive: true });
}
