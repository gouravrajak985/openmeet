import mongoose from "mongoose";
import { logger } from "./logger";
import { config, isProduction } from "./config";

function getMongoUri(): string {
  const uri = config.MONGODB_URI;
  if (!uri) {
    if (isProduction()) {
      throw new Error("MONGODB_URI must be set in production");
    }
    return "mongodb://localhost:27017/sherymeet";
  }
  return uri;
}

interface GlobalMongoose {
  conn: typeof mongoose | null;
  promise: Promise<typeof mongoose> | null;
}

declare global {
  var mongooseCached: GlobalMongoose;
}

let cached = global.mongooseCached;

if (!cached) {
  cached = global.mongooseCached = { conn: null, promise: null };
}

export async function dbConnect() {
  if (cached.conn) {
    return cached.conn;
  }

  if (!cached.promise) {
    // Pool sizing: the prod Atlas cluster is shared by 3 apps, so every server's
    // pool comes out of one connection budget. A server needs about
    // req/s × queries per request × query time connections at once:
    // 100 req/s × 3 × ~25 ms ≈ 8, so 10 covers a busy server. Total for this app
    // is max servers × (maxPoolSize + ~3 monitoring) — 20 × 13 = 260.
    const opts = {
      bufferCommands: false,
      maxPoolSize: 10,
      minPoolSize: 0, // hold no idle connections; release them to the other apps
      maxIdleTimeMS: 60_000, // close a connection after 1 min unused
      waitQueueTimeoutMS: 5_000, // pool busy: fail in 5 s instead of hanging the request
      serverSelectionTimeoutMS: 10_000,
      socketTimeoutMS: 45_000,
    };

    logger.info("Connecting to MongoDB...");
    cached.promise = mongoose.connect(getMongoUri(), opts).then((mongooseInstance) => {
      logger.info("Connected to MongoDB successfully!");
      return mongooseInstance;
    });
  }

  try {
    cached.conn = await cached.promise;
  } catch (e) {
    cached.promise = null;
    logger.error("MongoDB connection failed", e);
    throw e;
  }

  return cached.conn;
}
