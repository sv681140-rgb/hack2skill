import { loadConfig } from './config.js';
import { createApp } from './app.js';

const config = loadConfig();
const { app } = createApp({ config });

app.listen(config.port, '0.0.0.0', () => {
  console.log(
    `Lost & Found Detective listening on http://0.0.0.0:${config.port} (gemini=${
      Boolean(config.geminiApiKey && !config.geminiApiKey.includes('your_gemini_api_key'))
    }, storage=${config.gcsBucketName ? 'gcs' : 'local'})`
  );
});
