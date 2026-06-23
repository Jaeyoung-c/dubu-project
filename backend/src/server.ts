import Fastify from "fastify";
import websocket from "@fastify/websocket";
import cors from "@fastify/cors";
import dotenv from "dotenv";
import { voiceRoutes } from "./routes/voice";
import { authRoutes } from "./routes/auth";

dotenv.config();

const fastify = Fastify({ logger: true });

fastify.register(cors, { origin: "*" });
fastify.register(websocket);

// 라우트 등록
fastify.register(async (instance) => {
  instance.register(voiceRoutes);
  instance.register(authRoutes);
});

const start = async () => {
  try {
    await fastify.listen({ port: 8080, host: "0.0.0.0" });
    console.log("Fastify AI Voice Server running on http://localhost:8080");
  } catch (err) {
    fastify.log.error(err);
    process.exit(1);
  }
};

start();
