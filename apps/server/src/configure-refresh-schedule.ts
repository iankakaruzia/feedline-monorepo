import { env } from "@feedline-monorepo/env/server";
import { Client } from "@upstash/qstash";

if (!env.QSTASH_TOKEN || !env.PUBLIC_SERVER_URL) {
  throw new Error("QSTASH_TOKEN and PUBLIC_SERVER_URL are required");
}

const client = new Client({ token: env.QSTASH_TOKEN });
const schedule = await client.schedules.create({
  scheduleId: env.QSTASH_SCHEDULE_ID,
  destination: `${env.PUBLIC_SERVER_URL}/internal/jobs/refresh`,
  cron: "*/5 * * * *",
  retries: 3,
});

console.log(
  JSON.stringify({ scheduleId: schedule.scheduleId, cron: "*/5 * * * *" }),
);
