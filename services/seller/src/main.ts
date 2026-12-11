import { config as loadEnv } from "dotenv";
import { loadSellerConfig } from "./config";
import { createSeller } from "./seller";

loadEnv({ quiet: true });

const config = loadSellerConfig();
const { app } = await createSeller(config);
app.listen(config.port, () => {
  console.log(`Leash x402 seller listening on http://localhost:${config.port}`);
  console.log(
    config.leash
      ? `x402 v2 ${config.network}; Leash account ${config.leash.account}`
      : `x402 v2 ${config.network}; facilitator ${config.facilitatorUrl}`,
  );
});
