export const requiredEnv = (name, env = process.env) => {
  const value = env[name];
  if (!value || !String(value).trim()) {
    throw new Error(`Missing required environment variable: ${name}`);
  }
  return String(value).trim();
};

export const optionalInt = (name, fallback, env = process.env) => {
  const raw = env[name];
  if (raw === undefined || raw === "") return fallback;
  const parsed = Number.parseInt(String(raw), 10);
  if (Number.isNaN(parsed) || parsed < 0) {
    throw new Error(`Environment variable ${name} must be a non-negative integer`);
  }
  return parsed;
};

export const buildMongoUri = (env = process.env) => {
  if (env.MONGO_URI && env.MONGO_URI.trim()) return env.MONGO_URI.trim();
  const defaultPort = optionalInt("MONGO_PORT", 27017, env);
  const hosts = requiredEnv("MONGO_HOST", env)
    .split(",")
    .map((h) => h.trim())
    .filter(Boolean)
    .map((h) => (h.includes(":") ? h : `${h}:${defaultPort}`))
    .join(",");
  const dbName = encodeURIComponent(requiredEnv("MONGO_DB", env));
  const params = new URLSearchParams();
  const rs = env.MONGO_REPLICA_SET === undefined ? "rs0" : env.MONGO_REPLICA_SET.trim();
  if (rs && rs.toLowerCase() !== "none") params.set("replicaSet", rs);
  return `mongodb://${hosts}/${dbName}${params.toString() ? `?${params.toString()}` : ""}`;
};

export const buildRabbitMqUrl = (env = process.env) => {
  if (env.RABBITMQ_URL && env.RABBITMQ_URL.trim()) return env.RABBITMQ_URL.trim();
  const host = requiredEnv("RABBITMQ_HOST", env);
  const port = optionalInt("RABBITMQ_PORT", 5672, env);
  const user = encodeURIComponent((env.RABBITMQ_USER || "store_mq").trim());
  const pass = encodeURIComponent((env.RABBITMQ_PASSWORD || "").trim());
  const vhost = encodeURIComponent((env.RABBITMQ_VHOST || "/").trim());
  return `amqp://${user}:${pass}@${host}:${port}/${vhost}`;
};

export const loadWorkerConfig = (env = process.env) => ({
  healthPort: optionalInt("HEALTH_PORT", 8081, env),
  nodeName: (env.POD_NAME || env.HOSTNAME || "worker-local").trim(),
  version: (env.APP_VERSION || "2.1.0").trim(),
  rabbitmq: {
    url: buildRabbitMqUrl(env),
    queueType: (env.RABBITMQ_QUEUE_TYPE || "quorum").trim(),
    prefetch: optionalInt("WORKER_PREFETCH", 5, env),
    maxRetries: optionalInt("WORKER_MAX_RETRIES", 3, env),
    retryBaseMs: optionalInt("WORKER_RETRY_BASE_MS", 500, env),
  },
  mariadb: {
    host: (env.DB_READ_HOST || requiredEnv("DB_HOST", env)).trim(),
    port: optionalInt("DB_READ_PORT", 3307, env),
    database: requiredEnv("DB_NAME", env),
    user: requiredEnv("DB_USER", env),
    password: requiredEnv("DB_PASSWORD", env),
    poolLimit: optionalInt("DB_READ_POOL_LIMIT", 3, env),
  },
  mongodb: {
    uri: buildMongoUri(env),
    database: requiredEnv("MONGO_DB", env),
    username: env.MONGO_USER ? env.MONGO_USER.trim() : undefined,
    password: env.MONGO_PASSWORD ? env.MONGO_PASSWORD.trim() : undefined,
    authSource: (env.MONGO_AUTH_SOURCE || "admin").trim(),
  },
  redis: {
    host: requiredEnv("REDIS_HOST", env),
    port: optionalInt("REDIS_PORT", 6379, env),
    username: env.REDIS_USERNAME ? env.REDIS_USERNAME.trim() : undefined,
    password: env.REDIS_PASSWORD ? env.REDIS_PASSWORD.trim() : undefined,
    productsCacheKey: (env.PRODUCTS_CACHE_KEY || "store:products:cheapest").trim(),
    productsCacheTtlSeconds: optionalInt("PRODUCTS_CACHE_TTL_SECONDS", 60, env),
  },
});
