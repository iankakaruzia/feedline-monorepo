import { resolve } from "node:path";
import { config } from "dotenv";

config({ path: resolve(process.cwd(), "tests/fixtures/ci-server.env") });
process.env.NODE_ENV = "test";
