import * as Joi from 'joi';

export const validationSchema = Joi.object({
  NODE_ENV: Joi.string()
    .valid('development', 'production', 'test')
    .default('development'),
  APP_ROLE: Joi.string()
    .valid('all', 'api', 'worker', 'backup')
    .default('all'),
  HOST: Joi.string().allow('').optional(),
  PORT: Joi.number().default(3000),
  TRUST_PROXY_HOPS: Joi.number().integer().min(0).max(10).optional(),
  API_PREFIX: Joi.string().default('api/v1'),

  MONGODB_URI: Joi.string().required(),
  MONGODB_DNS_SERVERS: Joi.string().allow('').optional(),

  REDIS_URL: Joi.string().allow('').optional(),
  REDIS_HOST: Joi.string().default('localhost'),
  REDIS_PORT: Joi.number().default(6379),
  REDIS_PASSWORD: Joi.string().allow('').default(''),
  REDIS_KEY_PREFIX: Joi.string().allow('').default(''),

  JWT_ACCESS_SECRET: Joi.string().min(32).required(),
  JWT_ACCESS_EXPIRES_IN: Joi.string().default('15m'),
  JWT_REFRESH_SECRET: Joi.string().min(32).required(),
  JWT_REFRESH_EXPIRES_IN: Joi.string().default('7d'),

  SMTP_HOST: Joi.string().allow('').optional(),
  SMTP_PORT: Joi.number().default(587),
  SMTP_SECURE: Joi.boolean().default(false),
  SMTP_USER: Joi.string().allow('').optional(),
  SMTP_PASS: Joi.string().allow('').optional(),
  MAIL_FROM_NAME: Joi.string().default('IELTS LMS'),
  MAIL_FROM_ADDRESS: Joi.string()
    .email({ tlds: { allow: false } })
    .allow('')
    .optional(),

  STORAGE_TYPE: Joi.string().valid('disk', 's3').default('disk'),
  STORAGE_LOCAL_PATH: Joi.string().default('./uploads'),
  S3_ENDPOINT: Joi.when('STORAGE_TYPE', {
    is: 's3',
    then: Joi.when('S3_REGION', {
      is: 'auto',
      then: Joi.string().uri({ scheme: ['http', 'https'] }).required(),
      otherwise: Joi.string().uri({ scheme: ['http', 'https'] }).allow('').optional(),
    }),
    otherwise: Joi.string().uri({ scheme: ['http', 'https'] }).allow('').optional(),
  }),
  S3_REGION: Joi.string().default('auto'),
  S3_BUCKET: Joi.when('STORAGE_TYPE', {
    is: 's3',
    then: Joi.string().trim().min(1).required(),
    otherwise: Joi.string().allow('').optional(),
  }),
  S3_ACCESS_KEY_ID: Joi.when('STORAGE_TYPE', {
    is: 's3',
    then: Joi.string().trim().min(1).required(),
    otherwise: Joi.string().allow('').optional(),
  }),
  S3_SECRET_ACCESS_KEY: Joi.when('STORAGE_TYPE', {
    is: 's3',
    then: Joi.string().trim().min(1).required(),
    otherwise: Joi.string().allow('').optional(),
  }),
  S3_PUBLIC_BASE_URL: Joi.string().uri({ scheme: ['http', 'https'] }).allow('').optional(),
  S3_PRESIGN_EXPIRES_SECONDS: Joi.number().integer().min(60).max(86400).default(3600),

  SEED_ADMIN_EMAIL: Joi.string().email({ tlds: { allow: false } }).allow('').optional(),
  SEED_ADMIN_PASSWORD: Joi.string().min(8).allow('').optional(),
  SEED_ADMIN_FULLNAME: Joi.string().allow('').optional(),

  FRONTEND_URL: Joi.string().allow('').default('http://localhost:3000'),
  PUBLIC_API_URL: Joi.string().allow('').optional(),
  CORS_ALLOWED_ORIGINS: Joi.string().default('http://localhost:3000'),
  HEALTH_HEAP_THRESHOLD_MB: Joi.number().default(320),
});

