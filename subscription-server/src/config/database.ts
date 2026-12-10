import mongoose from 'mongoose';
import { env } from './env.js';

let isConnected = false;

/**
 * Connects exclusively to MongoDB Atlas via Mongoose.
 * Enforces strict separation: NO PostgreSQL, MySQL, or SQLite is used here.
 */
export async function connectDatabase(uriOverride?: string): Promise<typeof mongoose> {
  const uri = uriOverride || env.mongodbUri;
  if (!uri) {
    throw new Error(
      'MONGODB_URI is not configured. Set your MongoDB Atlas connection string in subscription-server/.env'
    );
  }

  if (isConnected && mongoose.connection.readyState === 1) {
    return mongoose;
  }

  mongoose.set('strictQuery', true);

  await mongoose.connect(uri, {
    maxPoolSize: 10,
    serverSelectionTimeoutMS: 10000,
    socketTimeoutMS: 45000,
  });

  isConnected = true;
  console.log(`[MongoDB-Atlas] Connected to database: ${mongoose.connection.name}`);
  return mongoose;
}

export async function disconnectDatabase(): Promise<void> {
  if (mongoose.connection.readyState !== 0) {
    await mongoose.disconnect();
    isConnected = false;
  }
}

export function getDatabaseHealth(): {
  engine: string;
  connected: boolean;
  readyState: number;
  databaseName: string | null;
} {
  return {
    engine: 'MongoDB Atlas (Mongoose)',
    connected: mongoose.connection.readyState === 1,
    readyState: mongoose.connection.readyState,
    databaseName: mongoose.connection.readyState === 1 ? mongoose.connection.name : null,
  };
}

