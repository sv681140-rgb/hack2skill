import path from 'node:path';

export interface AppConfig {
  port: number;
  nodeEnv: string;
  geminiApiKey: string;
  geminiModel: string;
  gcsBucketName: string;
  dataDir: string;
  maxUploadBytes: number;
  seedSampleData: boolean;
}

export function loadConfig(overrides: Partial<AppConfig> = {}): AppConfig {
  const parsedPort = Number(process.env.PORT ?? 8080);
  return {
    port: Number.isFinite(parsedPort) && parsedPort > 0 ? parsedPort : 8080,
    nodeEnv: process.env.NODE_ENV ?? 'development',
    geminiApiKey: (process.env.GEMINI_API_KEY ?? '').trim(),
    geminiModel: (process.env.GEMINI_MODEL ?? 'gemini-2.5-flash').trim() || 'gemini-2.5-flash',
    gcsBucketName: (process.env.GCS_BUCKET_NAME ?? '').trim(),
    dataDir: path.resolve(process.env.DATA_DIR ?? path.join(process.cwd(), 'data')),
    maxUploadBytes: 4 * 1024 * 1024, // 4 MB strict limit
    seedSampleData: process.env.SEED_SAMPLE_DATA !== 'false',
    ...overrides
  };
}
