import { createApp } from '../server/app.js';
import { loadConfig } from '../server/config.js';

const config = loadConfig();
const { app } = createApp({ config });

export default app;
