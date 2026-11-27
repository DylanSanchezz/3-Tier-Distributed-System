import { readFile } from "node:fs/promises";
import { MongoClient } from "mongodb";
import mysql from "mysql2/promise";
import { loadConfig } from "./config.js";

const config = loadConfig(process.env, { requireRedis: false });
const schemaPath = process.env.CATALOG_SQL_PATH || new URL("./database/catalog.sql", import.meta.url);

const connectToMariaDb = async () => {
  for (let attempt = 1; attempt <= 30; attempt += 1) {
    try {
      return await mysql.createConnection({
        host: config.mariadb.writeHost,
        port: config.mariadb.writePort,
        database: config.mariadb.database,
        user: config.mariadb.user,
        password: config.mariadb.password,
        multipleStatements: true,
        connectTimeout: config.mariadb.connectTimeoutMs,
      });
    } catch (error) {
      if (
        !["ECONNREFUSED", "ETIMEDOUT", "EHOSTUNREACH", "PROTOCOL_CONNECTION_LOST", "ENOTFOUND"].includes(error.code) ||
        attempt === 30
      ) {
        throw error;
      }
      console.log(`MariaDB proxy is not ready; retrying (${attempt}/30)`);
      await new Promise((resolve) => setTimeout(resolve, 2000));
    }
  }
  throw new Error("MariaDB connection retry limit reached");
};

const connection = await connectToMariaDb();

try {
  const schema = await readFile(schemaPath, "utf8");
  await connection.query(schema);
  console.log("Product catalog schema initialized via cluster-aware write proxy");
} finally {
  await connection.end();
}

for (let attempt = 1; attempt <= 20; attempt += 1) {
  const mongoOptions = {
    serverSelectionTimeoutMS: Math.max(config.mongodb.serverSelectionTimeoutMS, 5000),
  };
  if (config.mongodb.username && config.mongodb.password) {
    mongoOptions.auth = {
      username: config.mongodb.username,
      password: config.mongodb.password,
    };
    mongoOptions.authSource = config.mongodb.authSource;
  }

  const mongo = new MongoClient(config.mongodb.uri, mongoOptions);
  try {
    await mongo.connect();
    const reviews = mongo.db(config.mongodb.database).collection("product_reviews");
    await reviews.createIndex({ sku: 1, createdAt: -1 });
    await reviews.updateOne(
      { sampleId: "sample-st-001" },
      {
        $setOnInsert: {
          sampleId: "sample-st-001",
          sku: "ST-001",
          reviewer: "Alex",
          rating: 5,
          comment: "Sturdy and convenient for grocery shopping.",
          createdAt: new Date("2025-01-15T12:00:00.000Z"),
        },
      },
      { upsert: true },
    );
    await reviews.updateOne(
      { sampleId: "sample-st-003" },
      {
        $setOnInsert: {
          sampleId: "sample-st-003",
          sku: "ST-003",
          reviewer: "Sam",
          rating: 4,
          comment: "A comfortable everyday mug.",
          createdAt: new Date("2025-01-16T12:00:00.000Z"),
        },
      },
      { upsert: true },
    );
    await reviews.createIndex({ sampleId: 1 }, { unique: true, sparse: true });
    await reviews.createIndex({ idempotencyKey: 1 }, { unique: true, sparse: true });
    console.log("Product reviews & idempotency indexes initialized in MongoDB");
    await mongo.close();
    break;
  } catch (error) {
    await mongo.close().catch(() => {});
    if (attempt === 20) throw error;
    console.log(`Waiting for MongoDB primary election (${attempt}/20): ${error.message}`);
    await new Promise((resolve) => setTimeout(resolve, 2000));
  }
}
