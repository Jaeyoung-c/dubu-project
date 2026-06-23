import { IChatLogRepository } from "./chatLog.interface";
import fs from "fs/promises";
import path from "path";

const LOGS_DIR = path.join(process.cwd(), "logs");

export class FileChatLogRepository implements IChatLogRepository {
  private getFilePath(sessionId: string): string {
    return path.join(LOGS_DIR, `${sessionId}.json`);
  }

  async saveLog(
    sessionId: string,
    speaker: "user" | "ai",
    text: string,
  ): Promise<void> {
    // logs 폴더가 없으면 자동 생성
    await fs.mkdir(LOGS_DIR, { recursive: true });

    const filePath = this.getFilePath(sessionId);
    let logs: any[] = [];

    try {
      // 기존 로그 파일이 있다면 읽어오기
      const data = await fs.readFile(filePath, "utf-8");
      logs = JSON.parse(data);
    } catch (error) {
      // 파일이 없는 경우(첫 대화)에는 빈 배열로 시작.
    }

    // 새로운 로그 객체 추가
    logs.push({
      speaker,
      text,
      timestamp: new Date().toISOString(),
    });

    await fs.writeFile(filePath, JSON.stringify(logs, null, 2), "utf-8");
  }

  async getLogs(sessionId: string): Promise<any[]> {
    const filePath = this.getFilePath(sessionId);

    try {
      const data = await fs.readFile(filePath, "utf-8");
      return JSON.parse(data);
    } catch (error) {
      return [];
    }
  }
}