export default () => ({
  nodeEnv: process.env.NODE_ENV || 'development',
  appRole: process.env.APP_ROLE || 'all',
  host: (process.env.HOST || '').trim(),
  port: parseInt(process.env.PORT || '3000', 10),
  trustProxyHops:
    process.env.TRUST_PROXY_HOPS !== undefined && process.env.TRUST_PROXY_HOPS !== ''
      ? parseInt(process.env.TRUST_PROXY_HOPS, 10)
      : (process.env.NODE_ENV || 'development') === 'production'
        ? 2
        : 1,
  apiPrefix: process.env.API_PREFIX || 'api/v1',
  frontendUrl: process.env.FRONTEND_URL || 'http://localhost:3000',
  publicApiUrl: process.env.PUBLIC_API_URL || '',

  mongodb: {
    uri: process.env.MONGODB_URI,
    dnsServers: process.env.MONGODB_DNS_SERVERS,
  },

  redis: {
    url: process.env.REDIS_URL || '',
    host: process.env.REDIS_HOST || 'localhost',
    port: parseInt(process.env.REDIS_PORT || '6379', 10),
    password: process.env.REDIS_PASSWORD || '',
    keyPrefix:
      process.env.REDIS_KEY_PREFIX ||
      (process.env.NODE_ENV === 'test' || process.env.JEST_WORKER_ID !== undefined
        ? 'ielts:test:'
        : process.env.NODE_ENV === 'production'
          ? 'ielts:prod:'
          : 'ielts:customer:'),
  },

  jwt: {
    accessSecret: process.env.JWT_ACCESS_SECRET,
    accessExpiresIn: process.env.JWT_ACCESS_EXPIRES_IN || '15m',
    refreshSecret: process.env.JWT_REFRESH_SECRET,
    refreshExpiresIn: process.env.JWT_REFRESH_EXPIRES_IN || '7d',
  },

  mail: {
    host: process.env.SMTP_HOST,
    port: parseInt(process.env.SMTP_PORT || '587', 10),
    secure: process.env.SMTP_SECURE === 'true',
    user: process.env.SMTP_USER,
    pass: process.env.SMTP_PASS,
    fromName: process.env.MAIL_FROM_NAME || 'IELTS LMS',
    fromAddress: process.env.MAIL_FROM_ADDRESS,
  },

  storage: {
    type: process.env.STORAGE_TYPE || 'disk',
    localPath: process.env.STORAGE_LOCAL_PATH || './uploads',
    s3: {
      endpoint: (process.env.S3_ENDPOINT || '').trim(),
      region: (process.env.S3_REGION || 'auto').trim(),
      bucket: (process.env.S3_BUCKET || '').trim(),
      accessKeyId: (process.env.S3_ACCESS_KEY_ID || '').trim(),
      secretAccessKey: (process.env.S3_SECRET_ACCESS_KEY || '').trim(),
      publicBaseUrl: (process.env.S3_PUBLIC_BASE_URL || '').trim(),
      presignExpiresSeconds: parseInt(process.env.S3_PRESIGN_EXPIRES_SECONDS || '3600', 10),
    },
  },

  seed: {
    adminEmail: process.env.SEED_ADMIN_EMAIL,
    adminPassword: process.env.SEED_ADMIN_PASSWORD,
    adminFullName: process.env.SEED_ADMIN_FULLNAME,
  },

  cors: {
    allowedOrigins: (process.env.CORS_ALLOWED_ORIGINS || 'http://localhost:3000')
      .split(',')
      .map((origin) => origin.trim())
      .filter(Boolean),
  },

  health: {
    heapThresholdMb: parseInt(process.env.HEALTH_HEAP_THRESHOLD_MB || '320', 10),
  },
});

