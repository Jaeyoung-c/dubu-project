import { FastifyInstance } from "fastify";
import { FileChatLogRepository } from "../services/fileChatLog.repository";

const chatLogRepository = new FileChatLogRepository();

export async function authRoutes(fastify: FastifyInstance) {
  fastify.post("/api/auth/login", async (request, reply) => {
    const { email, password } = request.body as any;

    if (!email || !password) {
      return reply
        .status(400)
        .send({ success: false, message: "이메일과 비밀번호를 입력해주세요." });
    }

    // 비밀번호만 맞으면 어떤 이메일이든 로그인을 통과.
    if (password !== "dubu1234") {
      return reply.status(401).send({
        success: false,
        message: "비밀번호가 틀렸습니다. (테스트 비번: dubu1234)",
      });
    }

    // 이메일의 ID Prefix 추출하여 고유 유저 식별 Key 생성
    const emailPrefix = email.split("@")[0];
    const mockUserId = `user_${emailPrefix}`;

    return reply.send({
      success: true,
      user: {
        id: mockUserId,
        email: email,
        name: `${emailPrefix}개발자`,
      },
      token: `mock-jwt-token-for-${mockUserId}`,
    });
  });

  fastify.get("/api/logs", async (request, reply) => {
    const authHeader = request.headers["authorization"];

    if (!authHeader || !authHeader.startsWith("Bearer ")) {
      return reply
        .status(401)
        .send({ error: "Unauthorized", message: "인증 토큰이 필요합니다." });
    }

    // 헤더에서 토큰 문자열 추출
    const token = authHeader.split(" ")[1];

    let userId = "user_dubu_99"; // Fallback 기본값 방어 코드
    if (token && token.startsWith("mock-jwt-token-for-")) {
      userId = token.replace("mock-jwt-token-for-", "");
    }

    const logs = await chatLogRepository.getLogs(userId);

    fastify.log.info(
      `📁 [기록 조회] 요청 유저: [${userId}] | 불러온 로그 수: ${logs.length}개`,
    );

    return reply.send({ success: true, userId, logs });
  });
}
