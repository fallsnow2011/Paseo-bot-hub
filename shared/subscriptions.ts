import { defineSubscription } from "@getpaseo/plugin";
import { z } from "zod";
import { BridgeCommandEventSchema } from "./schemas";

export const fleetStateSub = defineSubscription({
  name: "fleet_bot.state.watch",
  input: z.object({}),
  event: z.object({
    kind: z.enum([
      "bots_changed",
      "docs_changed",
      "meta_changed",
      "hosts_changed",
      "artifacts_changed",
      "schedules_changed",
    ]),
    botId: z.string().optional(),
    timestamp: z.string(),
  }),
});

export const bridgeCommandsSub = defineSubscription({
  name: "fleet_bot.bridge.commands",
  input: z.object({
    clientId: z.string().trim().min(1),
  }),
  event: BridgeCommandEventSchema,
});
