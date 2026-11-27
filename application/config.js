/**
 * 12-Factor configuration loader for Store Catalog API and DB initializer.
 * All hostnames, ports, credentials, queue, and OTel parameters come exclusively
 * from environment variables so the same image runs in Compose and Kubernetes.
 */

export const requiredEnv = (name, env = process.env) => {
  const value = env[name];
  if (!value || !String(value).trim()) {
    throw new Error(`Missing required environment variable: ${name}`);
  }
  return String(value).trim();
};

export const optionalInt = (name, fallback, env = process.env) => {
  const raw = env[name];
  if (raw === undefined || raw === "") {
    return fallback;
  }
  const parsed = Number.parseInt(String(raw), 10);
  if (Number.isNaN(parsed) || parsed < 0) {
    throw new Error(`Environment variable ${name} must be a non-negative integer`);
  }
  return parsed;
};

export const buildMongoUri = (env = process.env) => {
  if (env.MONGO_URI && env.MONGO_URI.trim()) {
    return env.MONGO_URI.trim();
  }

  const defaultPort = optionalInt("MONGO_PORT", 27017, env);
  const hosts = requiredEnv("MONGO_HOST", env)
    .split(",")
    .map((host) => host.trim())
    .filter(Boolean)
    .map((host) => (host.includes(":") ? host : `${host}:${defaultPort}`))
    .join(",");

  if (!hosts) {
    throw new Error("MONGO_HOST must include at least one host");
  }

  const dbName = encodeURIComponent(requiredEnv("MONGO_DB", env));
  const params = new URLSearchParams();

  const replicaSet = env.MONGO_REPLICA_SET === undefined ? "rs0" : env.MONGO_REPLICA_SET.trim();
  if (replicaSet && replicaSet.toLowerCase() !== "none") {
    params.set("replicaSet", replicaSet);
  }

  const readPreference = (env.MONGO_READ_PREFERENCE || "secondaryPreferred").trim();
  if (readPreference) {
    params.set("readPreference", readPreference);
  }

  const query = params.toString();
  return `mongodb://${hosts}/${dbName}${query ? `?${query}` : ""}`;
};

export const buildRabbitMqUrl = (env = process.env) => {
  if (env.RABBITMQ_URL && env.RABBITMQ_URL.trim()) {
    return env.RABBITMQ_URL.trim();
  }
  if (!env.RABBITMQ_HOST || !env.RABBITMQ_HOST.trim()) {
    return "";
  }
  const host = env.RABBITMQ_HOST.trim();
  const port = optionalInt("RABBITMQ_PORT", 5672, env);
  const user = encodeURIComponent((env.RABBITMQ_USER || "store_mq").trim());
  const pass = encodeURIComponent((env.RABBITMQ_PASSWORD || "").trim());
  const vhost = encodeURIComponent((env.RABBITMQ_VHOST || "/").trim());
  return `amqp://${user}:${pass}@${host}:${port}/${vhost}`;
};

export const loadConfig = (env = process.env, { requireRedis = true } = {}) => {
  const dbWritePort = optionalInt("DB_WRITE_PORT", optionalInt("DB_PORT", 3306, env), env);
  const dbReadPort = optionalInt("DB_READ_PORT", 3307, env);
  const dbHost = requiredEnv("DB_HOST", env);
  const redisHost = requireRedis ? requiredEnv("REDIS_HOST", env) : (env.REDIS_HOST || "").trim();
  const rabbitUrl = buildRabbitMqUrl(env);

  return {
    server: {
      host: (env.HOST || "0.0.0.0").trim(),
      port: optionalInt("PORT", 8080, env),
      nodeName: (env.APPLICATION_NODE || env.POD_NAME || env.HOSTNAME || "app-node-unknown").trim(),
      version: (env.APP_VERSION || "2.1.0").trim(),
    },
    mariadb: {
      host: dbHost,
      readHost: (env.DB_READ_HOST || dbHost).trim(),
      writeHost: (env.DB_WRITE_HOST || dbHost).trim(),
      readPort: dbReadPort,
      writePort: dbWritePort,
      database: requiredEnv("DB_NAME", env),
      user: requiredEnv("DB_USER", env),
      password: requiredEnv("DB_PASSWORD", env),
      readPoolLimit: optionalInt("DB_READ_POOL_LIMIT", 5, env),
      writePoolLimit: optionalInt("DB_WRITE_POOL_LIMIT", 2, env),
      poolQueueLimit: optionalInt("DB_POOL_QUEUE_LIMIT", 50, env),
      connectTimeoutMs: optionalInt("DB_CONNECT_TIMEOUT_MS", 5000, env),
    },
    mongodb: {
      uri: buildMongoUri(env),
      database: requiredEnv("MONGO_DB", env),
      username: env.MONGO_USER ? env.MONGO_USER.trim() : undefined,
      password: env.MONGO_PASSWORD ? env.MONGO_PASSWORD.trim() : undefined,
      authSource: (env.MONGO_AUTH_SOURCE || "admin").trim(),
      serverSelectionTimeoutMS: optionalInt("MONGO_TIMEOUT_MS", 3000, env),
      maxPoolSize: optionalInt("MONGO_MAX_POOL_SIZE", 10, env),
    },
    redis: {
      host: redisHost,
      port: optionalInt("REDIS_PORT", 6379, env),
      username: env.REDIS_USERNAME ? env.REDIS_USERNAME.trim() : undefined,
      password: env.REDIS_PASSWORD ? env.REDIS_PASSWORD.trim() : undefined,
      connectTimeoutMs: optionalInt("REDIS_CONNECT_TIMEOUT_MS", 1500, env),
      opTimeoutMs: optionalInt("REDIS_OP_TIMEOUT_MS", 400, env),
      productsCacheKey: (env.PRODUCTS_CACHE_KEY || "store:products:cheapest").trim(),
      productsCacheTtlSeconds: optionalInt("PRODUCTS_CACHE_TTL_SECONDS", 60, env),
    },
    rabbitmq: {
      url: rabbitUrl,
      queueType: (env.RABBITMQ_QUEUE_TYPE || "quorum").trim(),
      asyncReviews: rabbitUrl ? (env.ASYNC_REVIEWS_ENABLED || "true").toLowerCase() !== "false" : false,
    },
    otel: {
      enabled: (env.OTEL_ENABLED || "false").toLowerCase() === "true",
      endpoint: (env.OTEL_EXPORTER_OTLP_ENDPOINT || "http://otel-collector.observability.svc.cluster.local:4318").trim(),
    },
  };
};
