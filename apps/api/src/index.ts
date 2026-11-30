import { app } from './app.js';
import { pushConfiguration } from './push.js';
await pushConfiguration();
const port = Number(process.env.PORT ?? 3000);
app.listen(port, '0.0.0.0', () => console.log(`API listening on ${port}`));
