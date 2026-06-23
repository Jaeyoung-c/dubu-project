import { FastifyInstance } from "fastify";
import WebSocket from "ws";
import { FileChatLogRepository } from "../services/fileChatLog.repository";

const chatLogRepository = new FileChatLogRepository();

export async function voiceRoutes(fastify: FastifyInstance) {
  fastify.get("/ws/voice", { websocket: true }, (connection: any, req: any) => {
    const clientSocket = connection.socket || connection;
    const urlParams = new URL(req.url || "", `http://${req.headers.host}`);

    const userId =
      urlParams.searchParams.get("userId") ||
      Math.random().toString(36).substring(7);
    const clientSelectedModel =
      urlParams.searchParams.get("model") || "gpt-realtime-2";

    fastify.log.info(
      `👥 클라이언트 연결 Key: [${userId}] | 선택 모델: [${clientSelectedModel}]`,
    );

    const openAiWsUrl = `wss://api.openai.com/v1/realtime?model=${clientSelectedModel}`;

    const aiSocket = new WebSocket(openAiWsUrl, {
      headers: { Authorization: `Bearer ${process.env.OPENAI_API_KEY}` },
    });

    aiSocket.on("open", () => {
      fastify.log.info(`🤖 OpenAI 정식 실시간 서비스 연결 성공: [${userId}]`);
    });

    aiSocket.on("message", async (data) => {
      try {
        const response = JSON.parse(data.toString());

        if (response.type === "error") {
          fastify.log.error(
            `❌ OpenAI 에러 상세: ${JSON.stringify(response.error)}`,
          );
        }

        if (response.type === "response.done") {
          const outputItems = response.response?.output || [];
          for (const item of outputItems) {
            if (item.role === "assistant" && item.content) {
              const aiText = item.content
                .map((c: any) => c.transcript || c.text)
                .join("");
              if (aiText) {
                await chatLogRepository.saveLog(userId, "ai", aiText);
                fastify.log.info(`💾 AI 답변 저장 완료 (계정: ${userId})`);
              }
            }
          }
        }

        if (clientSocket.readyState === WebSocket.OPEN) {
          clientSocket.send(JSON.stringify(response));
        }
      } catch (err) {
        fastify.log.error(err as Error, "AI 데이터 처리 중 에러");
      }
    });

    clientSocket.on("message", (message: Buffer, isBinary: boolean) => {
      if (aiSocket.readyState !== WebSocket.OPEN) return;
      if (isBinary) {
        const audioEvent = {
          type: "input_audio_buffer.append",
          audio: message.toString("base64"),
        };
        aiSocket.send(JSON.stringify(audioEvent));
      } else {
        try {
          aiSocket.send(message.toString());
        } catch (e) {}
      }
    });

    const cleanUp = () => {
      try {
        if (
          aiSocket.readyState === WebSocket.OPEN ||
          aiSocket.readyState === WebSocket.CONNECTING
        ) {
          aiSocket.close();
        }
      } catch (e) {}
      fastify.log.info(`👋 세션 종료 및 소켓 자원 반환 완료: [${userId}]`);
    };

    clientSocket.on("close", cleanUp);
    clientSocket.on("error", cleanUp);

    aiSocket.on("close", (code, reason) => {
      fastify.log.warn(`⚠️ OpenAI 소켓 닫힘 [Code: ${code}]`);
      try {
        if (clientSocket.readyState === WebSocket.OPEN) clientSocket.close();
      } catch (e) {}
    });
    aiSocket.on("error", (err) => fastify.log.error(err, "AI 원격 소켓 에러"));
  });
}
