import { loadConfig } from './config.js';
import { createApp } from './app.js';

const config = loadConfig();
const { app } = createApp({ config });

if (config.nodeEnv === 'production') {
  if (!config.sessionSecretConfigured) {
    console.warn('WARNING: SESSION_SECRET is not set; using ephemeral in-memory secret.');
  }
  if (!config.gcsBucketName) {
    console.warn(
      'WARNING: GCS_BUCKET_NAME is not set; uploaded images will use ephemeral container storage.'
    );
  }
  if (!config.geminiApiKey || config.geminiApiKey.includes('your_gemini_api_key')) {
    console.warn(
      'WARNING: GEMINI_API_KEY is not configured; AI image analysis will report unavailable.'
    );
  }
}

app.listen(config.port, '0.0.0.0', () => {
  console.log(
    `Lost & Found Detective listening on http://0.0.0.0:${config.port} (gemini=${Boolean(
      config.geminiApiKey && !config.geminiApiKey.includes('your_gemini_api_key')
    )}, storage=${config.gcsBucketName ? 'gcs' : 'local'})`
  );
});
