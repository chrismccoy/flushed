import { seed } from './seed.js';
import { e2eDir } from '../../scripts/shared/e2e-env.js';

await seed();
process.chdir(e2eDir());
const { startServer } = await import('../../server.js');
await startServer();
