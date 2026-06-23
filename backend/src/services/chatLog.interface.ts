export interface IChatLogRepository {
  saveLog(
    sessionId: string,
    speaker: "user" | "ai",
    text: string,
  ): Promise<void>;
  getLogs(sessionId: string): Promise<any[]>;
}
