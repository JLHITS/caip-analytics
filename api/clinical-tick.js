import { scheduledJob } from './_lib/cron.js';
import { getDb } from './_lib/db/client.js';
import { monitor } from './_lib/clinical/monitor.js';
export default scheduledJob('clinical', () => monitor(getDb()));
